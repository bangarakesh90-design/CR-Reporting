// One-off: re-encrypts every stored Jira/GitHub token with a new ENCRYPTION_KEY.
//   OLD_ENCRYPTION_KEY=<current> NEW_ENCRYPTION_KEY=<new, 32+ chars> npx ts-node src/db/rotateKey.ts
// Back up data/db.sqlite* first. Afterwards set ENCRYPTION_KEY=<new> in server/.env and restart the server.
import crypto from 'crypto';
import db from './connection';
import { deriveKey } from '../services/crypto';

const oldKey = process.env.OLD_ENCRYPTION_KEY;
const newKey = process.env.NEW_ENCRYPTION_KEY;
if (!oldKey || !newKey || newKey.length < 32 || oldKey === newKey) {
  console.error('Set OLD_ENCRYPTION_KEY and a different NEW_ENCRYPTION_KEY (32+ characters).');
  process.exit(1);
}

const decryptWith = (key: Buffer, text: string): string => {
  const [ivHex, encHex] = text.split(':');
  const d = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(ivHex, 'hex'));
  return Buffer.concat([d.update(Buffer.from(encHex, 'hex')), d.final()]).toString('utf8');
};
const encryptWith = (key: Buffer, text: string): string => {
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-cbc', key, iv);
  return iv.toString('hex') + ':' + Buffer.concat([c.update(text, 'utf8'), c.final()]).toString('hex');
};

const from = deriveKey(oldKey);
const to = deriveKey(newKey);
const rows = db.prepare('SELECT id, jira_token, github_pat FROM projects').all() as Array<{ id: number; jira_token: string; github_pat: string }>;

// Decrypt everything first so a bad old key aborts before anything is written.
const updates = rows.map(r => ({
  id: r.id,
  jira: r.jira_token ? encryptWith(to, decryptWith(from, r.jira_token)) : '',
  github: r.github_pat ? encryptWith(to, decryptWith(from, r.github_pat)) : '',
}));

db.exec('BEGIN');
try {
  const stmt = db.prepare('UPDATE projects SET jira_token = ?, github_pat = ? WHERE id = ?');
  for (const u of updates) stmt.run(u.jira, u.github, u.id);
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}
console.log(`Re-encrypted ${updates.length} project(s). Now set ENCRYPTION_KEY to the new value in server/.env.`);
