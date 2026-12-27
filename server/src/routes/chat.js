import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { moderateChatMessage } from '../aiService.js';

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message text is required').max(400, 'Message must be 400 characters or fewer'),
});

export function createChatRouter({ db, pubsub, rateLimiter }) {
  const router = Router();

  router.get('/:id/chat', (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }

    const rows = db
      .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT 60')
      .all(matchId)
      .reverse();

    return res.json({
      matchId,
      messages: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        userId: r.user_id,
        userName: r.user_name,
        userRole: r.user_role,
        text: r.text,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/:id/chat', requireAuth, async (req, res) => {
    const matchId = req.params.id;
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found.` });
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message.' });
    }

    // M5: Sliding window rate limit (5 messages per 10 seconds per user)
    const rate = rateLimiter.check(`${matchId}:${req.user.id}`);
    if (!rate.allowed) {
      res.set('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)));
      return res.status(429).json({
        error: 'Rate limit exceeded: max 5 messages per 10 seconds.',
        retryAfterMs: rate.retryAfterMs,
      });
    }

    // M5: AI Moderation blocking abuse with HTTP 422
    const mod = await moderateChatMessage(parsed.data.text);
    if (!mod.allowed) {
      return res.status(422).json({
        error: 'Message blocked by moderation.',
        reason: mod.reason || 'Abusive or inappropriate content is not permitted.',
      });
    }

    const message = {
      id: `msg-${crypto.randomUUID()}`,
      matchId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text: parsed.data.text,
      createdAt: new Date().toISOString(),
    };

    db.prepare(`
      INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      message.id,
      message.matchId,
      message.userId,
      message.userName,
      message.userRole,
      message.text,
      message.createdAt
    );

    await pubsub.publish(matchId, {
      type: 'chat',
      matchId,
      message,
    });

    return res.status(201).json({ message, remainingInWindow: rate.remaining });
  });

  return router;
}
