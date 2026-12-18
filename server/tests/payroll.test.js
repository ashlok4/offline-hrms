import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createCtx, expectError } from './helpers.js';

let c;
const P = '/payroll-dashboard';
const UNPAID = 4, ANNUAL = 1;
let F, F2, NOSAL; // employee ids
beforeAll(async () => {
  c = createCtx();
  const mkEmp = async (first, email, hire) => {
    const e = await c.as('hr').post('/employees', { first_name: first, last_name: 'Payroll', email, hire_date: hire, department_id: 3 });
    const u = await c.as('admin').post('/users', { employee_id: e.body.data.id, email, password: 'Password123!', role: 'Employee' });
    if (e.status !== 201 || u.status !== 201) throw new Error('setup failed');
    return e.body.data.id;
  };
  F = await mkEmp('Fiona', 'fiona.payroll@hrms.test', '2026-01-05');
  F2 = await mkEmp('Felix', 'felix.payroll@hrms.test', '2026-03-02');
  NOSAL = await mkEmp('Nosal', 'nosal.payroll@hrms.test', '2026-01-05');
});
afterAll(() => c.cleanup());

const addSalary = (employee_id, over = {}) => c.as('hr').post(`${P}/salary-structures`, { employee_id, basic: 5000000, allowances: 1000000, fixed_deductions: 200000, effective_from: '2026-01-01', ...over });

