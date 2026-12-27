import { Router } from 'express';
import { z } from 'zod';
import { formatBallRow } from '../db.js';
import { getMatchStateSnapshot } from '../matchStore.js';
import { requireAuth, requireRole } from '../auth.js';

const simulateSchema = z
  .object({
    action: z.enum(['ball', 'pause', 'resume', 'reset']).optional(),
    runs: z.number().int().min(0).max(6).optional(),
    extras: z.number().int().min(1).max(5).optional(),
    extraType: z.enum(['wide', 'no-ball', 'bye', 'leg-bye']).nullable().optional(),
    isWicket: z.boolean().optional(),
    wicketType: z.enum(['caught', 'bowled', 'lbw', 'run out', 'stumped']).optional(),
    count: z.number().int().min(1).max(12).optional(),
  })
  .optional();

export function createMatchesRouter({ db, simulators }) {
  const router = Router();

  router.get('/', (_req, res) => {
    const rows = db.prepare('SELECT id FROM matches ORDER BY is_demo DESC, created_at ASC').all();
    const matches = rows.map((r) => getMatchStateSnapshot(db, r.id)).filter(Boolean);
    return res.json({ matches });
  });

  router.get('/:id', (req, res) => {
    const snapshot = getMatchStateSnapshot(db, req.params.id);
    if (!snapshot) {
      return res.status(404).json({ error: `Match '${req.params.id}' not found.` });
    }
    return res.json({ match: snapshot });
  });

  router.get('/:id/balls', (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id, last_seq FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }

    const rawSince = req.query.since;
    let since = 0;
    if (rawSince !== undefined && rawSince !== '') {
      const parsed = Number.parseInt(String(rawSince), 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return res.status(400).json({ error: 'Query param "since" must be a non-negative integer.' });
      }
      since = parsed;
    }

    const rows = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, since);

    return res.json({
      matchId,
      since,
      lastSeq: match.last_seq,
      balls: rows.map(formatBallRow),
    });
  });

  // Admin-only endpoint: POST /api/matches/:id/simulate
  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }

    const simulator = simulators.get(matchId);
    if (!simulator) {
      return res.status(404).json({ error: `No simulator registered for match '${matchId}'.` });
    }

    const parsed = simulateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid simulate payload' });
    }

    const body = parsed.data || {};
    const action = body.action || 'ball';

    if (action === 'pause') {
      simulator.pause();
      return res.json({ status: 'paused', matchId });
    }
    if (action === 'resume') {
      simulator.resume();
      return res.json({ status: 'running', matchId });
    }
    if (action === 'reset') {
      const scoreboard = await simulator.startNewCycle();
      return res.json({ status: 'reset', matchId, scoreboard });
    }

    const count = body.count || 1;
    const override = {};
    if (body.runs !== undefined) override.runs = body.runs;
    if (body.extras !== undefined) override.extras = body.extras;
    if (body.extraType !== undefined) override.extraType = body.extraType;
    if (body.isWicket !== undefined) override.isWicket = body.isWicket;
    if (body.wicketType !== undefined) override.wicketType = body.wicketType;

    const results = [];
    for (let i = 0; i < count; i += 1) {
      const result = await simulator.bowlNextBall(override);
      if (result) results.push(result);
    }

    if (results.length === 0) {
      return res.status(409).json({ error: 'Simulator is busy or match completed. Try again.' });
    }

    const last = results[results.length - 1];
    return res.status(201).json({
      matchId,
      simulatedCount: results.length,
      ball: last.ball,
      balls: results.map((r) => r.ball),
      scoreboard: last.scoreboard,
    });
  });

  return router;
}
