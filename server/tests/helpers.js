// Shared test harness: in-memory SQLite + seeded demo data + createApp with a controllable clock.
// Never touches the dev database or the real uploads folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { loadConfig } from '../core/config.js';
import { openDb, migrate } from '../core/db.js';
import { createApp } from '../core/app.js';
import { seed, DEMO_PASSWORDS } from '../../db/seed.js';

export const API = '/api/v1';
/** Frozen "today" for all tests: Tuesday 2026-03-10 (local wall-clock so local date is always 2026-03-10). */
export const TODAY = '2026-03-10';
export const at = (y, m, d, h = 9, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0);

export function createCtx({ payslips = true, config = {} } = {}) {
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-test-uploads-'));
  const clock = { now: at(2026, 3, 10, 9, 0) };
  const now = () => clock.now;
  const db = openDb(':memory:');
  migrate(db);
  const seeded = seed(db, { now, payslips });
  const cfg = loadConfig({ jwtSecret: 'test-secret-not-for-production-0123456789', uploadsDir, ...config });
  const app = createApp({ db, config: cfg, now });
  const tokens = new Map();
  const ctx = {
    app, db, clock, uploadsDir, seeded, config: cfg,
    setNow: (d) => { clock.now = d; },
    emailOf: (code) => (code === 'admin' ? 'admin@hrms.test' : code === 'hr' ? 'hr@hrms.test'
      : db.prepare('SELECT email FROM employees WHERE employee_code = ?').get(code).email),
    idOf: (code) => (code === 'admin' ? 1 : code === 'hr' ? 2 : db.prepare('SELECT id FROM employees WHERE employee_code = ?').get(code).id),
    passwordOf: (code) => (code === 'admin' ? DEMO_PASSWORDS.Admin : code === 'hr' ? DEMO_PASSWORDS.HR : DEMO_PASSWORDS.Employee),
    async token(code) {
      if (!tokens.has(code)) {
        const r = await request(app).post(`${API}/auth/login`).send({ email: ctx.emailOf(code), password: ctx.passwordOf(code) });
        if (r.status !== 200) throw new Error(`login failed for ${code}: ${r.status} ${JSON.stringify(r.body)}`);
        tokens.set(code, r.body.data.token);
      }
      return tokens.get(code);
    },
    /** Authenticated request builder: await ctx.as('hr').get('/employees') */
    as(code) {
      const call = (method) => async (p, body) => {
        const t = await ctx.token(code);
        let r = request(app)[method](`${API}${p}`).set('Authorization', `Bearer ${t}`);
        if (body !== undefined) r = r.send(body);
        return r;
      };
      return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete'),
        raw: async (method, p) => request(app)[method](`${API}${p}`).set('Authorization', `Bearer ${await ctx.token(code)}`) };
    },
    anon: {
      get: (p) => request(app).get(`${API}${p}`),
      post: (p, b) => request(app).post(`${API}${p}`).send(b ?? {}),
      patch: (p, b) => request(app).patch(`${API}${p}`).send(b ?? {}),
      put: (p, b) => request(app).put(`${API}${p}`).send(b ?? {}),
      delete: (p) => request(app).delete(`${API}${p}`),
    },
    cleanup() { try { db.close(); } catch { /* ignore */ } fs.rmSync(uploadsDir, { recursive: true, force: true }); },
  };
  return ctx;
}

export const expectError = (res, status, code) => {
  if (res.status !== status) throw new Error(`expected ${status}${code ? ' ' + code : ''}, got ${res.status} ${JSON.stringify(res.body)}`);
  if (!res.body?.error) throw new Error(`no error envelope: ${JSON.stringify(res.body)}`);
  if (code && res.body.error.code !== code) throw new Error(`expected code ${code}, got ${res.body.error.code} (${res.body.error.message})`);
  if (typeof res.body.error.message !== 'string') throw new Error('error.message missing');
};

// Minimal valid image buffers (only the signature matters; server verifies magic bytes).
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
export const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(32, 3)]);

/** Weekday count helper for expectations. */
export function weekdays(from, to) {
  let n = 0;
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const w = d.getUTCDay(); if (w !== 0 && w !== 6) n++;
  }
  return n;
}
