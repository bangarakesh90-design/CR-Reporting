import bcrypt from 'bcryptjs';
import db from './connection';
import { passwordProblem } from '../services/validate';

const LEGACY_DEFAULT_PASSWORD = 'Admin@123';

/**
 * Creates the first superuser only when no user exists, from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
 * The account must change that password on first login. Any account still using the old built-in
 * default password is flagged the same way.
 */
export function ensureDefaultAdmin(): void {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;

  if (count === 0) {
    const email = process.env.SEED_ADMIN_EMAIL;
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!email || !password || passwordProblem(password)) {
      console.warn('[SEED] No users exist. Set SEED_ADMIN_EMAIL and a strong SEED_ADMIN_PASSWORD in server/.env, then restart.');
      return;
    }
    db.prepare(`
      INSERT INTO users (name, email, password_hash, role, is_active, must_change_password)
      VALUES (?, ?, ?, 'superuser', 1, 1)
    `).run('Super Admin', email, bcrypt.hashSync(password, 10));
    console.log(`[SEED] Created first SuperUser: ${email} (password change required at first login)`);
    return;
  }

  const legacy = db.prepare('SELECT id, password_hash FROM users WHERE must_change_password = 0').all() as Array<{ id: number; password_hash: string }>;
  for (const user of legacy) {
    if (bcrypt.compareSync(LEGACY_DEFAULT_PASSWORD, user.password_hash)) {
      db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(user.id);
      console.warn(`[SECURITY] User ${user.id} still uses the old default password and must change it at next login.`);
    }
  }
}

export function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('superuser', 'admin', 'viewer')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      jira_base_url TEXT NOT NULL DEFAULT '',
      jira_project_key TEXT NOT NULL DEFAULT '',
      jira_token TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_projects (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, project_id)
    );

    CREATE TABLE IF NOT EXISTS jira_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      cache_date TEXT NOT NULL,
      data TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(project_id, cache_date)
    );

    CREATE TABLE IF NOT EXISTS ticket_etas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      eta TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(project_id, item_id)
    );
  `);

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN jira_email TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN ado_org_url TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN ado_project TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN ado_pat TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN ado_repo TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN ado_pr_members TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN jira_assignees TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN project_type TEXT NOT NULL DEFAULT 'scrum'`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN report_statuses TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN team_availability TEXT NOT NULL DEFAULT '{}'`);
  } catch {}


  try {
    db.exec(`ALTER TABLE projects ADD COLUMN github_owner TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN github_pat TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN github_repos TEXT NOT NULL DEFAULT ''`);
  } catch {}

  try {
    db.exec(`ALTER TABLE projects ADD COLUMN github_people TEXT NOT NULL DEFAULT ''`);
  } catch {}


  try {
    db.exec(`ALTER TABLE projects ADD COLUMN jira_github_mappings TEXT NOT NULL DEFAULT '{}'`);
  } catch {}

  try {
    db.exec(`ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0`);
  } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS login_attempts (
      email TEXT PRIMARY KEY,
      failures INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0
    );
  `);

  ensureDefaultAdmin();
  console.log('[DB] Migrations complete');
}
