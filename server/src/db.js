import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { config } from './config.js';

export const TEAMS = {
  IND: {
    code: 'IND',
    name: 'India',
    shortName: 'IND',
    color: '#2563eb',
    players: [
      'Rohit Sharma',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Kuldeep Yadav',
      'Mohammed Siraj',
    ],
    bowlers: ['Jasprit Bumrah', 'Arshdeep Singh', 'Hardik Pandya', 'Kuldeep Yadav', 'Ravindra Jadeja'],
  },
  AUS: {
    code: 'AUS',
    name: 'Australia',
    shortName: 'AUS',
    color: '#eab308',
    players: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: ['Mitchell Starc', 'Pat Cummins', 'Josh Hazlewood', 'Adam Zampa', 'Glenn Maxwell'],
  },
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function createDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'T20',
      venue TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'live',
      team_a_code TEXT NOT NULL,
      team_a_name TEXT NOT NULL,
      team_b_code TEXT NOT NULL,
      team_b_name TEXT NOT NULL,
      total_overs INTEGER NOT NULL DEFAULT 6,
      toss TEXT NOT NULL,
      current_cycle INTEGER NOT NULL DEFAULT 1,
      last_seq INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      batting_team TEXT NOT NULL,
      bowling_team TEXT NOT NULL,
      batsman TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      runs_off_bat INTEGER NOT NULL DEFAULT 0,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      total_runs INTEGER NOT NULL DEFAULT 0,
      is_legal INTEGER NOT NULL DEFAULT 1,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_batsman TEXT,
      summary TEXT NOT NULL,
      commentary TEXT NOT NULL,
      ai_generated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, innings, over_num);

    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
      over_num INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
      points_awarded INTEGER,
      actual_runs INTEGER,
      actual_bucket TEXT,
      scored_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, innings, over_num, user_id),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(match_id, cycle, innings, over_num);
    CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions(match_id, user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
      batting_team TEXT NOT NULL,
      score_text TEXT NOT NULL,
      headline TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, innings),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );
  `);

  seedDefaults(db);
  return db;
}

function seedDefaults(db) {
  const now = new Date().toISOString();

  // Seed admin user
  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(config.adminEmail.toLowerCase());
  if (!existingAdmin) {
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'usr-admin',
      config.adminEmail.toLowerCase(),
      config.adminName,
      hashPassword(config.adminPassword),
      'admin',
      now
    );
  }

  // Seed demo fan user
  const existingFan = db.prepare('SELECT id FROM users WHERE email = ?').get(config.demoFanEmail.toLowerCase());
  if (!existingFan) {
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'usr-demo-fan',
      config.demoFanEmail.toLowerCase(),
      config.demoFanName,
      hashPassword(config.demoFanPassword),
      'fan',
      now
    );
  }

  // Seed always-live demo match with id "demo"
  const existingDemo = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  if (!existingDemo) {
    db.prepare(`
      INSERT INTO matches (
        id, title, format, venue, status,
        team_a_code, team_a_name, team_b_code, team_b_name,
        total_overs, toss, current_cycle, last_seq, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'demo',
      'India vs Australia · Live Thriller',
      'T20 Express',
      'Wankhede Stadium, Mumbai',
      'live',
      TEAMS.IND.code,
      TEAMS.IND.name,
      TEAMS.AUS.code,
      TEAMS.AUS.name,
      config.demoOvers,
      'India won the toss and elected to bat first',
      1,
      0,
      1,
      now,
      now
    );
  }
}

export function formatBallRow(row) {
  if (!row) return null;
  return {
    type: 'ball',
    seq: row.seq,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runsOffBat: row.runs_off_bat,
    runs: row.runs_off_bat,
    extras: row.extras,
    extraType: row.extra_type || null,
    totalRuns: row.total_runs,
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type || null,
    dismissedBatsman: row.dismissed_batsman || null,
    summary: row.summary,
    commentary: row.commentary,
    aiGenerated: Boolean(row.ai_generated),
    timestamp: row.created_at,
  };
}
