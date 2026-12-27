import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../db.js';
import { signToken, sanitizeUser, requireAuth } from '../auth.js';

const signupSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().trim().min(1, 'Name is required').max(60),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export function createAuthRouter({ db }) {
  const router = Router();

  router.post('/signup', (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup payload' });
    }

    const email = parsed.data.email.toLowerCase();
    const { password, name } = parsed.data;

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = `usr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    // Always enforce role = 'fan' on public signup (server-side role protection)
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(userId, email, name, hashPassword(password), 'fan', now);

    const userRow = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(userId);
    const user = sanitizeUser(userRow);
    const token = signToken(user);

    return res.status(201).json({ token, user });
  });

  router.post('/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login payload' });
    }

    const email = parsed.data.email.toLowerCase();
    const { password } = parsed.data;

    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = sanitizeUser(userRow);
    const token = signToken(user);

    return res.status(200).json({ token, user });
  });

  router.get('/me', requireAuth, (req, res) => {
    const userRow = db
      .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
      .get(req.user.id);
    if (!userRow) {
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.json({ user: sanitizeUser(userRow) });
  });

  return router;
}
