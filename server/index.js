import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import authRouter from './routes/auth.js';

import {
  createInitialGameState,
  shuffleDeck,
  dealCards,
  drawCardFromDeck,
  playCardToTable,
  moveTableCard,
  flipTableCard,
  pickupCardFromTable,
} from './gameLogic.js';

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 4000;

const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true;

  if (allowedOrigins.includes(origin)) return true;

  try {
    const { hostname, protocol } = new URL(origin);
    if (
      protocol === 'https:' &&
      hostname.endsWith('.vercel.app') &&
      hostname.startsWith('sandcards')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

// Create HTTP server wrapped around Express app
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Socket.IO CORS blocked for origin: ${origin}`));
    },
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

app.use(
  cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json());
app.use('/api/auth', authRouter);

// In-memory storage for active room sessions
const rooms = new Map();

function sanitizeRoomName(rawName) {
  if (typeof rawName !== 'string') return '';
  return rawName.trim().slice(0, 50);
}

function getPlayerSaveKey(player) {
  return player.userId ? `user:${player.userId}` : `guest:${player.username}`;
}

// Persist latest gameState snapshot to PostgreSQL via Prisma
async function saveRoomState(roomCode, gameState) {
  try {
    await prisma.room.update({
      where: { roomId: roomCode },
      data: { tableState: gameState },
    });
  } catch (error) {
    console.error(`Failed to persist state for room ${roomCode}:`, error);
  }
}

async function recordUserHome({ userId, roomId, role = 'PLAYER' }) {
  if (!userId || !roomId) return;

  try {
    const existing = await prisma.userHome.findUnique({
      where: {
        userId_roomId: {
          userId,
          roomId,
        },
      },
    });

    const effectiveRole = existing?.role === 'HOST' || role === 'HOST' ? 'HOST' : 'PLAYER';

    await prisma.userHome.upsert({
      where: {
        userId_roomId: {
          userId,
          roomId,
        },
      },
      update: {
        role: effectiveRole,
        lastPlayedAt: new Date(),
      },
      create: {
        userId,
        roomId,
        role: effectiveRole,
        lastPlayedAt: new Date(),
      },
    });
  } catch (error) {
    console.error(`Failed to record UserHome for user ${userId} in room ${roomId}:`, error);
  }
}

// GET /api/users/:userId/home — List rooms hosted or played by a signed-in user
app.get('/api/users/:userId/home', async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'User ID is required.' });
    }

    const memberships = await prisma.userHome.findMany({
      where: { userId },
      orderBy: { lastPlayedAt: 'desc' },
      include: {
        room: true,
      },
    });

    const userHomes = memberships.map((m) => ({
      roomId: m.roomId,
      roomName: sanitizeRoomName(m.room?.tableState?.roomName) || '',
      role: m.role,
      lastPlayedAt: m.lastPlayedAt,
      deckCount: Array.isArray(m.room?.tableState?.deck) ? m.room.tableState.deck.length : 0,
      tableCardCount: Array.isArray(m.room?.tableState?.tableCards)
        ? m.room.tableState.tableCards.length
        : 0,
    }));

    return res.json({
      success: true,
      rooms: userHomes,
    });
  } catch (error) {
    console.error('Error fetching user home:', error);
    return res.status(500).json({ success: false, message: 'Failed to load user home.' });
  }
});

// Broadcast gameState to each player in the room while keeping other players' hands private
function broadcastGameState(roomCode, room) {
  const handCounts = {};
  for (const [playerId, cards] of Object.entries(room.gameState.hands)) {
    handCounts[playerId] = cards.length;
  }

  room.players.forEach((player) => {
    const sanitizedState = {
      ...room.gameState,
      roomName: room.name || room.gameState.roomName || '',
      hands: {
        [player.id]: room.gameState.hands[player.id] || [],
      },
      handCounts,
    };
    io.to(player.id).emit('game_state_updated', sanitizedState);
  });
}

// Append a timestamped entry to the room's action feed (capped at 50 entries)
function logAction(room, message) {
  if (!room.gameState.actionLog) {
    room.gameState.actionLog = [];
  }
  room.gameState.actionLog.push({
    id: crypto.randomUUID(),
    message,
    timestamp: new Date().toISOString(),
  });
  if (room.gameState.actionLog.length > 50) {
    room.gameState.actionLog.shift();
  }
}

// Helper function to generate a 6-character room code
function generateRoomCode() {
  return crypto.randomBytes(3).toString('hex').toUpperCase(); // e.g., "A3F8B1"
}

// POST /api/rooms/create endpoint
app.post('/api/rooms/create', async (req, res) => {
  try {
    let roomCode = generateRoomCode();
    while (rooms.has(roomCode)) {
      roomCode = generateRoomCode();
    }

    const hostKey = crypto.randomBytes(32).toString('hex');
    const requestedRoomName = sanitizeRoomName(req.body?.roomName);
    const creatorUserId = req.body?.userId || null;

    const initialState = {
      ...createInitialGameState(),
      roomName: requestedRoomName,
    };

    // 1. Save room session record in PostgreSQL via Prisma
    await prisma.room.create({
      data: {
        roomId: roomCode,
        hostKey: hostKey,
        tableState: initialState,
      },
    });

    // 2. Save in-memory active session for real-time socket tracking
    const newRoom = {
      code: roomCode,
      name: requestedRoomName,
      hostKey: hostKey,
      hostId: null,
      dealerId: null,
      createdAt: new Date(),
      players: [],
      gameState: initialState,
    };

    rooms.set(roomCode, newRoom);

    await recordUserHome({
      userId: creatorUserId,
      roomId: newRoom.code,
      role: 'HOST',
    });

    return res.status(201).json({
      success: true,
      roomCode: newRoom.code,
      roomName: newRoom.name,
      hostKey: newRoom.hostKey,
    });
  } catch (error) {
    console.error('Error creating room:', error);
    return res.status(500).json({ success: false, message: 'Failed to create room' });
  }
});

// Basic health check route
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// GET /api/rooms/:roomId — Fetch or restore a saved room session from PostgreSQL
app.get('/api/rooms/:roomId', async (req, res) => {
  try {
    const roomCode = req.params.roomId.toUpperCase();

    // 1. Check active in-memory rooms first
    if (rooms.has(roomCode)) {
      const activeRoom = rooms.get(roomCode);
      const roomName = activeRoom.name || activeRoom.gameState?.roomName || '';
      return res.json({
        success: true,
        roomCode: activeRoom.code,
        roomName,
        players: activeRoom.players,
        hostId: activeRoom.hostId,
        dealerId: activeRoom.dealerId,
        gameState: {
          ...activeRoom.gameState,
          roomName,
        },
      });
    }

    // 2. Otherwise query PostgreSQL via Prisma to reconstruct the paused room
    const savedRoom = await prisma.room.findUnique({
      where: { roomId: roomCode },
    });

    if (!savedRoom) {
      return res.status(404).json({ success: false, message: 'Room not found.' });
    }

    const restoredRoomName = sanitizeRoomName(savedRoom.tableState?.roomName);
    const restoredState = {
      ...createInitialGameState(),
      ...(savedRoom.tableState || {}),
      roomName: restoredRoomName,
      hands: {},
      scores: {},
    };

    const restoredRoom = {
      code: savedRoom.roomId,
      name: restoredRoomName,
      hostKey: savedRoom.hostKey,
      hostId: null,
      dealerId: null,
      createdAt: savedRoom.createdAt,
      players: [],
      gameState: restoredState,
    };

    rooms.set(roomCode, restoredRoom);

    return res.json({
      success: true,
      roomCode: restoredRoom.code,
      roomName: restoredRoom.name,
      players: restoredRoom.players,
      hostId: restoredRoom.hostId,
      dealerId: restoredRoom.dealerId,
      gameState: restoredRoom.gameState,
    });
  } catch (error) {
    console.error('Error fetching/restoring room:', error);
    return res.status(500).json({ success: false, message: 'Failed to load room state.' });
  }
});

// Real-time Socket.io Event Handling
io.on('connection', (socket) => {
  console.log(`Client connected: ${socket.id}`);

  // Event: Player joins a room
  socket.on('join_room', async ({ roomCode, username, roomName, userId, hostKey }) => {
    const normalizedCode = roomCode?.trim().toUpperCase();
    let room = rooms.get(normalizedCode);

    // If not in RAM (e.g., server restarted or room paused), try restoring from PostgreSQL
    if (!room && normalizedCode) {
      try {
        const savedRoom = await prisma.room.findUnique({
          where: { roomId: normalizedCode },
        });
        if (savedRoom) {
          const restoredRoomName = sanitizeRoomName(savedRoom.tableState?.roomName);
          room = {
            code: savedRoom.roomId,
            name: restoredRoomName,
            hostKey: savedRoom.hostKey,
            hostId: null,
            dealerId: null,
            createdAt: savedRoom.createdAt,
            players: [],
            gameState: {
              ...createInitialGameState(),
              ...(savedRoom.tableState || {}),
              roomName: restoredRoomName,
              hands: {},
              scores: {},
            },
          };
          rooms.set(normalizedCode, room);
        }
      } catch (error) {
        console.error(`Error restoring room ${normalizedCode} on join:`, error);
      }
    }

    if (!room) {
      socket.emit('error_message', 'Room not found.');
      return;
    }

    const cleanedRoomName = sanitizeRoomName(roomName);
    if (cleanedRoomName && !room.name) {
      room.name = cleanedRoomName;
      room.gameState.roomName = cleanedRoomName;
    }

    await recordUserHome({
      userId,
      roomId: normalizedCode,
      role: 'PLAYER',
    });

    // Join the Socket.io room channel
    socket.join(normalizedCode);

    // Track player in the room memory
    const newPlayer = {
      id: socket.id,
      userId: userId || null,
      username: username || 'Anonymous',
      peerId: null,
      isMuted: true,
    };

    const existingPlayer = room.players.find((p) => p.id === socket.id);

    if (!existingPlayer) {
      room.players.push(newPlayer);
      const saveKey = getPlayerSaveKey(newPlayer);
      const legacyKey = newPlayer.username;
      const savedData =
        room.gameState.savedPlayers?.[saveKey] ||
        room.gameState.savedPlayers?.[legacyKey];
      room.gameState.hands[socket.id] = savedData ? savedData.hand : [];
      room.gameState.scores[socket.id] = savedData ? savedData.score : 0;
      if (savedData && room.gameState.savedPlayers) {
        delete room.gameState.savedPlayers[saveKey];
        delete room.gameState.savedPlayers[legacyKey];
      }
      const hasValidHostKey = Boolean(hostKey && hostKey === room.hostKey);
      if (hasValidHostKey || (!room.hostId && hostKey === undefined)) {
        room.hostId = socket.id;
      }
      if (!room.dealerId) {
        room.dealerId = socket.id;
      }
    }

    console.log(`${newPlayer.username} (${socket.id}) joined room ${normalizedCode}`);

    // Broadcast updated player list and game state to all clients in this room
    io.to(normalizedCode).emit('room_updated', {
      roomCode: room.code,
      roomName: room.name || room.gameState.roomName || '',
      players: room.players,
      hostId: room.hostId,
      dealerId: room.dealerId,
    });

    logAction(room, `${newPlayer.username} joined the room.`);

    broadcastGameState(normalizedCode, room);
  });

  // Event: Associate current room with a user who signed in mid-session
  socket.on('link_user_home', async ({ roomCode, userId }) => {
    const normalizedCode = roomCode?.trim().toUpperCase();
    if (!normalizedCode || !userId) return;

    const room = rooms.get(normalizedCode);
    if (room) {
      const player = room.players.find((p) => p.id === socket.id);
      if (player) {
        player.userId = userId;
      }
    }

    await recordUserHome({
      userId,
      roomId: normalizedCode,
      role: 'PLAYER',
    });
  });

  // Event: Register a player's PeerJS ID for WebRTC voice chat
  socket.on('register_peer', ({ roomCode, peerId }) => {
    const normalizedCode = roomCode?.trim().toUpperCase();
    const room = rooms.get(normalizedCode);
    if (!room) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    player.peerId = peerId;
    io.to(normalizedCode).emit('room_updated', {
      roomCode: room.code,
      roomName: room.name || room.gameState.roomName || '',
      players: room.players,
      hostId: room.hostId,
      dealerId: room.dealerId,
    });
  });

  // Event: Broadcast microphone mute/unmute status to room seats
  socket.on('toggle_mic', ({ roomCode, isMuted }) => {
    const normalizedCode = roomCode?.trim().toUpperCase();
    const room = rooms.get(normalizedCode);
    if (!room) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    player.isMuted = Boolean(isMuted);
    io.to(normalizedCode).emit('room_updated', {
      roomCode: room.code,
      roomName: room.name || room.gameState.roomName || '',
      players: room.players,
      hostId: room.hostId,
      dealerId: room.dealerId,
    });
  });

  // Event: Shuffle remaining deck (Dealer only)
  socket.on('shuffle_deck', ({ roomCode }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    if (room.dealerId !== socket.id) {
      socket.emit('error_message', 'Only the designated Dealer can shuffle the deck.');
      return;
    }

    shuffleDeck(room.gameState.deck);
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(room, `${actor} shuffled the deck.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Deal cards to all connected players (Dealer only)
  socket.on('deal_cards', ({ roomCode, count }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    if (room.dealerId !== socket.id) {
      socket.emit('error_message', 'Only the designated Dealer can deal cards.');
      return;
    }

    const playerIds = room.players.map((p) => p.id);
    dealCards(room.gameState, playerIds, count || 5);
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Dealer';
    logAction(room, `${actor} dealt ${count || 5} cards to all players.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Draw 1 card from the center deck into the player's hand
  socket.on('draw_card', ({ roomCode }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    drawCardFromDeck(room.gameState, socket.id);
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(room, `${actor} drew a card.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Player plays a card from their hand onto the table
  socket.on('play_card', ({ roomCode, cardId, x, y }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    const playFaceUp = Boolean(room.gameState.defaultPlayFaceUp);
    playCardToTable(room.gameState, socket.id, cardId, x, y);
    const playedCard = room.gameState.tableCards.find((c) => c.id === cardId);
    if (playedCard) {
      playedCard.faceUp = playFaceUp;
    }

    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(
      room,
      `${actor} played a card ${playFaceUp ? 'face-up' : 'face-down'} to the table.`
    );
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Drag/move an existing card on the table
  socket.on('move_card', ({ roomCode, cardId, x, y, isFinal = false }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    moveTableCard(room.gameState, cardId, x, y);
    broadcastGameState(roomCode, room);
    if (isFinal) {
      saveRoomState(roomCode, room.gameState);
    }
  });

  // Event: Flip a table card face-up / face-down
  socket.on('flip_card', ({ roomCode, cardId }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    flipTableCard(room.gameState, cardId);
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    const flippedCard = room.gameState.tableCards.find((c) => c.id === cardId);
    const stateText = flippedCard?.faceUp ? `revealed ${flippedCard.id}` : 'flipped a card face-down';
    logAction(room, `${actor} ${stateText}.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Explicitly set a table card face-up or face-down
  socket.on('set_card_face', ({ roomCode, cardId, faceUp }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    const targetCard = room.gameState.tableCards?.find((c) => c.id === cardId);
    if (!targetCard) return;

    const nextFaceUp = Boolean(faceUp);
    if (targetCard.faceUp === nextFaceUp) return;

    targetCard.faceUp = nextFaceUp;
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    const stateText = nextFaceUp ? `revealed ${targetCard.id}` : 'turned a card face-down';
    logAction(room, `${actor} ${stateText}.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Toggle room-wide default face orientation when cards are played to the table
  socket.on('set_default_play_face', ({ roomCode, faceUp }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    const nextFaceUp = Boolean(faceUp);
    room.gameState.defaultPlayFaceUp = nextFaceUp;
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(
      room,
      `${actor} set new table cards to appear ${nextFaceUp ? 'face-up' : 'face-down'}.`
    );
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Move multiple table cards together (group drag)
  socket.on('move_card_group', ({ roomCode, moves, isFinal = false }) => {
    const room = rooms.get(roomCode);
    if (!room || !Array.isArray(moves) || moves.length === 0) return;

    const moveMap = new Map(moves.map((m) => [m.cardId, m]));
    let maxZ = (room.gameState.tableCards || []).reduce(
      (max, c) => Math.max(max, c.zIndex || 1),
      1
    );

    // Preserve relative z-order among moved cards while bringing the group to the top
    const movedCards = (room.gameState.tableCards || [])
      .filter((c) => moveMap.has(c.id))
      .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

    movedCards.forEach((card) => {
      const target = moveMap.get(card.id);
      if (typeof target.x === 'number') card.x = target.x;
      if (typeof target.y === 'number') card.y = target.y;
      if (isFinal) {
        maxZ += 1;
        card.zIndex = maxZ;
      }
    });

    broadcastGameState(roomCode, room);
    if (isFinal) {
      saveRoomState(roomCode, room.gameState);
    }
  });

  // Event: Align selected table cards into a neat stack or a spread fan
  socket.on('align_cards', ({ roomCode, cardIds, mode = 'stack' }) => {
    const room = rooms.get(roomCode);
    if (!room || !Array.isArray(cardIds) || cardIds.length < 2) return;

    const idSet = new Set(cardIds);
    const targets = (room.gameState.tableCards || [])
      .filter((c) => idSet.has(c.id))
      .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

    if (targets.length < 2) return;

    const anchor = targets[0];
    const baseX = anchor.x || 0;
    const baseY = anchor.y || 0;
    let maxZ = (room.gameState.tableCards || []).reduce(
      (max, c) => Math.max(max, c.zIndex || 1),
      1
    );

    if (mode === 'fan') {
      const stepX = 28;
      const startX = baseX - Math.floor(((targets.length - 1) * stepX) / 2);
      targets.forEach((card, idx) => {
        card.x = startX + idx * stepX;
        card.y = baseY;
        maxZ += 1;
        card.zIndex = maxZ;
      });
    } else {
      // Neat stack with subtle 2px offset so individual cards remain slightly visible
      targets.forEach((card, idx) => {
        card.x = baseX + idx * 2;
        card.y = baseY - idx * 2;
        maxZ += 1;
        card.zIndex = maxZ;
      });
    }

    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(
      room,
      `${actor} ${mode === 'fan' ? 'fanned out' : 'neatly stacked'} ${targets.length} cards.`
    );
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Flip multiple selected table cards at once
  socket.on('flip_cards', ({ roomCode, cardIds }) => {
    const room = rooms.get(roomCode);
    if (!room || !Array.isArray(cardIds) || cardIds.length === 0) return;

    const idSet = new Set(cardIds);
    (room.gameState.tableCards || []).forEach((card) => {
      if (idSet.has(card.id)) {
        card.faceUp = !card.faceUp;
      }
    });

    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(room, `${actor} flipped ${idSet.size} table cards.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Pick up multiple selected table cards into the player's hand
  socket.on('pickup_cards', ({ roomCode, cardIds }) => {
    const room = rooms.get(roomCode);
    if (!room || !Array.isArray(cardIds) || cardIds.length === 0) return;

    const idSet = new Set(cardIds);
    const remaining = [];
    const picked = [];

    (room.gameState.tableCards || []).forEach((card) => {
      if (idSet.has(card.id)) {
        picked.push({ ...card, faceUp: false });
      } else {
        remaining.push(card);
      }
    });

    if (picked.length === 0) return;

    room.gameState.tableCards = remaining;
    if (!room.gameState.hands[socket.id]) {
      room.gameState.hands[socket.id] = [];
    }
    room.gameState.hands[socket.id].push(...picked);

    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(room, `${actor} picked up ${picked.length} cards from the table.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Reset entire table back to a fresh 52-card shuffled deck (Dealer only)
  socket.on('reset_game', ({ roomCode }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    if (room.dealerId !== socket.id) {
      socket.emit('error_message', 'Only the designated Dealer can reset the table.');
      return;
    }

    const freshState = {
      ...createInitialGameState(),
      roomName: room.name || room.gameState.roomName || '',
    };
    room.players.forEach((p) => {
      freshState.hands[p.id] = [];
      freshState.scores[p.id] = 0;
    });

    room.gameState = freshState;
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(room, `${actor} reset the table.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Adjust a player's score in Custom Score Tracking (Dealer only)
  socket.on('update_score', ({ roomCode, targetPlayerId, delta }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    if (room.dealerId !== socket.id) {
      socket.emit('error_message', 'Only the designated Dealer can adjust scores.');
      return;
    }

    const currentScore = room.gameState.scores[targetPlayerId] ?? 0;
    room.gameState.scores[targetPlayerId] = currentScore + delta;

    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    const target = room.players.find((p) => p.id === targetPlayerId)?.username || 'a player';
    const sign = delta > 0 ? `+${delta}` : `${delta}`;
    logAction(room, `${actor} updated ${target}'s score (${sign}).`);

    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Player picks up a card from the table back into their private hand
  socket.on('pickup_card', ({ roomCode, cardId }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    pickupCardFromTable(room.gameState, socket.id, cardId);
    const actor = room.players.find((p) => p.id === socket.id)?.username || 'Someone';
    logAction(room, `${actor} picked up a card from the table.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Host designates a seated player as the Dealer
  socket.on('assign_dealer', ({ roomCode, hostKey, targetPlayerId }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    // Verify host authentication key
    if (!hostKey || hostKey !== room.hostKey) {
      socket.emit('error_message', 'Unauthorized: Only the host can assign a dealer.');
      return;
    }

    const targetPlayer = room.players.find((p) => p.id === targetPlayerId);
    if (!targetPlayer) {
      socket.emit('error_message', 'Target player not found in room.');
      return;
    }

    room.dealerId = targetPlayerId;
    io.to(roomCode).emit('room_updated', {
      roomCode: room.code,
      roomName: room.name || room.gameState.roomName || '',
      players: room.players,
      hostId: room.hostId,
      dealerId: room.dealerId,
    });

    logAction(room, `${targetPlayer.username} was assigned as Dealer.`);
    broadcastGameState(roomCode, room);
  });

  // Event: Host kicks a seated player from the room
  socket.on('kick_player', ({ roomCode, hostKey, targetPlayerId }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    // 1. Verify host authentication key
    if (!hostKey || hostKey !== room.hostKey) {
      socket.emit('error_message', 'Unauthorized: Only the host can kick players.');
      return;
    }

    // 2. Prevent host from kicking themselves
    if (targetPlayerId === socket.id) {
      socket.emit('error_message', 'Host cannot kick themselves.');
      return;
    }

    const index = room.players.findIndex((p) => p.id === targetPlayerId);
    if (index === -1) {
      socket.emit('error_message', 'Target player not found in room.');
      return;
    }

    const kickedName = room.players[index].username;

    // 3. Remove player from room state
    room.players.splice(index, 1);
    delete room.gameState.hands[targetPlayerId];
    delete room.gameState.scores[targetPlayerId];
    if (room.dealerId === targetPlayerId) {
      room.dealerId = null;
    }

    // 4. Notify kicked client and remove their socket from the room channel
    io.to(targetPlayerId).emit('kicked', 'You have been removed from the room by the host.');
    const targetSocket = io.sockets.sockets.get(targetPlayerId);
    if (targetSocket) {
      targetSocket.leave(roomCode);
    }

    // 5. Broadcast updated seats and game state to remaining players
    io.to(roomCode).emit('room_updated', {
      roomCode: room.code,
      roomName: room.name || room.gameState.roomName || '',
      players: room.players,
      hostId: room.hostId,
      dealerId: room.dealerId,
    });

    logAction(room, `${kickedName} was kicked by the host.`);
    broadcastGameState(roomCode, room);
    saveRoomState(roomCode, room.gameState);
  });

  // Event: Host explicitly saves & pauses/persists the current session snapshot
  socket.on('save_session', async ({ roomCode, hostKey }) => {
    const room = rooms.get(roomCode);
    if (!room) return;

    if (!hostKey || hostKey !== room.hostKey) {
      socket.emit('error_message', 'Unauthorized: Only the host can save the session.');
      return;
    }

    // Snapshot each connected player's hand and score by account ID (or guest name) so they restore on rejoin
    const savedPlayers = {};
    room.players.forEach((p) => {
      savedPlayers[getPlayerSaveKey(p)] = {
        username: p.username,
        userId: p.userId || null,
        hand: room.gameState.hands[p.id] || [],
        score: room.gameState.scores[p.id] ?? 0,
      };
    });
    room.gameState.savedPlayers = savedPlayers;

    await saveRoomState(roomCode, room.gameState);
    logAction(room, 'Host saved the session state to database.');
    broadcastGameState(roomCode, room);
    socket.emit('session_saved', { message: 'Session saved successfully!' });
  });

  // Event: Player explicitly clicks "Leave Room"
  socket.on('leave_room', ({ roomCode }) => {
    const normalizedCode = roomCode?.trim().toUpperCase();
    const room = rooms.get(normalizedCode);
    if (!room) return;

    const index = room.players.findIndex((p) => p.id === socket.id);
    if (index !== -1) {
      const departingPlayer = room.players[index];

      if (!room.gameState.savedPlayers) {
        room.gameState.savedPlayers = {};
      }
      room.gameState.savedPlayers[getPlayerSaveKey(departingPlayer)] = {
        username: departingPlayer.username,
        userId: departingPlayer.userId || null,
        hand: room.gameState.hands[socket.id] || [],
        score: room.gameState.scores[socket.id] ?? 0,
      };

      room.players.splice(index, 1);
      delete room.gameState.hands[socket.id];
      delete room.gameState.scores[socket.id];

      if (room.hostId === socket.id) {
        room.hostId = null;
      }
      if (room.dealerId === socket.id) {
        room.dealerId = null;
      }

      socket.leave(normalizedCode);

      io.to(normalizedCode).emit('room_updated', {
        roomCode: room.code,
        roomName: room.name || room.gameState.roomName || '',
        players: room.players,
        hostId: room.hostId,
        dealerId: room.dealerId,
      });

      logAction(room, `${departingPlayer.username} left the room.`);
      broadcastGameState(normalizedCode, room);
      saveRoomState(normalizedCode, room.gameState);
    }
  });

  // Event: Handle socket disconnection
  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);

    // Remove player from active rooms
    rooms.forEach((room, roomCode) => {
      const index = room.players.findIndex((p) => p.id === socket.id);
      if (index !== -1) {
        const departingPlayer = room.players[index];

        if (!room.gameState.savedPlayers) {
          room.gameState.savedPlayers = {};
        }

        room.gameState.savedPlayers[getPlayerSaveKey(departingPlayer)] = {
          username: departingPlayer.username,
          userId: departingPlayer.userId || null,
          hand: room.gameState.hands[socket.id] || [],
          score: room.gameState.scores[socket.id] ?? 0,
        };

        room.players.splice(index, 1);
        delete room.gameState.hands[socket.id];
        delete room.gameState.scores[socket.id];

        if (room.hostId === socket.id) {
          room.hostId = null;
        }
        if (room.dealerId === socket.id) {
          room.dealerId = null;
        }

        io.to(roomCode).emit('room_updated', {
          roomCode: room.code,
          roomName: room.name || room.gameState.roomName || '',
          players: room.players,
          hostId: room.hostId,
          dealerId: room.dealerId,
        });

        broadcastGameState(roomCode, room);
        saveRoomState(roomCode, room.gameState);
      }
    });
  });
});

// Start the server only when not running inside Jest tests
if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

export { app, server, io, prisma, rooms };