import React from 'react';
import { Bell, BellOff, LogIn, LogOut, ShieldCheck, Wifi, WifiOff, RefreshCw, Activity } from 'lucide-react';

export default function Header({
  wsStatus,
  lastSeq,
  user,
  notificationsOn,
  onToggleNotifications,
  onOpenAuth,
  onLogout,
}) {
  const statusConfig = {
    live: {
      label: 'LIVE',
      classes: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      dot: 'bg-emerald-400 animate-pulse',
      Icon: Wifi,
    },
    connecting: {
      label: 'Connecting',
      classes: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      dot: 'bg-amber-400 animate-pulse',
      Icon: RefreshCw,
    },
    reconnecting: {
      label: 'Catching up',
      classes: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      dot: 'bg-amber-400 animate-ping',
      Icon: RefreshCw,
    },
    offline: {
      label: 'Offline',
      classes: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      dot: 'bg-rose-400',
      Icon: WifiOff,
    },
  };

  const st = statusConfig[wsStatus] || statusConfig.connecting;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#090e1a]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-lg shadow-emerald-950/50">
            <Activity className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold tracking-tight text-white sm:text-lg">
              Krikbuzz <span className="text-emerald-400">Live</span>
            </h1>
            <p className="hidden text-[11px] font-medium text-slate-400 sm:block">
              Real-time AI Cricket Match Centre
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${st.classes}`}
            role="status"
            aria-live="polite"
            title={`WebSocket status: ${st.label} (last seq #${lastSeq})`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden="true" />
            <span>{st.label}</span>
            {lastSeq > 0 && (
              <span className="hidden font-mono text-[10px] opacity-75 sm:inline tabular-nums">
                #{lastSeq}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label={notificationsOn ? 'Disable wicket notifications' : 'Enable wicket notifications'}
            title={notificationsOn ? 'Wicket alerts ON' : 'Enable wicket alerts'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
              notificationsOn
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-200'
            }`}
          >
            {notificationsOn ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1 text-xs sm:flex">
                {user.role === 'admin' && (
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" aria-label="Admin" />
                )}
                <span className="max-w-[120px] truncate font-medium text-slate-200">
                  {user.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    user.role === 'admin'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Log out"
                title="Log out"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 focus:outline-none focus:ring-2 focus:ring-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 shadow-sm shadow-emerald-950/50 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
