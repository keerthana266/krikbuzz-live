import React, { useState } from 'react';
import { ShieldCheck, Play, Pause, RotateCcw, Zap, Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';

export default function AdminBar({ matchId, token, onNotice }) {
  const [busy, setBusy] = useState(false);

  async function trigger(payload, label) {
    setBusy(true);
    try {
      await api.simulate(matchId, payload, token);
      onNotice?.(`Admin: ${label}`);
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs">
      <div className="inline-flex items-center gap-1.5 font-bold text-amber-300">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        <span>Admin Simulator Controls</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ action: 'ball' }, 'Bowled random ball')}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 font-semibold text-slate-200 border border-slate-700 hover:border-emerald-400 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3 w-3 text-emerald-400" />}
          Ball
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ runs: 6, isWicket: false, extraType: null }, 'Hit a SIX!')}
          className="rounded-lg bg-violet-600/80 px-2.5 py-1.5 font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          6
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ runs: 4, isWicket: false, extraType: null }, 'Hit a FOUR!')}
          className="rounded-lg bg-amber-500/90 px-2.5 py-1.5 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
        >
          4
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ isWicket: true, extraType: null }, 'Triggered WICKET!')}
          className="rounded-lg bg-rose-600/90 px-2.5 py-1.5 font-bold text-white hover:bg-rose-500 disabled:opacity-50"
        >
          W
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ action: 'pause' }, 'Paused simulator')}
          title="Pause auto simulator"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1.5 text-slate-300 border border-slate-700 hover:text-white disabled:opacity-50"
        >
          <Pause className="h-3 w-3" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ action: 'resume' }, 'Resumed simulator')}
          title="Resume auto simulator"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1.5 text-slate-300 border border-slate-700 hover:text-emerald-300 disabled:opacity-50"
        >
          <Play className="h-3 w-3" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger({ action: 'reset' }, 'Started new match cycle')}
          title="Reset match cycle"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1.5 text-slate-300 border border-slate-700 hover:text-amber-300 disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
