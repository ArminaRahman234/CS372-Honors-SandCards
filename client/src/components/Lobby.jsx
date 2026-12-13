import React, { useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { GoogleLogin, googleLogout } from '@react-oauth/google';

// Export shared socket instance
const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';
export const socket = io(SERVER_URL);

function getRoomCodeFromPath() {
  const match = window.location.pathname.match(/^\/room\/([A-Za-z0-9]{4,10})\/?$/);
  return match ? match[1].toUpperCase() : '';
}

function formatLastPlayed(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function Lobby({ user = null, onLoginSuccess, onLogout }) {
  const initialPathCode = getRoomCodeFromPath();
  const [mode, setMode] = useState(() => (initialPathCode ? 'join' : 'create'));
  const [username, setUsername] = useState(() => user?.name || '');
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState(initialPathCode);
  const [savedPreview, setSavedPreview] = useState(null);
  const [userHomes, setUserHomes] = useState([]);
  const [homesLoading, setHomesLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadingTimeoutRef = useRef(null);

  const clearLoadingGuard = useCallback(() => {
    if (loadingTimeoutRef.current) {
      clearTimeout(loadingTimeoutRef.current);
      loadingTimeoutRef.current = null;
    }
  }, []);

  const startLoadingWithGuard = useCallback(() => {
    clearLoadingGuard();
    setLoading(true);
    loadingTimeoutRef.current = setTimeout(() => {
      setLoading(false);
      setError('Connection timed out while joining the room. Please try again.');
    }, 8000);
  }, [clearLoadingGuard]);

  useEffect(() => {
    return () => {
      clearLoadingGuard();
    };
  }, [clearLoadingGuard]);

  const loadUserHomes = useCallback(async (targetUserId) => {
    if (!targetUserId) {
      setUserHomes([]);
      return;
    }

    setHomesLoading(true);
    try {
      const response = await fetch(
        `${SERVER_URL}/api/users/${encodeURIComponent(targetUserId)}/home`
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to load your saved games.');
      }
      setUserHomes(Array.isArray(data.rooms) ? data.rooms : []);
    } catch (err) {
      console.error('Error loading user home:', err);
      setUserHomes([]);
    } finally {
      setHomesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.name && !username.trim()) {
      setUsername(user.name);
    }
  }, [user?.name]);

  useEffect(() => {
    if (!user?.id) {
      setUserHomes([]);
      return;
    }

    loadUserHomes(user.id);
  }, [user?.id, loadUserHomes]);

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
      if (data.user.id) {
        await loadUserHomes(data.user.id);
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
    setUserHomes([]);
    googleLogout();
    onLogout?.();
  };

  useEffect(() => {
    const handleSocketError = (msg) => {
      clearLoadingGuard();
      setError(msg);
      setLoading(false);
    };

    socket.on('error_message', handleSocketError);

    return () => {
      socket.off('error_message', handleSocketError);
    };
  }, [clearLoadingGuard]);

  // Fetch room name and saved session preview when joining via /room/:roomId or entering a 6-character code
  useEffect(() => {
    if (mode !== 'join') {
      setSavedPreview(null);
      return;
    }

    const normalizedCode = joinCode.trim().toUpperCase();
    if (normalizedCode.length !== 6) {
      setSavedPreview(null);
      return;
    }

    let cancelled = false;
    const isDirectRoomUrl = getRoomCodeFromPath() === normalizedCode;

    fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(normalizedCode)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Saved room not found.');
        }
        if (!cancelled) {
          setSavedPreview(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSavedPreview(null);
          if (isDirectRoomUrl) {
            setError(err.message);
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mode, joinCode]);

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

    startLoadingWithGuard();
    setError(null);

    try {
      const cleanedRoomName = roomName.trim().slice(0, 50);
      const response = await fetch(`${SERVER_URL}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomName: cleanedRoomName,
          userId: user?.id || null,
        }),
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
        userId: user?.id || null,
        hostKey: data.hostKey || null,
      });
    } catch (err) {
      clearLoadingGuard();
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
    startLoadingWithGuard();

    const normalizedJoinCode = joinCode.trim().toUpperCase();
    socket.emit('join_room', {
      roomCode: normalizedJoinCode,
      username: username.trim(),
      userId: user?.id || null,
      hostKey: localStorage.getItem(`hostKey_${normalizedJoinCode}`) || null,
    });
  };

  const handleResumeRoom = (game) => {
    if (!game?.roomId) return;
    const effectiveName = (username.trim() || user?.name || 'Player').slice(0, 50);
    setUsername(effectiveName);
    setJoinCode(game.roomId.toUpperCase());
    setError(null);
    startLoadingWithGuard();

    const normalizedResumeCode = game.roomId.toUpperCase();
    socket.emit('join_room', {
      roomCode: normalizedResumeCode,
      username: effectiveName,
      userId: user?.id || null,
      hostKey: localStorage.getItem(`hostKey_${normalizedResumeCode}`) || null,
    });
  };

  const savedPlayerNames = savedPreview?.gameState?.savedPlayers
    ? Object.entries(savedPreview.gameState.savedPlayers).map(
        ([key, entry]) => entry?.username || key.replace(/^(user|guest):/, '')
      )
    : [];
  const previewRoomName = savedPreview?.roomName || savedPreview?.gameState?.roomName || '';

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-slate-100 flex items-center justify-center p-3 sm:p-4">
      <div
        className={`w-full ${
          user ? 'max-w-4xl' : 'max-w-md'
        } rounded-2xl bg-white shadow-xl border border-slate-200 p-4 sm:p-6 space-y-4 sm:space-y-5`}
      >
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

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 break-words">
            {error}
          </div>
        )}

        <div className={user ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start' : 'space-y-4'}>
          {/* Left / Main Panel: Create or Join Room */}
          <div className={user ? 'lg:col-span-5 space-y-4' : 'space-y-4'}>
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
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      Room Found
                    </div>
                    <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
                      {previewRoomName || `Room ${savedPreview.roomCode}`}
                    </div>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 font-mono text-[11px] font-bold text-emerald-900">
                    {savedPreview.roomCode}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-emerald-800 pt-1.5 border-t border-emerald-200/70">
                  <span>
                    Deck: <strong>{savedPreview.gameState?.deck?.length ?? 0}</strong> cards
                  </span>
                  <span>•</span>
                  <span>
                    Table: <strong>{savedPreview.gameState?.tableCards?.length ?? 0}</strong> cards
                  </span>
                </div>

                {savedPlayerNames.length > 0 && (
                  <div className="pt-1.5 border-t border-emerald-200/70 space-y-0.5">
                    <div className="break-words text-emerald-900">
                      Saved seats: <strong>{savedPlayerNames.join(', ')}</strong>
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      Sign in with the same account or use your exact guest name to restore your hand &amp; score.
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === 'join' ? (
              <form onSubmit={handleJoinRoom} className="space-y-4">
                <div>
                  <label
                    htmlFor="joinUsername"
                    className="block text-xs sm:text-sm font-medium text-slate-700 mb-1"
                  >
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
                  <label
                    htmlFor="roomCode"
                    className="block text-xs sm:text-sm font-medium text-slate-700 mb-1"
                  >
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
                  <label
                    htmlFor="hostUsername"
                    className="block text-xs sm:text-sm font-medium text-slate-700 mb-1"
                  >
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
                  <label
                    htmlFor="roomName"
                    className="block text-xs sm:text-sm font-medium text-slate-700 mb-1"
                  >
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

          {/* Right Panel (Signed-In Only): Hosted & Played Game Cards */}
          {user && (
            <div className="lg:col-span-7 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">Your Games</h2>
                  <p className="text-xs text-slate-500">
                    Click any table you hosted or joined to resume immediately
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  {userHomes.length} {userHomes.length === 1 ? 'game' : 'games'}
                </span>
              </div>

              {homesLoading ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading your games...</div>
              ) : userHomes.length === 0 ? (
                <div className="py-8 px-4 rounded-xl bg-white border border-dashed border-slate-300 text-center text-xs text-slate-500">
                  No linked games yet. Create a table or join one with a room code to save it here.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[45dvh] sm:max-h-96 overflow-y-auto pr-0.5">
                  {userHomes.map((game) => {
                    const isHostRole = game.role === 'HOST';
                    const formattedDate = formatLastPlayed(game.lastPlayedAt);

                    return (
                      <button
                        key={game.roomId}
                        type="button"
                        disabled={loading}
                        onClick={() => handleResumeRoom(game)}
                        className="text-left p-3.5 rounded-xl bg-white border border-slate-200 hover:border-emerald-600 hover:shadow-sm transition flex flex-col justify-between gap-2.5 disabled:opacity-50"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900 line-clamp-1">
                              {game.roomName || `Room ${game.roomId}`}
                            </span>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                                isHostRole
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {isHostRole ? 'Host' : 'Player'}
                            </span>
                          </div>
                          <div className="text-xs font-mono text-slate-600">
                            Code: {game.roomId}
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                          <span>
                            Deck: {game.deckCount} • Table: {game.tableCardCount}
                          </span>
                          <span className="font-semibold text-emerald-700">
                            {formattedDate ? `${formattedDate} • ` : ''}Resume →
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}