export function isNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestWicketPermission() {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function playWicketChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay restrictions
  }
}

export function notifyWicket(ball, scoreboard) {
  playWicketChime();
  if (!isNotificationSupported() || Notification.permission !== 'granted') return;

  const title = `WICKET! ${scoreboard?.battingTeamName || ball.battingTeam} ${scoreboard?.scoreText || ''}`;
  const body = `${ball.batsman} ${ball.wicketType || 'out'} b ${ball.bowler} (${Math.max(0, ball.over - 1)}.${ball.ballInOver} ov)`;

  try {
    new Notification(title, {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: `wicket-${ball.seq}`,
      renotify: true,
    });
  } catch {
    // Some mobile browsers require ServiceWorkerRegistration.showNotification
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, { body, icon: '/icon.svg', tag: `wicket-${ball.seq}` }))
        .catch(() => {});
    }
  }
}
