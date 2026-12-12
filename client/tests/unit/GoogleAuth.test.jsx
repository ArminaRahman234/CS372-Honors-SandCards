import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket, mockGoogleLogout, googleLoginPropsRef } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-1',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
  mockGoogleLogout: vi.fn(),
  googleLoginPropsRef: { current: null },
}));

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => mockSocket),
}));

vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }) => <>{children}</>,
  GoogleLogin: (props) => {
    googleLoginPropsRef.current = props;
    return (
      <button
        type="button"
        onClick={() => props.onSuccess?.({ credential: 'mock-google-id-token' })}
      >
        Mock Google Login
      </button>
    );
  },
  googleLogout: mockGoogleLogout,
}));

import App from '../../src/App';
import Settings from '../../src/components/Settings';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

describe('Google OAuth Sign-In, Guest Flow & Sign-Out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.history.pushState({}, '', '/');
    googleLoginPropsRef.current = null;
    global.fetch = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('signs in from Lobby via POST /api/auth/google, persists user, and pre-fills display name', async () => {
    const verifiedUser = {
      id: 'u-1',
      name: 'Armina Rahman',
      email: 'armina@example.com',
      avatarUrl: 'https://example.com/avatar.png',
    };

    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, user: verifiedUser }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, rooms: [] }),
      });

    const { getByRole, getByText, getByAltText, getByLabelText } = render(<App />);

    fireEvent.click(getByRole('button', { name: /mock google login/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        `${SERVER_URL}/api/auth/google`,
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: 'mock-google-id-token' }),
        })
      );
    });

    await waitFor(() => {
      expect(getByText('Armina Rahman')).toBeInTheDocument();
      expect(getByText('armina@example.com')).toBeInTheDocument();
      expect(getByAltText('Armina Rahman')).toHaveAttribute(
        'src',
        'https://example.com/avatar.png'
      );
    });

    expect(getByLabelText(/host display name/i).value).toBe('Armina Rahman');
    expect(JSON.parse(localStorage.getItem('sandcards_google_user'))).toEqual(verifiedUser);

    // Sign out clears user profile and localStorage
    fireEvent.click(getByRole('button', { name: /sign out/i }));
    expect(mockGoogleLogout).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('sandcards_google_user')).toBeNull();
  });

  it('shows an error message when /api/auth/google rejects the credential', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, message: 'Failed to verify Google account.' }),
    });

    const { getByRole, getByText } = render(<App />);

    fireEvent.click(getByRole('button', { name: /mock google login/i }));

    await waitFor(() => {
      expect(getByText('Failed to verify Google account.')).toBeInTheDocument();
    });
    expect(localStorage.getItem('sandcards_google_user')).toBeNull();
  });

  it('allows signing in as a guest and linking a Google account later inside Settings', async () => {
    const verifiedUser = {
      id: 'u-2',
      name: 'Guest Player',
      email: 'guest@example.com',
      avatarUrl: null,
    };

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, user: verifiedUser }),
    });

    const onLoginSuccess = vi.fn();

    const { getByText, getByRole } = render(
      <Settings
        isOpen={true}
        onClose={vi.fn()}
        roomCode="ROOM01"
        roomName="Casual Table"
        user={null}
        onLoginSuccess={onLoginSuccess}
        onLogout={vi.fn()}
        isHost={false}
      />
    );

    expect(getByText(/playing as a guest/i)).toBeInTheDocument();
    fireEvent.click(getByRole('button', { name: /mock google login/i }));

    await waitFor(() => {
      expect(onLoginSuccess).toHaveBeenCalledWith(verifiedUser);
    });
  });

  it('emits link_user_home when signing in inside an active room in Settings', async () => {
    const verifiedUser = {
      id: 'u-2',
      name: 'Guest Player',
      email: 'guest@example.com',
      avatarUrl: null,
    };

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, user: verifiedUser }),
    });

    const { getByRole } = render(
      <Settings
        isOpen={true}
        onClose={vi.fn()}
        roomCode="ROOM01"
        roomName="Casual Table"
        user={null}
        onLoginSuccess={vi.fn()}
        onLogout={vi.fn()}
        isHost={false}
      />
    );

    fireEvent.click(getByRole('button', { name: /mock google login/i }));

    await waitFor(() => {
      expect(mockSocket.emit).toHaveBeenCalledWith('link_user_home', {
        roomCode: 'ROOM01',
        userId: 'u-2',
      });
    });
  });
});