import React from 'react';
import { Trophy, Medal } from 'lucide-react';

export default function LeaderboardPanel({ leaderboard, currentUserId, loading }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white">Live Leaderboard</h3>
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Updates every over
        </span>
      </div>

      {loading && leaderboard.length === 0 ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-800/70" />
          ))}
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center">
          <Medal className="mx-auto mb-2 h-6 w-6 text-slate-600" aria-hidden="true" />
          <p className="text-xs font-semibold text-slate-300">No predictions scored yet</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Predict an over bucket to claim #1 on the board!
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {leaderboard.map((row) => {
            const isMe = currentUserId && row.userId === currentUserId;
            const badgeCls =
              row.rank === 1
                ? 'bg-amber-400 text-slate-950'
                : row.rank === 2
                  ? 'bg-slate-300 text-slate-950'
                  : row.rank === 3
                    ? 'bg-amber-700 text-amber-100'
                    : 'bg-slate-800 text-slate-300';

            return (
              <div
                key={row.userId}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  isMe
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black tabular-nums ${badgeCls}`}
                  >
                    {row.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-100">
                      {row.name}
                      {isMe && <span className="ml-1.5 text-[10px] font-bold text-emerald-400">(you)</span>}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {row.exactHits} exact · {row.adjacentHits} close · {row.totalPredictions} picks
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="text-sm font-black text-emerald-300">{row.points}</div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-500">pts</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
