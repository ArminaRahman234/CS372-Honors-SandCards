import { jest } from '@jest/globals';
import request from 'supertest';
import { io as Client } from 'socket.io-client';
import { app, server, io, prisma, rooms } from '../index.js';

let serverUrl;
const mockDb = new Map();
const mockUserHomes = new Map();
const activeClients = [];

// Helper to create and connect a Socket.io client
function connectClient() {
  const client = Client(serverUrl, {
    transports: ['websocket'],
    forceNew: true,
  });
  activeClients.push(client);
  return new Promise((resolve) => {
    client.on('connect', () => resolve(client));
  });
}

// Helper to wait for a specific socket event once
function waitForEvent(socket, eventName) {
  return new Promise((resolve) => {
    socket.once(eventName, (data) => resolve(data));
  });
}

beforeAll((done) => {
  // Mock Prisma Room queries in memory so tests don't require a live Postgres DB
  jest.spyOn(prisma.room, 'create').mockImplementation(async ({ data }) => {
    const record = {
      roomId: data.roomId,
      hostKey: data.hostKey,
      tableState: structuredClone(data.tableState),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockDb.set(record.roomId, record);
    return record;
  });

  jest.spyOn(prisma.room, 'findUnique').mockImplementation(async ({ where }) => {
    const record = mockDb.get(where.roomId);
    return record ? structuredClone(record) : null;
  });

  jest.spyOn(prisma.room, 'update').mockImplementation(async ({ where, data }) => {
    const existing = mockDb.get(where.roomId);
    if (!existing) throw new Error('Record not found');
    const updated = {
      ...existing,
      ...data,
      tableState: data.tableState ? structuredClone(data.tableState) : existing.tableState,
      updatedAt: new Date(),
    };
    mockDb.set(where.roomId, updated);
    return updated;
  });

  // Mock Prisma UserHome queries in memory
  jest.spyOn(prisma.userHome, 'findUnique').mockImplementation(async ({ where }) => {
    const key = `${where.userId_roomId.userId}:${where.userId_roomId.roomId}`;
    const record = mockUserHomes.get(key);
    return record ? structuredClone(record) : null;
  });

  jest.spyOn(prisma.userHome, 'upsert').mockImplementation(async ({ where, update, create }) => {
    const key = `${where.userId_roomId.userId}:${where.userId_roomId.roomId}`;
    const existing = mockUserHomes.get(key);
    const record = existing
      ? { ...existing, ...update }
      : {
          id: `uh-${mockUserHomes.size + 1}`,
          ...create,
          createdAt: new Date(),
        };
    mockUserHomes.set(key, record);
    return structuredClone(record);
  });

  jest.spyOn(prisma.userHome, 'findMany').mockImplementation(async ({ where, include }) => {
    const matches = Array.from(mockUserHomes.values())
      .filter((entry) => entry.userId === where.userId)
      .sort((a, b) => new Date(b.lastPlayedAt) - new Date(a.lastPlayedAt));

    return matches.map((entry) => ({
      ...structuredClone(entry),
      ...(include?.room ? { room: mockDb.get(entry.roomId) || null } : {}),
    }));
  });

  server.listen(0, () => {
    const { port } = server.address();
    serverUrl = `http://localhost:${port}`;
    done();
  });
});

afterEach(() => {
  while (activeClients.length > 0) {
    const client = activeClients.pop();
    if (client.connected) client.disconnect();
  }
  rooms.clear();
  mockDb.clear();
  mockUserHomes.clear();
  jest.clearAllMocks();
});

afterAll((done) => {
  jest.restoreAllMocks();
  io.close();
  server.close(done);
});

describe('REST API Room Lifecycle & DB Restoration', () => {
  test('GET /api/health returns status ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('POST /api/rooms/create creates a room in memory and persists to Prisma', async () => {
    const res = await request(app).post('/api/rooms/create');

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.roomCode).toMatch(/^[0-9A-F]{6}$/);
    expect(res.body.hostKey).toHaveLength(64);

    // Verify both active RAM map and Prisma DB received the record
    expect(rooms.has(res.body.roomCode)).toBe(true);
    expect(prisma.room.create).toHaveBeenCalledTimes(1);
    expect(mockDb.has(res.body.roomCode)).toBe(true);
  });

  test('GET /api/rooms/:roomId returns 404 for a nonexistent room', async () => {
    const res = await request(app).get('/api/rooms/ZZZZZZ');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, message: 'Room not found.' });
  });

  test('GET /api/rooms/:roomId restores a saved room from Prisma after RAM clear', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode } = createRes.body;

    // Simulate a server restart by clearing active RAM while keeping mockDb intact
    rooms.clear();
    expect(rooms.has(roomCode)).toBe(false);

    const restoreRes = await request(app).get(`/api/rooms/${roomCode.toLowerCase()}`);

    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.success).toBe(true);
    expect(restoreRes.body.roomCode).toBe(roomCode);
    expect(restoreRes.body.players).toEqual([]);
    expect(prisma.room.findUnique).toHaveBeenCalledWith({ where: { roomId: roomCode } });
    expect(rooms.has(roomCode)).toBe(true);
  });
});

