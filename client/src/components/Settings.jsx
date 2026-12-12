import React from 'react';

export default function Settings({
  isOpen,
  onClose,
  roomCode,
  roomName,
  isHost,
  cardBack,
  onCardBackChange,
  defaultPlayFaceUp,
  onToggleDefaultPlayFace,
  onSaveSession,
  onLeaveRoom,
}) {
  if (!isOpen) return null;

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

          {/* Personalization Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Personalization
            </h4>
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
          </div>

          {/* Table / Room Rules Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Table Play Orientation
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