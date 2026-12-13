import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket, mockPeerInstance } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-default',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
  mockPeerInstance: {
    on: vi.fn(),
    call: vi.fn(),
    destroy: vi.fn(),
  },
}));

vi.mock('../../src/components/Lobby', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    socket: mockSocket,
  };
});

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => mockSocket),
}));

vi.mock('peerjs', () => ({
  default: vi.fn(function MockPeer() {
    return mockPeerInstance;
  }),
}));

vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }) => <>{children}</>,
  GoogleLogin: () => <button type="button">Sign in with Google</button>,
  googleLogout: vi.fn(),
}));

vi.mock('@letele/playing-cards', () => {
  const makeCard = (name) => {
    const Component = (props) => <svg data-testid={`deck-${name}`} {...props} />;
    Component.displayName = `Deck.${name}`;
    return Component;
  };
  return {
    Sa: makeCard('Sa'),
    Hk: makeCard('Hk'),
    D10: makeCard('D10'),
    C2: makeCard('C2'),
    B1: makeCard('B1'),
  };
});

vi.mock('../../src/components/Table', () => ({
  default: () => <div data-testid="mock-table" />,
}));

vi.mock('../../src/components/Scoreboard', () => ({
  default: ({ isOpen }) => (isOpen ? <div data-testid="mock-scoreboard" /> : null),
}));

vi.mock('../../src/components/ActionLog', () => ({
  default: () => <div data-testid="mock-action-log" />,
}));

import Room from '../../src/components/Room';

