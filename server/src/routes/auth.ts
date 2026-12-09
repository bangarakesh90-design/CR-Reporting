import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db/connection';
import { requireAuth, TOKEN_TTL } from '../middleware/auth';
import { getJwtSecret } from '../services/config';
import { passwordProblem } from '../services/validate';

const router = Router();

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
// Compared against when the e-mail is unknown so response time does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

interface AttemptRow { failures: number; locked_until: number }

function isLocked(email: string): boolean {
  const row = db.prepare('SELECT failures, locked_until FROM login_attempts WHERE email = ?').get(email) as AttemptRow | undefined;
  return !!row && row.locked_until > Date.now();
}

function recordFailure(email: string): void {
  const row = db.prepare('SELECT failures, locked_until FROM login_attempts WHERE email = ?').get(email) as AttemptRow | undefined;
  const failures = (row && row.locked_until <= Date.now() && row.failures >= MAX_FAILURES ? 0 : row?.failures ?? 0) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? Date.now() + LOCK_MS : 0;
  db.prepare(`
    INSERT INTO login_attempts (email, failures, locked_until) VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until
  `).run(email, failures, lockedUntil);
}

router.post('/login', (req: Request, res: Response): void => {
  const { email, password } = req.body as { email?: unknown; password?: unknown };

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password || password.length > 128) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }
  const key = email.trim().toLowerCase();

  if (isLocked(key)) {
    res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
    return;
  }

  const user = db.prepare(
    'SELECT id, name, email, password_hash, role, is_active, must_change_password FROM users WHERE email = ? COLLATE NOCASE'
  ).get(email.trim()) as { id: number; name: string; email: string; password_hash: string; role: string; is_active: number; must_change_password: number } | undefined;

  const passwordOk = bcrypt.compareSync(password, user ? user.password_hash : DUMMY_HASH);
  // Inactive accounts get the same answer as a wrong password so a correct password is never confirmed.
  if (!user || !passwordOk || !user.is_active) {
    recordFailure(key);
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  db.prepare('DELETE FROM login_attempts WHERE email = ?').run(key);

  const token = jwt.sign(
    { userId: user.id, email: user.email, role: user.role },
    getJwtSecret(),
    { expiresIn: TOKEN_TTL, algorithm: 'HS256' }
  );

  res.json({
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    mustChangePassword: !!user.must_change_password,
  });
});

router.put('/password', requireAuth, (req: Request, res: Response): void => {
  const { currentPassword, newPassword } = req.body as { currentPassword?: unknown; newPassword?: unknown };
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    res.status(400).json({ error: 'currentPassword and newPassword are required' });
    return;
  }
  const problem = passwordProblem(newPassword);
  if (problem) { res.status(400).json({ error: problem }); return; }
  if (newPassword === currentPassword) { res.status(400).json({ error: 'New password must differ from the current one' }); return; }

  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.userId) as { password_hash: string } | undefined;
  if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), req.user!.userId);
  res.json({ success: true });
});

export default router;
