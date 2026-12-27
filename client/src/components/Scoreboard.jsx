import React from 'react';
import { MapPin, Trophy, Zap, Users } from 'lucide-react';

export function BallBadge({ label }) {
  let cls = 'bg-slate-800 text-slate-200 border-slate-700';
  if (label === 'W') cls = 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-900/60';
  else if (label === '6') cls = 'bg-violet-500 text-white border-violet-400 shadow-sm shadow-violet-900/60';
  else if (label === '4') cls = 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm shadow-amber-900/50';
  else if (String(label).includes('Wd') || String(label).includes('Nb'))
    cls = 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  else if (label === '0') cls = 'bg-slate-800/80 text-slate-400 border-slate-700/80';

  return (
    <span
      className={`inline-flex h-7 min-w-[28px] shrink-0 items-center justify-center rounded-full border px-1.5 text-[11px] font-bold tabular-nums ${cls}`}
    >
      {label}
    </span>
  );
}

export default function Scoreboard({ match, pulseKey, cachedAt }) {
  if (!match) {
    return (
      <section className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="h-4 w-48 rounded bg-slate-800" />
        <div className="mt-4 h-12 w-36 rounded bg-slate-800" />
        <div className="mt-4 h-16 w-full rounded bg-slate-800/70" />
      </section>
    );
  }

  const inn1 = match.innings?.[1];
  const inn2 = match.innings?.[2];
  const isChase = match.currentInnings === 2;

  return (
    <section
      aria-label="Live match scoreboard"
      className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900 via-[#0f192d] to-[#0b1323] p-4 shadow-2xl shadow-black/40 sm:p-6"
    >
      {/* Subtle stadium glow */}
      <div
        className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl"
        aria-hidden="true"
      />

      {cachedAt && (
        <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          Showing offline cached scorecard saved at {new Date(cachedAt).toLocaleTimeString()}
        </div>
      )}

      {/* Match Header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-rose-300 border border-rose-500/30">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" aria-hidden="true" />
            {match.status === 'completed' ? 'Result' : `${match.format} · Innings ${match.currentInnings}`}
          </span>
          <span className="font-semibold text-slate-300">{match.title}</span>
        </div>
        <span className="inline-flex items-center gap-1 text-slate-400">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          {match.venue}
        </span>
      </div>

      {/* Main Score Row */}
      <div className="relative mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold uppercase tracking-wider text-emerald-400">
              {match.battingTeamName}
            </span>
            <span className="text-xs text-slate-400">vs {match.bowlingTeamName}</span>
          </div>
          <div
            key={pulseKey}
            className="mt-1 flex items-baseline gap-3 animate-score-pop"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className="text-4xl font-black tracking-tight text-white tabular-nums sm:text-5xl">
              {match.runs}/{match.wickets}
            </span>
            <span className="text-lg font-semibold text-slate-300 tabular-nums sm:text-xl">
              ({match.overs} <span className="text-sm font-normal text-slate-400">/ {match.totalOvers} ov</span>)
            </span>
          </div>

          {/* Previous innings mini line */}
          {isChase && inn1 && (
            <p className="mt-1.5 text-xs font-medium text-slate-400 tabular-nums">
              {inn1.battingTeamName}: <strong className="text-slate-200">{inn1.runs}/{inn1.wickets}</strong> ({inn1.overs} ov) · Target <strong className="text-amber-300">{match.target}</strong>
            </p>
          )}
        </div>

        {/* Rates Grid */}
        <div className="flex flex-wrap gap-2 sm:gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2 text-center min-w-[76px]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">CRR</div>
            <div className="text-lg font-bold text-emerald-300 tabular-nums">
              {Number(match.runRate || 0).toFixed(2)}
            </div>
          </div>
          {isChase && match.target && match.status !== 'completed' && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-center min-w-[76px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">RRR</div>
              <div className="text-lg font-bold text-amber-200 tabular-nums">
                {Number(match.requiredRunRate || 0).toFixed(2)}
              </div>
            </div>
          )}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2 text-center min-w-[84px]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-center gap-1">
              <Users className="h-3 w-3" aria-hidden="true" /> P&apos;ship
            </div>
            <div className="text-lg font-bold text-slate-100 tabular-nums">
              {match.partnership?.runs ?? 0}
              <span className="text-xs font-normal text-slate-400">({match.partnership?.balls ?? 0})</span>
            </div>
          </div>
        </div>
      </div>

      {/* Match Status / Chase Equation Banner */}
      <div className="relative mt-4 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2 text-xs font-medium text-slate-200">
        {match.status === 'completed' ? (
          <span className="inline-flex items-center gap-2 text-amber-300 font-semibold">
            <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
            {match.resultText}
          </span>
        ) : isChase && match.target ? (
          <span className="inline-flex items-center gap-2 text-amber-200">
            <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            {match.battingTeamName} need <strong className="tabular-nums">{match.runsNeeded}</strong> runs from{' '}
            <strong className="tabular-nums">{match.ballsRemaining}</strong> balls
          </span>
        ) : (
          <span className="text-slate-300">{match.toss}</span>
        )}
      </div>

      {/* On-Crease Players */}
      <div className="relative mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Batters at crease
          </div>
          <div className="space-y-1.5 text-xs">
            {[match.striker, match.nonStriker].filter(Boolean).map((bat, idx) => (
              <div key={bat.name} className="flex items-center justify-between">
                <span className="font-semibold text-slate-100 truncate pr-2">
                  {bat.name}
                  {idx === 0 && (
                    <span className="ml-1 text-emerald-400" aria-label="on strike">
                      *
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-mono tabular-nums text-slate-300">
                  <strong className="text-white">{bat.runs}</strong>
                  <span className="text-slate-400"> ({bat.balls})</span>
                  <span className="ml-2 text-[10px] text-slate-500">
                    {bat.fours}×4 {bat.sixes}×6
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Current bowler
          </div>
          {match.bowler ? (
            <div className="flex items-center justify-between text-xs pt-1">
              <span className="font-semibold text-slate-100 truncate pr-2">{match.bowler.name}</span>
              <span className="shrink-0 font-mono tabular-nums text-slate-300">
                <strong className="text-emerald-300">
                  {match.bowler.wickets}-{match.bowler.runs}
                </strong>{' '}
                <span className="text-slate-400">({match.bowler.overs})</span>
                <span className="ml-2 text-[10px] text-slate-500">econ {match.bowler.economy}</span>
              </span>
            </div>
          ) : (
            <div className="text-xs text-slate-500">Waiting for first delivery...</div>
          )}
          <div className="mt-2 flex items-center gap-2 overflow-x-auto pt-1 pb-0.5" aria-label="Recent deliveries">
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Recent:
            </span>
            {(match.recentBalls || []).length > 0 ? (
              match.recentBalls.slice(-8).map((label, i) => <BallBadge key={`${i}-${label}`} label={label} />)
            ) : (
              <span className="text-xs text-slate-500">—</span>
            )}
          </div>
        </div>
      </div>

      {/* Innings Summary Highlight Callout (G2) */}
      {match.inningsSummaries?.length > 0 && (
        <div className="relative mt-4 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
            AI Innings Highlights
          </div>
          {match.inningsSummaries.slice(-1).map((sum) => (
            <div key={`${sum.innings}-${sum.scoreText}`} className="mt-1">
              <p className="text-xs font-semibold text-white">{sum.headline}</p>
              <ul className="mt-1.5 space-y-1 text-xs text-indigo-100/90 list-disc list-inside">
                {sum.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
