import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const toInt = (val, fallback) => {
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
};

const toBool = (val, fallback) => {
  if (val === undefined || val === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(val).toLowerCase());
};

export const config = {
  port: toInt(process.env.PORT, 4000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  dbPath: process.env.DB_PATH || path.resolve(__dirname, '../data/krikbuzz.db'),
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  adminName: process.env.ADMIN_NAME || 'Match Admin',
  demoFanEmail: process.env.DEMO_FAN_EMAIL || 'fan@krikbuzz.live',
  demoFanPassword: process.env.DEMO_FAN_PASSWORD || 'fan123',
  demoFanName: process.env.DEMO_FAN_NAME || 'Rohit Fan',
  simEnabled: toBool(process.env.SIM_ENABLED, true),
  simIntervalMs: Math.min(toInt(process.env.SIM_INTERVAL_MS, 2500), 3000),
  demoOvers: toInt(process.env.DEMO_OVERS, 6),
  redisUrl: (process.env.REDIS_URL || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
  openRouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  openRouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
  instanceId: process.env.INSTANCE_ID || `node-${process.pid}`,
};

export function getActiveAiProvider() {
  if (config.geminiApiKey) return { name: 'gemini', model: config.geminiModel };
  if (config.groqApiKey) return { name: 'groq', model: config.groqModel };
  if (config.openRouterApiKey) return { name: 'openrouter', model: config.openRouterModel };
  return { name: 'grounded-local', model: 'deterministic-v1' };
}
