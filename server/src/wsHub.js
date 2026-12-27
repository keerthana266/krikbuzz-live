import { WebSocketServer, WebSocket } from 'ws';
import { formatBallRow } from './db.js';
import { getMatchStateSnapshot } from './matchStore.js';

/**
 * WebSocket Hub with guaranteed ordered replay-before-live transition.
 * Supports /ws?matchId=<id>&since=<seq>
 */
export function createWsHub({ server, db, pubsub }) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  /** @type {Map<string, Set<object>>} */
  const rooms = new Map();
  /** @type {Map<string, Function>} */
  const roomUnsubs = new Map();

  function safeSend(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  async function ensureRoomSubscription(matchId) {
    if (roomUnsubs.has(matchId)) return;
    const unsub = await pubsub.subscribe(matchId, (event) => {
      const clients = rooms.get(matchId);
      if (!clients || clients.size === 0) return;

      const serialized = JSON.stringify(event);
      for (const client of clients) {
        if (client.replaying) {
          client.pendingLive.push(event);
          continue;
        }
        if (event.type === 'ball') {
          if (event.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = event.seq;
        }
        safeSend(client.ws, serialized);
      }
    });
    roomUnsubs.set(matchId, unsub);
  }

  function cleanupClient(client) {
    const clients = rooms.get(client.matchId);
    if (!clients) return;
    clients.delete(client);
    if (clients.size === 0) {
      rooms.delete(client.matchId);
      const unsub = roomUnsubs.get(client.matchId);
      if (unsub) {
        unsub();
        roomUnsubs.delete(client.matchId);
      }
    }
  }

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const parsedSince = rawSince === null || rawSince === '' ? 0 : Number.parseInt(rawSince, 10);
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;

    const matchExists = db.prepare('SELECT id, last_seq FROM matches WHERE id = ?').get(matchId);
    if (!matchExists) {
      safeSend(ws, { type: 'error', error: `Match '${matchId}' not found` });
      ws.close(1008, 'Match not found');
      return;
    }

    const client = {
      ws,
      matchId,
      lastSentSeq: since,
      replaying: true,
      pendingLive: [],
      isAlive: true,
    };

    if (!rooms.has(matchId)) {
      rooms.set(matchId, new Set());
    }
    rooms.get(matchId).add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => cleanupClient(client));
    ws.on('error', () => cleanupClient(client));

    // Step 1: Subscribe FIRST and buffer any concurrent live events during replay
    await ensureRoomSubscription(matchId);

    // Step 2: Query every missed ball strictly in ascending seq order
    const missedRows = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, since);

    safeSend(ws, {
      type: 'connected',
      matchId,
      since,
      replaying: missedRows.length,
      serverTime: Date.now(),
    });

    // Step 3: Replay every missed ball in strict seq order BEFORE any live ball
    for (const row of missedRows) {
      if (ws.readyState !== WebSocket.OPEN) {
        cleanupClient(client);
        return;
      }
      const ball = formatBallRow(row);
      if (ball.seq > client.lastSentSeq) {
        client.lastSentSeq = ball.seq;
        safeSend(ws, ball);
      }
    }

    // Also push current authoritative scoreboard snapshot so reconnecting UI is 100% synced
    const snapshot = getMatchStateSnapshot(db, matchId);
    safeSend(ws, {
      type: 'replay_complete',
      matchId,
      lastSeq: client.lastSentSeq,
      replayedCount: missedRows.length,
      scoreboard: snapshot,
      serverTime: Date.now(),
    });

    // Step 4: Drain buffered live events in order, deduplicating by seq
    const buffered = client.pendingLive;
    client.pendingLive = [];
    for (const event of buffered) {
      if (ws.readyState !== WebSocket.OPEN) {
        cleanupClient(client);
        return;
      }
      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      safeSend(ws, event);
    }

    // Step 5: Switch to live fan-out
    client.replaying = false;

    // Allow client ping/subscribe messages gracefully
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ping') {
          safeSend(ws, { type: 'pong', serverTime: Date.now() });
        }
      } catch {
        // Ignore non-JSON frames
      }
    });
  });

  // Keep-alive heartbeat to detect dropped mobile connections
  const heartbeat = setInterval(() => {
    for (const clients of rooms.values()) {
      for (const client of clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          cleanupClient(client);
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          cleanupClient(client);
        }
      }
    }
  }, 25_000);

  return {
    getClientCount(matchId) {
      if (matchId) return rooms.get(matchId)?.size || 0;
      let total = 0;
      for (const clients of rooms.values()) total += clients.size;
      return total;
    },
    async close() {
      clearInterval(heartbeat);
      for (const unsub of roomUnsubs.values()) unsub();
      roomUnsubs.clear();
      rooms.clear();
      await new Promise((resolve) => wss.close(resolve));
    },
  };
}
