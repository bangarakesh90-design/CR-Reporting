import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import db from '../db/connection';
import { getJwtSecret } from '../services/config';

export interface AuthPayload {
  userId: number;
  email: string;
  role: 'superuser' | 'admin' | 'viewer';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export const TOKEN_TTL = '2h';

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  let payload: AuthPayload;
  try {
    payload = jwt.verify(header.slice(7), getJwtSecret(), { algorithms: ['HS256'] }) as AuthPayload;
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  // The token only identifies the user; role and status always come from the database so that
  // deactivating or demoting an account takes effect immediately.
  const row = db.prepare('SELECT id, email, role, is_active, must_change_password FROM users WHERE id = ?').get(Number(payload.userId)) as
    { id: number; email: string; role: AuthPayload['role']; is_active: number; must_change_password: number } | undefined;
  if (!row || !row.is_active) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  if (row.must_change_password && !req.originalUrl.startsWith('/api/auth/password')) {
    res.status(403).json({ error: 'Password change required', code: 'PASSWORD_CHANGE_REQUIRED' });
    return;
  }

  req.user = { userId: row.id, email: row.email, role: row.role };
  next();
}
