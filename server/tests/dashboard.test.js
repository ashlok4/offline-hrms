import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createCtx, expectError, at } from './helpers.js';

let c;
const P = '/payroll-dashboard';
const A = '/attendance-leave';
beforeAll(() => { c = createCtx(); });
afterAll(() => c.cleanup());

const activeCount = (date = '2026-03-10') => c.db.prepare(`SELECT count(*) n FROM employees WHERE status = 'active' AND hire_date <= ?`).get(date).n;

describe('GET /dashboard/overview', () => {
  it('Admin/HR: shape and consistency with DB', async () => {
    const r = await c.as('hr').get(`${P}/dashboard/overview`);
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d.headcount).toEqual({ total: 27, active: 25, inactive: 2 });
    expect(d.headcount_by_department.reduce((s, x) => s + x.count, 0)).toBe(25);   // active only
    expect(d.headcount_by_department.length).toBe(5);
    const cs = d.headcount_by_department.map((x) => x.count);
    expect([...cs].sort((a, b) => b - a)).toEqual(cs);
    expect(d.headcount_by_department[0]).toEqual({ department_id: expect.any(Number), department_name: expect.any(String), count: expect.any(Number) });
    const t = d.attendance_today;
    expect(t.date).toBe('2026-03-10'); expect(t.is_weekend).toBe(false);
    expect(t.absent).toBe(0);                                  // "today" can never be absent yet
    expect(t.present + t.half_day + t.absent + t.on_leave + t.not_checked_in).toBe(activeCount());
    expect(Object.keys(d.leave_summary)).toEqual(expect.arrayContaining(['month', 'by_status', 'by_type']));
    expect(d.leave_summary.month).toBe('2026-03');
    expect(Object.keys(d.leave_summary.by_status).sort()).toEqual(['approved', 'cancelled', 'pending', 'rejected']);
    expect(d.pending_leave_requests).toBe(c.db.prepare(`SELECT count(*) n FROM leave_requests WHERE status = 'pending'`).get().n);
    expect(d.payroll.month).toBe('2026-03');
    expect(d.payroll).toEqual({ month: '2026-03', draft: 0, finalized: 0, missing: expect.any(Number) });
    expect(d.payroll.missing).toBe(c.db.prepare(`SELECT count(*) n FROM employees e WHERE e.status='active' AND EXISTS (SELECT 1 FROM salary_structures s WHERE s.employee_id=e.id AND s.effective_from <= '2026-03-31') AND NOT EXISTS (SELECT 1 FROM payslips p WHERE p.employee_id=e.id AND p.month='2026-03')`).get().n);
  });
  it('attendance_today reflects check-ins; weekends report is_weekend with zeros', async () => {
    c.setNow(at(2026, 3, 10, 9, 0));
    await c.as('E0020').post(`${A}/attendance/check-in`);
    await c.as('E0021').post(`${A}/attendance/check-in`);
    c.setNow(at(2026, 3, 10, 11, 0));
    await c.as('E0021').post(`${A}/attendance/check-out`);        // 2h => half-day
    const d = (await c.as('admin').get(`${P}/dashboard/overview`)).body.data.attendance_today;
    expect(d.present).toBe(1); expect(d.half_day).toBe(1);
    expect(d.not_checked_in).toBe(activeCount() - 2 - d.on_leave);
    c.setNow(at(2026, 3, 14, 10, 0));
    const w = (await c.as('admin').get(`${P}/dashboard/overview`)).body.data.attendance_today;
    expect(w).toMatchObject({ date: '2026-03-14', is_weekend: true, present: 0, half_day: 0, absent: 0, on_leave: 0 });
    c.setNow(at(2026, 3, 10, 12, 0));
  });
  it('approved leave today shows as on_leave; payroll counts move with generated/finalized payslips', async () => {
    const lr = await c.as('E0006').post(`${A}/leave/requests`, { leave_type_id: 1, start_date: '2026-03-10', end_date: '2026-03-10' });
    await c.as('E0003').post(`${A}/leave/requests/${lr.body.data.id}/decide`, { decision: 'approved' });
    expect((await c.as('hr').get(`${P}/dashboard/overview`)).body.data.attendance_today.on_leave).toBeGreaterThanOrEqual(1);
    const before = (await c.as('hr').get(`${P}/dashboard/overview`)).body.data.payroll;
    const g = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-03', employee_id: c.idOf('E0004') });
    expect(g.status).toBe(200);
    const mid = (await c.as('hr').get(`${P}/dashboard/overview`)).body.data.payroll;
    expect(mid).toEqual({ month: '2026-03', draft: 1, finalized: 0, missing: before.missing - 1 });
    await c.as('hr').post(`${P}/payslips/${g.body.data.id}/finalize`);
    const after = (await c.as('hr').get(`${P}/dashboard/overview`)).body.data.payroll;
    expect(after).toEqual({ month: '2026-03', draft: 0, finalized: 1, missing: before.missing - 1 });
  });
  it('headcount counts only active employees after a soft delete', async () => {
    await c.as('hr').delete(`/employees/${c.idOf('E0024')}`);
    const d = (await c.as('hr').get(`${P}/dashboard/overview`)).body.data;
    expect(d.headcount).toEqual({ total: 27, active: 24, inactive: 3 });
    const hc = (await c.as('hr').get(`${P}/dashboard/headcount-by-department`)).body;
    expect(hc.data).toEqual(d.headcount_by_department);
  });
});

