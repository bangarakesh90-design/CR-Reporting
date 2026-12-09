import { Request, Response, NextFunction } from 'express';
import db from '../db/connection';

/** Superusers see every project; everyone else only the projects assigned to them. */
export function hasProjectAccess(userId: number, role: string, projectId: number): boolean {
  if (role === 'superuser') return true;
  const access = db.prepare('SELECT 1 FROM user_projects WHERE user_id = ? AND project_id = ?').get(userId, projectId);
  return !!access;
}

/** Route guard for `/:id/...` project routes. Use after requireAuth. */
export function requireProjectAccess(req: Request, res: Response, next: NextFunction): void {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    res.status(400).json({ error: 'Invalid project ID' });
    return;
  }
  const user = req.user;
  if (!user || !hasProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  next();
}
