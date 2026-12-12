import { render, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket, mockPeerInstance } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-1',
    connected: true,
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

function getSocketHandler(eventName) {
  const match = mockSocket.on.mock.calls.filter(([ev]) => ev === eventName).at(-1);
  return match?.[1];
}

import App from '../../src/App';

describe('Integration: Lobby <-> Room lifecycle', () => {
  let replaceStateSpy;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSocket.connected = true;
    localStorage.clear();
    window.history.pushState({}, '', '/');
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    replaceStateSpy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => ({
          roomCode: 'AB12CD',
          hostKey: 'host-secret-ab12cd',
        }),
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates a room from Lobby, transitions into Room on room_updated, updates URL, and leaves back to Lobby', async () => {
    const { getByPlaceholderText, getByText, getByRole, queryByText } = render(<App />);

    await waitFor(() => {
      expect(getSocketHandler('connect')).toBeTypeOf('function');
    });

    act(() => {
      getSocketHandler('connect')();
    });

    expect(getByText(/SandCards/i)).toBeInTheDocument();

    const nameInput = getByPlaceholderText(/Enter your name/i);
    fireEvent.change(nameInput, { target: { value: 'Alice' } });

    const createBtn = getByRole('button', { name: /create new table/i });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalled();
      expect(mockSocket.emit).toHaveBeenCalledWith(
        expect.stringMatching(/create_room|join_room/),
        expect.objectContaining({ username: 'Alice' })
      );
    });

    const roomUpdatedHandler = getSocketHandler('room_updated');
    expect(roomUpdatedHandler).toBeTypeOf('function');

    act(() => {
      roomUpdatedHandler({
        roomCode: 'AB12CD',
        hostId: 'sock-1',
        dealerId: 'sock-1',
        players: [{ id: 'sock-1', username: 'Alice', isMuted: true }],
        gameState: {
          deck: new Array(52).fill({ id: 'd' }),
          tableCards: [],
          hands: { 'sock-1': [] },
          handCounts: { 'sock-1': 0 },
          scores: { 'sock-1': 0 },
          actionLog: [],
        },
      });
    });

    await waitFor(() => {
      expect(getByText(/Room Code: AB12CD/i)).toBeInTheDocument();
    });

    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/room/AB12CD');
    expect(queryByText(/Enter your name/i)).not.toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Settings' }));
    fireEvent.click(getByText(/Leave Room/i));
    expect(mockSocket.emit).toHaveBeenCalledWith('leave_room', { roomCode: 'AB12CD' });
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/');

    await waitFor(() => {
      expect(getByPlaceholderText(/Enter your name/i)).toBeInTheDocument();
    });
  });

  it('copies invite link, saves session as host, and kicks a player cleanly', async () => {
    localStorage.setItem('hostKey_SAVE01', 'host-secret-123');
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextSpy },
      configurable: true,
    });

    const { getByText, getByRole, queryByText } = render(<App />);
    await waitFor(() => {
      expect(getSocketHandler('room_updated')).toBeTypeOf('function');
    });

    act(() => {
      getSocketHandler('connect')?.();
      getSocketHandler('room_updated')({
        roomCode: 'SAVE01',
        hostId: 'sock-1',
        dealerId: 'sock-1',
        players: [
          { id: 'sock-1', username: 'Alice', isMuted: true },
          { id: 'sock-2', username: 'Bob', isMuted: true },
        ],
        gameState: {
          deck: [],
          tableCards: [],
          hands: { 'sock-1': [], 'sock-2': [] },
          handCounts: { 'sock-1': 0, 'sock-2': 0 },
          scores: { 'sock-1': 0, 'sock-2': 0 },
          actionLog: [],
        },
      });
    });

    await waitFor(() => {
      expect(getByText(/Room Code: SAVE01/i)).toBeInTheDocument();
    });

    fireEvent.click(getByText('Copy Link'));
    expect(writeTextSpy).toHaveBeenCalledWith(
      expect.stringContaining('/room/SAVE01')
    );

    fireEvent.click(getByRole('button', { name: 'Settings' }));
    fireEvent.click(getByText('Save Session'));
    expect(mockSocket.emit).toHaveBeenCalledWith('save_session', {
      roomCode: 'SAVE01',
      hostKey: 'host-secret-123',
    });

    fireEvent.click(getByText('Kick'));
    expect(getByText(/Confirm Kick/i)).toBeInTheDocument();
    fireEvent.click(getByText(/Confirm Kick/i));

    expect(mockSocket.emit).toHaveBeenCalledWith('kick_player', {
      roomCode: 'SAVE01',
      hostKey: 'host-secret-123',
      targetPlayerId: 'sock-2',
    });

    act(() => {
      getSocketHandler('room_updated')({
        roomCode: 'SAVE01',
        hostId: 'sock-1',
        dealerId: 'sock-1',
        players: [{ id: 'sock-1', username: 'Alice', isMuted: true }],
        gameState: {
          deck: [],
          tableCards: [],
          hands: { 'sock-1': [] },
          handCounts: { 'sock-1': 0 },
          scores: { 'sock-1': 0 },
          actionLog: [],
        },
      });
    });

    await waitFor(() => {
      expect(queryByText('Kick')).not.toBeInTheDocument();
    });
  });
});