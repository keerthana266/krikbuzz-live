import http from 'node:http';
import { config, getActiveAiProvider } from './config.js';
import { createDatabase } from './db.js';
import { createPubSub } from './pubsub.js';
import { createWsHub } from './wsHub.js';
import { createMatchSimulator } from './simulator.js';
import { SlidingWindowRateLimiter } from './rateLimiter.js';
import { createApp } from './app.js';

async function main() {
  const db = createDatabase(config.dbPath);
  const pubsub = await createPubSub(config.redisUrl);
  const rateLimiter = new SlidingWindowRateLimiter({ maxRequests: 5, windowMs: 10_000 });

  const simulators = new Map();
  const demoSimulator = createMatchSimulator({
    db,
    pubsub,
    matchId: 'demo',
    intervalMs: config.simIntervalMs,
  });
  simulators.set('demo', demoSimulator);

  let wsHub = null;
  const app = createApp({
    db,
    pubsub,
    simulators,
    rateLimiter,
    getWsClientCount: () => (wsHub ? wsHub.getClientCount() : 0),
  });

  const server = http.createServer(app);
  wsHub = createWsHub({ server, db, pubsub });

  await new Promise((resolve) => {
    server.listen(config.port, config.host, resolve);
  });

  if (config.simEnabled) {
    demoSimulator.start();
  }

  const ai = getActiveAiProvider();
  console.log(`
  🏏 Krikbuzz Live Server (${config.instanceId})
  ───────────────────────────────────────────────────
  HTTP API   : http://localhost:${config.port}/api/health
  WebSocket  : ws://localhost:${config.port}/ws?matchId=demo&since=0
  Pub/Sub    : ${pubsub.mode}${config.redisUrl ? ' (Redis)' : ' (In-memory)'}
  AI Engine  : ${ai.name} (${ai.model})
  Simulator  : ${config.simEnabled ? `ON (${config.simIntervalMs}ms/ball)` : 'OFF'}
  Admin Login: ${config.adminEmail} / ${config.adminPassword}
  Fan Login  : ${config.demoFanEmail} / ${config.demoFanPassword}
  `);

  const shutdown = async () => {
    console.log('\n[server] Shutting down gracefully...');
    demoSimulator.stop();
    await wsHub.close();
    await pubsub.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
