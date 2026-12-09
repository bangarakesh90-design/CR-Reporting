import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import db from '../db/connection';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { isEmail, isId, isRole, passwordProblem } from '../services/validate';

const router = Router();

// GET /api/users — list all users (superuser only)
router.get('/', requireAuth, requireRole('superuser'), (_req: Request, res: Response): void => {
  const users = db.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at,
           GROUP_CONCAT(p.name, ', ') as projects,
           GROUP_CONCAT(p.id, ',') as project_ids
    FROM users u
    LEFT JOIN user_projects up ON up.user_id = u.id
    LEFT JOIN projects p ON p.id = up.project_id
    GROUP BY u.id
    ORDER BY u.name
  `).all();

  res.json(users);
});

// POST /api/users — create user (superuser only)
router.post('/', requireAuth, requireRole('superuser'), (req: Request, res: Response): void => {
  const { name, email, password, role, projectIds } = req.body as {
    name?: string; email?: string; password?: string;
    role?: string; projectIds?: number[];
  };

  if (!name || !email || !password || !role) {
    res.status(400).json({ error: 'name, email, password, and role are required' });
    return;
  }
  if (typeof name !== 'string' || name.length > 100 || !isEmail(email)) {
    res.status(400).json({ error: 'A valid name and email are required' });
    return;
  }
  const problem = passwordProblem(password);
  if (problem) { res.status(400).json({ error: problem }); return; }

  if (!['superuser', 'admin'].includes(role)) {
    res.status(400).json({ error: 'Invalid role' });
    return;
  }
  if (Array.isArray(projectIds) && !projectIds.every(isId)) {
    res.status(400).json({ error: 'Invalid project list' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Email already in use' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  // New accounts get a temporary password chosen by the superuser, so the user must replace it at first login.
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, is_active, must_change_password)
    VALUES (?, ?, ?, ?, 1, 1)
  `).run(name, email, hash, role) as { lastInsertRowid: number };

  const newUserId = result.lastInsertRowid;

  if (Array.isArray(projectIds) && projectIds.length > 0) {
    const insertProject = db.prepare('INSERT OR IGNORE INTO user_projects (user_id, project_id) VALUES (?, ?)');
    for (const pid of projectIds) {
      insertProject.run(newUserId, pid);
    }
  }

  res.status(201).json({ id: newUserId, name, email, role });
});

// PUT /api/users/:id — update user (superuser only)
router.put('/:id', requireAuth, requireRole('superuser'), (req: Request, res: Response): void => {
  const userId = Number(req.params.id);
  const { name, email, role, isActive, projectIds, password } = req.body as {
    name?: string; email?: string; role?: string;
    isActive?: boolean; projectIds?: number[]; password?: string;
  };

  const user = db.prepare('SELECT id, role, is_active FROM users WHERE id = ?').get(userId) as { id: number; role: string; is_active: number } | undefined;
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  if (email !== undefined && !isEmail(email)) { res.status(400).json({ error: 'Invalid email' }); return; }
  if (name !== undefined && (typeof name !== 'string' || name.length > 100)) { res.status(400).json({ error: 'Invalid name' }); return; }
  if (role !== undefined && (!isRole(role) || role === 'viewer')) { res.status(400).json({ error: 'Invalid role' }); return; }
  if (password) {
    const problem = passwordProblem(password);
    if (problem) { res.status(400).json({ error: problem }); return; }
  }
  if (Array.isArray(projectIds) && !projectIds.every(isId)) { res.status(400).json({ error: 'Invalid project list' }); return; }

  // Never leave the system without an active superuser.
  const losesSuperuser = user.role === 'superuser' && user.is_active === 1 && ((role !== undefined && role !== 'superuser') || isActive === false);
  if (losesSuperuser) {
    const others = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'superuser' AND is_active = 1 AND id != ?").get(userId) as { n: number }).n;
    if (others === 0) { res.status(400).json({ error: 'At least one active superuser is required' }); return; }
  }

  if (name || email || password || role !== undefined || isActive !== undefined) {
    const updates: string[] = [];
    const values: unknown[] = [];

    if (name) { updates.push('name = ?'); values.push(name); }
    if (email) { updates.push('email = ?'); values.push(email); }
    if (role) { updates.push('role = ?'); values.push(role); }
    if (isActive !== undefined) { updates.push('is_active = ?'); values.push(isActive ? 1 : 0); }
    if (password) { updates.push('password_hash = ?'); values.push(bcrypt.hashSync(password, 10)); updates.push('must_change_password = 1'); }

    if (updates.length > 0) {
      values.push(userId);
      db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    }
  }

  if (Array.isArray(projectIds)) {
    db.prepare('DELETE FROM user_projects WHERE user_id = ?').run(userId);
    const insertProject = db.prepare('INSERT OR IGNORE INTO user_projects (user_id, project_id) VALUES (?, ?)');
    for (const pid of projectIds) {
      insertProject.run(userId, pid);
    }
  }

  res.json({ success: true });
});

export default router;