describe('salary structures', () => {
  it('POST creates (201); defaults allowances/fixed_deductions to 0', async () => {
    const r = await addSalary(F);
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ employee_id: F, employee_name: 'Fiona Payroll', basic: 5000000, allowances: 1000000, fixed_deductions: 200000, effective_from: '2026-01-01' });
    const r2 = await c.as('admin').post(`${P}/salary-structures`, { employee_id: F2, basic: 5000000, allowances: 1000000, fixed_deductions: 200000, effective_from: '2026-03-01' });
    expect(r2.status).toBe(201);
    const d = await c.as('hr').post(`${P}/salary-structures`, { employee_id: NOSAL, basic: 100, effective_from: '2030-01-01' });
    expect(d.status).toBe(201);
    expect(d.body.data).toMatchObject({ allowances: 0, fixed_deductions: 0 });
  });
  it('validation: non-integers, negatives, strings, bad date, missing fields -> 400; unknown employee -> 404; duplicate -> 409', async () => {
    for (const over of [{ basic: 100.5 }, { basic: -1 }, { basic: '5000' }, { allowances: -5 }, { fixed_deductions: 1.2 }, { effective_from: '2026-13-01' }, { effective_from: 'soon' }, { basic: undefined }, { effective_from: undefined }, { employee_id: 'x' }]) {
      expectError(await addSalary(F, { ...over, effective_from: over.effective_from === undefined && 'effective_from' in over ? undefined : (over.effective_from ?? '2027-01-01') }), 400, 'VALIDATION_ERROR');
    }
    expectError(await addSalary(99999), 404, 'NOT_FOUND');
    expectError(await addSalary(F, { effective_from: '2026-01-01' }), 409, 'CONFLICT');
  });
  it('GET list: Admin/HR, paged, filter by employee_id, q, sort', async () => {
    const r = await c.as('hr').get(`${P}/salary-structures?pageSize=100`);
    expect(r.status).toBe(200);
    expect(r.body.meta.total).toBeGreaterThanOrEqual(27);
    expect(r.body.data[0]).toEqual(expect.objectContaining({ id: expect.any(Number), employee_id: expect.any(Number), employee_name: expect.any(String), basic: expect.any(Number), allowances: expect.any(Number), fixed_deductions: expect.any(Number), effective_from: expect.any(String) }));
    const dates = r.body.data.map((x) => x.effective_from);
    expect([...dates].sort().reverse()).toEqual(dates);   // default -effective_from
    const f = await c.as('hr').get(`${P}/salary-structures?employee_id=${c.idOf('E0001')}`);
    expect(f.body.data.length).toBe(2);
    const q = await c.as('hr').get(`${P}/salary-structures?q=Fiona`);
    expect(q.body.data.map((x) => x.employee_id)).toEqual([F]);
    const s = await c.as('hr').get(`${P}/salary-structures?sort=basic&pageSize=100`);
    const b = s.body.data.map((x) => x.basic);
    expect([...b].sort((x, y) => x - y)).toEqual(b);
    expectError(await c.as('hr').get(`${P}/salary-structures?sort=bogus`), 400, 'VALIDATION_ERROR');
  });
  it('GET current/:employeeId picks greatest effective_from <= month end; null when none; 404 unknown', async () => {
    const id = c.idOf('E0001'); // seeded: 2025-01-01 (older) and 2026-01-01 (raise)
    const cur = await c.as('hr').get(`${P}/salary-structures/current/${id}?month=2026-02`);
    const old = await c.as('hr').get(`${P}/salary-structures/current/${id}?month=2025-12`);
    expect(cur.body.data.effective_from).toBe('2026-01-01');
    expect(old.body.data.effective_from).toBe('2025-01-01');
    expect(cur.body.data.basic).toBeGreaterThan(old.body.data.basic);
    expect((await c.as('hr').get(`${P}/salary-structures/current/${id}?month=2024-12`)).body).toEqual({ data: null });
    const dflt = await c.as('hr').get(`${P}/salary-structures/current/${id}`);   // default = current month (2026-03)
    expect(dflt.body.data.effective_from).toBe('2026-01-01');
    expectError(await c.as('hr').get(`${P}/salary-structures/current/99999`), 404, 'NOT_FOUND');
    expectError(await c.as('hr').get(`${P}/salary-structures/current/${id}?month=2026-3`), 400, 'VALIDATION_ERROR');
  });
  it('Employee may read own current structure only', async () => {
    expect((await c.as('E0006').get(`${P}/salary-structures/current/${c.idOf('E0006')}`)).status).toBe(200);
    expectError(await c.as('E0006').get(`${P}/salary-structures/current/${c.idOf('E0007')}`), 403, 'FORBIDDEN');
  });
  it('PUT updates (subset), validates, 404/409', async () => {
    const created = await addSalary(NOSAL, { effective_from: '2026-02-01', basic: 111 });
    const id = created.body.data.id;
    const u = await c.as('hr').put(`${P}/salary-structures/${id}`, { basic: 222, allowances: 5 });
    expect(u.status).toBe(200); expect(u.body.data).toMatchObject({ basic: 222, allowances: 5, effective_from: '2026-02-01' });
    expectError(await c.as('hr').put(`${P}/salary-structures/${id}`, {}), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').put(`${P}/salary-structures/${id}`, { basic: 1.5 }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').put(`${P}/salary-structures/${id}`, { effective_from: '2030-01-01' }), 409, 'CONFLICT');
    expectError(await c.as('hr').put(`${P}/salary-structures/99999`, { basic: 1 }), 404, 'NOT_FOUND');
    // remove so NOSAL really has "no structure effective" for Jan/Feb/Mar tests
    c.db.prepare('DELETE FROM salary_structures WHERE id = ?').run(id);
  });
});

