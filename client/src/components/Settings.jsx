import React, { useState } from 'react';
import { GoogleLogin, googleLogout } from '@react-oauth/google';
import { socket } from './Lobby';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

export default function Settings({
  isOpen,
  onClose,
  roomCode,
  roomName,
  user = null,
  onLoginSuccess,
  onLogout,
  isHost,
  cardBack,
  onCardBackChange,
  tableTheme = 'emerald',
  onTableThemeChange,
  tableOpacity = 100,
  onTableOpacityChange,
  tableShape = 'rounded',
  onTableShapeChange,
  defaultPlayFaceUp,
  onToggleDefaultPlayFace,
  isMultiSelectMode = false,
  onToggleMultiSelect,
  onSaveSession,
  onLeaveRoom,
}) {
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState(null);

  if (!isOpen) return null;

  const handleGoogleSuccess = async (credentialResponse) => {
    if (!credentialResponse?.credential) {
      setAuthError('Google sign-in did not return a credential.');
      return;
    }

    setAuthLoading(true);
    setAuthError(null);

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
      if (roomCode && data.user?.id) {
        socket.emit('link_user_home', { roomCode, userId: data.user.id });
      }
    } catch (err) {
      setAuthError(err.message || 'Failed to sign in with Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] h-screen bg-slate-900/50 flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-sm h-full max-h-screen bg-white shadow-2xl border-l border-slate-200 p-5 flex flex-col justify-between overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        aria-label="Room and Personal Settings"
      >
        <div className="space-y-6">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Settings</h3>
              <p className="text-xs text-slate-500">
                {roomName ? `${roomName} • ` : ''}Code: {roomCode}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200"
            >
              Close
            </button>
          </div>

          {/* Account Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Account
            </h4>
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
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {user.name}
                      </div>
                      {user.email && (
                        <div className="text-xs text-slate-500 truncate">{user.email}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      googleLogout();
                      onLogout?.();
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <div className="w-full space-y-2">
                  <p className="text-xs text-slate-600">
                    {authLoading
                      ? 'Signing in...'
                      : 'Playing as a guest. Sign in with Google to link your account:'}
                  </p>
                  <GoogleLogin
                    onSuccess={handleGoogleSuccess}
                    onError={() => setAuthError('Google sign-in was cancelled or failed.')}
                    size="medium"
                    shape="pill"
                  />
                  {authError && (
                    <p className="text-xs text-red-600 break-words">{authError}</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Personalization Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Personalization
            </h4>

            {/* Card Back Design */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <label
                htmlFor="settings-card-back"
                className="block text-sm font-medium text-slate-800"
              >
                Card Back Design
              </label>
              <select
                id="settings-card-back"
                value={cardBack}
                onChange={onCardBackChange}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="B1">Gray</option>
                <option value="B2">Pink</option>
                <option value="classic-blue">Blue</option>
                <option value="classic-red">Red</option>
              </select>
              <p className="text-xs text-slate-500">
                Applies to your view of face-down cards and deck.
              </p>
            </div>

            {/* Theme */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <label
                htmlFor="settings-theme"
                className="block text-sm font-medium text-slate-800"
              >
                Theme
              </label>
              <select
                id="settings-theme"
                value={tableTheme}
                onChange={onTableThemeChange}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-800"
              >
                <option value="emerald">Emerald Felt (Classic)</option>
                <option value="ocean">Midnight Ocean</option>
                <option value="burgundy">Royal Burgundy</option>
                <option value="slate">Charcoal Slate</option>
              </select>
            </div>

            {/* Background Transparency */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="settings-table-opacity"
                  className="block text-sm font-medium text-slate-800"
                >
                  Table Opacity
                </label>
                <span className="text-xs font-semibold text-slate-700">{tableOpacity}%</span>
              </div>
              <input
                id="settings-table-opacity"
                type="range"
                min={60}
                max={100}
                step={5}
                value={tableOpacity}
                onChange={onTableOpacityChange}
                className="w-full accent-slate-800 cursor-pointer"
              />
            </div>

            {/* Table Shape */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <span className="block text-sm font-medium text-slate-800">
                Table Shape
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'rounded', label: 'Rounded' },
                  { id: 'oval', label: 'Oval' },
                  { id: 'square', label: 'Square' },
                ].map((shape) => (
                  <button
                    key={shape.id}
                    type="button"
                    onClick={() => onTableShapeChange?.({ target: { value: shape.id } })}
                    className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                      tableShape === shape.id
                        ? 'bg-slate-800 text-white border-slate-800'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {shape.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Table / Room Rules & Selection Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Table Play & Selection
            </h4>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-800">
                  Play Cards Face Up
                </div>
                <p className="text-xs text-slate-500">
                  Sets whether newly played cards land face-up or face-down for everyone.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleDefaultPlayFace}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  defaultPlayFaceUp
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-slate-700 text-white hover:bg-slate-600'
                }`}
              >
                {defaultPlayFaceUp ? 'Face Up' : 'Face Down'}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-800">
                  Multi-Select Mode
                </div>
                <p className="text-xs text-slate-500">
                  Tap cards to select a group, grab nearby piles, and move or stack them together.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleMultiSelect}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  isMultiSelectMode
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-slate-700 text-white hover:bg-slate-600'
                }`}
              >
                {isMultiSelectMode ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Session Actions */}
        <div className="shrink-0 pt-4 mt-6 border-t border-slate-200 space-y-2.5">
          {isHost && (
            <button
              type="button"
              onClick={() => {
                onSaveSession();
                onClose();
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
            >
              Save Session
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onLeaveRoom();
            }}
            className="w-full py-2.5 px-4 rounded-xl bg-red-50 text-red-700 border border-red-200 text-sm font-semibold hover:bg-red-100"
          >
            Leave Room
          </button>
        </div>
      </aside>
    </div>
  );
}