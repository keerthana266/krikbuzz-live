import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { config } from './config.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';

/**
 * Pub/Sub event bus for WebSocket fan-out.
 * - Uses Redis pub/sub when REDIS_URL is configured (G1: scales horizontally across multiple WS instances).
 * - Falls back seamlessly to in-memory EventEmitter for zero-config single-instance mode.
 */
export async function createPubSub(redisUrl = config.redisUrl) {
  const localBus = new EventEmitter();
  localBus.setMaxListeners(0);

  if (!redisUrl) {
    return {
      mode: 'memory',
      async publish(matchId, event) {
        localBus.emit(matchId, event);
      },
      async subscribe(matchId, handler) {
        localBus.on(matchId, handler);
        return () => localBus.off(matchId, handler);
      },
      async close() {
        localBus.removeAllListeners();
      },
    };
  }

  const pub = new Redis(redisUrl, { maxRetriesPerRequest: 3, lazyConnect: true });
  const sub = new Redis(redisUrl, { maxRetriesPerRequest: 3, lazyConnect: true });

  await Promise.all([pub.connect(), sub.connect()]);
  await sub.psubscribe(`${CHANNEL_PREFIX}*`);

  sub.on('pmessage', (_pattern, channel, message) => {
    const matchId = channel.slice(CHANNEL_PREFIX.length);
    try {
      const event = JSON.parse(message);
      localBus.emit(matchId, event);
    } catch {
      // Ignore malformed pub/sub message
    }
  });

  return {
    mode: 'redis',
    async publish(matchId, event) {
      await pub.publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(event));
    },
    async subscribe(matchId, handler) {
      localBus.on(matchId, handler);
      return () => localBus.off(matchId, handler);
    },
    async close() {
      localBus.removeAllListeners();
      await Promise.allSettled([pub.quit(), sub.quit()]);
    },
  };
}
