import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket, mockPeerInstance } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-host',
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

describe('Integration: Host, Dealer, Scoreboard, and Voice controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.history.pushState({}, '', '/');
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('assigns a new dealer, updates dealer-only controls in Room, and syncs Scoreboard + PlayerSeats scores', async () => {
    localStorage.setItem('hostKey_CTRL01', 'secret-host-key');

    const { getByText, getAllByRole, queryByText } = render(<App />);

    const roomUpdatedHandler = getSocketHandler('room_updated');
    expect(roomUpdatedHandler).toBeTypeOf('function');

    roomUpdatedHandler({
      roomCode: 'CTRL01',
      hostId: 'sock-host',
      dealerId: 'sock-host',
      players: [
        { id: 'sock-host', username: 'Alice', isMuted: true },
        { id: 'sock-bob', username: 'Bob', isMuted: true },
      ],
      gameState: {
        deck: new Array(52).fill({ id: 'd' }),
        tableCards: [],
        hands: { 'sock-host': [], 'sock-bob': [] },
        handCounts: { 'sock-host': 0, 'sock-bob': 0 },
        scores: { 'sock-host': 5, 'sock-bob': 10 },
        actionLog: [],
      },
    });

    await waitFor(() => {
      expect(getByText(/Room Code: CTRL01/i)).toBeInTheDocument();
    });

    fireEvent.click(getByText('Scoreboard'));
    expect(getByText('Scoreboard')).toBeInTheDocument();
    expect(getByText('10 pts')).toBeInTheDocument();
    expect(getByText('5 pts')).toBeInTheDocument();

    fireEvent.click(getAllByRole('button', { name: '+5' })[0]);
    expect(mockSocket.emit).toHaveBeenCalledWith('update_score', {
      roomCode: 'CTRL01',
      targetPlayerId: 'sock-bob',
      delta: 5,
    });

    roomUpdatedHandler({
      roomCode: 'CTRL01',
      hostId: 'sock-host',
      dealerId: 'sock-host',
      players: [
        { id: 'sock-host', username: 'Alice', isMuted: true },
        { id: 'sock-bob', username: 'Bob', isMuted: true },
      ],
      gameState: {
        deck: new Array(52).fill({ id: 'd' }),
        tableCards: [],
        hands: { 'sock-host': [], 'sock-bob': [] },
        handCounts: { 'sock-host': 0, 'sock-bob': 0 },
        scores: { 'sock-host': 5, 'sock-bob': 15 },
        actionLog: [],
      },
    });

    await waitFor(() => {
      expect(getByText('15 pts')).toBeInTheDocument();
    });

    fireEvent.click(getByText('Reset All Scores to 0'));
    expect(mockSocket.emit).toHaveBeenCalledWith('update_score', {
      roomCode: 'CTRL01',
      targetPlayerId: 'sock-host',
      delta: -5,
    });
    expect(mockSocket.emit).toHaveBeenCalledWith('update_score', {
      roomCode: 'CTRL01',
      targetPlayerId: 'sock-bob',
      delta: -15,
    });

    fireEvent.click(getByText('Close'));

    fireEvent.click(getByText('Make Dealer'));
    expect(mockSocket.emit).toHaveBeenCalledWith('assign_dealer', {
      roomCode: 'CTRL01',
      hostKey: 'secret-host-key',
      targetPlayerId: 'sock-bob',
    });

    roomUpdatedHandler({
      roomCode: 'CTRL01',
      hostId: 'sock-host',
      dealerId: 'sock-bob',
      players: [
        { id: 'sock-host', username: 'Alice', isMuted: true },
        { id: 'sock-bob', username: 'Bob', isMuted: true },
      ],
      gameState: {
        deck: new Array(52).fill({ id: 'd' }),
        tableCards: [],
        hands: { 'sock-host': [], 'sock-bob': [] },
        handCounts: { 'sock-host': 0, 'sock-bob': 0 },
        scores: { 'sock-host': 5, 'sock-bob': 15 },
        actionLog: [],
      },
    });

    await waitFor(() => {
      expect(queryByText('Shuffle Deck')).not.toBeInTheDocument();
    });
    expect(queryByText('Reset Table')).not.toBeInTheDocument();
  });

  it('toggles microphone and speaker audio controls cleanly', async () => {
    const audioTrack = { enabled: true, stop: vi.fn() };
    const mockStream = {
      getAudioTracks: vi.fn(() => [audioTrack]),
      getTracks: vi.fn(() => [audioTrack]),
    };
    const getUserMediaSpy = vi.fn().mockResolvedValue(mockStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: getUserMediaSpy },
      configurable: true,
    });

    const { getByText } = render(<App />);
    const roomUpdatedHandler = getSocketHandler('room_updated');

    roomUpdatedHandler({
      roomCode: 'VOIC01',
      hostId: 'sock-host',
      dealerId: 'sock-host',
      players: [{ id: 'sock-host', username: 'Alice', isMuted: true }],
      gameState: {
        deck: [],
        tableCards: [],
        hands: { 'sock-host': [] },
        handCounts: { 'sock-host': 0 },
        scores: { 'sock-host': 0 },
        actionLog: [],
      },
    });

    await waitFor(() => {
      expect(getByText('Mic: Muted')).toBeInTheDocument();
    });

    fireEvent.click(getByText('Mic: Muted'));

    await waitFor(() => {
      expect(getUserMediaSpy).toHaveBeenCalledWith({ audio: true });
    });
    expect(mockSocket.emit).toHaveBeenCalledWith('toggle_mic', {
      roomCode: 'VOIC01',
      isMuted: false,
    });
    expect(getByText('Mic: On')).toBeInTheDocument();

    fireEvent.click(getByText('Speaker: Off'));
    expect(getByText('Speaker: On')).toBeInTheDocument();

    fireEvent.click(getByText('Speaker: On'));
    expect(getByText('Speaker: Off')).toBeInTheDocument();
  });
});