describe('UserHome Multi-Game Linking & Dashboard API', () => {
  test('links HOST role on room creation, PLAYER role on join/mid-session link, and returns dashboard via GET /api/users/:userId/home', async () => {
    // 1. User creates Room 1 -> recorded as HOST
    const createRes1 = await request(app)
      .post('/api/rooms/create')
      .send({ roomName: 'Friday Euchre', userId: 'user-123' });
    expect(createRes1.status).toBe(201);
    const room1Code = createRes1.body.roomCode;

    // Host joins Room 1 -> HOST role is preserved rather than downgraded to PLAYER
    const hostClient = await connectClient();
    const join1Promise = waitForEvent(hostClient, 'game_state_updated');
    hostClient.emit('join_room', {
      roomCode: room1Code,
      username: 'Armina',
      userId: 'user-123',
    });
    await join1Promise;

    expect(mockUserHomes.get(`user-123:${room1Code}`).role).toBe('HOST');

    // 2. Another user creates Room 2, and user-123 links mid-session via link_user_home -> recorded as PLAYER
    const createRes2 = await request(app)
      .post('/api/rooms/create')
      .send({ roomName: 'Sunday Hearts' });
    const room2Code = createRes2.body.roomCode;

    const guestClient = await connectClient();
    const join2Promise = waitForEvent(guestClient, 'game_state_updated');
    guestClient.emit('join_room', { roomCode: room2Code, username: 'GuestArmina' });
    await join2Promise;

    guestClient.emit('link_user_home', { roomCode: room2Code, userId: 'user-123' });
    await new Promise((r) => setTimeout(r, 30));

    expect(mockUserHomes.get(`user-123:${room2Code}`).role).toBe('PLAYER');

    // 3. Fetch dashboard list via GET /api/users/:userId/home
    const homeRes = await request(app).get('/api/users/user-123/home');
    expect(homeRes.status).toBe(200);
    expect(homeRes.body.success).toBe(true);
    expect(homeRes.body.rooms).toHaveLength(2);

    const byCode = Object.fromEntries(homeRes.body.rooms.map((r) => [r.roomId, r]));
    expect(byCode[room1Code]).toMatchObject({
      roomId: room1Code,
      roomName: 'Friday Euchre',
      role: 'HOST',
      deckCount: 52,
      tableCardCount: 0,
    });
    expect(byCode[room2Code]).toMatchObject({
      roomId: room2Code,
      roomName: 'Sunday Hearts',
      role: 'PLAYER',
      deckCount: 52,
      tableCardCount: 0,
    });
  });

  test('returns 500 when Prisma throws an error loading GET /api/users/:userId/home', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    prisma.userHome.findMany.mockRejectedValueOnce(new Error('DB failure'));

    const res = await request(app).get('/api/users/user-123/home');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, message: 'Failed to load user home.' });

    consoleSpy.mockRestore();
  });
});

