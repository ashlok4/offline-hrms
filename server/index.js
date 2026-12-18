import { loadConfig } from './core/config.js';
import { openDb, migrate } from './core/db.js';
import { createApp } from './core/app.js';

const config = loadConfig();
if (!config.jwtSecret || config.jwtSecret === '__REPLACE_ME__') {
  console.error('JWT_SECRET is not set. Run `npm run setup` first.');
  process.exit(1);
}
const db = openDb(config.dbPath);
migrate(db);
const app = createApp({ db, config });
// Bind to loopback only.
const server = app.listen(config.apiPort, '127.0.0.1', () => {
  console.log(`HRMS API listening on http://127.0.0.1:${config.apiPort}`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => { db.close(); process.exit(0); }));
