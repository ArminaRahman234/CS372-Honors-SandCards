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
      userId: null,
      hostKey: 'secret-host-key',
    });
  });

  it('extracts and normalizes room codes from pasted room URLs when joining', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: false }),
    });

    const { container, getByLabelText, getByRole } = renderLobby();

    fireEvent.click(getByRole('button', { name: 'Join Room' }));
    fireEvent.change(getByLabelText(/display name/i), {
      target: { value: 'Player1' },
    });
    fireEvent.change(getByLabelText(/room code/i), {
      target: { value: 'https://example.com/room/xy98z7' },
    });

    expect(getByLabelText(/room code/i).value).toBe('XY98Z7');

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(`${SERVER_URL}/api/rooms/XY98Z7`);
    });

    fireEvent.click(container.querySelector('form button[type="submit"]'));

    expect(mockSocket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'XY98Z7',
      username: 'Player1',
      userId: null,
      hostKey: null,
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
          savedPlayers: { 'guest:Alice': {}, 'guest:Bob': {} },
        },
      }),
    });

    const { container, getByText } = renderLobby();

    await waitFor(() => {
      expect(getByText('Room 8306F3')).toBeInTheDocument();
      expect(getByText('8306F3')).toBeInTheDocument();
    });

    expect(getByText(/Deck:/i)).toBeInTheDocument();
    expect(getByText('34')).toBeInTheDocument();
    expect(getByText(/Table:/i)).toBeInTheDocument();
    expect(getByText('5')).toBeInTheDocument();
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

  it('loads and renders UserHome games for signed-in users and emits join_room on resume', async () => {
    const signedInUser = {
      id: 'u-1',
      name: 'Armina Rahman',
      email: 'armina@example.com',
    };

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        rooms: [
          {
            roomId: 'EUCH01',
            roomName: 'Friday Night Euchre',
            role: 'HOST',
            lastPlayedAt: '2026-12-12T18:30:00.000Z',
            deckCount: 24,
            tableCardCount: 4,
          },
          {
            roomId: 'POKR02',
            roomName: '',
            role: 'PLAYER',
            lastPlayedAt: '2026-12-11T20:00:00.000Z',
            deckCount: 40,
            tableCardCount: 12,
          },
        ],
      }),
    });

    const { getByText, getByRole } = renderLobby({ user: signedInUser });

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        `${SERVER_URL}/api/users/u-1/home`
      );
    });

    await waitFor(() => {
      expect(getByText('Your Games')).toBeInTheDocument();
      expect(getByText('Friday Night Euchre')).toBeInTheDocument();
      expect(getByText('Room POKR02')).toBeInTheDocument();
      expect(getByText('Host')).toBeInTheDocument();
      expect(getByText('Player')).toBeInTheDocument();
      expect(getByText('Deck: 24 • Table: 4')).toBeInTheDocument();
    });

    fireEvent.click(getByRole('button', { name: /Friday Night Euchre/i }));

    expect(mockSocket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'EUCH01',
      username: 'Armina Rahman',
      userId: 'u-1',
      hostKey: null,
    });
  });
});