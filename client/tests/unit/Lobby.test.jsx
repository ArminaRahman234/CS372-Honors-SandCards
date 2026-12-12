import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GoogleOAuthProvider } from '@react-oauth/google';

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

vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }) => <>{children}</>,
  GoogleLogin: () => <button type="button">Sign in with Google</button>,
  googleLogout: vi.fn(),
}));

import Lobby from '../../src/components/Lobby';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

function renderLobby(props = {}) {
  return render(
    <GoogleOAuthProvider clientId="test-client-id">
      <Lobby {...props} />
    </GoogleOAuthProvider>
  );
}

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
    const { container, getByRole, getByText } = renderLobby();

    fireEvent.click(getByRole('button', { name: /create new table/i }));
    expect(getByText('Please enter your host display name first.')).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Join Room' }));
    fireEvent.click(container.querySelector('form button[type="submit"]'));
    expect(getByText('Please enter both a display name and room code.')).toBeInTheDocument();
  });

  it('creates a room, stores hostKey in localStorage, and emits join_room', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ roomCode: 'AB12CD', hostKey: 'secret-host-key' }),
    });

    const { getByLabelText, getByRole } = renderLobby();

    fireEvent.change(getByLabelText(/host display name/i), {
      target: { value: '  Armina  ' },
    });
    fireEvent.click(getByRole('button', { name: /create new table/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        `${SERVER_URL}/api/rooms/create`,
        expect.objectContaining({ method: 'POST' })
      );
    });

    expect(localStorage.getItem('hostKey_AB12CD')).toBe('secret-host-key');
    expect(mockSocket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'AB12CD',
      username: 'Armina',
      roomName: '',
    });
  });

  it('extracts and normalizes room codes from pasted room URLs when joining', () => {
    const { container, getByLabelText, getByRole } = renderLobby();

    fireEvent.click(getByRole('button', { name: 'Join Room' }));
    fireEvent.change(getByLabelText(/display name/i), {
      target: { value: 'Player1' },
    });
    fireEvent.change(getByLabelText(/room code/i), {
      target: { value: 'https://example.com/room/xy98z7' },
    });

    expect(getByLabelText(/room code/i).value).toBe('XY98Z7');

    fireEvent.click(container.querySelector('form button[type="submit"]'));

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

    const { container, getByText } = renderLobby();

    await waitFor(() => {
      expect(getByText(/Saved Session Loaded: Room 8306F3/i)).toBeInTheDocument();
    });

    expect(getByText(/Deck: 34 cards • Table: 5 cards/i)).toBeInTheDocument();
    expect(getByText(/Alice, Bob/)).toBeInTheDocument();
    expect(container.querySelector('form button[type="submit"]')).toBeInTheDocument();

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