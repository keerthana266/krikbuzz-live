import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createDatabase } from '../src/db.js';
import { createPubSub } from '../src/pubsub.js';
import { createWsHub } from '../src/wsHub.js';
import { createMatchSimulator } from '../src/simulator.js';
import { SlidingWindowRateLimiter } from '../src/rateLimiter.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

let server;
let baseUrl;
let wsUrl;
let db;
let pubsub;
let wsHub;
let simulator;
let fanToken;
let adminToken;

before(async () => {
  db = createDatabase(':memory:');
  pubsub = await createPubSub('');
  const rateLimiter = new SlidingWindowRateLimiter({ maxRequests: 5, windowMs: 10_000 });
  simulator = createMatchSimulator({ db, pubsub, matchId: 'demo', intervalMs: 3000 });
  const simulators = new Map([['demo', simulator]]);

  const app = createApp({
    db,
    pubsub,
    simulators,
    rateLimiter,
    getWsClientCount: () => wsHub?.getClientCount() || 0,
  });

  server = http.createServer(app);
  wsHub = createWsHub({ server, db, pubsub });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/ws`;
});

after(async () => {
  simulator.stop();
  await wsHub.close();
  await pubsub.close();
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

async function apiJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('GET /api/health returns { status: "ok" }', async () => {
  const { status, data } = await apiJson('/api/health');
  assert.equal(status, 200);
  assert.equal(data.status, 'ok');
});

test('Auth signup enforces fan role and login works for fan and admin', async () => {
  const signup = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: 'testfan@example.com',
      password: 'password123',
      name: 'Test Fan',
      role: 'admin', // attempted privilege escalation must be ignored
    }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.role, 'fan');
  fanToken = signup.data.token;

  const dup = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: 'testfan@example.com',
      password: 'password123',
      name: 'Test Fan',
    }),
  });
  assert.equal(dup.status, 409);

  const badLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'testfan@example.com', password: 'wrongpassword' }),
  });
  assert.equal(badLogin.status, 401);

  const adminLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  adminToken = adminLogin.data.token;
});

test('POST /api/matches/demo/simulate is admin-only', async () => {
  const noAuth = await apiJson('/api/matches/demo/simulate', { method: 'POST', body: '{}' });
  assert.equal(noAuth.status, 401);

  const asFan = await apiJson('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: '{}',
  });
  assert.equal(asFan.status, 403);

  const asAdmin = await apiJson('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ runs: 4, extraType: null, isWicket: false }),
  });
  assert.equal(asAdmin.status, 201);
  assert.equal(asAdmin.data.ball.seq, 1);
  assert.equal(asAdmin.data.scoreboard.runs, 4);
  assert.equal(asAdmin.data.scoreboard.overs, '0.1');
});

test('GET /api/matches and balls?since=<seq> return sequenced deliveries', async () => {
  // Add 2 more balls
  await apiJson('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ runs: 2, extraType: null, isWicket: false }),
  });
  await apiJson('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ runs: 1, extraType: null, isWicket: false }),
  });

  const matches = await apiJson('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(matches.data.matches.some((m) => m.id === 'demo'));

  const since1 = await apiJson('/api/matches/demo/balls?since=1');
  assert.equal(since1.status, 200);
  assert.equal(since1.data.balls.length, 2);
  assert.deepEqual(
    since1.data.balls.map((b) => b.seq),
    [2, 3]
  );
});

test('WebSocket replays missed balls in order BEFORE live balls with no duplicates', async () => {
  const received = [];
  const ws = new WebSocket(`${wsUrl}?matchId=demo&since=1`);

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'ball') received.push(msg.seq);
  });

  await new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });

  // Wait briefly for replay of seq 2 and 3
  await new Promise((r) => setTimeout(r, 150));

  // Trigger live ball seq 4
  await apiJson('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ runs: 0, extraType: null, isWicket: false }),
  });

  await new Promise((r) => setTimeout(r, 150));
  ws.close();

  assert.deepEqual(received, [2, 3, 4]);
});

test('Predictions enforce locking, no duplicates, score 10/3/0, and update leaderboard', async () => {
  // Over 1 has already started (4 legal balls bowled) -> MUST be locked (409)
  const locked = await apiJson('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
  });
  assert.equal(locked.status, 409);

  // Over 2 is still open -> predict 6-10
  const okPred = await apiJson('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
  });
  assert.equal(okPred.status, 201);

  // Duplicate prediction for same over -> MUST fail (409)
  const dupPred = await apiJson('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }),
  });
  assert.equal(dupPred.status, 409);

  // Finish over 1 (2 more legal balls: 0, 0)
  for (let i = 0; i < 2; i += 1) {
    await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: 0, extraType: null, isWicket: false }),
    });
  }

  // Bowl over 2: 6 balls totaling 8 runs (bucket 6-10 -> exact hit = 10 pts!)
  const over2Runs = [2, 1, 0, 4, 1, 0];
  for (const r of over2Runs) {
    await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: r, extraType: null, isWicket: false }),
    });
  }

  const lb = await apiJson('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.data.leaderboard.length, 1);
  assert.equal(lb.data.leaderboard[0].points, 10);
  assert.equal(lb.data.leaderboard[0].exactHits, 1);
});

test('Chat enforces AI moderation (422) and rate limit (5 per 10s -> 429)', async () => {
  // Send abusive message -> 422
  const abusive = await apiJson('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'shut up you asshole' }),
  });
  assert.equal(abusive.status, 422);

  // Note: abusive message counted toward the rate limit window, so remaining allowed = 4
  const validStatuses = [];
  for (let i = 1; i <= 5; i += 1) {
    const res = await apiJson('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: `Great match ball ${i}!` }),
    });
    validStatuses.push(res.status);
  }
  assert.ok(validStatuses.includes(201));
  assert.ok(validStatuses.includes(429));
});

test('Ask the match returns exact grounded stats and refuses unanswerable questions', async () => {
  const scoreRes = await apiJson('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the current score?' }),
  });
  assert.equal(scoreRes.status, 200);
  // 4+2+1+0+0+0 + (2+1+0+4+1+0) = 15 runs, 0 wickets, 2.0 overs
  assert.match(scoreRes.data.answer, /15\/0/);
  assert.equal(scoreRes.data.grounded, true);

  const weatherRes = await apiJson('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What will the weather be tomorrow?' }),
  });
  assert.equal(weatherRes.status, 200);
  assert.equal(weatherRes.data.refused, true);
});
