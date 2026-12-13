import React, { useState } from 'react';
import { GoogleLogin, googleLogout } from '@react-oauth/google';
import { socket } from './Lobby';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

const CARD_BACK_STYLES = {
  B1: {
    label: 'Gray',
    selectClass: 'bg-slate-50 border-slate-300 text-slate-800 ring-slate-400',
    dotClass: 'bg-slate-500',
  },
  B2: {
    label: 'Pink',
    selectClass: 'bg-pink-50/80 border-pink-300 text-pink-900 ring-pink-400',
    dotClass: 'bg-pink-400',
  },
  'classic-blue': {
    label: 'Blue',
    selectClass: 'bg-sky-50/80 border-sky-300 text-sky-900 ring-sky-400',
    dotClass: 'bg-sky-500',
  },
  'classic-red': {
    label: 'Red',
    selectClass: 'bg-rose-50/80 border-rose-300 text-rose-900 ring-rose-400',
    dotClass: 'bg-rose-500',
  },
};

const THEME_STYLES = {
  emerald: {
    label: 'Emerald',
    selectClass: 'bg-emerald-50/80 border-emerald-300 text-emerald-950 ring-emerald-500',
    dotClass: 'bg-emerald-600',
    accentClass: 'accent-emerald-600',
    activePillClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
  },
  ocean: {
    label: 'Blue',
    selectClass: 'bg-sky-50/80 border-sky-300 text-sky-950 ring-sky-500',
    dotClass: 'bg-sky-600',
    accentClass: 'accent-sky-600',
    activePillClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
  },
  burgundy: {
    label: 'Burgundy',
    selectClass: 'bg-rose-50/80 border-rose-300 text-rose-950 ring-rose-500',
    dotClass: 'bg-rose-700',
    accentClass: 'accent-rose-700',
    activePillClass: 'bg-rose-700 text-white border-rose-700 shadow-sm',
  },
  slate: {
    label: 'Midnight',
    selectClass: 'bg-slate-100 border-slate-300 text-slate-900 ring-slate-500',
    dotClass: 'bg-slate-700',
    accentClass: 'accent-slate-700',
    activePillClass: 'bg-slate-700 text-white border-slate-700 shadow-sm',
  },
};

const SHAPE_OPTIONS = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'oval', label: 'Oval' },
  { value: 'square', label: 'Square' },
];