describe('payslip generation: payroll rules', () => {
  it('rules from the contract: working days, absent, unpaid leave, daily rate, deduction, net (contract example numbers)', async () => {
    // F2: hired Mon 2026-03-02. Today = Tue 2026-03-10 => evaluated days Mar 2..Mar 9.
    const ins = c.db.prepare('INSERT INTO attendance (employee_id, date, check_in, check_out, status) VALUES (?,?,?,?,?)');
    for (const d of ['2026-03-02', '2026-03-03', '2026-03-04']) ins.run(F2, d, `${d}T03:30:00.000Z`, `${d}T12:00:00.000Z`, 'present');
    // Mar 5 (Thu): no row => absent (1). Mar 6 (Fri) + Mar 9 (Mon): approved UNPAID leave => 2 unpaid-leave days
    c.db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, days, status) VALUES (?,?,?,?,?, 'approved')`).run(F2, UNPAID, '2026-03-06', '2026-03-06', 1);
    c.db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, days, status) VALUES (?,?,?,?,?, 'approved')`).run(F2, UNPAID, '2026-03-09', '2026-03-09', 1);
    // a PAID approved leave day and pending/rejected unpaid requests must not count as unpaid
    c.db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, days, status) VALUES (?,?,?,?,?, 'pending')`).run(F2, UNPAID, '2026-03-17', '2026-03-17', 1);

    const r = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-03', employee_id: F2 });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      employee_id: F2, employee_name: 'Felix Payroll', department_name: 'Finance', month: '2026-03',
      basic: 5000000, allowances: 1000000, fixed_deductions: 200000,
      working_days: 22, absent_days: 1, unpaid_leave_days: 2, unpaid_days: 3,
      daily_rate: 272727, unpaid_deduction: 818182, net_pay: 4981818,
      status: 'draft', generated_by: c.idOf('hr'), finalized_by: null, finalized_at: null,
    });
    expect(r.body.data.employee_code).toMatch(/^E\d{4}$/);
    expect(r.body.data.generated_at).toMatch(/Z$/);
    for (const k of ['basic', 'allowances', 'fixed_deductions', 'daily_rate', 'unpaid_deduction', 'net_pay']) expect(Number.isInteger(r.body.data[k])).toBe(true);
  });
  it('half-days count as present; approved paid leave and weekends are not absences; days before hire are ignored', async () => {
    // F: hired 2026-01-05, evaluate Feb 2026 (20 weekdays). Attendance: all weekdays present except specific ones.
    const days = [];
    for (let d = 1; d <= 28; d++) { const dt = new Date(Date.UTC(2026, 1, d)); if (![0, 6].includes(dt.getUTCDay())) days.push(`2026-02-${String(d).padStart(2, '0')}`); }
    expect(days).toHaveLength(20);
    const ins = c.db.prepare('INSERT INTO attendance (employee_id, date, check_in, check_out, status) VALUES (?,?,?,?,?)');
    for (const d of days) {
      if (d === '2026-02-02') continue;                                           // no row => absent
      if (d === '2026-02-03') { ins.run(F, d, null, null, 'absent'); continue; }  // explicit absent row => absent
      if (d === '2026-02-04') { ins.run(F, d, `${d}T04:00:00.000Z`, `${d}T07:00:00.000Z`, 'half-day'); continue; } // half-day => not unpaid
      if (d === '2026-02-16') continue;                                           // covered by approved PAID leave => not absent
      ins.run(F, d, `${d}T04:00:00.000Z`, `${d}T12:00:00.000Z`, 'present');
    }
    c.db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, days, status) VALUES (?,?,?,?,?, 'approved')`).run(F, ANNUAL, '2026-02-16', '2026-02-16', 1);
    const r = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-02', employee_id: F });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ working_days: 20, absent_days: 2, unpaid_leave_days: 0, unpaid_days: 2, daily_rate: 300000, unpaid_deduction: 600000, net_pay: 6000000 - 200000 - 600000 });
  });
  it('January payslip uses the structure effective then; a mid-month hire still divides by the full month; pre-hire days not absent', async () => {
    const r = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-01', employee_id: F });
    expect(r.status).toBe(200);
    // Jan 2026: 22 weekdays; hired Mon Jan 5 => Jan 1 (Thu) and Jan 2 (Fri) are before hire => not absent. No attendance rows => absent = weekdays Jan 5..30 = 20
    expect(r.body.data.working_days).toBe(22);
    expect(r.body.data.absent_days).toBe(20);
    expect(r.body.data.unpaid_deduction).toBe(Math.round((6000000 * 20) / 22));
  });
  it('regenerating a draft replaces it (same id) after salary change; generated_at/by updated', async () => {
    const before = (await c.as('hr').get(`${P}/payslips?employee_id=${F}&month=2026-02`)).body.data[0];
    const sid = c.db.prepare('SELECT id FROM salary_structures WHERE employee_id = ? AND effective_from = ?').get(F, '2026-01-01').id;
    expect((await c.as('admin').put(`${P}/salary-structures/${sid}`, { basic: 6000000 })).status).toBe(200);
    c.setNow(new Date(2026, 2, 10, 15, 0));
    const r = await c.as('admin').post(`${P}/payslips/generate`, { month: '2026-02', employee_id: F });
    expect(r.status).toBe(200);
    expect(r.body.data.id).toBe(before.id);
    expect(r.body.data).toMatchObject({ basic: 6000000, generated_by: 1, status: 'draft' });
    expect(r.body.data.generated_at).not.toBe(before.generated_at);
    expect(r.body.data.net_pay).toBe(7000000 - 200000 - Math.round(7000000 * 2 / 20));
    expect(c.db.prepare('SELECT count(*) n FROM payslips WHERE employee_id = ? AND month = ?').get(F, '2026-02').n).toBe(1);
  });
  it('salary structure edits never alter existing payslip snapshots', async () => {
    const sid = c.db.prepare('SELECT id FROM salary_structures WHERE employee_id = ? AND effective_from = ?').get(F2, '2026-03-01').id;
    const before = (await c.as('hr').get(`${P}/payslips?employee_id=${F2}&month=2026-03`)).body.data[0];
    await c.as('hr').put(`${P}/salary-structures/${sid}`, { basic: 9999999 });
    const after = (await c.as('hr').get(`${P}/payslips/${before.id}`)).body.data;
    expect(after.basic).toBe(before.basic); expect(after.net_pay).toBe(before.net_pay);
    await c.as('hr').put(`${P}/salary-structures/${sid}`, { basic: 5000000 });
  });
  it('single-generate errors: 404 unknown employee, 422 NO_SALARY_STRUCTURE, 422 NOT_EMPLOYED, 400 future month / bad month / bad body', async () => {
    expectError(await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-03', employee_id: 99999 }), 404, 'NOT_FOUND');
    expectError(await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-03', employee_id: NOSAL }), 422, 'NO_SALARY_STRUCTURE');
    expectError(await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-02', employee_id: F2 }), 422, 'NOT_EMPLOYED');
    for (const body of [{ month: '2026-04' }, { month: '2027-01', employee_id: F }, { month: '2026-3' }, { month: '2026-13' }, {}, { month: '2026-03', employee_id: 'x' }]) {
      expectError(await c.as('hr').post(`${P}/payslips/generate`, body), 400, 'VALIDATION_ERROR');
    }
  });
  it('explicitly targeting an inactive employee works; bulk skips inactive silently', async () => {
    const r = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-02', employee_id: c.idOf('E0014') });
    expect(r.status).toBe(200); expect(r.body.data.employee_id).toBe(c.idOf('E0014'));
  });
  it('bulk generate: data[] + skipped[] reasons (PAYSLIP_FINALIZED, NOT_EMPLOYED, NO_SALARY_STRUCTURE); inactive not reported; atomic', async () => {
    // January: seeded payslips are finalized, F already has a draft -> regenerated; F2 & E0027 not yet hired; NOSAL has no structure
    const r = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-01' });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.data)).toBe(true);
    expect(r.body.data.map((p) => p.employee_id)).toEqual([F]);
    const reasons = (reason) => r.body.skipped.filter((s) => s.reason === reason).map((s) => s.employee_id);
    expect(reasons('NOT_EMPLOYED').sort((a, b) => a - b)).toEqual([c.idOf('E0027'), F2].sort((a, b) => a - b));
    expect(reasons('NO_SALARY_STRUCTURE')).toEqual([NOSAL]);
    expect(reasons('PAYSLIP_FINALIZED').length).toBeGreaterThan(15);
    expect(r.body.skipped.some((s) => s.employee_id === c.idOf('E0014') || s.employee_id === c.idOf('E0022'))).toBe(false);
    expect(r.body.skipped.every((s) => ['NO_SALARY_STRUCTURE', 'PAYSLIP_FINALIZED', 'NOT_EMPLOYED'].includes(s.reason))).toBe(true);
  });
  it('bulk for a fresh month generates one draft per eligible active employee; unique per (employee, month)', async () => {
    const r = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-02' });
    expect(r.status).toBe(200);
    const ids = r.body.data.map((p) => p.employee_id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.body.data.every((p) => p.status === 'draft' && p.month === '2026-02')).toBe(true);
    expect(ids).toContain(c.idOf('E0005'));
    expect(ids).not.toContain(c.idOf('E0014'));
    const dup = c.db.prepare('SELECT employee_id, count(*) n FROM payslips WHERE month = ? GROUP BY employee_id HAVING n > 1').all('2026-02');
    expect(dup).toEqual([]);
    // running it again replaces drafts without creating duplicates
    const again = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-02' });
    expect(again.status).toBe(200);
    expect(c.db.prepare('SELECT count(*) n FROM payslips WHERE month = ?').get('2026-02').n).toBe(c.db.prepare('SELECT count(DISTINCT employee_id) n FROM payslips WHERE month = ?').get('2026-02').n);
  });
  it('future month generation is blocked even in bulk (400)', async () => {
    expectError(await c.as('admin').post(`${P}/payslips/generate`, { month: '2026-12' }), 400, 'VALIDATION_ERROR');
  });
});

describe('payslip list / view / finalize', () => {
  let draftId, e5Draft;
  it('GET /payslips (Admin/HR): paged, filters (month, status, employee_id, q), sort', async () => {
    const r = await c.as('hr').get(`${P}/payslips?pageSize=100`);
    expect(r.status).toBe(200);
    expect(r.body.meta.total).toBeGreaterThan(40);
    const months = r.body.data.map((p) => p.month);
    expect([...months].sort().reverse()).toEqual(months);             // default -month
    const jan = await c.as('hr').get(`${P}/payslips?month=2026-01&status=finalized&pageSize=100`);
    expect(jan.body.data.every((p) => p.month === '2026-01' && p.status === 'finalized')).toBe(true);
    const q = await c.as('hr').get(`${P}/payslips?q=Fiona`);
    expect(q.body.data.every((p) => p.employee_id === F)).toBe(true);
    const sorted = await c.as('hr').get(`${P}/payslips?sort=net_pay&month=2026-01&pageSize=100`);
    const np = sorted.body.data.map((p) => p.net_pay);
    expect([...np].sort((a, b) => a - b)).toEqual(np);
    for (const qs of ['month=2026-1', 'status=paid', 'sort=basic']) expectError(await c.as('hr').get(`${P}/payslips?${qs}`), 400, 'VALIDATION_ERROR');
    draftId = (await c.as('hr').get(`${P}/payslips?employee_id=${F}&month=2026-02`)).body.data[0].id;
    e5Draft = (await c.as('hr').get(`${P}/payslips?employee_id=${c.idOf('E0005')}&month=2026-02`)).body.data[0];
  });
  it('Employee sees only own FINALIZED payslips (drafts hidden); other employee_id -> 403', async () => {
    const mine = await c.as('E0005').get(`${P}/payslips?pageSize=100`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.length).toBeGreaterThan(0);
    expect(mine.body.data.every((p) => p.employee_id === c.idOf('E0005') && p.status === 'finalized')).toBe(true);
    expect(mine.body.data.some((p) => p.month === '2026-02')).toBe(false);           // Feb is a draft
    const explicit = await c.as('E0005').get(`${P}/payslips?employee_id=${c.idOf('E0005')}`);
    expect(explicit.body.meta.total).toBe(mine.body.meta.total);
    expectError(await c.as('E0005').get(`${P}/payslips?employee_id=${c.idOf('E0006')}`), 403, 'FORBIDDEN');
    const draftsOnly = await c.as('E0005').get(`${P}/payslips?status=draft`);
    expect(draftsOnly.body.data).toEqual([]);
  });
  it('GET /payslips/:id: Employee own finalized 200; own draft 404; someone else\'s 403; Admin/HR any; unknown 404', async () => {
    const jan = (await c.as('E0005').get(`${P}/payslips?month=2026-01`)).body.data[0];
    expect((await c.as('E0005').get(`${P}/payslips/${jan.id}`)).status).toBe(200);
    expectError(await c.as('E0005').get(`${P}/payslips/${e5Draft.id}`), 404, 'NOT_FOUND');
    expectError(await c.as('E0006').get(`${P}/payslips/${jan.id}`), 403, 'FORBIDDEN');
    expect((await c.as('admin').get(`${P}/payslips/${e5Draft.id}`)).status).toBe(200);
    expectError(await c.as('hr').get(`${P}/payslips/99999`), 404, 'NOT_FOUND');
    expectError(await c.as('hr').get(`${P}/payslips/abc`), 400, 'VALIDATION_ERROR');
  });
  it('finalize: draft -> finalized (+ notice to the employee); twice -> 409; regenerate blocked; visible to the employee afterwards', async () => {
    const nBefore = c.db.prepare(`SELECT count(*) n FROM outbox o JOIN users u ON u.id = o.recipient_user_id WHERE u.employee_id = ? AND o.type = 'payslip_finalized'`).get(c.idOf('E0005')).n;
    const r = await c.as('hr').post(`${P}/payslips/${e5Draft.id}/finalize`);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ id: e5Draft.id, status: 'finalized', finalized_by: c.idOf('hr') });
    expect(r.body.data.finalized_at).toMatch(/Z$/);
    const n = c.db.prepare(`SELECT o.* FROM outbox o JOIN users u ON u.id = o.recipient_user_id WHERE u.employee_id = ? AND o.type = 'payslip_finalized' ORDER BY o.id`).all(c.idOf('E0005'));
    expect(n.length).toBe(nBefore + 1);
    expect(n.at(-1)).toMatchObject({ related_type: 'payslip', related_id: e5Draft.id });
    expectError(await c.as('hr').post(`${P}/payslips/${e5Draft.id}/finalize`), 409, 'PAYSLIP_FINALIZED');
    expectError(await c.as('admin').post(`${P}/payslips/generate`, { month: '2026-02', employee_id: c.idOf('E0005') }), 409, 'PAYSLIP_FINALIZED');
    expect((await c.as('E0005').get(`${P}/payslips/${e5Draft.id}`)).status).toBe(200);
    // bulk regeneration skips it with PAYSLIP_FINALIZED and does not alter it
    const bulk = await c.as('hr').post(`${P}/payslips/generate`, { month: '2026-02' });
    expect(bulk.body.skipped).toContainEqual({ employee_id: c.idOf('E0005'), reason: 'PAYSLIP_FINALIZED' });
    expect((await c.as('hr').get(`${P}/payslips/${e5Draft.id}`)).body.data.finalized_at).toBe(r.body.data.finalized_at);
    expectError(await c.as('hr').post(`${P}/payslips/99999/finalize`), 404, 'NOT_FOUND');
    void draftId;
  });
  it('no delete / update endpoints for payslips', async () => {
    const jan = (await c.as('hr').get(`${P}/payslips?month=2026-01&pageSize=1`)).body.data[0];
    for (const m of ['delete', 'put', 'patch']) {
      const r = await c.as('admin')[m](`${P}/payslips/${jan.id}`, m === 'delete' ? undefined : { net_pay: 1 });
      expect([404, 405]).toContain(r.status);
    }
    expect((await c.as('hr').get(`${P}/payslips/${jan.id}`)).body.data.net_pay).toBe(jan.net_pay);
  });
});
