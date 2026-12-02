import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket } = vi.hoisted(() => ({
  mockSocket: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
}));

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => mockSocket),
}));

import Lobby from '../../src/components/Lobby';

describe('Lobby', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.history.pushState({}, '', '/');
    global.fetch = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows validation errors when trying to create or join without required fields', () => {
    const { getByRole, getByText } = render(<Lobby />);

    fireEvent.click(getByRole('button', { name: /create new table/i }));
    expect(getByText('Please enter a display name first.')).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: /join room/i }));
    expect(getByText('Please enter both a display name and room code.')).toBeInTheDocument();
  });

  it('creates a room, stores hostKey in localStorage, and emits join_room', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ roomCode: 'AB12CD', hostKey: 'secret-host-key' }),
    });

    const { getByLabelText, getByRole } = render(<Lobby />);

    fireEvent.change(getByLabelText(/display name/i), {
      target: { value: '  Armina  ' },
    });
    fireEvent.click(getByRole('button', { name: /create new table/i }));

    const expectedServerUrl = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        `${expectedServerUrl}/api/rooms/create`,
        expect.objectContaining({ method: 'POST' })
      );
    });

    expect(localStorage.getItem('hostKey_AB12CD')).toBe('secret-host-key');
    expect(mockSocket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'AB12CD',
      username: 'Armina',
    });
  });

  it('extracts and normalizes room codes from pasted room URLs when joining', () => {
    const { getByLabelText, getByRole } = render(<Lobby />);

    fireEvent.change(getByLabelText(/display name/i), {
      target: { value: 'Player1' },
    });
    fireEvent.change(getByLabelText(/join or resume by room code/i), {
      target: { value: 'https://example.com/room/xy98z7' },
    });

    expect(getByLabelText(/join or resume by room code/i).value).toBe('XY98Z7');

    fireEvent.click(getByRole('button', { name: /join room/i }));

    expect(mockSocket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'XY98Z7',
      username: 'Player1',
    });
  });

  it('fetches saved room preview on /room/:roomId paths and displays socket error_message', async () => {
    window.history.pushState({}, '', '/room/8306F3');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        roomCode: '8306F3',
        gameState: {
          deck: new Array(34).fill({}),
          tableCards: new Array(5).fill({}),
          savedPlayers: { Alice: {}, Bob: {} },
        },
      }),
    });

    const { getByText, getByRole } = render(<Lobby />);

    await waitFor(() => {
      expect(getByText(/Saved Session Loaded: Room 8306F3/i)).toBeInTheDocument();
    });

    expect(getByText(/34 cards • Table: 5 cards/i)).toBeInTheDocument();
    expect(getByText(/Alice, Bob/)).toBeInTheDocument();
    expect(getByRole('button', { name: /resume room/i })).toBeInTheDocument();

    const errorHandler = mockSocket.on.mock.calls.find(
      ([eventName]) => eventName === 'error_message'
    )?.[1];
    expect(errorHandler).toBeTypeOf('function');

    errorHandler('Room is full.');
    await waitFor(() => {
      expect(getByText('Room is full.')).toBeInTheDocument();
    });
  });
});