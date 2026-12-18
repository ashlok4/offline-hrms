// Negative role-permission tests for EVERY protected route in docs/API_CONTRACT.md.
//  - each route: no token -> 401 UNAUTHENTICATED
//  - each route: every role/identity that must NOT have access -> 403 FORBIDDEN (not 404/400/200)
//  - a coverage test parses the contract and fails if a documented endpoint is missing from the table below.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createCtx, expectError, API, PNG } from './helpers.js';

let c, fx;
const E = 'E0012';    // plain Employee: not a manager, unrelated to the fixtures below
const AL = '/attendance-leave', PD = '/payroll-dashboard';

beforeAll(async () => {
  c = createCtx();
  // fixtures
  const lr = await c.as('E0007').post(`${AL}/leave/requests`, { leave_type_id: 1, start_date: '2026-04-14', end_date: '2026-04-15' });   // manager = E0004
  const own = await c.as('hr').post(`${AL}/leave/requests`, { leave_type_id: 1, start_date: '2026-04-14', end_date: '2026-04-14' });
  const g = await c.as('hr').post(`${PD}/payslips/generate`, { month: '2026-02', employee_id: c.idOf('E0005') });                          // draft
  const jan = (await c.as('hr').get(`${PD}/payslips?month=2026-01&employee_id=${c.idOf('E0005')}`)).body.data[0];                          // finalized
  const photo = await request(c.app).post(`${API}/employees/${c.idOf('E0006')}/photo`).set('Authorization', `Bearer ${await c.token('admin')}`).attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' });
  const notice = c.db.prepare('SELECT o.id FROM outbox o JOIN users u ON u.id=o.recipient_user_id WHERE u.employee_id = ? LIMIT 1').get(c.idOf('E0003'));
  const sal = c.db.prepare('SELECT id FROM salary_structures WHERE employee_id = ?').get(c.idOf('E0005'));
  if (![lr, own, g].every((r) => r.status < 300) || photo.status !== 200) throw new Error('fixture setup failed');
  fx = {
    leaveId: lr.body.data.id, hrOwnLeaveId: own.body.data.id, draftId: g.body.data.id, janId: jan.id, photoFile: photo.body.data.photo_url.replace('/api/v1', ''),
    noticeId: notice.id, salId: sal.id, e5: c.idOf('E0005'), e6: c.idOf('E0006'), e7: c.idOf('E0007'), e12: c.idOf('E0012'), deptId: 1, desigId: 1, userId: 3,
  };
});
afterAll(() => c.cleanup());

// Each row: [METHOD, contractPath, urlBuilder(fx) -> real url (module-prefixed), bodyBuilder(fx), deny: [identities that must get 403], opts]
// Identities: 'E0012' (Employee), 'hr', or specific codes. `status` overrides the expected denial status.
const R = [];
const route = (m, p, url, body, deny, opts = {}) => R.push({ m, p, url, body, deny, ...opts });
const emp = [E];
const adminOnly = ['hr', E];

// ---- Core
route('GET', '/users', () => '/users', null, adminOnly);
route('GET', '/users/:id', (f) => `/users/${f.userId}`, null, adminOnly);
route('POST', '/users', () => '/users', () => ({ employee_id: 1, email: 'zz@hrms.test', password: 'Password123!', role: 'Employee' }), adminOnly);
route('PATCH', '/users/:id', (f) => `/users/${f.userId}`, () => ({ role: 'HR' }), adminOnly);
route('GET', '/outbox', () => '/outbox?scope=all', null, emp);
route('POST', '/outbox/:id/read', (f) => `/outbox/${f.noticeId}/read`, null, ['admin', 'hr', E], { status: 404 });   // not the recipient -> 404, no existence leak
route('GET', '/outbox/unread-count', () => '/outbox/unread-count', null, [], { anyAuth: true });
route('POST', '/outbox/read-all', () => '/outbox/read-all', null, [], { anyAuth: true });
route('GET', '/uploads/:filename', (f) => f.photoFile.replace('/uploads', '/uploads'), null, [E]);
route('POST', '/auth/logout', () => '/auth/logout', null, [], { anyAuth: true, noRun: true });
route('GET', '/auth/me', () => '/auth/me', null, [], { anyAuth: true });
route('POST', '/auth/change-password', () => '/auth/change-password', () => ({ current_password: 'x', new_password: 'yyyyyyyy' }), [], { anyAuth: true, noRun: true });

