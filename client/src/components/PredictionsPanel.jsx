import React, { useState } from 'react';
import { Target, Lock, CheckCircle2, Trophy, Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';

const BUCKET_META = [
  { id: '0-5', label: '0–5 Runs', desc: 'Tight over / wicket' },
  { id: '6-10', label: '6–10 Runs', desc: 'Steady scoring' },
  { id: '11+', label: '11+ Runs', desc: 'Big boundary over' },
];

export default function PredictionsPanel({
  match,
  user,
  token,
  myPredictions,
  onPredictionCreated,
  onOpenAuth,
}) {
  const [selectedBucket, setSelectedBucket] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const next = match?.nextPrediction;
  const existingForNext = next
    ? myPredictions.find((p) => p.innings === next.innings && p.over === next.over)
    : null;

  async function handleSubmit() {
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    if (!next || !selectedBucket) return;
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(
        match.id,
        { innings: next.innings, over: next.over, bucket: selectedBucket },
        token
      );
      onPredictionCreated(res.prediction);
      setSuccess(`Locked in ${selectedBucket} for Innings ${next.innings}, Over ${next.over}!`);
      setSelectedBucket(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h3 className="text-sm font-bold text-white">Predict Next Over</h3>
          </div>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
            10 exact · 3 adj
          </span>
        </div>

        {!next ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            <Lock className="h-4 w-4 shrink-0" />
            <span>No open over right now — next window opens automatically when the next innings/match starts.</span>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs text-slate-400">
              Open window:{' '}
              <strong className="text-emerald-300">
                Innings {next.innings}, Over {next.over}
              </strong>{' '}
              — locks as soon as the first ball is bowled.
            </p>

            {existingForNext ? (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Your pick for Over {next.over}: <strong className="text-white">{existingForNext.bucket} runs</strong>.
                  Scored automatically after the over!
                </span>
              </div>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {BUCKET_META.map((b) => {
                    const active = selectedBucket === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setSelectedBucket(b.id);
                          setError('');
                        }}
                        className={`rounded-xl border p-2.5 text-center transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 text-white shadow-sm shadow-emerald-950/50'
                            : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="text-xs font-extrabold tabular-nums">{b.label}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">{b.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {error && (
                  <p role="alert" className="mt-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
                    {error}
                  </p>
                )}
                {success && (
                  <p role="status" className="mt-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-200">
                    {success}
                  </p>
                )}

                <button
                  type="button"
                  disabled={submitting || (user && !selectedBucket)}
                  onClick={handleSubmit}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {user ? `Lock Prediction (${selectedBucket || 'pick a bucket'})` : 'Sign in to Predict'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* User Prediction History */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-2.5 flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">Your Picks (This Match)</h4>
        </div>

        {!user ? (
          <p className="text-xs text-slate-500">Sign in to track your predictions and climb the live leaderboard.</p>
        ) : myPredictions.length === 0 ? (
          <p className="text-xs text-slate-500">No predictions yet for this cycle. Pick the next over above!</p>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {myPredictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-200">
                    Inn {p.innings} · Ov {p.over}
                  </span>
                  <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {p.bucket}
                  </span>
                </div>
                {p.scored ? (
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-[11px] text-slate-400">
                      actual {p.actualRuns} ({p.actualBucket})
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        p.pointsAwarded === 10
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : p.pointsAwarded === 3
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      +{p.pointsAwarded} pts
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] font-medium text-sky-300">Pending</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