describe('Socket.io Room Joins, Presence & Hand Privacy', () => {
  test('emits error_message when joining a nonexistent room', async () => {
    const client = await connectClient();
    const errorPromise = waitForEvent(client, 'error_message');

    client.emit('join_room', { roomCode: 'NOPE99', username: 'Alice' });

    const errorMsg = await errorPromise;
    expect(errorMsg).toBe('Room not found.');
  });

  test('assigns first player as host/dealer, updates WebRTC peer & mic status, and sanitizes private hands', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode } = createRes.body;

    const hostClient = await connectClient();
    const guestClient = await connectClient();

    // 1. Host joins first
    const hostJoinedPromise = waitForEvent(hostClient, 'room_updated');
    hostClient.emit('join_room', { roomCode, username: 'Alice' });
    const firstRoomUpdate = await hostJoinedPromise;

    expect(firstRoomUpdate.players).toHaveLength(1);
    expect(firstRoomUpdate.hostId).toBe(hostClient.id);
    expect(firstRoomUpdate.dealerId).toBe(hostClient.id);

    // 2. Guest joins second (hostId and dealerId stay with Alice)
    const guestJoinedPromise = waitForEvent(guestClient, 'room_updated');
    guestClient.emit('join_room', { roomCode, username: 'Bob' });
    const secondRoomUpdate = await guestJoinedPromise;

    expect(secondRoomUpdate.players).toHaveLength(2);
    expect(secondRoomUpdate.hostId).toBe(hostClient.id);
    expect(secondRoomUpdate.dealerId).toBe(hostClient.id);

    // 3. Guest registers PeerJS ID and unmutes mic
    const peerUpdatePromise = waitForEvent(hostClient, 'room_updated');
    guestClient.emit('register_peer', { roomCode, peerId: 'peer-bob-123' });
    const peerUpdate = await peerUpdatePromise;
    const bobAfterPeer = peerUpdate.players.find((p) => p.id === guestClient.id);
    expect(bobAfterPeer.peerId).toBe('peer-bob-123');

    const micUpdatePromise = waitForEvent(hostClient, 'room_updated');
    guestClient.emit('toggle_mic', { roomCode, isMuted: false });
    const micUpdate = await micUpdatePromise;
    const bobAfterMic = micUpdate.players.find((p) => p.id === guestClient.id);
    expect(bobAfterMic.isMuted).toBe(false);

    // 4. Dealer deals 5 cards each -> verify private hand sanitization
    const hostStatePromise = waitForEvent(hostClient, 'game_state_updated');
    const guestStatePromise = waitForEvent(guestClient, 'game_state_updated');
    hostClient.emit('deal_cards', { roomCode, count: 5 });

    const [hostState, guestState] = await Promise.all([hostStatePromise, guestStatePromise]);

    // Host sees only their own 5 cards, not Bob's cards
    expect(hostState.hands[hostClient.id]).toHaveLength(5);
    expect(hostState.hands[guestClient.id]).toBeUndefined();
    expect(hostState.handCounts).toEqual({
      [hostClient.id]: 5,
      [guestClient.id]: 5,
    });

    // Guest sees only their own 5 cards, not Alice's cards
    expect(guestState.hands[guestClient.id]).toHaveLength(5);
    expect(guestState.hands[hostClient.id]).toBeUndefined();
    expect(guestState.deck).toHaveLength(42);
  });
});

