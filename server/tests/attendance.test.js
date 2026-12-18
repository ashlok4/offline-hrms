import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createCtx, expectError, at } from './helpers.js';

let c;
const A = '/attendance-leave';
beforeAll(() => { c = createCtx(); });
afterAll(() => c.cleanup());
const ANNUAL = 1;

describe('check-in / check-out', () => {
  it('GET /attendance/today is null before check-in', async () => {
    const r = await c.as('E0020').get(`${A}/attendance/today`);
    expect(r.status).toBe(200); expect(r.body).toEqual({ data: null });
  });
  it('check-out without check-in -> 409 NOT_CHECKED_IN', async () => {
    expectError(await c.as('E0020').post(`${A}/attendance/check-out`), 409, 'NOT_CHECKED_IN');
  });
  it('check-in -> 201 record (open), duplicate -> 409 ALREADY_CHECKED_IN, today returns it', async () => {
    c.setNow(at(2026, 3, 10, 9, 5));
    const r = await c.as('E0020').post(`${A}/attendance/check-in`);
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ employee_id: c.idOf('E0020'), date: '2026-03-10', check_out: null, status: 'present' });
    expect(r.body.data.check_in).toBe(at(2026, 3, 10, 9, 5).toISOString());
    expect(r.body.data.check_in).toMatch(/\.\d{3}Z$/);
    expectError(await c.as('E0020').post(`${A}/attendance/check-in`), 409, 'ALREADY_CHECKED_IN');
    const t = await c.as('E0020').get(`${A}/attendance/today`);
    expect(t.body.data.id).toBe(r.body.data.id);
    expect(c.db.prepare('SELECT count(*) n FROM attendance WHERE employee_id = ? AND date = ?').get(c.idOf('E0020'), '2026-03-10').n).toBe(1);
  });
  it('check-out: full day -> present with worked_minutes; second check-out -> 409 ALREADY_CHECKED_OUT', async () => {
    c.setNow(at(2026, 3, 10, 17, 35));
    const r = await c.as('E0020').post(`${A}/attendance/check-out`);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ status: 'present', worked_minutes: 510 });
    expect(r.body.data.check_out).toBe(at(2026, 3, 10, 17, 35).toISOString());
    expectError(await c.as('E0020').post(`${A}/attendance/check-out`), 409, 'ALREADY_CHECKED_OUT');
    expectError(await c.as('E0020').post(`${A}/attendance/check-in`), 409, 'ALREADY_CHECKED_IN');
  });
  it('worked < 240 minutes -> half-day', async () => {
    c.setNow(at(2026, 3, 10, 9, 0));
    expect((await c.as('E0021').post(`${A}/attendance/check-in`)).status).toBe(201);
    c.setNow(at(2026, 3, 10, 12, 0));
    const r = await c.as('E0021').post(`${A}/attendance/check-out`);
    expect(r.body.data).toMatchObject({ status: 'half-day', worked_minutes: 180 });
  });
  it('exactly 240 minutes -> present', async () => {
    c.setNow(at(2026, 3, 10, 9, 0));
    await c.as('E0023').post(`${A}/attendance/check-in`);
    c.setNow(at(2026, 3, 10, 13, 0));
    expect((await c.as('E0023').post(`${A}/attendance/check-out`)).body.data.status).toBe('present');
  });
  it('weekend check-in -> 409 NOT_WORKING_DAY (Sat and Sun)', async () => {
    for (const d of [14, 15]) {
      c.setNow(at(2026, 3, d, 9, 0));
      expectError(await c.as('E0024').post(`${A}/attendance/check-in`), 409, 'NOT_WORKING_DAY');
    }
    c.setNow(at(2026, 3, 10, 9, 0));
  });
  it('approved-leave day -> 409 ON_LEAVE', async () => {
    c.setNow(at(2026, 3, 10, 9, 0));
    const lr = await c.as('E0024').post(`${A}/leave/requests`, { leave_type_id: ANNUAL, start_date: '2026-03-10', end_date: '2026-03-11', reason: 'x' });
    expect(lr.status).toBe(201);
    expect((await c.as('hr').post(`${A}/leave/requests/${lr.body.data.id}/decide`, { decision: 'approved' })).status).toBe(200);
    expectError(await c.as('E0024').post(`${A}/attendance/check-in`), 409, 'ON_LEAVE');
  });
  it('check-in ignores any employee_id in the body (own only)', async () => {
    const r = await c.as('E0017').post(`${A}/attendance/check-in`, { employee_id: c.idOf('E0016') });
    expect([201, 400]).toContain(r.status);
    if (r.status === 201) expect(r.body.data.employee_id).toBe(c.idOf('E0017'));
    expect(c.db.prepare('SELECT count(*) n FROM attendance WHERE employee_id = ? AND date = ?').get(c.idOf('E0016'), '2026-03-10').n).toBe(0);
  });
  it('unauthenticated -> 401', async () => {
    expectError(await c.anon.post(`${A}/attendance/check-in`), 401, 'UNAUTHENTICATED');
    expectError(await c.anon.get(`${A}/attendance/today`), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /attendance/monthly', () => {
  it('validates month (required, YYYY-MM)', async () => {
    for (const qs of ['', 'month=2026-3', 'month=2026-13', 'month=March', 'month=2026-03-01']) {
      expectError(await c.as('E0020').get(`${A}/attendance/monthly?${qs}`), 400, 'VALIDATION_ERROR');
    }
    expectError(await c.as('E0020').get(`${A}/attendance/monthly?month=2026-03&employee_id=abc`), 400, 'VALIDATION_ERROR');
  });
  it('shape: one entry per calendar day, weekday names, weekend status, summary counts', async () => {
    const r = await c.as('E0020').get(`${A}/attendance/monthly?month=2026-03`);
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d).toMatchObject({ employee_id: c.idOf('E0020'), month: '2026-03' });
    expect(d.days).toHaveLength(31);
    expect(d.days[0]).toMatchObject({ date: '2026-03-01', weekday: 'Sun', status: 'weekend', check_in: null, check_out: null, worked_minutes: null });
    expect(d.days[1].weekday).toBe('Mon');
    expect(d.days[9]).toMatchObject({ date: '2026-03-10', status: 'present', worked_minutes: 510 });
    expect(d.days[10]).toMatchObject({ date: '2026-03-11', status: null });          // future -> no status
    expect(d.summary.working_days).toBe(22);
    expect(d.summary.weekend).toBe(9);
    const count = (s) => d.days.filter((x) => x.status === s).length;
    expect(d.summary).toEqual({ working_days: 22, present: count('present'), half_day: count('half-day'), absent: count('absent'), on_leave: count('on-leave'), weekend: 9 });
    expect(d.days.every((x) => (x.weekday === 'Sat' || x.weekday === 'Sun') === (x.status === 'weekend'))).toBe(true);
  });
  it('open (not yet checked out) record counts as present', async () => {
    c.setNow(at(2026, 3, 10, 9, 0));
    expect((await c.as('E0005').post(`${A}/attendance/check-in`)).status).toBe(201);
    const r = await c.as('E0005').get(`${A}/attendance/monthly?month=2026-03`);
    const day = r.body.data.days[9];
    expect(day.status).toBe('present'); expect(day.check_out).toBeNull(); expect(day.worked_minutes).toBeNull();
  });
  it('absent derivation: past weekdays on/after hire_date with no row are absent; before hire and future are null', async () => {
    const e = await c.as('hr').post('/employees', { first_name: 'Fresh', last_name: 'Joiner', email: 'fresh.joiner@hrms.test', hire_date: '2026-03-04' });
    expect(e.status).toBe(201);
    const u = await c.as('admin').post('/users', { employee_id: e.body.data.id, email: 'fresh.joiner@hrms.test', password: 'Password123!', role: 'Employee' });
    expect(u.status).toBe(201);
    const r = await c.as('admin').get(`${A}/attendance/monthly?month=2026-03&employee_id=${e.body.data.id}`);
    const by = Object.fromEntries(r.body.data.days.map((x) => [x.date, x.status]));
    expect(by['2026-03-02']).toBeNull(); expect(by['2026-03-03']).toBeNull();           // before hire
    for (const d of ['2026-03-04', '2026-03-05', '2026-03-06', '2026-03-09']) expect(by[d]).toBe('absent');
    expect(by['2026-03-10']).toBeNull();                                                 // today, no row yet
    expect(by['2026-03-11']).toBeNull();
    expect(r.body.data.summary.absent).toBe(4);
  });
  it('on-leave: approved leave covers the day (priority over attendance); pending/rejected do not', async () => {
    const mk = async (start, end, who = 'E0007') => (await c.as(who).post(`${A}/leave/requests`, { leave_type_id: ANNUAL, start_date: start, end_date: end })).body.data;
    const ap = await mk('2026-03-02', '2026-03-03');
    const pend = await mk('2026-03-05', '2026-03-05');
    expect((await c.as('E0004').post(`${A}/leave/requests/${ap.id}/decide`, { decision: 'approved' })).status).toBe(200);
    const r = await c.as('E0007').get(`${A}/attendance/monthly?month=2026-03`);
    const by = Object.fromEntries(r.body.data.days.map((x) => [x.date, x.status]));
    expect(by['2026-03-02']).toBe('on-leave'); expect(by['2026-03-03']).toBe('on-leave');
    expect(by['2026-03-05']).not.toBe('on-leave');
    expect(r.body.data.summary.on_leave).toBe(2);
    void pend;
  });
  it('seeded history: a past month for a seeded employee is fully evaluated (no null on weekdays after hire)', async () => {
    const r = await c.as('hr').get(`${A}/attendance/monthly?month=2026-02&employee_id=${c.idOf('E0004')}`);
    expect(r.body.data.days).toHaveLength(28);
    const wk = r.body.data.days.filter((x) => x.weekday !== 'Sat' && x.weekday !== 'Sun');
    expect(wk.every((x) => ['present', 'half-day', 'absent', 'on-leave'].includes(x.status))).toBe(true);
    expect(r.body.data.summary.working_days).toBe(20);
  });
  it('Employee: own only (employee_id=self ok, other -> 403); Admin/HR any; unknown -> 404', async () => {
    expect((await c.as('E0020').get(`${A}/attendance/monthly?month=2026-03&employee_id=${c.idOf('E0020')}`)).status).toBe(200);
    expectError(await c.as('E0020').get(`${A}/attendance/monthly?month=2026-03&employee_id=${c.idOf('E0021')}`), 403, 'FORBIDDEN');
    expect((await c.as('admin').get(`${A}/attendance/monthly?month=2026-03&employee_id=${c.idOf('E0021')}`)).status).toBe(200);
    expectError(await c.as('hr').get(`${A}/attendance/monthly?month=2026-03&employee_id=99999`), 404, 'NOT_FOUND');
  });
});