describe('Room', () => {
  const baseRoomData = {
    roomCode: 'RM1234',
    hostId: 'p1',
    dealerId: 'p1',
    players: [
      { id: 'p1', username: 'Alice', isMuted: true },
      { id: 'p2', username: 'Bob', isMuted: true },
    ],
    gameState: {
      deck: new Array(40).fill({ id: 'd' }),
      tableCards: [],
      hands: {
        p1: [{ id: 'c1', suit: 'spades', value: 'A', faceUp: true }],
        p2: [{ id: 'c2', suit: 'hearts', value: 'K', faceUp: true }],
      },
      handCounts: { p1: 1, p2: 1 },
      scores: { p1: 5, p2: 2 },
      actionLog: [],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders room code, players, and persists cardBack changes to localStorage', () => {
    const { getByText, getAllByText, getByRole, getByLabelText } = render(
      <Room roomData={baseRoomData} mySocketId="p1" onLeaveRoom={vi.fn()} />
    );

    expect(getByText(/Room Code: RM1234/i)).toBeInTheDocument();
    expect(getByText(/Players Connected \(2\):/i)).toBeInTheDocument();
    expect(getByText('Alice')).toBeInTheDocument();
    expect(getAllByText('Bob').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(getByRole('button', { name: 'Settings' }));
    const select = getByLabelText(/card back design/i);
    fireEvent.change(select, { target: { value: 'classic-blue' } });

    expect(select.value).toBe('classic-blue');
    expect(localStorage.getItem('sandcards_cardBack')).toBe('classic-blue');
  });

  it('emits dealer and host actions when hostKey is present and user is dealer', () => {
    localStorage.setItem('hostKey_RM1234', 'host-secret');

    const { getByText, getByRole, getByLabelText, getAllByText } = render(
      <Room roomData={baseRoomData} mySocketId="p1" onLeaveRoom={vi.fn()} />
    );

    fireEvent.click(getByText('Shuffle Deck'));
    expect(mockSocket.emit).toHaveBeenCalledWith('shuffle_deck', { roomCode: 'RM1234' });

    const dealInput = getByLabelText('Number of cards to deal');
    fireEvent.change(dealInput, { target: { value: '3' } });
    fireEvent.click(getByText('Deal'));
    expect(mockSocket.emit).toHaveBeenCalledWith('deal_cards', {
      roomCode: 'RM1234',
      count: 3,
    });

    fireEvent.click(getByRole('button', { name: 'Settings' }));
    fireEvent.click(getByText('Save Session'));
    expect(mockSocket.emit).toHaveBeenCalledWith('save_session', {
      roomCode: 'RM1234',
      hostKey: 'host-secret',
    });

    const plusOnes = getAllByText('+1');
    fireEvent.click(plusOnes[0]);
    expect(mockSocket.emit).toHaveBeenCalledWith('update_score', {
      roomCode: 'RM1234',
      targetPlayerId: 'p1',
      delta: 1,
    });
  });

  it('requires confirmation before emitting kick_player', () => {
    localStorage.setItem('hostKey_RM1234', 'host-secret');

    const { getByText } = render(
      <Room roomData={baseRoomData} mySocketId="p1" onLeaveRoom={vi.fn()} />
    );

    fireEvent.click(getByText('Kick'));
    expect(mockSocket.emit).not.toHaveBeenCalledWith(
      'kick_player',
      expect.anything()
    );

    fireEvent.click(getByText('Confirm Kick'));
    expect(mockSocket.emit).toHaveBeenCalledWith('kick_player', {
      roomCode: 'RM1234',
      hostKey: 'host-secret',
      targetPlayerId: 'p2',
    });
  });

  it('calls onLeaveRoom when kicked socket event fires', async () => {
    const onLeaveRoom = vi.fn();

    render(
      <Room roomData={baseRoomData} mySocketId="p2" onLeaveRoom={onLeaveRoom} />
    );

    const kickedHandler = mockSocket.on.mock.calls.find(
      ([eventName]) => eventName === 'kicked'
    )?.[1];
    expect(kickedHandler).toBeTypeOf('function');

    kickedHandler('Removed by host');

    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith('Removed by host');
      expect(onLeaveRoom).toHaveBeenCalledTimes(1);
    });
  });

  it('opens and closes the QR Code share modal with the room invite link', () => {
    const { getByRole, getByText, queryByText } = render(
      <Room roomData={baseRoomData} mySocketId="p1" onLeaveRoom={vi.fn()} />
    );

    expect(queryByText('Scan to Join')).not.toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'QR Code' }));
    expect(getByText('Scan to Join')).toBeInTheDocument();
    expect(getByText('Code: RM1234')).toBeInTheDocument();
    expect(
      getByText(`${window.location.origin}/room/RM1234`)
    ).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Close' }));
    expect(queryByText('Scan to Join')).not.toBeInTheDocument();
  });

  it('persists theme, opacity, shape, and multi-select settings and emits set_default_play_face', () => {
    const { getByRole, getByLabelText } = render(
      <Room roomData={baseRoomData} mySocketId="p1" onLeaveRoom={vi.fn()} />
    );

    fireEvent.click(getByRole('button', { name: 'Settings' }));

    fireEvent.change(getByLabelText(/^theme$/i), { target: { value: 'ocean' } });
    expect(localStorage.getItem('sandcards_tableTheme')).toBe('ocean');

    fireEvent.change(getByLabelText(/table opacity/i), { target: { value: '80' } });
    expect(localStorage.getItem('sandcards_tableOpacity')).toBe('80');

    fireEvent.click(getByRole('button', { name: 'Oval' }));
    expect(localStorage.getItem('sandcards_tableShape')).toBe('oval');

    fireEvent.click(getByRole('button', { name: 'Off' }));
    expect(localStorage.getItem('sandcards_multiSelectMode')).toBe('true');

    fireEvent.click(getByRole('button', { name: 'Face Down' }));
    expect(mockSocket.emit).toHaveBeenCalledWith('set_default_play_face', {
      roomCode: 'RM1234',
      faceUp: true,
    });
  });

  it('registers PeerJS ID with the room when peer opens', async () => {
    render(<Room roomData={baseRoomData} mySocketId="p1" onLeaveRoom={vi.fn()} />);

    const peerOpenHandler = mockPeerInstance.on.mock.calls.find(
      ([eventName]) => eventName === 'open'
    )?.[1];
    expect(peerOpenHandler).toBeTypeOf('function');

    peerOpenHandler('peer-abc-999');

    await waitFor(() => {
      expect(mockSocket.emit).toHaveBeenCalledWith('register_peer', {
        roomCode: 'RM1234',
        peerId: 'peer-abc-999',
      });
    });
  });
});