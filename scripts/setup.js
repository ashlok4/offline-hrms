// npm run setup: .env (+ random JWT secret) -> npm install (once) -> migrate -> seed (if db/seed.js exists)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status || 1);
};

const envFile = path.join(root, '.env');
if (!fs.existsSync(envFile)) {
  fs.copyFileSync(path.join(root, '.env.example'), envFile);
  console.log('Created .env from .env.example');
}
let env = fs.readFileSync(envFile, 'utf8');
const m = env.match(/^JWT_SECRET=(.*)$/m);
if (!m || !m[1].trim() || m[1].trim() === '__REPLACE_ME__') {
  const secret = crypto.randomBytes(48).toString('hex');
  env = m ? env.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`) : env + `\nJWT_SECRET=${secret}\n`;
  fs.writeFileSync(envFile, env, { mode: 0o600 });
  console.log('Generated random JWT_SECRET in .env');
}

if (!fs.existsSync(path.join(root, 'node_modules', 'express'))) run('npm', ['install']);
fs.mkdirSync(path.join(root, 'uploads'), { recursive: true });
run(process.execPath, ['server/core/migrate.js']);
if (fs.existsSync(path.join(root, 'db', 'seed.js'))) run(process.execPath, ['db/seed.js']);
else console.log('db/seed.js not present yet; skipping seed.');
console.log('Setup complete. Start with: npm run dev');
