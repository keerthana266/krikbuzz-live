import React, { useCallback, useEffect, useState } from 'react';
import { Radio, ClipboardList, Target, MessageSquare, Sparkles, Trophy, AlertCircle } from 'lucide-react';
import {
  api,
  getStoredAuth,
  setStoredAuth,
  cacheMatchSnapshot,
  getCachedMatchSnapshot,
} from './lib/api.js';
import { useMatchSocket } from './lib/useMatchSocket.js';
import { notifyWicket, requestWicketPermission } from './lib/notifications.js';
import Header from './components/Header.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import BallFeed from './components/BallFeed.jsx';
import ScorecardTab from './components/ScorecardTab.jsx';
import PredictionsPanel from './components/PredictionsPanel.jsx';
import LeaderboardPanel from './components/LeaderboardPanel.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import AdminBar from './components/AdminBar.jsx';
import AuthModal from './components/AuthModal.jsx';

const MATCH_ID = 'demo';

export default function App() {
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [authOpen, setAuthOpen] = useState(false);

  const [match, setMatch] = useState(null);
  const [cachedAt, setCachedAt] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pulseKey, setPulseKey] = useState(0);
  const [toast, setToast] = useState(null);
  const [notificationsOn, setNotificationsOn] = useState(
    () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted'
  );

  // Separate tabs for desktop (left pane & right pane) and mobile (single view)
  const [leftTab, setLeftTab] = useState('feed'); // feed | scorecard
  const [rightTab, setRightTab] = useState('predict'); // predict | chat | ask | ranks
  const [mobileTab, setMobileTab] = useState('feed'); // feed | scorecard | predict | chat | ask | ranks

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && Date.now() - prev.id >= 3200 ? null : prev));
    }, 3400);
  }, []);

  // Refresh auth profile on mount if token stored
  useEffect(() => {
    if (!auth.token) return;
    api
      .me(auth.token)
      .then((res) => {
        setAuth((prev) => ({ ...prev, user: res.user }));
        setStoredAuth(auth.token, res.user);
      })
      .catch(() => {
        setAuth({ token: null, user: null });
        setStoredAuth(null, null);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Initial HTTP hydration (with offline cache fallback)
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      setLoading(true);
      setLoadError('');
      try {
        const [matchRes, chatRes, lbRes] = await Promise.all([
          api.getMatch(MATCH_ID),
          api.getChat(MATCH_ID),
          api.getLeaderboard(MATCH_ID),
        ]);
        if (cancelled) return;
        setMatch(matchRes.match);
        setCachedAt(null);
        cacheMatchSnapshot(MATCH_ID, matchRes.match);
        setChatMessages(chatRes.messages || []);
        setLeaderboard(lbRes.leaderboard || []);
      } catch (err) {
        if (cancelled) return;
        const cached = getCachedMatchSnapshot(MATCH_ID);
        if (cached?.snapshot) {
          setMatch(cached.snapshot);
          setCachedAt(cached.savedAt);
        } else {
          setLoadError(err.message || 'Unable to connect to match server.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch user's predictions when authenticated
  const refreshMyPredictions = useCallback(() => {
    if (!auth.token) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(MATCH_ID, auth.token)
      .then((res) => setMyPredictions(res.predictions || []))
      .catch(() => {});
  }, [auth.token]);

  useEffect(() => {
    refreshMyPredictions();
  }, [refreshMyPredictions]);

  // Real-time WebSocket stream with ordered replay-before-live
  const { status: wsStatus, lastSeq } = useMatchSocket({
    matchId: MATCH_ID,
    onBall: useCallback(
      (ballMsg) => {
        setBalls((prev) => {
          if (prev.some((b) => b.seq === ballMsg.seq)) return prev;
          const next = [...prev, ballMsg].slice(-120);
          return next;
        });
        if (ballMsg.scoreboard) {
          setMatch(ballMsg.scoreboard);
          setCachedAt(null);
          cacheMatchSnapshot(MATCH_ID, ballMsg.scoreboard);
          setPulseKey((k) => k + 1);
        }
        if (ballMsg.isWicket && notificationsOn) {
          notifyWicket(ballMsg, ballMsg.scoreboard);
        }
      },
      [notificationsOn]
    ),
    onReplayComplete: useCallback(
      (msg) => {
        if (msg.scoreboard) {
          setMatch(msg.scoreboard);
          setCachedAt(null);
          cacheMatchSnapshot(MATCH_ID, msg.scoreboard);
        }
        if (msg.replayedCount > 0 && balls.length > 0) {
          showToast(`Caught up with ${msg.replayedCount} missed ball${msg.replayedCount === 1 ? '' : 's'}!`);
        }
      },
      [balls.length, showToast]
    ),
    onCommentaryUpdate: useCallback((msg) => {
      setBalls((prev) =>
        prev.map((b) =>
          b.seq === msg.seq ? { ...b, commentary: msg.commentary, aiGenerated: true } : b
        )
      );
    }, []),
    onChat: useCallback((message) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message].slice(-100);
      });
    }, []),
    onPredictionScored: useCallback(
      (msg) => {
        if (msg.leaderboard) setLeaderboard(msg.leaderboard);
        refreshMyPredictions();
        showToast(
          `Over ${msg.over} finished: ${msg.actualRuns} runs (${msg.actualBucket}) — leaderboard updated!`
        );
      },
      [refreshMyPredictions, showToast]
    ),
    onInningsSummary: useCallback(
      (msg) => {
        setMatch((prev) => {
          if (!prev) return prev;
          const existing = prev.inningsSummaries || [];
          if (existing.some((s) => s.innings === msg.innings)) return prev;
          return {
            ...prev,
            inningsSummaries: [
              ...existing,
              {
                innings: msg.innings,
                battingTeam: msg.battingTeam,
                scoreText: msg.scoreText,
                headline: msg.headline,
                highlights: msg.highlights,
              },
            ],
          };
        });
        showToast(`Innings ${msg.innings} complete: ${msg.scoreText}`);
      },
      [showToast]
    ),
    onMatchReset: useCallback(
      (msg) => {
        if (msg.scoreboard) {
          setMatch(msg.scoreboard);
          cacheMatchSnapshot(MATCH_ID, msg.scoreboard);
        }
        setBalls([]);
        refreshMyPredictions();
        showToast('New match cycle started! Fresh innings underway.');
      },
      [refreshMyPredictions, showToast]
    ),
  });

  function handleAuthSuccess(token, user) {
    setStoredAuth(token, user);
    setAuth({ token, user });
    showToast(`Welcome, ${user.name}!`);
  }

  function handleLogout() {
    setStoredAuth(null, null);
    setAuth({ token: null, user: null });
    setMyPredictions([]);
    showToast('Signed out.');
  }

  async function handleToggleNotifications() {
    if (notificationsOn) {
      setNotificationsOn(false);
      showToast('Wicket alerts muted.');
      return;
    }
    const perm = await requestWicketPermission();
    if (perm === 'granted') {
      setNotificationsOn(true);
      showToast('Wicket push alerts enabled!');
    } else if (perm === 'unsupported') {
      showToast('Browser notifications unsupported; sound alerts enabled.', 'info');
      setNotificationsOn(true);
    } else {
      showToast('Notification permission denied in browser settings.', 'error');
    }
  }

  const mobileTabs = [
    { id: 'feed', label: 'Feed', Icon: Radio },
    { id: 'scorecard', label: 'Card', Icon: ClipboardList },
    { id: 'predict', label: 'Predict', Icon: Target },
    { id: 'chat', label: 'Chat', Icon: MessageSquare },
    { id: 'ask', label: 'Ask AI', Icon: Sparkles },
    { id: 'ranks', label: 'Ranks', Icon: Trophy },
  ];

  const rightTabs = [
    { id: 'predict', label: 'Predict', Icon: Target },
    { id: 'chat', label: 'Chat', Icon: MessageSquare },
    { id: 'ask', label: 'Ask AI', Icon: Sparkles },
    { id: 'ranks', label: 'Ranks', Icon: Trophy },
  ];

  return (
    <div className="min-h-screen bg-[#090e1a] text-slate-100 pb-20 lg:pb-10">
      <Header
        wsStatus={wsStatus}
        lastSeq={lastSeq}
        user={auth.user}
        notificationsOn={notificationsOn}
        onToggleNotifications={handleToggleNotifications}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 top-20 z-50 max-w-sm animate-slide-in rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl backdrop-blur-lg ${
            toast.type === 'error'
              ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
              : 'border-emerald-500/40 bg-slate-900/95 text-emerald-100'
          }`}
        >
          {toast.message}
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6 space-y-4">
        {loadError && !match && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {/* Admin Simulator Bar (shown only to admins) */}
        {auth.user?.role === 'admin' && (
          <AdminBar matchId={MATCH_ID} token={auth.token} onNotice={showToast} />
        )}

        {/* Main Responsive Grid */}
        <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Scoreboard + Feed / Scorecard */}
          <div className="space-y-4 lg:col-span-7">
            <Scoreboard match={match} pulseKey={pulseKey} cachedAt={cachedAt} />

            {/* Desktop Left Tabs */}
            <div className="hidden lg:block space-y-3">
              <div className="flex gap-2 border-b border-slate-800 pb-2" role="tablist" aria-label="Match view">
                {[
                  { id: 'feed', label: 'Ball-by-Ball Feed', Icon: Radio },
                  { id: 'scorecard', label: 'Full Scorecard', Icon: ClipboardList },
                ].map((t) => {
                  const active = leftTab === t.id;
                  return (
                    <button
                      key={t.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => setLeftTab(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                        active
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-900/70 text-slate-400 hover:text-slate-200 border border-slate-800'
                      }`}
                    >
                      <t.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              {leftTab === 'feed' ? (
                <BallFeed balls={balls} loading={loading} />
              ) : (
                <ScorecardTab match={match} />
              )}
            </div>

            {/* Mobile Single-View Content */}
            <div className="lg:hidden">
              {mobileTab === 'feed' && <BallFeed balls={balls} loading={loading} />}
              {mobileTab === 'scorecard' && <ScorecardTab match={match} />}
              {mobileTab === 'predict' && (
                <PredictionsPanel
                  match={match}
                  user={auth.user}
                  token={auth.token}
                  myPredictions={myPredictions}
                  onPredictionCreated={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                  onOpenAuth={() => setAuthOpen(true)}
                />
              )}
              {mobileTab === 'chat' && (
                <ChatPanel
                  matchId={MATCH_ID}
                  messages={chatMessages}
                  user={auth.user}
                  token={auth.token}
                  onOpenAuth={() => setAuthOpen(true)}
                />
              )}
              {mobileTab === 'ask' && <AskMatchPanel matchId={MATCH_ID} />}
              {mobileTab === 'ranks' && (
                <LeaderboardPanel
                  leaderboard={leaderboard}
                  currentUserId={auth.user?.id}
                  loading={loading}
                />
              )}
            </div>
          </div>

          {/* Desktop Right Column: Predictions, Chat, Ask AI, Leaderboard */}
          <aside className="hidden lg:block lg:col-span-5 space-y-3 lg:sticky lg:top-20">
            <div
              className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-800 bg-slate-900/80 p-1"
              role="tablist"
              aria-label="Interactive panels"
            >
              {rightTabs.map((t) => {
                const active = rightTab === t.id;
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setRightTab(t.id)}
                    className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-bold transition ${
                      active
                        ? 'bg-emerald-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    <t.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {rightTab === 'predict' && (
              <div className="space-y-4">
                <PredictionsPanel
                  match={match}
                  user={auth.user}
                  token={auth.token}
                  myPredictions={myPredictions}
                  onPredictionCreated={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                  onOpenAuth={() => setAuthOpen(true)}
                />
                <LeaderboardPanel
                  leaderboard={leaderboard.slice(0, 5)}
                  currentUserId={auth.user?.id}
                  loading={loading}
                />
              </div>
            )}
            {rightTab === 'chat' && (
              <ChatPanel
                matchId={MATCH_ID}
                messages={chatMessages}
                user={auth.user}
                token={auth.token}
                onOpenAuth={() => setAuthOpen(true)}
              />
            )}
            {rightTab === 'ask' && <AskMatchPanel matchId={MATCH_ID} />}
            {rightTab === 'ranks' && (
              <LeaderboardPanel
                leaderboard={leaderboard}
                currentUserId={auth.user?.id}
                loading={loading}
              />
            )}
          </aside>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-6 border-t border-slate-800 bg-[#090e1a]/95 backdrop-blur-xl px-1 py-1.5 lg:hidden"
      >
        {mobileTabs.map((t) => {
          const active = mobileTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setMobileTab(t.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition ${
                active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <t.Icon className={`h-4 w-4 ${active ? 'scale-110' : ''} transition`} aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
