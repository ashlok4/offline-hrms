import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createCtx, expectError, API } from './helpers.js';

let c;
beforeAll(() => { c = createCtx(); });
afterAll(() => c.cleanup());

describe('public endpoints', () => {
  it('GET /health and /config need no token', async () => {
    const h = await c.anon.get('/health');
    expect(h.status).toBe(200); expect(h.body).toEqual({ data: { status: 'ok' } });
    const cfg = await c.anon.get('/config');
    expect(cfg.status).toBe(200);
    expect(cfg.body.data).toEqual({ currency: expect.any(String), minor_unit_factor: 100 });
  });
  it('unknown /api route -> 404 NOT_FOUND envelope', async () => {
    expectError(await c.anon.get('/nope'), 404, 'NOT_FOUND');
  });
  it('malformed JSON -> 400 VALIDATION_ERROR', async () => {
    const r = await request(c.app).post(`${API}/auth/login`).set('Content-Type', 'application/json').send('{bad');
    expectError(r, 400, 'VALIDATION_ERROR');
  });
});

describe('POST /auth/login', () => {
  it('returns token, expires_in 28800 and AuthUser; no password hash', async () => {
    const r = await c.anon.post('/auth/login', { email: 'admin@hrms.test', password: c.passwordOf('admin') });
    expect(r.status).toBe(200);
    const { token, expires_in, user } = r.body.data;
    expect(typeof token).toBe('string');
    expect(expires_in).toBe(28800);
    expect(user).toMatchObject({ id: 1, email: 'admin@hrms.test', role: 'Admin', employee_id: 1, is_manager: true });
    expect(user.employee).toMatchObject({ id: 1, employee_code: 'E0001', full_name: expect.any(String) });
    expect(JSON.stringify(r.body)).not.toMatch(/password|\$2[aby]\$/i);
    const dec = jwt.decode(token);
    expect(dec.exp - dec.iat).toBe(28800);
    expect(dec.sub).toBe('1');
    expect(dec.jti).toBeTruthy();
  });
  it('email is case-insensitive', async () => {
    const r = await c.anon.post('/auth/login', { email: 'HR@HRMS.TEST', password: c.passwordOf('hr') });
    expect(r.status).toBe(200);
  });
  it('is_manager false for a non-manager employee, true for a manager employee', async () => {
    const a = await c.as('E0006').get('/auth/me');
    expect(a.body.data.is_manager).toBe(false);
    const b = await c.as('E0004').get('/auth/me');
    expect(b.body.data.is_manager).toBe(true);
  });
  it('wrong password and unknown email give the same 401 INVALID_CREDENTIALS message', async () => {
    const a = await c.anon.post('/auth/login', { email: 'admin@hrms.test', password: 'wrong-password' });
    const b = await c.anon.post('/auth/login', { email: 'nobody@hrms.test', password: 'wrong-password' });
    expectError(a, 401, 'INVALID_CREDENTIALS'); expectError(b, 401, 'INVALID_CREDENTIALS');
    expect(a.body.error.message).toBe(b.body.error.message);
  });
  it('inactive user / inactive employee cannot log in', async () => {
    // E0014 is seeded as an inactive employee with an inactive user
    const r = await c.anon.post('/auth/login', { email: c.emailOf('E0014'), password: c.passwordOf('E0014') });
    expectError(r, 401, 'INVALID_CREDENTIALS');
  });
  it('validation: missing fields -> 400', async () => {
    expectError(await c.anon.post('/auth/login', {}), 400, 'VALIDATION_ERROR');
    expectError(await c.anon.post('/auth/login', { email: 'a@b.test' }), 400, 'VALIDATION_ERROR');
  });
  it('stores bcrypt hashes with cost >= 10 (never plaintext)', () => {
    const rows = c.db.prepare('SELECT password_hash FROM users').all();
    for (const r of rows) {
      expect(r.password_hash).toMatch(/^\$2[aby]\$(\d\d)\$/);
      expect(Number(/^\$2[aby]\$(\d\d)\$/.exec(r.password_hash)[1])).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('token handling', () => {
  it('missing / malformed / wrong-secret / expired tokens -> 401 UNAUTHENTICATED', async () => {
    expectError(await c.anon.get('/auth/me'), 401, 'UNAUTHENTICATED');
    expectError(await request(c.app).get(`${API}/auth/me`).set('Authorization', 'Bearer abc.def.ghi'), 401, 'UNAUTHENTICATED');
    expectError(await request(c.app).get(`${API}/auth/me`).set('Authorization', 'Basic xyz'), 401, 'UNAUTHENTICATED');
    const forged = jwt.sign({}, 'some-other-secret-value', { subject: '1', expiresIn: '1h', jwtid: 'x' });
    expectError(await request(c.app).get(`${API}/auth/me`).set('Authorization', `Bearer ${forged}`), 401, 'UNAUTHENTICATED');
    const expired = jwt.sign({}, c.config.jwtSecret, { subject: '1', expiresIn: -10, jwtid: 'y' });
    expectError(await request(c.app).get(`${API}/auth/me`).set('Authorization', `Bearer ${expired}`), 401, 'UNAUTHENTICATED');
  });
  it('alg=none token is rejected', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const t = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '1', jti: 'z', exp: Math.floor(Date.now() / 1000) + 600 })}.`;
    expectError(await request(c.app).get(`${API}/auth/me`).set('Authorization', `Bearer ${t}`), 401, 'UNAUTHENTICATED');
  });
  it('GET /auth/me returns AuthUser', async () => {
    const r = await c.as('hr').get('/auth/me');
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ email: 'hr@hrms.test', role: 'HR' });
  });
  it('logout revokes the presented token (204), others keep working', async () => {
    const login = await c.anon.post('/auth/login', { email: c.emailOf('E0020'), password: c.passwordOf('E0020') });
    const t = login.body.data.token;
    const out = await request(c.app).post(`${API}/auth/logout`).set('Authorization', `Bearer ${t}`);
    expect(out.status).toBe(204); expect(out.text).toBe('');
    expectError(await request(c.app).get(`${API}/auth/me`).set('Authorization', `Bearer ${t}`), 401, 'UNAUTHENTICATED');
    expect((await c.as('hr').get('/auth/me')).status).toBe(200);
  });
});

describe('POST /auth/change-password', () => {
  it('wrong current password -> 401 INVALID_CREDENTIALS, session stays valid', async () => {
    const r = await c.as('E0021').post('/auth/change-password', { current_password: 'nope-nope', new_password: 'NewPassw0rd!' });
    expectError(r, 401, 'INVALID_CREDENTIALS');
    expect((await c.as('E0021').get('/auth/me')).status).toBe(200);
  });
  it('new password length is validated (8-72)', async () => {
    expectError(await c.as('E0021').post('/auth/change-password', { current_password: c.passwordOf('E0021'), new_password: 'short' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0021').post('/auth/change-password', { current_password: c.passwordOf('E0021'), new_password: 'x'.repeat(73) }), 400, 'VALIDATION_ERROR');
  });
  it('success -> 204; old password stops working, new one works', async () => {
    const r = await c.as('E0021').post('/auth/change-password', { current_password: c.passwordOf('E0021'), new_password: 'BrandNewPass1!' });
    expect(r.status).toBe(204);
    expectError(await c.anon.post('/auth/login', { email: c.emailOf('E0021'), password: c.passwordOf('E0021') }), 401, 'INVALID_CREDENTIALS');
    expect((await c.anon.post('/auth/login', { email: c.emailOf('E0021'), password: 'BrandNewPass1!' })).status).toBe(200);
  });
});

describe('login rate limit', () => {
  it('429 RATE_LIMITED + Retry-After after LOGIN_RATE_MAX failed attempts; success clears counter', async () => {
    const rc = createCtx({ payslips: false, config: { loginRateMax: 3 } });
    try {
      const email = rc.emailOf('E0005');
      // success clears
      for (let i = 0; i < 2; i++) await rc.anon.post('/auth/login', { email, password: 'bad-password' });
      expect((await rc.anon.post('/auth/login', { email, password: rc.passwordOf('E0005') })).status).toBe(200);
      for (let i = 0; i < 3; i++) expectError(await rc.anon.post('/auth/login', { email, password: 'bad-password' }), 401, 'INVALID_CREDENTIALS');
      const blocked = await rc.anon.post('/auth/login', { email, password: 'bad-password' });
      expectError(blocked, 429, 'RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      // a different email is unaffected
      expectError(await rc.anon.post('/auth/login', { email: rc.emailOf('E0006'), password: 'bad-password' }), 401, 'INVALID_CREDENTIALS');
    } finally { rc.cleanup(); }
  });
});

describe('users / roles admin (Admin only)', () => {
  it('GET /users lists with meta, filters, sort; never leaks hashes', async () => {
    const r = await c.as('admin').get('/users?pageSize=5&role=Employee&sort=-email');
    expect(r.status).toBe(200);
    expect(r.body.meta).toMatchObject({ page: 1, pageSize: 5, total: expect.any(Number) });
    expect(r.body.data).toHaveLength(5);
    expect(r.body.data.every((u) => u.role === 'Employee')).toBe(true);
    const emails = r.body.data.map((u) => u.email);
    expect([...emails].sort().reverse()).toEqual(emails);
    expect(JSON.stringify(r.body)).not.toMatch(/password|\$2[aby]\$/i);
    expect(r.body.data[0]).toEqual(expect.objectContaining({ id: expect.any(Number), employee_id: expect.any(Number), employee_name: expect.any(String), is_active: expect.any(Boolean) }));
  });
  it('filters is_active and q; unknown sort -> 400', async () => {
    const inactive = await c.as('admin').get('/users?is_active=false');
    expect(inactive.body.meta.total).toBe(2);
    const q = await c.as('admin').get('/users?q=kavya');
    expect(q.body.data.map((u) => u.email)).toEqual(['kavya.menon@hrms.test']);
    expectError(await c.as('admin').get('/users?sort=password_hash'), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').get('/users?pageSize=1000'), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').get('/users/abc'), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').get('/users/99999'), 404, 'NOT_FOUND');
  });
  it('POST /users: creates (201), validates, 404 employee, 409 duplicates', async () => {
    // fresh employee without a user
    const emp = await c.as('admin').post('/employees', { first_name: 'Una', last_name: 'Useless', email: 'una.useless@hrms.test', hire_date: '2026-01-05' });
    expect(emp.status).toBe(201);
    const eid = emp.body.data.id;
    expectError(await c.as('admin').post('/users', { employee_id: eid, email: 'bad', password: 'Password123!', role: 'Employee' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').post('/users', { employee_id: eid, email: 'una.useless@hrms.test', password: 'short', role: 'Employee' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').post('/users', { employee_id: eid, email: 'una.useless@hrms.test', password: 'Password123!', role: 'Boss' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').post('/users', { employee_id: 99999, email: 'x@hrms.test', password: 'Password123!', role: 'Employee' }), 404, 'NOT_FOUND');
    const ok = await c.as('admin').post('/users', { employee_id: eid, email: 'una.useless@hrms.test', password: 'Password123!', role: 'Employee' });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ employee_id: eid, role: 'Employee', is_active: true });
    expect(ok.body.data.password_hash).toBeUndefined();
    expectError(await c.as('admin').post('/users', { employee_id: eid, email: 'other@hrms.test', password: 'Password123!', role: 'Employee' }), 409, 'CONFLICT'); // employee already has user
    const emp2 = await c.as('admin').post('/employees', { first_name: 'Dup', last_name: 'Mail', email: 'dup.mail@hrms.test', hire_date: '2026-01-05' });
    expectError(await c.as('admin').post('/users', { employee_id: emp2.body.data.id, email: 'una.useless@hrms.test', password: 'Password123!', role: 'Employee' }), 409, 'CONFLICT'); // email taken
    // new user can log in
    expect((await c.anon.post('/auth/login', { email: 'una.useless@hrms.test', password: 'Password123!' })).status).toBe(200);
  });
  it('PATCH /users/:id: role change takes effect immediately; empty body 400; self role/is_active -> 403', async () => {
    const uid = c.db.prepare('SELECT id FROM users WHERE email = ?').get(c.emailOf('E0016')).id;
    expect((await c.as('E0016').get('/users')).status).toBe(403);
    const r = await c.as('admin').patch(`/users/${uid}`, { role: 'HR' });
    expect(r.status).toBe(200); expect(r.body.data.role).toBe('HR');
    expect((await c.as('E0016').get('/users')).status).toBe(403);                 // HR still not Admin
    expect((await c.as('E0016').get('/employees')).status).toBe(200);            // but HR can list employees now (same token)
    expectError(await c.as('admin').patch(`/users/${uid}`, {}), 400, 'VALIDATION_ERROR');
    expectError(await c.as('admin').patch(`/users/${uid}`, { email: c.emailOf('E0017') }), 409, 'CONFLICT');
    expectError(await c.as('admin').patch(`/users/99999`, { role: 'HR' }), 404, 'NOT_FOUND');
    expectError(await c.as('admin').patch('/users/1', { role: 'Employee' }), 403, 'FORBIDDEN');
    expectError(await c.as('admin').patch('/users/1', { is_active: false }), 403, 'FORBIDDEN');
  });
  it('deactivating a user invalidates their existing token and blocks login', async () => {
    const uid = c.db.prepare('SELECT id FROM users WHERE email = ?').get(c.emailOf('E0018')).id;
    expect((await c.as('E0018').get('/auth/me')).status).toBe(200);
    expect((await c.as('admin').patch(`/users/${uid}`, { is_active: false })).status).toBe(200);
    expectError(await c.as('E0018').get('/auth/me'), 401, 'UNAUTHENTICATED');
    expectError(await c.anon.post('/auth/login', { email: c.emailOf('E0018'), password: c.passwordOf('E0018') }), 401, 'INVALID_CREDENTIALS');
  });
  it('admin password reset works', async () => {
    const uid = c.db.prepare('SELECT id FROM users WHERE email = ?').get(c.emailOf('E0023')).id;
    expect((await c.as('admin').patch(`/users/${uid}`, { password: 'ResetPass123!' })).status).toBe(200);
    expect((await c.anon.post('/auth/login', { email: c.emailOf('E0023'), password: 'ResetPass123!' })).status).toBe(200);
  });
});

describe('outbox', () => {
  it('lists only own notices by default, with unread filter and unread-count', async () => {
    const mine = await c.as('E0003').get('/outbox');
    expect(mine.status).toBe(200);
    expect(mine.body.meta.total).toBeGreaterThan(0);
    expect(mine.body.data.every((o) => o.recipient_email === c.emailOf('E0003'))).toBe(true);
    expect(mine.body.data[0]).toEqual(expect.objectContaining({ id: expect.any(Number), subject: expect.any(String), body: expect.any(String), type: expect.any(String), created_at: expect.any(String) }));
    const unread = await c.as('E0003').get('/outbox?unread=true');
    const cnt = await c.as('E0003').get('/outbox/unread-count');
    expect(cnt.body.data.unread).toBe(unread.body.meta.total);
  });
  it('mark read is idempotent; marking someone else\'s -> 404; read-all updates count', async () => {
    const unread = (await c.as('E0003').get('/outbox?unread=true')).body.data;
    expect(unread.length).toBeGreaterThan(0);
    const id = unread[0].id;
    const a = await c.as('E0003').post(`/outbox/${id}/read`);
    expect(a.status).toBe(200); expect(a.body.data.read_at).toBeTruthy();
    const b = await c.as('E0003').post(`/outbox/${id}/read`);
    expect(b.body.data.read_at).toBe(a.body.data.read_at);
    expectError(await c.as('admin').post(`/outbox/${id}/read`), 404, 'NOT_FOUND');   // even Admin cannot mark others' notices
    expectError(await c.as('E0003').post(`/outbox/abc/read`), 400, 'VALIDATION_ERROR');
    const all = await c.as('E0003').post('/outbox/read-all');
    expect(all.status).toBe(200); expect(all.body.data.updated).toBeGreaterThanOrEqual(0);
    expect((await c.as('E0003').get('/outbox/unread-count')).body.data.unread).toBe(0);
  });
  it('scope=all: Admin/HR see everyone\'s; Employee -> 403', async () => {
    const r = await c.as('hr').get('/outbox?scope=all&pageSize=100');
    expect(r.status).toBe(200);
    expect(new Set(r.body.data.map((o) => o.recipient_user_id)).size).toBeGreaterThan(1);
    expectError(await c.as('E0006').get('/outbox?scope=all'), 403, 'FORBIDDEN');
  });
});