describe('GET /dashboard/leave-summary', () => {
  it('matches DB for the requested month; defaults to current month; includes every active leave type', async () => {
    const r = await c.as('hr').get(`${P}/dashboard/leave-summary?month=2026-02`);
    expect(r.status).toBe(200);
    expect(r.body.data.month).toBe('2026-02');
    const db = c.db.prepare(`SELECT status, count(*) n FROM leave_requests WHERE substr(start_date,1,7) = '2026-02' GROUP BY status`).all();
    for (const s of ['pending', 'approved', 'rejected', 'cancelled']) expect(r.body.data.by_status[s]).toBe(db.find((x) => x.status === s)?.n ?? 0);
    expect(r.body.data.by_type.map((t) => t.leave_type_name).sort()).toEqual(['Annual Leave', 'Casual Leave', 'Sick Leave', 'Unpaid Leave']);
    const appr = c.db.prepare(`SELECT COALESCE(SUM(days),0) s FROM leave_requests WHERE status='approved' AND substr(start_date,1,7)='2026-02'`).get().s;
    expect(r.body.data.by_type.reduce((s, t) => s + t.approved_days, 0)).toBe(appr);
    expect(r.body.data.by_type[0]).toEqual({ leave_type_id: expect.any(Number), leave_type_name: expect.any(String), requests: expect.any(Number), approved_days: expect.any(Number) });
    expect((await c.as('hr').get(`${P}/dashboard/leave-summary`)).body.data.month).toBe('2026-03');
    expectError(await c.as('hr').get(`${P}/dashboard/leave-summary?month=2026-2`), 400, 'VALIDATION_ERROR');
  });
});

describe('GET /dashboard/attendance-trends', () => {
  it('defaults: to=today, from=to-29d; weekdays only, ascending, none after today', async () => {
    const r = await c.as('hr').get(`${P}/dashboard/attendance-trends`);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ from: '2026-02-09', to: '2026-03-10' });
    const dates = r.body.data.days.map((d) => d.date);
    expect([...dates].sort()).toEqual(dates);
    expect(dates.every((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()))).toBe(true);
    expect(dates.at(-1) <= '2026-03-10').toBe(true);
    expect(r.body.data.days[0]).toEqual({ date: expect.any(String), present: expect.any(Number), half_day: expect.any(Number), absent: expect.any(Number), on_leave: expect.any(Number), total: expect.any(Number) });
  });
  it('explicit range; past-day totals equal active employees hired by then and agree with the monthly endpoint', async () => {
    const r = await c.as('hr').get(`${P}/dashboard/attendance-trends?from=2026-03-02&to=2026-03-06`);
    expect(r.body.data.days.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']);
    const day = r.body.data.days.find((d) => d.date === '2026-03-04');
    const emps = c.db.prepare(`SELECT id FROM employees WHERE status='active' AND hire_date <= '2026-03-04'`).all();
    expect(day.total).toBe(emps.length);
    expect(day.present + day.half_day + day.absent + day.on_leave).toBe(day.total);
    const tally = { present: 0, 'half-day': 0, absent: 0, 'on-leave': 0 };
    for (const e of emps) {
      const m = await c.as('admin').get(`${A}/attendance/monthly?month=2026-03&employee_id=${e.id}`);
      tally[m.body.data.days[3].status]++;
    }
    expect({ present: day.present, half_day: day.half_day, absent: day.absent, on_leave: day.on_leave })
      .toEqual({ present: tally.present, half_day: tally['half-day'], absent: tally.absent, on_leave: tally['on-leave'] });
  });
  it('validation: span > 92 days, from > to, bad dates -> 400; exactly 92 days ok', async () => {
    expectError(await c.as('hr').get(`${P}/dashboard/attendance-trends?from=2025-12-01&to=2026-03-10`), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').get(`${P}/dashboard/attendance-trends?from=2026-03-10&to=2026-03-01`), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').get(`${P}/dashboard/attendance-trends?from=2026-3-1&to=2026-03-10`), 400, 'VALIDATION_ERROR');
    expect((await c.as('hr').get(`${P}/dashboard/attendance-trends?from=2025-12-09&to=2026-03-10`)).status).toBe(200);   // 92 days inclusive
  });
});

