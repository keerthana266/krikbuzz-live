/**
 * Load verification script:
 * Connects 50 concurrent WebSocket clients to /ws?matchId=demo,
 * triggers a live ball via admin POST /api/matches/demo/simulate,
 * and asserts EVERY client receives the ball within 1,000 ms!
 */
import WebSocket from 'ws';

const BASE_URL = process.env.LOAD_BASE_URL || 'http://127.0.0.1:4000';
const WS_URL = process.env.LOAD_WS_URL || 'ws://127.0.0.1:4000/ws';
const CLIENT_COUNT = Number.parseInt(process.env.LOAD_CLIENTS || '50', 10);
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

async function main() {
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (!loginRes.ok) throw new Error(`Admin login failed (${loginRes.status})`);
  const { token } = await loginRes.json();

  const matchRes = await fetch(`${BASE_URL}/api/matches/demo`);
  const { match } = await matchRes.json();
  const startSeq = match.lastSeq;

  console.log(`Connecting ${CLIENT_COUNT} WebSocket clients to ${WS_URL}?matchId=demo&since=${startSeq}...`);

  const sockets = [];
  const receivedTimestamps = Array.from({ length: CLIENT_COUNT }, () => new Map());
  let triggerTime = 0;

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_URL}?matchId=demo&since=${startSeq}`);
        sockets.push(ws);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ball' && msg.seq > startSeq) {
            if (!receivedTimestamps[idx].has(msg.seq)) {
              receivedTimestamps[idx].set(msg.seq, Date.now());
            }
          }
        });
        ws.on('open', resolve);
        ws.on('error', reject);
      });
    })
  );

  // Allow replay_complete frames to settle
  await new Promise((r) => setTimeout(r, 250));

  triggerTime = Date.now();
  const simRes = await fetch(`${BASE_URL}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ runs: 6, extraType: null, isWicket: false }),
  });
  if (!simRes.ok) throw new Error(`Simulate failed (${simRes.status})`);
  const { ball } = await simRes.json();
  const targetSeq = ball.seq;

  // Wait up to 2s for all clients to receive the ball
  const deadline = Date.now() + 2000;
  const countReceived = () =>
    receivedTimestamps.filter((m) => m.has(targetSeq)).length;

  while (countReceived() < CLIENT_COUNT && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }

  for (const ws of sockets) ws.close();

  const latencies = receivedTimestamps
    .filter((m) => m.has(targetSeq))
    .map((m) => m.get(targetSeq) - triggerTime)
    .sort((a, b) => a - b);
  const maxLatency = latencies[latencies.length - 1] ?? Infinity;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? Infinity;

  console.log(`\nLoad Test Results (target seq #${targetSeq})`);
  console.log(`  Delivered : ${latencies.length} / ${CLIENT_COUNT}`);
  console.log(`  p50       : ${latencies[Math.floor(latencies.length * 0.5)]} ms`);
  console.log(`  p95       : ${p95} ms`);
  console.log(`  max       : ${maxLatency} ms`);

  if (latencies.length !== CLIENT_COUNT) {
    console.error(`FAIL: Only ${latencies.length}/${CLIENT_COUNT} clients received the ball.`);
    process.exit(1);
  }
  if (maxLatency > 1000) {
    console.error(`FAIL: Max latency ${maxLatency} ms exceeded 1000 ms SLA.`);
    process.exit(1);
  }
  console.log('PASS: All 50 clients received the live ball well under 1 second!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
