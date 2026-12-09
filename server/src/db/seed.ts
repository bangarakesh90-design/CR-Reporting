import db from './connection';
import { ensureDefaultAdmin, runMigrations } from './migrate';

runMigrations();
ensureDefaultAdmin();
console.log('[SEED] Default user check complete');

process.exit(0);