describe('Socket.io Card Table Gameplay Actions', () => {
  test('supports drawing, playing, moving (with final save), flipping, and picking up cards', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode } = createRes.body;

    const player = await connectClient();
    const joinPromise = waitForEvent(player, 'game_state_updated');
    player.emit('join_room', { roomCode, username: 'Alice' });
    await joinPromise;

    // 1. Draw 1 card from deck (52 -> 51)
    const drawPromise = waitForEvent(player, 'game_state_updated');
    player.emit('draw_card', { roomCode });
    const afterDraw = await drawPromise;

    expect(afterDraw.deck).toHaveLength(51);
    expect(afterDraw.hands[player.id]).toHaveLength(1);
    const drawnCard = afterDraw.hands[player.id][0];

    // 2. Play card face-down to table at (150, 220)
    const playPromise = waitForEvent(player, 'game_state_updated');
    player.emit('play_card', { roomCode, cardId: drawnCard.id, x: 150, y: 220 });
    const afterPlay = await playPromise;

    expect(afterPlay.hands[player.id]).toHaveLength(0);
    expect(afterPlay.tableCards).toHaveLength(1);
    expect(afterPlay.tableCards[0]).toMatchObject({
      id: drawnCard.id,
      x: 150,
      y: 220,
      faceUp: false,
    });

    // 3. Move card (non-final drag should NOT hit Prisma; final drop SHOULD hit Prisma)
    jest.clearAllMocks();
    const dragPromise = waitForEvent(player, 'game_state_updated');
    player.emit('move_card', { roomCode, cardId: drawnCard.id, x: 300, y: 400, isFinal: false });
    const afterDrag = await dragPromise;

    expect(afterDrag.tableCards[0]).toMatchObject({ x: 300, y: 400 });
    expect(prisma.room.update).not.toHaveBeenCalled();

    const dropPromise = waitForEvent(player, 'game_state_updated');
    player.emit('move_card', { roomCode, cardId: drawnCard.id, x: 320, y: 410, isFinal: true });
    const afterDrop = await dropPromise;

    expect(afterDrop.tableCards[0]).toMatchObject({ x: 320, y: 410 });
    expect(prisma.room.update).toHaveBeenCalledTimes(1);

    // 4. Flip card face-up
    const flipPromise = waitForEvent(player, 'game_state_updated');
    player.emit('flip_card', { roomCode, cardId: drawnCard.id });
    const afterFlip = await flipPromise;

    expect(afterFlip.tableCards[0].faceUp).toBe(true);
    expect(afterFlip.actionLog.at(-1).message).toContain(`revealed ${drawnCard.id}`);

    // 5. Pick card back up into private hand
    const pickupPromise = waitForEvent(player, 'game_state_updated');
    player.emit('pickup_card', { roomCode, cardId: drawnCard.id });
    const afterPickup = await pickupPromise;

    expect(afterPickup.tableCards).toHaveLength(0);
    expect(afterPickup.hands[player.id]).toHaveLength(1);
    expect(afterPickup.hands[player.id][0].id).toBe(drawnCard.id);
  });

  test('dealer can shuffle deck and reset game back to 52 cards', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode } = createRes.body;

    const dealer = await connectClient();
    const joinPromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('join_room', { roomCode, username: 'DealerAlice' });
    await joinPromise;

    // Deal 5 cards so deck is 47
    const dealPromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('deal_cards', { roomCode, count: 5 });
    const afterDeal = await dealPromise;
    expect(afterDeal.deck).toHaveLength(47);

    // Shuffle remaining deck
    const shufflePromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('shuffle_deck', { roomCode });
    const afterShuffle = await shufflePromise;
    expect(afterShuffle.deck).toHaveLength(47);
    expect(afterShuffle.actionLog.at(-1).message).toContain('shuffled the deck');

    // Reset game back to 52 cards & empty hand
    const resetPromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('reset_game', { roomCode });
    const afterReset = await resetPromise;
    expect(afterReset.deck).toHaveLength(52);
    expect(afterReset.hands[dealer.id]).toEqual([]);
    expect(afterReset.scores[dealer.id]).toBe(0);
  });
});