// ---- Employees
route('GET', '/employees', () => '/employees', null, emp);
route('GET', '/employees/:id', (f) => `/employees/${f.e6}`, null, emp);
route('POST', '/employees', () => '/employees', () => ({ first_name: 'A', last_name: 'B', email: 'a.b@hrms.test', hire_date: '2026-01-01' }), emp);
route('PATCH', '/employees/:id', (f) => `/employees/${f.e6}`, () => ({ phone: '123' }), emp);                          // other employee
route('PATCH', '/employees/:id', (f) => `/employees/${f.e12}`, () => ({ first_name: 'Hacker' }), emp, { label: 'own profile, non-phone/address field' });
route('PATCH', '/employees/:id', (f) => `/employees/${f.e12}`, () => ({ status: 'active', manager_id: 1 }), emp, { label: 'own profile, privilege fields' });
route('DELETE', '/employees/:id', (f) => `/employees/${f.e6}`, null, emp);
route('DELETE', '/employees/:id', (f) => `/employees/${f.e12}`, null, emp, { label: 'self' });
route('POST', '/employees/:id/photo', (f) => `/employees/${f.e6}/photo`, 'photo', emp);
route('DELETE', '/employees/:id/photo', (f) => `/employees/${f.e6}/photo`, null, emp);
route('GET', '/employees/departments', () => '/employees/departments', null, [], { anyAuth: true });
route('GET', '/employees/departments/:id', (f) => `/employees/departments/${f.deptId}`, null, [], { anyAuth: true });
route('POST', '/employees/departments', () => '/employees/departments', () => ({ name: 'Zeta' }), emp);
route('PATCH', '/employees/departments/:id', (f) => `/employees/departments/${f.deptId}`, () => ({ name: 'Zeta' }), emp);
route('DELETE', '/employees/departments/:id', (f) => `/employees/departments/${f.deptId}`, null, emp);
route('GET', '/employees/designations', () => '/employees/designations', null, [], { anyAuth: true });
route('GET', '/employees/designations/:id', (f) => `/employees/designations/${f.desigId}`, null, [], { anyAuth: true });
route('POST', '/employees/designations', () => '/employees/designations', () => ({ title: 'Zeta' }), emp);
route('PATCH', '/employees/designations/:id', (f) => `/employees/designations/${f.desigId}`, () => ({ title: 'Zeta' }), emp);
route('DELETE', '/employees/designations/:id', (f) => `/employees/designations/${f.desigId}`, null, emp);

// ---- Attendance & leave
route('POST', '/attendance/check-in', () => `${AL}/attendance/check-in`, null, [], { anyAuth: true, noRun: true });
route('POST', '/attendance/check-out', () => `${AL}/attendance/check-out`, null, [], { anyAuth: true, noRun: true });
route('GET', '/attendance/today', () => `${AL}/attendance/today`, null, [], { anyAuth: true });
route('GET', '/attendance/monthly', (f) => `${AL}/attendance/monthly?month=2026-03&employee_id=${f.e6}`, null, emp);
route('GET', '/leave/types', () => `${AL}/leave/types`, null, [], { anyAuth: true });
route('POST', '/leave/types', () => `${AL}/leave/types`, () => ({ name: 'Zed', is_paid: true, annual_quota: 1 }), emp);
route('PATCH', '/leave/types/:id', () => `${AL}/leave/types/1`, () => ({ annual_quota: 99 }), emp);
route('GET', '/leave/balances', (f) => `${AL}/leave/balances?employee_id=${f.e6}`, null, emp);
route('POST', '/leave/requests', () => `${AL}/leave/requests`, null, [], { anyAuth: true, noRun: true });
route('GET', '/leave/requests', () => `${AL}/leave/requests?scope=all`, null, emp);
route('GET', '/leave/requests', (f) => `${AL}/leave/requests?employee_id=${f.e6}`, null, emp, { label: 'employee_id of someone else' });
route('GET', '/leave/requests/:id', (f) => `${AL}/leave/requests/${f.leaveId}`, null, [E, 'E0003', 'E0008']);   // unrelated / skip-level manager / peer
route('POST', '/leave/requests/:id/decide', (f) => `${AL}/leave/requests/${f.leaveId}/decide`, () => ({ decision: 'approved' }), [E, 'E0003', 'E0007']);   // unrelated, skip-level manager, the requester
route('POST', '/leave/requests/:id/decide', (f) => `${AL}/leave/requests/${f.hrOwnLeaveId}/decide`, () => ({ decision: 'approved' }), ['hr'], { label: 'HR deciding own request' });
route('POST', '/leave/requests/:id/cancel', (f) => `${AL}/leave/requests/${f.leaveId}/cancel`, () => ({}), [E, 'E0004', 'E0003']);   // only requester or Admin/HR (a manager may not cancel)

