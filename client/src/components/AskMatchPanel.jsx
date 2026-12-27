import React, { useRef, useState } from 'react';
import { Sparkles, Send, Mic, MicOff, ShieldCheck, Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current score and run rate?',
  'How many sixes and fours so far?',
  'What happened on the last ball?',
];

export default function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const recognitionRef = useRef(null);

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  async function submitQuestion(qText) {
    const q = String(qText || question).trim();
    if (!q) return;
    setError('');
    setLoading(true);
    try {
      const res = await api.askMatch(matchId, q);
      setHistory((prev) => [res, ...prev].slice(0, 10));
      setQuestion('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function toggleVoice() {
    if (!SpeechRecognition) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setError('');
      setListening(true);
    };
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        submitQuestion(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture voice input. Please try typing your question.');
    };
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    rec.start();
  }

  return (
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white">Ask the Match</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Data-Grounded
        </span>
      </div>

      <p className="mt-1.5 text-[11px] text-slate-400">
        Answers strictly from stored ball-by-ball stats — never invents numbers.
      </p>

      {/* Input form with Voice Button (Bonus) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="mt-3 flex items-center gap-2"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the live match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask: Who is the top scorer?"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title={listening ? 'Listening...' : 'Voice Ask the Match'}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            listening
              ? 'border-rose-400 bg-rose-500/20 text-rose-300 animate-pulse'
              : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-400 hover:text-emerald-300'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Ask question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </form>

      {/* Quick Prompts */}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(s)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-[10px] font-medium text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Answers */}
      <div className="mt-4 space-y-2.5 max-h-72 overflow-y-auto pr-1">
        {history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center text-[11px] text-slate-500">
            Tap a suggested question or use the mic icon to ask about the match.
          </div>
        ) : (
          history.map((item, idx) => (
            <div
              key={`${item.asOfSeq}-${idx}`}
              className={`rounded-xl border p-3 text-xs ${
                item.refused
                  ? 'border-amber-500/30 bg-amber-500/5'
                  : 'border-slate-800 bg-slate-950/70'
              }`}
            >
              <div className="font-semibold text-slate-400">Q: {item.question}</div>
              <p className="mt-1.5 leading-relaxed text-slate-100">{item.answer}</p>
              <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                <span>
                  {item.refused ? 'Refused (out of match data)' : 'Verified against stored balls'}
                </span>
                <span className="font-mono">seq #{item.asOfSeq}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
