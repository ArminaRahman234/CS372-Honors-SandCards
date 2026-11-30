import React from 'react';

export default function PlayerSeats({
  seats = [],
  currentSocketId = '',
  hostId = null,
  dealerId = null,
  handCounts = {},
  scores = {},
}) {
  if (seats.length === 0) return null;

  return (
    <div className="w-full flex flex-wrap items-center justify-evenly gap-3 py-1">
      {seats.map((player) => {
        const isMe = player.id === currentSocketId;
        const isPlayerHost = player.id === hostId;
        const isPlayerDealer = player.id === dealerId;
        const cardCount = handCounts[player.id] ?? 0;
        const score = scores[player.id] ?? 0;
        const isSpeaking = player.isMuted === false;

        return (
          <div
            key={player.id}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-800 border shadow-sm whitespace-nowrap text-xs text-slate-100 ${
              isSpeaking
                ? 'border-emerald-400 ring-2 ring-emerald-400/30'
                : 'border-slate-700'
            }`}
          >
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full ${
                isSpeaking ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
              }`}
              title={isSpeaking ? 'Mic Live' : 'Muted'}
            />
            <span className="font-semibold">
              {player.username}
              {isMe ? ' (You)' : ''}
            </span>
            {isPlayerHost && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/30 text-indigo-200 text-[10px] font-medium">
                Host
              </span>
            )}
            {isPlayerDealer && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/30 text-amber-200 text-[10px] font-medium">
                Dealer
              </span>
            )}
            <span className="text-slate-300 border-l border-slate-600 pl-2">
              {cardCount} {cardCount === 1 ? 'card' : 'cards'} • {score} pts
            </span>
          </div>
        );
      })}
    </div>
  );
}