describe('Socket.io Permissions, Host Controls, Save/Rejoin & Disconnects', () => {
  test('enforces Dealer permissions and allows Host to assign a new Dealer and update scores', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode, hostKey } = createRes.body;

    const host = await connectClient();
    const guest = await connectClient();

    const hostJoin = waitForEvent(host, 'room_updated');
    host.emit('join_room', { roomCode, username: 'Alice' });
    await hostJoin;

    const guestJoin = waitForEvent(guest, 'room_updated');
    guest.emit('join_room', { roomCode, username: 'Bob' });
    await guestJoin;

    // 1. Guest (not Dealer) cannot deal cards or update scores
    const dealErrPromise = waitForEvent(guest, 'error_message');
    guest.emit('deal_cards', { roomCode, count: 3 });
    expect(await dealErrPromise).toBe('Only the designated Dealer can deal cards.');

    const scoreErrPromise = waitForEvent(guest, 'error_message');
    guest.emit('update_score', { roomCode, targetPlayerId: guest.id, delta: 10 });
    expect(await scoreErrPromise).toBe('Only the designated Dealer can adjust scores.');

    // 2. Host assigns Bob as the new Dealer
    const assignPromise = waitForEvent(host, 'room_updated');
    host.emit('assign_dealer', { roomCode, hostKey, targetPlayerId: guest.id });
    const updatedRoom = await assignPromise;
    expect(updatedRoom.dealerId).toBe(guest.id);

    // 3. Now Bob (as Dealer) can update Alice's score
    const scoreUpdatedPromise = waitForEvent(host, 'game_state_updated');
    guest.emit('update_score', { roomCode, targetPlayerId: host.id, delta: 15 });
    const afterScore = await scoreUpdatedPromise;
    expect(afterScore.scores[host.id]).toBe(15);
  });

  test('validates hostKey on kick_player, prevents self-kick, and removes kicked player', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode, hostKey } = createRes.body;

    const host = await connectClient();
    const guest = await connectClient();

    const hostJoin = waitForEvent(host, 'room_updated');
    host.emit('join_room', { roomCode, username: 'Alice' });
    await hostJoin;

    const guestJoin = waitForEvent(guest, 'room_updated');
    guest.emit('join_room', { roomCode, username: 'Bob' });
    await guestJoin;

    // 1. Wrong hostKey is rejected
    const unauthPromise = waitForEvent(guest, 'error_message');
    guest.emit('kick_player', { roomCode, hostKey: 'wrong-key', targetPlayerId: host.id });
    expect(await unauthPromise).toBe('Unauthorized: Only the host can kick players.');

    // 2. Host cannot kick themselves
    const selfKickPromise = waitForEvent(host, 'error_message');
    host.emit('kick_player', { roomCode, hostKey, targetPlayerId: host.id });
    expect(await selfKickPromise).toBe('Host cannot kick themselves.');

    // 3. Host kicks Bob -> Bob receives 'kicked', Alice receives updated room with 1 player
    const kickedNoticePromise = waitForEvent(guest, 'kicked');
    const roomAfterKickPromise = waitForEvent(host, 'room_updated');
    host.emit('kick_player', { roomCode, hostKey, targetPlayerId: guest.id });

    const [kickedMsg, roomAfterKick] = await Promise.all([
      kickedNoticePromise,
      roomAfterKickPromise,
    ]);

    expect(kickedMsg).toBe('You have been removed from the room by the host.');
    expect(roomAfterKick.players).toHaveLength(1);
    expect(roomAfterKick.players[0].id).toBe(host.id);
  });

  test('persists session via save_session and restores hand & score when player leaves and rejoins', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode, hostKey } = createRes.body;

    const host = await connectClient();
    const hostJoin = waitForEvent(host, 'game_state_updated');
    host.emit('join_room', { roomCode, username: 'Alice' });
    await hostJoin;

    // Draw 2 cards and add +10 score
    const draw1 = waitForEvent(host, 'game_state_updated');
    host.emit('draw_card', { roomCode });
    await draw1;

    const draw2 = waitForEvent(host, 'game_state_updated');
    host.emit('draw_card', { roomCode });
    const stateWithCards = await draw2;
    const originalCardIds = stateWithCards.hands[host.id].map((c) => c.id);

    const scorePromise = waitForEvent(host, 'game_state_updated');
    host.emit('update_score', { roomCode, targetPlayerId: host.id, delta: 10 });
    await scorePromise;

    // Host saves session to DB
    const savedPromise = waitForEvent(host, 'session_saved');
    host.emit('save_session', { roomCode, hostKey });
    expect(await savedPromise).toEqual({ message: 'Session saved successfully!' });

    // Host leaves room
    host.emit('leave_room', { roomCode });
    await new Promise((r) => setTimeout(r, 30));
    expect(rooms.get(roomCode).players).toHaveLength(0);

    // New socket rejoins with same username 'Alice' -> restores hand and score
    const rejoinedHost = await connectClient();
    const rejoinStatePromise = waitForEvent(rejoinedHost, 'game_state_updated');
    rejoinedHost.emit('join_room', { roomCode, username: 'Alice' });
    const restoredState = await rejoinStatePromise;

    expect(restoredState.hands[rejoinedHost.id].map((c) => c.id)).toEqual(originalCardIds);
    expect(restoredState.scores[rejoinedHost.id]).toBe(10);
  });

  test('cleans up seat and preserves player state on abrupt socket disconnect', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode } = createRes.body;

    const host = await connectClient();
    const guest = await connectClient();

    const hostJoin = waitForEvent(host, 'room_updated');
    host.emit('join_room', { roomCode, username: 'Alice' });
    await hostJoin;

    const guestJoin = waitForEvent(guest, 'room_updated');
    guest.emit('join_room', { roomCode, username: 'Bob' });
    await guestJoin;

    // Guest disconnects abruptly
    const roomAfterDisconnectPromise = waitForEvent(host, 'room_updated');
    guest.disconnect();
    const roomAfterDisconnect = await roomAfterDisconnectPromise;

    expect(roomAfterDisconnect.players).toHaveLength(1);
    expect(roomAfterDisconnect.players[0].username).toBe('Alice');
    expect(rooms.get(roomCode).gameState.savedPlayers['guest:Bob']).toEqual({
      hand: [],
      score: 0,
      userId: null,
      username: 'Bob',
    });
  });
});

