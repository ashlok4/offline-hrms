import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { unauthorized, forbidden, ApiError } from './errors.js';
import { validate } from './validate.js';
import { createFailureLimiter } from './rateLimit.js';
import { toIsoTs } from './util.js';

export const photoUrl = (filename) => (filename ? `/api/v1/uploads/${filename}` : null);

export const hashPassword = (plain, cost = 10) => bcrypt.hash(plain, Math.max(10, cost));
export const hashPasswordSync = (plain, cost = 10) => bcrypt.hashSync(plain, Math.max(10, cost));
// Constant-time-ish decoy so unknown users cost the same as wrong passwords.
const DECOY_HASH = bcrypt.hashSync('decoy-password-not-used', 10);

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : next(forbidden());

const loginBody = z.object({ email: z.string().trim().min(1).max(254), password: z.string().min(1).max(200) });
const changePwBody = z.object({ current_password: z.string().min(1).max(200), new_password: z.string().min(8).max(72) });

export function buildAuthUser(db, userId) {
  const r = db.prepare(`
    SELECT u.id, u.email, u.role, u.employee_id, e.employee_code, e.first_name, e.last_name,
           e.department_id, e.manager_id, e.photo_path,
           EXISTS (SELECT 1 FROM employees r WHERE r.manager_id = e.id AND r.status = 'active') AS is_manager
    FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.id = ?`).get(userId);
  if (!r) return null;
  return {
    id: r.id, email: r.email, role: r.role, employee_id: r.employee_id, is_manager: !!r.is_manager,
    employee: {
      id: r.employee_id, employee_code: r.employee_code, first_name: r.first_name, last_name: r.last_name,
      full_name: `${r.first_name} ${r.last_name}`, department_id: r.department_id, manager_id: r.manager_id,
      photo_url: photoUrl(r.photo_path),
    },
  };
}

export function createAuth({ db, config, now = () => new Date() }) {
  const secret = config.jwtSecret;
  if (!secret || secret === '__REPLACE_ME__') throw new Error('JWT_SECRET is not configured (run `npm run setup`)');
  const revoked = new Map(); // jti -> exp (seconds)
  const limiter = createFailureLimiter({ max: config.loginRateMax, windowMs: config.loginRateWindowMs });
  const pruneRevoked = () => {
    const t = Math.floor(Date.now() / 1000);
    for (const [k, exp] of revoked) if (exp < t) revoked.delete(k);
  };

  function authenticate(req, res, next) {
    try {
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
      if (!m) throw unauthorized();
      let payload;
      try { payload = jwt.verify(m[1], secret, { algorithms: ['HS256'] }); }
      catch { throw unauthorized('Invalid or expired token'); }
      if (revoked.has(payload.jti)) throw unauthorized('Token has been revoked');
      const u = db.prepare(`SELECT u.id, u.email, u.role, u.employee_id FROM users u
        JOIN employees e ON e.id = u.employee_id WHERE u.id = ? AND u.is_active = 1 AND e.status = 'active'`).get(Number(payload.sub));
      if (!u) throw unauthorized('Account is not active');
      req.user = { id: u.id, email: u.email, role: u.role, employee_id: u.employee_id };
      req.tokenPayload = payload;
      next();
    } catch (e) { next(e); }
  }

  const router = Router();

  router.post('/login', validate({ body: loginBody }), async (req, res, next) => {
    try {
      const { email, password } = req.valid.body;
      const key = `${req.ip}|${email.toLowerCase()}`;
      const wait = limiter.check(key);
      if (wait) {
        res.set('Retry-After', String(wait));
        throw new ApiError(429, 'RATE_LIMITED', 'Too many failed login attempts. Try again later.');
      }
      const u = db.prepare(`SELECT u.id, u.password_hash, u.is_active, e.status AS estatus
        FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.email = ?`).get(email);
      const ok = await bcrypt.compare(password, u ? u.password_hash : DECOY_HASH);
      if (!u || !ok || !u.is_active || u.estatus !== 'active') {
        limiter.fail(key);
        throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
      }
      limiter.reset(key);
      const jti = crypto.randomUUID();
      const token = jwt.sign({}, secret, { algorithm: 'HS256', subject: String(u.id), expiresIn: config.jwtExpiresIn, jwtid: jti });
      const { exp, iat } = jwt.decode(token);
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(toIsoTs(now()), u.id);
      res.json({ data: { token, expires_in: exp - iat, user: buildAuthUser(db, u.id) } });
    } catch (e) { next(e); }
  });

  router.post('/logout', authenticate, (req, res) => {
    pruneRevoked();
    revoked.set(req.tokenPayload.jti, req.tokenPayload.exp);
    res.status(204).end();
  });

  router.get('/me', authenticate, (req, res) => res.json({ data: buildAuthUser(db, req.user.id) }));

  router.post('/change-password', authenticate, validate({ body: changePwBody }), async (req, res, next) => {
    try {
      const { current_password, new_password } = req.valid.body;
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
      if (!(await bcrypt.compare(current_password, row.password_hash))) {
        throw unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
      }
      const hash = await hashPassword(new_password, config.bcryptCost);
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, toIsoTs(now()), req.user.id);
      res.status(204).end();
    } catch (e) { next(e); }
  });

  return { authenticate, router, revoke: (jti, exp) => revoked.set(jti, exp) };
}
