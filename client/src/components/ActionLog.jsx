import React, { useEffect, useRef } from 'react';

export default function ActionLog({ actionLog = [] }) {
  const isInitialMountRef = useRef(true);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [actionLog]);

  const formatTime = (isoString) => {
    if (!isoString) return '';
    try {
      return new Date(isoString).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 shadow-lg flex flex-col w-full h-full min-h-[240px]">
      <div className="px-3 py-2 border-b border-slate-700 flex items-center justify-between gap-1 shrink-0">
        <h3 className="text-xs font-semibold tracking-wide uppercase text-slate-300 truncate">
          Live Action Feed
        </h3>
        <span className="text-[11px] text-slate-400 shrink-0">{actionLog.length} events</span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 text-xs">
        {actionLog.length === 0 ? (
          <p className="text-slate-400 italic">No table activity yet.</p>
        ) : (
          actionLog.map((entry) => (
            <div
              key={entry.id}
              className="px-2 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/70 leading-snug"
            >
              <span className="text-[10px] font-mono text-emerald-400 block mb-0.5">
                {formatTime(entry.timestamp)}
              </span>
              <span className="text-slate-100 break-words">{entry.message}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}