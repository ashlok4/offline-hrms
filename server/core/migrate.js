import { loadConfig } from './config.js';
import { openDb, migrate } from './db.js';

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
migrate(db);
const n = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n;
console.log(`Migrated ${cfg.dbPath} (${n} tables)`);
db.close();
