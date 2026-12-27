import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { isOverLockedForPrediction } from '../cricketEngine.js';
import { getMatchStateSnapshot, getLeaderboard, getUserPredictions } from '../matchStore.js';

const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export function createPredictionsRouter({ db }) {
  const router = Router();

  router.post('/:id/predictions', requireAuth, (req, res) => {
    const matchId = req.params.id;
    const state = getMatchStateSnapshot(db, matchId);
    if (!state) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }

    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Prediction requires { innings, over, bucket } where bucket is 0-5, 6-10, or 11+.',
      });
    }

    const { innings, over, bucket } = parsed.data;
    const lock = isOverLockedForPrediction(state, innings, over);
    if (lock.locked) {
      return res.status(409).json({ error: lock.reason });
    }

    const id = `pred-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    try {
      db.prepare(`
        INSERT INTO predictions (id, match_id, cycle, innings, over_num, user_id, bucket, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, matchId, state.cycle, innings, over, req.user.id, bucket, now);
    } catch (err) {
      if (String(err.message).includes('UNIQUE constraint failed')) {
        return res.status(409).json({
          error: `You have already submitted a prediction for innings ${innings}, over ${over}.`,
        });
      }
      throw err;
    }

    return res.status(201).json({
      prediction: {
        id,
        matchId,
        cycle: state.cycle,
        innings,
        over,
        userId: req.user.id,
        bucket,
        scored: false,
        createdAt: now,
      },
    });
  });

  router.get('/:id/predictions/me', requireAuth, (req, res) => {
    const matchId = req.params.id;
    const state = getMatchStateSnapshot(db, matchId);
    if (!state) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }
    const predictions = getUserPredictions(db, matchId, req.user.id, state.cycle);
    return res.json({ matchId, cycle: state.cycle, predictions });
  });

  router.get('/:id/leaderboard', (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }
    return res.json({
      matchId,
      leaderboard: getLeaderboard(db, matchId),
    });
  });

  return router;
}