export default function Settings({
  isOpen,
  onClose,
  roomCode,
  roomName = '',
  user = null,
  onLoginSuccess,
  onLogout,
  isHost = false,
  cardBack = 'B1',
  onCardBackChange,
  tableTheme = 'emerald',
  onTableThemeChange,
  tableOpacity = 100,
  onTableOpacityChange,
  tableShape = 'rounded',
  onTableShapeChange,
  defaultPlayFaceUp = false,
  onToggleDefaultPlayFace,
  isMultiSelectMode = false,
  onToggleMultiSelect,
  onSaveSession,
  onLeaveRoom,
}) {
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState(null);

  if (!isOpen) return null;

  const activeCardBackStyle = CARD_BACK_STYLES[cardBack] || CARD_BACK_STYLES.B1;
  const activeThemeStyle = THEME_STYLES[tableTheme] || THEME_STYLES.emerald;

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

      if (roomCode && data.user.id) {
        socket.emit('link_user_home', {
          roomCode,
          userId: data.user.id,
        });
      }
    } catch (err) {
      setAuthError(err.message || 'Failed to sign in with Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = () => {
    googleLogout();
    onLogout?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-sm h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Settings</h2>
            <p className="text-xs text-slate-500">
              {roomName ? `${roomName} • Code: ${roomCode}` : `Code: ${roomCode}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
          >
            Close
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Account Section */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold tracking-wider uppercase text-slate-400">
              Account
            </h3>
            {user ? (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.name || 'Google user'}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full border border-slate-300 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-rose-400 text-white text-sm font-bold flex items-center justify-center shrink-0">
                      {(user.name || user.email || 'A').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {user.name}
                    </div>
                    {user.email && (
                      <div className="text-xs text-slate-500 truncate">
                        {user.email}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-xs text-slate-600">
                  {authLoading
                    ? 'Linking your Google account...'
                    : 'Playing as a guest. Sign in with Google to link your account:'}
                </p>
                <GoogleLogin
                  onSuccess={handleGoogleSuccess}
                  onError={() => setAuthError('Google sign-in was cancelled or failed.')}
                  size="medium"
                  shape="pill"
                />
              </div>
            )}
            {authError && (
              <p className="text-xs text-red-600">{authError}</p>
            )}
          </section>

          {/* Personalization Section */}
          <section className="space-y-4">
            <h3 className="text-xs font-bold tracking-wider uppercase text-slate-400">
              Personalization
            </h3>

            {/* Card Back Design */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="settings-card-back"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Card Back Design
                </label>
                <span
                  className={`inline-block w-3 h-3 rounded-full border border-white shadow-xs ${activeCardBackStyle.dotClass}`}
                  aria-hidden="true"
                />
              </div>
              <select
                id="settings-card-back"
                aria-label="Card Back Design"
                value={cardBack}
                onChange={onCardBackChange}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-semibold transition-colors focus:outline-none focus:ring-2 ${activeCardBackStyle.selectClass}`}
              >
                <option value="B1">Gray</option>
                <option value="B2">Pink</option>
                <option value="classic-blue">Blue</option>
                <option value="classic-red">Red</option>
              </select>
              <p className="text-[11px] text-slate-500">
                Applies to your view of face-down cards and deck.
              </p>
            </div>

            {/* Theme */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="settings-table-theme"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Theme
                </label>
                <span
                  className={`inline-block w-3 h-3 rounded-full border border-white shadow-xs ${activeThemeStyle.dotClass}`}
                  aria-hidden="true"
                />
              </div>
              <select
                id="settings-table-theme"
                aria-label="Theme"
                value={tableTheme}
                onChange={onTableThemeChange}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-semibold transition-colors focus:outline-none focus:ring-2 ${activeThemeStyle.selectClass}`}
              >
                <option value="emerald">Emerald</option>
                <option value="ocean">Blue</option>
                <option value="burgundy">Burgundy</option>
                <option value="slate">Midnight</option>
              </select>
            </div>

            {/* Table Opacity */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="settings-table-opacity"
                  className="text-sm font-semibold text-slate-800"
                >
                  Table Opacity
                </label>
                <span className="text-xs font-bold text-slate-700">
                  {tableOpacity}%
                </span>
              </div>
              <input
                id="settings-table-opacity"
                aria-label="Table Opacity"
                type="range"
                min={50}
                max={100}
                value={tableOpacity}
                onChange={onTableOpacityChange}
                className={`w-full cursor-pointer ${activeThemeStyle.accentClass}`}
              />
            </div>

            {/* Table Shape */}
            <div className="space-y-1.5">
              <span className="block text-sm font-semibold text-slate-800">
                Table Shape
              </span>
              <div className="grid grid-cols-3 gap-2">
                {SHAPE_OPTIONS.map((shape) => {
                  const isActive = tableShape === shape.value;
                  return (
                    <button
                      key={shape.value}
                      type="button"
                      onClick={() =>
                        onTableShapeChange?.({ target: { value: shape.value } })
                      }
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        isActive
                          ? activeThemeStyle.activePillClass
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {shape.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Table Play & Selection Section */}
          <section className="space-y-3.5 pt-2 border-t border-slate-200">
            <h3 className="text-xs font-bold tracking-wider uppercase text-slate-400">
              Table Play & Selection
            </h3>

            {/* Play Cards Face Up */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-800">
                  Play Cards Face Up
                </div>
                <p className="text-[11px] text-slate-500">
                  Sets whether newly played cards land face-up or face-down for everyone.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleDefaultPlayFace}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  defaultPlayFaceUp
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-slate-800 text-white hover:bg-slate-700'
                }`}
              >
                {defaultPlayFaceUp ? 'Face Up' : 'Face Down'}
              </button>
            </div>

            {/* Multi-Select Mode */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-800">
                  Multi-Select Mode
                </div>
                <p className="text-[11px] text-slate-500">
                  Tap cards to select a group, grab nearby piles, and move or stack them together.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleMultiSelect}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  isMultiSelectMode
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-slate-800 text-white hover:bg-slate-700'
                }`}
              >
                {isMultiSelectMode ? 'On' : 'Off'}
              </button>
            </div>
          </section>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center gap-2 shrink-0">
          {isHost && (
            <button
              type="button"
              onClick={() => {
                onSaveSession?.();
                onClose?.();
              }}
              className="flex-1 py-2 px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
            >
              Save Session
            </button>
          )}
          <button
            type="button"
            onClick={onLeaveRoom}
            className="flex-1 py-2 px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
          >
            Leave Room
          </button>
        </div>
      </aside>
    </div>
  );
}