test('returns 500 when Prisma throws a database error during room creation or lookup', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    prisma.room.create.mockRejectedValueOnce(new Error('DB connection lost'));
    const createRes = await request(app).post('/api/rooms/create');
    expect(createRes.status).toBe(500);
    expect(createRes.body).toEqual({ success: false, message: 'Failed to create room' });

    prisma.room.findUnique.mockRejectedValueOnce(new Error('DB read timeout'));
    const fetchRes = await request(app).get('/api/rooms/ABC123');
    expect(fetchRes.status).toBe(500);
    expect(fetchRes.body).toEqual({ success: false, message: 'Failed to load room state.' });

    consoleSpy.mockRestore();
});

test('handles empty deck safely on deal_cards and draw_card without adding undefined cards', async () => {
    const createRes = await request(app).post('/api/rooms/create');
    const { roomCode } = createRes.body;

    const dealer = await connectClient();
    const joinPromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('join_room', { roomCode, username: 'DealerAlice' });
    await joinPromise;

    // Deal all 52 cards (requesting 60 only deals the 52 available)
    const dealAllPromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('deal_cards', { roomCode, count: 60 });
    const afterDealAll = await dealAllPromise;

    expect(afterDealAll.deck).toHaveLength(0);
    expect(afterDealAll.hands[dealer.id]).toHaveLength(52);
    expect(afterDealAll.hands[dealer.id].every(Boolean)).toBe(true);

    // Drawing when deck is empty leaves hand at 52 with no undefined entries
    const drawEmptyPromise = waitForEvent(dealer, 'game_state_updated');
    dealer.emit('draw_card', { roomCode });
    const afterEmptyDraw = await drawEmptyPromise;

    expect(afterEmptyDraw.deck).toHaveLength(0);
    expect(afterEmptyDraw.hands[dealer.id]).toHaveLength(52);
});