// ---- Payroll & dashboard
route('GET', '/salary-structures', () => `${PD}/salary-structures`, null, emp);
route('GET', '/salary-structures/current/:employeeId', (f) => `${PD}/salary-structures/current/${f.e5}`, null, emp);
route('POST', '/salary-structures', (f) => `${PD}/salary-structures`, (f) => ({ employee_id: f.e12, basic: 1, effective_from: '2031-01-01' }), emp);
route('PUT', '/salary-structures/:id', (f) => `${PD}/salary-structures/${f.salId}`, () => ({ basic: 1 }), emp);
route('POST', '/payslips/generate', (f) => `${PD}/payslips/generate`, (f) => ({ month: '2026-02', employee_id: f.e12 }), emp);
route('GET', '/payslips', (f) => `${PD}/payslips?employee_id=${f.e5}`, null, emp);
route('GET', '/payslips/:id', (f) => `${PD}/payslips/${f.janId}`, null, emp);
route('POST', '/payslips/:id/finalize', (f) => `${PD}/payslips/${f.draftId}/finalize`, null, emp);
route('GET', '/dashboard/overview', () => `${PD}/dashboard/overview`, null, emp);
route('GET', '/dashboard/headcount-by-department', () => `${PD}/dashboard/headcount-by-department`, null, emp);
route('GET', '/dashboard/leave-summary', () => `${PD}/dashboard/leave-summary`, null, emp);
route('GET', '/dashboard/attendance-trends', () => `${PD}/dashboard/attendance-trends`, null, emp);
route('GET', '/dashboard/me', () => `${PD}/dashboard/me`, null, [], { anyAuth: true });

const send = async (r, who) => {
  const url = `${API}${r.url(fx)}`;
  let q = request(c.app)[r.m.toLowerCase()](url);
  if (who) q = q.set('Authorization', `Bearer ${await c.token(who)}`);
  if (r.body === 'photo') return q.attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' });
  if (r.body) q = q.send(r.body(fx));
  return q;
};
const label = (r) => `${r.m} ${r.p}${r.label ? ` (${r.label})` : ''}`;

describe('unauthenticated access is rejected on every protected route', () => {
  for (const r of R) {
    it(`${label(r)} -> 401`, async () => {
      expectError(await send(r, null), 401, 'UNAUTHENTICATED');
    });
  }
  it('garbage bearer token -> 401 on a sample of routes', async () => {
    for (const r of R.slice(0, 5)) {
      const res = await request(c.app)[r.m.toLowerCase()](`${API}${r.url(fx)}`).set('Authorization', 'Bearer not.a.jwt');
      expectError(res, 401, 'UNAUTHENTICATED');
    }
  });
});

describe('forbidden identities get 403 (never 200/404/400) on every restricted route', () => {
  for (const r of R.filter((x) => x.deny.length)) {
    for (const who of r.deny) {
      const expected = r.status || 403;
      it(`${label(r)} as ${who} -> ${expected}`, async () => {
        const res = await send(r, who);
        expectError(res, expected, expected === 403 ? 'FORBIDDEN' : 'NOT_FOUND');
      });
    }
  }
});

describe('denied requests have no side effects', () => {
  it('data unchanged after all forbidden attempts', () => {
    expect(c.db.prepare('SELECT count(*) n FROM users').get().n).toBe(27);
    expect(c.db.prepare("SELECT status FROM leave_requests WHERE id = ?").get(fx.leaveId).status).toBe('pending');
    expect(c.db.prepare("SELECT status FROM payslips WHERE id = ?").get(fx.draftId).status).toBe('draft');
    expect(c.db.prepare('SELECT first_name FROM employees WHERE id = ?').get(fx.e12).first_name).toBe('Sameer');
    expect(c.db.prepare('SELECT status FROM employees WHERE id = ?').get(fx.e6).status).toBe('active');
    expect(c.db.prepare('SELECT count(*) n FROM departments').get().n).toBe(5);
    expect(c.db.prepare('SELECT count(*) n FROM leave_types').get().n).toBe(4);
  });
});

describe('public routes stay public', () => {
  it('/health, /config, /auth/login need no token', async () => {
    expect((await c.anon.get('/health')).status).toBe(200);
    expect((await c.anon.get('/config')).status).toBe(200);
    expect((await c.anon.post('/auth/login', { email: 'x@y.test', password: 'p' })).status).toBe(401);   // reached the handler, not blocked by auth middleware
  });
});

describe('contract coverage: every documented endpoint is in the permission table', () => {
  it('parses docs/API_CONTRACT.md and finds no untested endpoint', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const md = fs.readFileSync(path.join(here, '..', '..', 'docs', 'API_CONTRACT.md'), 'utf8');
    const found = new Set();
    for (const m of md.matchAll(/^(?:###\s+|- `)(GET|POST|PATCH|PUT|DELETE) (\/[^\s`?]*)/gm)) found.add(`${m[1]} ${m[2].replace(/:\w+/g, ':p')}`);
    // designations: contract says "same five endpoints and rules as departments"
    for (const k of [...found]) if (k.includes('/employees/departments')) found.add(k.replace('departments', 'designations'));
    const PUBLIC = new Set(['GET /config', 'GET /health', 'POST /auth/login']);
    const covered = new Set(R.map((r) => `${r.m} ${r.p.replace(/:\w+/g, ':p')}`));
    const missing = [...found].filter((k) => !PUBLIC.has(k) && !covered.has(k));
    expect(missing).toEqual([]);
    expect(found.size).toBeGreaterThan(55);
  });
});
