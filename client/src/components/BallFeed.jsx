import React from 'react';
import { Sparkles, Radio } from 'lucide-react';
import { BallBadge } from './Scoreboard.jsx';

function formatBallBadgeFromBall(b) {
  if (b.isWicket) return 'W';
  if (b.extraType === 'wide') return b.extras > 1 ? `${b.extras}Wd` : 'Wd';
  if (b.extraType === 'no-ball') return b.runsOffBat > 0 ? `${b.runsOffBat}Nb` : 'Nb';
  if (b.extraType === 'bye') return `${b.extras}B`;
  if (b.extraType === 'leg-bye') return `${b.extras}Lb`;
  return String(b.runsOffBat ?? b.runs ?? 0);
}

export default function BallFeed({ balls, loading }) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="animate-pulse rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="h-4 w-2/3 rounded bg-slate-800" />
            <div className="mt-2 h-3 w-full rounded bg-slate-800/60" />
          </div>
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-12 text-center">
        <Radio className="h-8 w-8 text-slate-600 mb-3" aria-hidden="true" />
        <p className="text-sm font-semibold text-slate-300">Waiting for the next delivery</p>
        <p className="mt-1 text-xs text-slate-500">
          Balls appear here in real time with one-line AI commentary.
        </p>
      </div>
    );
  }

  // Show newest balls first
  const ordered = [...balls].reverse().slice(0, 60);

  return (
    <div className="space-y-2.5" role="feed" aria-label="Ball-by-ball commentary feed">
      {ordered.map((ball) => {
        const badge = formatBallBadgeFromBall(ball);
        const overLabel = `${Math.max(0, ball.over - 1)}.${ball.ballInOver}`;
        const highlight = ball.isWicket
          ? 'border-rose-500/40 bg-rose-500/5'
          : ball.runsOffBat === 6
            ? 'border-violet-500/40 bg-violet-500/5'
            : ball.runsOffBat === 4
              ? 'border-amber-500/35 bg-amber-500/5'
              : 'border-slate-800/90 bg-slate-900/70';

        return (
          <article
            key={ball.seq}
            className={`animate-slide-in rounded-xl border p-3.5 transition ${highlight}`}
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 pt-0.5 shrink-0">
                <span className="font-mono text-[11px] font-bold text-slate-400 tabular-nums">
                  {overLabel}
                </span>
                <BallBadge label={badge} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-200">
                    {ball.bowler} <span className="text-slate-500 font-normal">to</span> {ball.batsman}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500">
                    <span>INN {ball.innings}</span>
                    <span>·</span>
                    <span>#{ball.seq}</span>
                    {ball.aiGenerated && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300"
                        title="AI commentary generated from ball data"
                      >
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" /> AI
                      </span>
                    )}
                  </div>
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-300">
                  {ball.commentary || ball.summary}
                </p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
