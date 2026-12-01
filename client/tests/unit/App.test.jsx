import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-1',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
}));

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => mockSocket),
}));

vi.mock('../../src/components/Lobby', () => ({
  socket: mockSocket,
  default: () => <div data-testid="mock-lobby" />,
}));

vi.mock('../../src/components/Room', () => ({
  default: ({ roomData, onLeaveRoom }) => (
    <div data-testid="mock-room">
      <span>Room: {roomData.roomCode}</span>
      <span>Deck: {roomData.gameState?.deck?.length ?? 0}</span>
      <button onClick={onLeaveRoom}>Leave</button>
    </div>
  ),
}));

import App from '../../src/App';

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Lobby initially and switches to Room with URL update on room_updated', async () => {
    const { getByTestId, queryByTestId, getByText } = render(<App />);

    expect(getByTestId('mock-lobby')).toBeInTheDocument();
    expect(queryByTestId('mock-room')).not.toBeInTheDocument();

    const roomUpdatedHandler = mockSocket.on.mock.calls.find(
      ([eventName]) => eventName === 'room_updated'
    )?.[1];
    expect(roomUpdatedHandler).toBeTypeOf('function');

    roomUpdatedHandler({
      roomCode: 'XYZ789',
      players: [{ id: 'sock-1', username: 'Alice' }],
      gameState: { deck: [{ id: '1' }, { id: '2' }], tableCards: [] },
    });

    await waitFor(() => {
      expect(getByTestId('mock-room')).toBeInTheDocument();
    });

    expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/room/XYZ789');
    expect(getByText('Room: XYZ789')).toBeInTheDocument();
    expect(getByText('Deck: 2')).toBeInTheDocument();
  });

  it('merges game_state_updated into active roomData', async () => {
    const { getByText } = render(<App />);

    const roomUpdatedHandler = mockSocket.on.mock.calls.find(
      ([eventName]) => eventName === 'room_updated'
    )?.[1];
    const gameStateHandler = mockSocket.on.mock.calls.find(
      ([eventName]) => eventName === 'game_state_updated'
    )?.[1];

    roomUpdatedHandler({
      roomCode: 'XYZ789',
      players: [],
      gameState: { deck: [1, 2, 3], tableCards: [] },
    });

    await waitFor(() => {
      expect(getByText('Deck: 3')).toBeInTheDocument();
    });

    gameStateHandler({ deck: [1], tableCards: [{ id: 'c1' }] });

    await waitFor(() => {
      expect(getByText('Deck: 1')).toBeInTheDocument();
    });
  });

  it('emits leave_room and resets URL when leaving a room', async () => {
    const reloadSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/room/XYZ789', reload: reloadSpy },
      writable: true,
    });

    const { getByText } = render(<App />);

    const roomUpdatedHandler = mockSocket.on.mock.calls.find(
      ([eventName]) => eventName === 'room_updated'
    )?.[1];

    roomUpdatedHandler({
      roomCode: 'XYZ789',
      players: [],
      gameState: { deck: [], tableCards: [] },
    });

    await waitFor(() => {
      expect(getByText('Leave')).toBeInTheDocument();
    });

    fireEvent.click(getByText('Leave'));

    expect(mockSocket.emit).toHaveBeenCalledWith('leave_room', { roomCode: 'XYZ789' });
    expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/');
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });
});