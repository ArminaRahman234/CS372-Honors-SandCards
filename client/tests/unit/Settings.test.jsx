import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket, mockGoogleLogout } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-1',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
  mockGoogleLogout: vi.fn(),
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

vi.mock('@react-oauth/google', () => ({
  GoogleLogin: ({ onSuccess, onError }) => (
    <div>
      <button
        type="button"
        onClick={() => onSuccess({ credential: 'valid-jwt-token' })}
      >
        Trigger Google Success
      </button>
      <button
        type="button"
        onClick={() => onSuccess({})}
      >
        Trigger Missing Credential
      </button>
      <button type="button" onClick={() => onError()}>
        Trigger Google Error
      </button>
    </div>
  ),
  googleLogout: mockGoogleLogout,
}));

import Settings from '../../src/components/Settings';

describe('Settings', () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
    roomCode: 'SET123',
    roomName: 'Friday Poker',
    user: null,
    onLoginSuccess: vi.fn(),
    onLogout: vi.fn(),
    isHost: true,
    cardBack: 'B1',
    onCardBackChange: vi.fn(),
    tableTheme: 'emerald',
    onTableThemeChange: vi.fn(),
    tableOpacity: 100,
    onTableOpacityChange: vi.fn(),
    tableShape: 'rounded',
    onTableShapeChange: vi.fn(),
    defaultPlayFaceUp: false,
    onToggleDefaultPlayFace: vi.fn(),
    isMultiSelectMode: false,
    onToggleMultiSelect: vi.fn(),
    onSaveSession: vi.fn(),
    onLeaveRoom: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders nothing when closed and renders room details when open', () => {
    const { container, rerender, getByText } = render(
      <Settings {...defaultProps} isOpen={false} />
    );
    expect(container.firstChild).toBeNull();

    rerender(<Settings {...defaultProps} isOpen={true} />);
    expect(getByText('Settings')).toBeInTheDocument();
    expect(getByText(/Friday Poker • Code: SET123/i)).toBeInTheDocument();
  });

  it('triggers all personalization and table play callbacks', () => {
    const { getByLabelText, getByRole } = render(<Settings {...defaultProps} />);

    fireEvent.change(getByLabelText(/card back design/i), {
      target: { value: 'B2' },
    });
    expect(defaultProps.onCardBackChange).toHaveBeenCalledTimes(1);

    fireEvent.change(getByLabelText(/^theme$/i), {
      target: { value: 'ocean' },
    });
    expect(defaultProps.onTableThemeChange).toHaveBeenCalledTimes(1);

    fireEvent.change(getByLabelText(/table opacity/i), {
      target: { value: '80' },
    });
    expect(defaultProps.onTableOpacityChange).toHaveBeenCalledTimes(1);

    fireEvent.click(getByRole('button', { name: 'Oval' }));
    expect(defaultProps.onTableShapeChange).toHaveBeenCalledWith({
      target: { value: 'oval' },
    });

    fireEvent.click(getByRole('button', { name: 'Face Down' }));
    expect(defaultProps.onToggleDefaultPlayFace).toHaveBeenCalledTimes(1);

    fireEvent.click(getByRole('button', { name: 'Off' }));
    expect(defaultProps.onToggleMultiSelect).toHaveBeenCalledTimes(1);
  });

  it('handles Google sign-in errors and signs out authenticated users', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ success: false, message: 'Invalid Google token' }),
      })
    );

    const { getByRole, getByText, rerender } = render(<Settings {...defaultProps} />);

    fireEvent.click(getByRole('button', { name: 'Trigger Missing Credential' }));
    expect(
      getByText('Google sign-in did not return a credential.')
    ).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Trigger Google Error' }));
    expect(
      getByText('Google sign-in was cancelled or failed.')
    ).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Trigger Google Success' }));
    await waitFor(() => {
      expect(getByText('Invalid Google token')).toBeInTheDocument();
    });

    rerender(
      <Settings
        {...defaultProps}
        user={{ name: 'Armina', email: 'armina@example.com' }}
      />
    );
    expect(getByText('Armina')).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Sign out' }));
    expect(mockGoogleLogout).toHaveBeenCalledTimes(1);
    expect(defaultProps.onLogout).toHaveBeenCalledTimes(1);
  });

  it('links the current room to the signed-in user via link_user_home after Google sign-in', async () => {
    const signedInUser = {
      id: 'u-42',
      name: 'Armina Rahman',
      email: 'armina@example.com',
      avatarUrl: null,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, user: signedInUser }),
      })
    );

    const { getByRole } = render(<Settings {...defaultProps} />);

    fireEvent.click(getByRole('button', { name: 'Trigger Google Success' }));

    await waitFor(() => {
      expect(defaultProps.onLoginSuccess).toHaveBeenCalledWith(signedInUser);
      expect(mockSocket.emit).toHaveBeenCalledWith('link_user_home', {
        roomCode: 'SET123',
        userId: 'u-42',
      });
    });
  });

  it('hides Save Session for non-hosts and triggers Leave Room cleanly', () => {
    const { queryByRole, getByRole, rerender } = render(
      <Settings {...defaultProps} isHost={false} />
    );

    expect(queryByRole('button', { name: 'Save Session' })).not.toBeInTheDocument();

    rerender(<Settings {...defaultProps} isHost={true} />);
    fireEvent.click(getByRole('button', { name: 'Save Session' }));
    expect(defaultProps.onSaveSession).toHaveBeenCalledTimes(1);
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(getByRole('button', { name: 'Leave Room' }));
    expect(defaultProps.onLeaveRoom).toHaveBeenCalledTimes(1);
  });
});