import React, { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { BallBadge } from './Scoreboard.jsx';

export default function ScorecardTab({ match }) {
  const [selectedInn, setSelectedInn] = useState(match?.currentInnings || 1);

  if (!match) return null;
  const inn = match.innings?.[selectedInn] || match.innings?.[1];

  return (
    <div className="space-y-4">
      {/* Innings Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        {[1, 2].map((num) => {
          const data = match.innings?.[num];
          if (!data) return null;
          const active = selectedInn === num;
          return (
            <button
              key={num}
              type="button"
              onClick={() => setSelectedInn(num)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition tabular-nums ${
                active
                  ? 'border-emerald-400 bg-emerald-500/20 text-white'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {data.battingTeamName}: {data.runs}/{data.wickets} ({data.overs})
            </button>
          );
        })}
      </div>

      {/* Batting Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
            <ClipboardList className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            {inn.battingTeamName} Batting
          </span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            Extras {inn.extras.total} (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2">Batter</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">B</th>
                <th className="px-2 py-2 text-right">4s</th>
                <th className="px-2 py-2 text-right">6s</th>
                <th className="px-4 py-2 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {inn.battingTable.map((b) => (
                <tr key={b.name} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-100">{b.name}</div>
                    <div className="text-[10px] text-slate-500">{b.dismissal}</div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-bold text-white tabular-nums">{b.runs}</td>
                  <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">{b.balls}</td>
                  <td className="px-2 py-2.5 text-right text-slate-400 tabular-nums">{b.fours}</td>
                  <td className="px-2 py-2.5 text-right text-slate-400 tabular-nums">{b.sixes}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                    {Number(b.strikeRate).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
        <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-bold text-white">
          {inn.bowlingTeamName} Bowling
        </div>
        {inn.bowlingTable.length === 0 ? (
          <p className="px-4 py-6 text-xs text-slate-500">No overs bowled in this innings yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2">Bowler</th>
                  <th className="px-2 py-2 text-right">O</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">W</th>
                  <th className="px-4 py-2 text-right">ECON</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {inn.bowlingTable.map((bw) => (
                  <tr key={bw.name} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-semibold text-slate-100">{bw.name}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">{bw.overs}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300 tabular-nums">{bw.runs}</td>
                    <td className="px-2 py-2.5 text-right font-bold text-emerald-300 tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {Number(bw.economy).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Over-by-over breakdown */}
      {inn.oversSummary.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
            Over-by-Over Breakdown
          </h4>
          <div className="space-y-2">
            {[...inn.oversSummary].reverse().map((ov) => (
              <div
                key={ov.over}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono font-bold text-slate-300">Ov {ov.over}</span>
                  <span className="text-[11px] text-slate-500 truncate">{ov.bowler}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {ov.balls.map((label, i) => (
                    <BallBadge key={i} label={label} />
                  ))}
                  <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                    {ov.runs}r · {ov.bucket}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fall of Wickets */}
      {inn.fallOfWickets.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            Fall of Wickets
          </h4>
          <div className="flex flex-wrap gap-2 text-xs">
            {inn.fallOfWickets.map((f) => (
              <span
                key={f.wicket}
                className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-rose-200 tabular-nums"
              >
                <strong>
                  {f.wicket}-{f.runs}
                </strong>{' '}
                {f.batsman} ({f.overs})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