describe('GET /dashboard/me', () => {
  it('any user: own summary with balances, notices, latest finalized payslip', async () => {
    const r = await c.as('E0009').get(`${P}/dashboard/me`);
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d.employee_id).toBe(c.idOf('E0009'));
    expect(d.today).toMatchObject({ date: '2026-03-10', attendance: null, on_leave: false });
    expect(d.leave_balances).toHaveLength(4);
    expect(d.leave_balances[0]).toEqual({ leave_type_id: expect.any(Number), leave_type_name: expect.any(String), is_paid: expect.any(Boolean), allocated: expect.any(Number), used: expect.any(Number), remaining: expect.any(Number) });
    expect(d.latest_payslip).toMatchObject({ month: '2026-01', net_pay: expect.any(Number) });
    expect(d.unread_notices).toBe((await c.as('E0009').get('/outbox/unread-count')).body.data.unread);
    expect(d.pending_approvals).toBe(0);                      // not a manager
  });
  it('pending_approvals = direct reports\' pending requests; Admin excludes non-reports', async () => {
    const expected = (code) => c.db.prepare(`SELECT count(*) n FROM leave_requests r JOIN employees e ON e.id = r.employee_id WHERE r.status='pending' AND e.manager_id = ?`).get(c.idOf(code)).n;
    expect((await c.as('E0003').get(`${P}/dashboard/me`)).body.data.pending_approvals).toBe(expected('E0003'));
    expect((await c.as('admin').get(`${P}/dashboard/me`)).body.data.pending_approvals).toBe(expected('admin'));
    const total = c.db.prepare(`SELECT count(*) n FROM leave_requests WHERE status='pending'`).get().n;
    expect(expected('admin')).toBeLessThan(total);
  });
  it('reflects today\'s attendance, own pending requests and missing-row balances without creating rows', async () => {
    c.setNow(at(2026, 3, 10, 9, 0));
    await c.as('E0008').post(`${A}/attendance/check-in`);
    c.setNow(at(2026, 3, 10, 10, 0));
    await c.as('E0008').post(`${A}/leave/requests`, { leave_type_id: 1, start_date: '2026-06-01', end_date: '2026-06-02' });
    const rows = c.db.prepare('SELECT count(*) n FROM leave_balances').get().n;
    const d = (await c.as('E0008').get(`${P}/dashboard/me`)).body.data;
    expect(d.today.attendance).toMatchObject({ date: '2026-03-10', check_out: null });
    expect(d.my_pending_requests).toBe(c.db.prepare(`SELECT count(*) n FROM leave_requests WHERE employee_id = ? AND status = 'pending'`).get(c.idOf('E0008')).n);
    expect(c.db.prepare('SELECT count(*) n FROM leave_balances').get().n).toBe(rows);
    // employee with no payslip -> null
    const f = await c.as('hr').post('/employees', { first_name: 'No', last_name: 'Slip', email: 'no.slip@hrms.test', hire_date: '2026-03-02' });
    await c.as('admin').post('/users', { employee_id: f.body.data.id, email: 'no.slip@hrms.test', password: 'Password123!', role: 'Employee' });
    const tok = (await c.anon.post('/auth/login', { email: 'no.slip@hrms.test', password: 'Password123!' })).body.data.token;
    const me = await (await import('supertest')).default(c.app).get('/api/v1/payroll-dashboard/dashboard/me').set('Authorization', `Bearer ${tok}`);
    expect(me.body.data.latest_payslip).toBeNull();
    const allocated = me.body.data.leave_balances.find((b) => b.leave_type_name === 'Annual Leave');
    expect(allocated).toMatchObject({ allocated: 18, used: 0, remaining: 18 });
  });
});
