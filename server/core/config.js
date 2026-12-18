import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Minimal .env loader (no dependency). Existing process.env values win. */
export function loadEnvFile(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const resolveFromRoot = (p) => (path.isAbsolute(p) ? p : path.resolve(ROOT, p));

/** Build config from env + overrides (tests pass overrides; never read the dev DB). */
export function loadConfig(overrides = {}) {
  loadEnvFile();
  const e = process.env;
  const cfg = {
    env: e.NODE_ENV || 'development',
    host: '127.0.0.1', // fixed: never configurable
    apiPort: Number(e.API_PORT || 3001),
    webPort: Number(e.WEB_PORT || 5173),
    jwtSecret: e.JWT_SECRET || '',
    jwtExpiresIn: e.JWT_EXPIRES_IN || '8h',
    bcryptCost: Math.max(10, Number(e.BCRYPT_COST || 10)),
    currency: e.CURRENCY || 'INR',
    dbPath: resolveFromRoot(e.DB_PATH || './db/hrms.db'),
    uploadsDir: resolveFromRoot(e.UPLOADS_DIR || './uploads'),
    loginRateMax: Number(e.LOGIN_RATE_MAX || 10),
    loginRateWindowMs: Number(e.LOGIN_RATE_WINDOW_MS || 15 * 60 * 1000),
    ...overrides,
  };
  cfg.bcryptCost = Math.max(10, cfg.bcryptCost);
  return cfg;
}
