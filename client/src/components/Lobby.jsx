import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import { GoogleLogin, googleLogout } from '@react-oauth/google';

// Export shared socket instance
const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';
export const socket = io(SERVER_URL);

function getRoomCodeFromPath() {
  const match = window.location.pathname.match(/^\/room\/([A-Za-z0-9]{4,10})\/?$/);
  return match ? match[1].toUpperCase() : '';
}

export default function Lobby({ user = null, onLoginSuccess, onLogout }) {
  const initialPathCode = getRoomCodeFromPath();
  const [mode, setMode] = useState(() => (initialPathCode ? 'join' : 'create'));
  const [username, setUsername] = useState(() => user?.name || '');
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState(initialPathCode);
  const [savedPreview, setSavedPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (user?.name && !username.trim()) {
      setUsername(user.name);
    }
  }, [user?.name]);

  const handleGoogleSuccess = async (credentialResponse) => {
    if (!credentialResponse?.credential) {
      setError('Google sign-in did not return a credential.');
      return;
    }

    setAuthLoading(true);
    setError(null);

    try {
      const response = await fetch(`${SERVER_URL}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: credentialResponse.credential }),
      });

      const data = await response.json();
      if (!response.ok || !data.success || !data.user) {
        throw new Error(data.message || 'Google sign-in failed.');
      }

      onLoginSuccess?.(data.user);
      if (data.user.name) {
        setUsername(data.user.name);
      }
    } catch (err) {
      setError(err.message || 'Failed to sign in with Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignOut = () => {
    if (user?.name && username === user.name) {
      setUsername('');
    }
    googleLogout();
    onLogout?.();
  };

  useEffect(() => {
    socket.on('error_message', (msg) => {
      setError(msg);
      setLoading(false);
    });

    return () => {
      socket.off('error_message');
    };
  }, []);

  // If user navigated directly to /room/:roomId, query backend/PostgreSQL to restore & preview state
  useEffect(() => {
    const pathCode = getRoomCodeFromPath();
    if (!pathCode) return;

    let cancelled = false;
    fetch(`${SERVER_URL}/api/rooms/${pathCode}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Saved room not found.');
        }
        if (!cancelled) {
          setSavedPreview(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSwitchMode = (nextMode) => {
    setMode(nextMode);
    setError(null);
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('Please enter your host display name first.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const cleanedRoomName = roomName.trim().slice(0, 50);
      const response = await fetch(`${SERVER_URL}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomName: cleanedRoomName }),
      });

      if (!response.ok) {
        throw new Error('Failed to create room.');
      }

      const data = await response.json();
      if (data.hostKey) {
        localStorage.setItem(`hostKey_${data.roomCode}`, data.hostKey);
      }

      socket.emit('join_room', {
        roomCode: data.roomCode,
        username: username.trim(),
        roomName: cleanedRoomName,
      });
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const handleJoinRoom = (e) => {
    e.preventDefault();
    if (!username.trim() || !joinCode.trim()) {
      setError('Please enter both a display name and room code.');
      return;
    }

    setError(null);
    setLoading(true);

    socket.emit('join_room', {
      roomCode: joinCode.trim().toUpperCase(),
      username: username.trim(),
    });
  };

  const savedPlayerNames = savedPreview?.gameState?.savedPlayers
    ? Object.keys(savedPreview.gameState.savedPlayers)
    : [];
  const previewRoomName = savedPreview?.roomName || savedPreview?.gameState?.roomName || '';

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">SandCards</h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Real-time multiplayer tabletop card sandbox
          </p>
        </div>

        {/* Google Account Sign-In / Profile */}
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
          {user ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name || 'Google user'}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full border border-slate-300 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-emerald-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {(user.name || user.email || 'G').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {user.name}
                  </div>
                  {user.email && (
                    <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleGoogleSignOut}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Sign out
              </button>
            </>
          ) : (
            <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="text-xs text-slate-600">
                {authLoading ? 'Signing in...' : 'Sign in with Google or continue as guest'}
              </span>
              <div className="shrink-0">
                <GoogleLogin
                  onSuccess={handleGoogleSuccess}
                  onError={() => setError('Google sign-in was cancelled or failed.')}
                  size="medium"
                  shape="pill"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
          <button
            type="button"
            onClick={() => handleSwitchMode('create')}
            className={`py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
              mode === 'create'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
            }`}
          >
            Create Room
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('join')}
            className={`py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
              mode === 'join'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
            }`}
          >
            Join Room
          </button>
        </div>

        {mode === 'join' && savedPreview && (
          <div className="p-3 sm:p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
            <div className="font-semibold text-emerald-800">
              Saved Session Loaded:{' '}
              {previewRoomName
                ? `${previewRoomName} (${savedPreview.roomCode})`
                : `Room ${savedPreview.roomCode}`}
            </div>
            <div>
              Deck: {savedPreview.gameState?.deck?.length ?? 0} cards • Table:{' '}
              {savedPreview.gameState?.tableCards?.length ?? 0} cards
            </div>
            {savedPlayerNames.length > 0 && (
              <div className="break-words">
                Saved seats: <strong>{savedPlayerNames.join(', ')}</strong> (enter your exact name to restore your hand & score)
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 break-words">
            {error}
          </div>
        )}

        {mode === 'join' ? (
          <form onSubmit={handleJoinRoom} className="space-y-4">
            <div>
              <label htmlFor="joinUsername" className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                Display Name
              </label>
              <input
                id="joinUsername"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your player name"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="roomCode" className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                Room Code
              </label>
              <input
                id="roomCode"
                type="text"
                value={joinCode}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  const urlMatch = raw.match(/\/room\/([A-Za-z0-9]{4,10})/i);
                  setJoinCode((urlMatch ? urlMatch[1] : raw).toUpperCase().slice(0, 6));
                }}
                placeholder="e.g. 8306F3 or link"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? 'Joining Room...' : 'Join Room'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleCreateRoom} className="space-y-4">
            <div>
              <label htmlFor="hostUsername" className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                Host Display Name
              </label>
              <input
                id="hostUsername"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your name (e.g., host)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="roomName" className="block text-xs sm:text-sm font-medium text-slate-700 mb-1">
                Room Name <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="roomName"
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                maxLength={50}
                placeholder="e.g., Friday Night Euchre"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
            >
              {loading ? 'Creating Room...' : 'Create New Table'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}