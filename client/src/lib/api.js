const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const SNAPSHOT_PREFIX = 'krikbuzz_snapshot_';

export function getStoredAuth() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!token || !rawUser) return { token: null, user: null };
    return { token, user: JSON.parse(rawUser) };
  } catch {
    return { token: null, user: null };
  }
}

export function setStoredAuth(token, user) {
  if (token && user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }
}

export function cacheMatchSnapshot(matchId, snapshot) {
  try {
    localStorage.setItem(
      `${SNAPSHOT_PREFIX}${matchId}`,
      JSON.stringify({ snapshot, savedAt: new Date().toISOString() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedMatchSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),
  getMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  getBalls: (id, since = 0) =>
    request(`/api/matches/${encodeURIComponent(id)}/balls?since=${encodeURIComponent(since)}`),
  getChat: (id) => request(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id, text, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/chat`, { method: 'POST', body: { text }, token }),
  submitPrediction: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: payload,
      token,
    }),
  getMyPredictions: (id, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions/me`, { token }),
  getLeaderboard: (id) => request(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  askMatch: (id, question) =>
    request(`/api/matches/${encodeURIComponent(id)}/ask`, { method: 'POST', body: { question } }),
  simulate: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: payload,
      token,
    }),
};
