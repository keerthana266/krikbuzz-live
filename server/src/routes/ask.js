import { Router } from 'express';
import { z } from 'zod';
import { getMatchStateSnapshot, getCycleBalls } from '../matchStore.js';
import { askMatch } from '../aiService.js';

const askSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(300, 'Question is too long'),
});

export function createAskRouter({ db }) {
  const router = Router();

  router.post('/:id/ask', async (req, res) => {
    const matchId = req.params.id;
    const state = getMatchStateSnapshot(db, matchId);
    if (!state) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }

    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Question is required.' });
    }

    const cycleBalls = getCycleBalls(db, matchId, state.cycle);
    const result = await askMatch(parsed.data.question, state, cycleBalls);

    return res.json({
      matchId,
      question: parsed.data.question,
      answer: result.answer,
      grounded: result.grounded,
      refused: Boolean(result.refused),
      provider: result.provider,
      asOfSeq: state.lastSeq,
    });
  });

  return router;
}
