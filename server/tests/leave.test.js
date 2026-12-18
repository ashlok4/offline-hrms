import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createCtx, expectError, at } from './helpers.js';

let c;
const A = '/attendance-leave';
const ANNUAL = 1, SICK = 2, CASUAL = 3, UNPAID = 4;
beforeAll(() => { c = createCtx(); });
afterAll(() => c.cleanup());

const mk = (who, type, start, end, extra = {}) => c.as(who).post(`${A}/leave/requests`, { leave_type_id: type, start_date: start, end_date: end, ...extra });
const notices = (code, type) => c.db.prepare(`SELECT o.* FROM outbox o JOIN users u ON u.id = o.recipient_user_id WHERE u.employee_id = ? AND o.type = ? ORDER BY o.id`).all(c.idOf(code), type);
const balance = async (who, type, empCode) => {
  const r = await c.as(who).get(`${A}/leave/balances?year=2026${empCode ? `&employee_id=${c.idOf(empCode)}` : ''}`);
  return r.body.data.find((b) => b.leave_type_id === type);
};

describe('leave types', () => {
  it('any user lists types (default pageSize 100, sorted by name)', async () => {
    const r = await c.as('E0006').get(`${A}/leave/types`);
    expect(r.status).toBe(200);
    expect(r.body.meta.pageSize).toBe(100);
    expect(r.body.data.map((t) => t.name)).toEqual(['Annual Leave', 'Casual Leave', 'Sick Leave', 'Unpaid Leave']);
    expect(r.body.data[0]).toEqual(expect.objectContaining({ id: expect.any(Number), name: expect.any(String), is_paid: expect.any(Boolean), annual_quota: expect.any(Number), is_active: true }));
    expect(r.body.data.find((t) => t.name === 'Unpaid Leave').is_paid).toBe(false);
  });
  it('Admin/HR create (201), validations, duplicate 409; patch; Employee sees only active', async () => {
    const cr = await c.as('hr').post(`${A}/leave/types`, { name: 'Study Leave', is_paid: true, annual_quota: 5 });
    expect(cr.status).toBe(201);
    expect(cr.body.data).toMatchObject({ name: 'Study Leave', is_paid: true, annual_quota: 5, is_active: true });
    for (const body of [{ name: '', is_paid: true, annual_quota: 5 }, { name: 'N', is_paid: 'yes', annual_quota: 5 }, { name: 'N', is_paid: true, annual_quota: -1 },
      { name: 'N', is_paid: true, annual_quota: 366 }, { name: 'N', is_paid: true, annual_quota: 1.5 }, { name: 'N', is_paid: true }, { name: 'x'.repeat(101), is_paid: true, annual_quota: 1 }]) {
      expectError(await c.as('hr').post(`${A}/leave/types`, body), 400, 'VALIDATION_ERROR');
    }
    expectError(await c.as('hr').post(`${A}/leave/types`, { name: 'study leave', is_paid: true, annual_quota: 5 }), 409, 'CONFLICT');
    const p = await c.as('admin').patch(`${A}/leave/types/${cr.body.data.id}`, { is_active: false, annual_quota: 7 });
    expect(p.status).toBe(200); expect(p.body.data).toMatchObject({ is_active: false, annual_quota: 7 });
    expectError(await c.as('admin').patch(`${A}/leave/types/${cr.body.data.id}`, { name: 'Annual Leave' }), 409, 'CONFLICT');
    expectError(await c.as('admin').patch(`${A}/leave/types/99999`, { name: 'Q' }), 404, 'NOT_FOUND');
    const emp = await c.as('E0006').get(`${A}/leave/types?is_active=false`);
    expect(emp.body.data.every((t) => t.is_active)).toBe(true);
    const adm = await c.as('admin').get(`${A}/leave/types?is_active=false`);
    expect(adm.body.data.map((t) => t.name)).toEqual(['Study Leave']);
  });
});

describe('leave balances', () => {
  it('one row per active type with allocated/used/pending/remaining; Employee own only', async () => {
    const r = await c.as('E0006').get(`${A}/leave/balances`);
    expect(r.status).toBe(200);
    expect(r.body.meta).toBeUndefined();
    expect(r.body.data).toHaveLength(4);
    const annual = r.body.data.find((b) => b.leave_type_id === ANNUAL);
    expect(annual).toMatchObject({ employee_id: c.idOf('E0006'), leave_type_name: 'Annual Leave', is_paid: true, year: 2026, allocated: 18 });
    expect(annual.remaining).toBe(annual.allocated - annual.used - annual.pending);
    expectError(await c.as('E0006').get(`${A}/leave/balances?employee_id=${c.idOf('E0007')}`), 403, 'FORBIDDEN');
    expect((await c.as('E0006').get(`${A}/leave/balances?employee_id=${c.idOf('E0006')}`)).status).toBe(200);
    expect((await c.as('hr').get(`${A}/leave/balances?employee_id=${c.idOf('E0007')}`)).status).toBe(200);
    expectError(await c.as('hr').get(`${A}/leave/balances?employee_id=99999`), 404, 'NOT_FOUND');
    expectError(await c.as('hr').get(`${A}/leave/balances?year=abc`), 400, 'VALIDATION_ERROR');
  });
  it('year without rows is created lazily from annual_quota', async () => {
    const r = await c.as('E0006').get(`${A}/leave/balances?year=2027`);
    expect(r.body.data.find((b) => b.leave_type_id === SICK)).toMatchObject({ year: 2027, allocated: 10, used: 0, pending: 0, remaining: 10 });
  });
  it('seeded balances are consistent with approved requests', async () => {
    const rows = c.db.prepare('SELECT employee_id, leave_type_id, year, used FROM leave_balances').all();
    for (const b of rows) {
      const sum = c.db.prepare(`SELECT COALESCE(SUM(days),0) s FROM leave_requests WHERE employee_id=? AND leave_type_id=? AND status='approved' AND substr(start_date,1,4)=?`)
        .get(b.employee_id, b.leave_type_id, String(b.year)).s;
      expect(b.used).toBe(sum);
    }
  });
});

describe('POST /leave/requests: validation', () => {
  it('creates pending request with correct weekday count (Fri-Mon = 2 days) and shape', async () => {
    const r = await mk('E0006', ANNUAL, '2026-04-10', '2026-04-13', { reason: 'Long weekend' });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ employee_id: c.idOf('E0006'), employee_name: 'Dev Kapoor', leave_type_id: ANNUAL, leave_type_name: 'Annual Leave', is_paid: true,
      start_date: '2026-04-10', end_date: '2026-04-13', days: 2, reason: 'Long weekend', status: 'pending', decided_by: null, decided_at: null, comment: null });
    expect(r.body.data.created_at).toMatch(/Z$/);
    await c.as('E0006').post(`${A}/leave/requests/${r.body.data.id}/cancel`, {});
  });
  it('400s: end<start, weekend-only, past month, cross-year, missing/invalid fields, reason too long', async () => {
    const bad = [
      [ANNUAL, '2026-04-15', '2026-04-14'],
      [ANNUAL, '2026-04-11', '2026-04-12'],                   // Sat-Sun only
      [ANNUAL, '2026-02-10', '2026-02-11'],                   // past month
      [ANNUAL, '2026-12-30', '2027-01-04'],                   // crosses year
      [ANNUAL, '2026-4-1', '2026-04-02'],
      [ANNUAL, '2026-04-31', '2026-05-01'],
    ];
    for (const [t, s, e] of bad) expectError(await mk('E0006', t, s, e), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0006').post(`${A}/leave/requests`, { start_date: '2026-04-14', end_date: '2026-04-15' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0006').post(`${A}/leave/requests`, { leave_type_id: 'x', start_date: '2026-04-14', end_date: '2026-04-15' }), 400, 'VALIDATION_ERROR');
    expectError(await mk('E0006', ANNUAL, '2026-04-14', '2026-04-15', { reason: 'r'.repeat(501) }), 400, 'VALIDATION_ERROR');
  });
  it('earlier day in the current month is allowed (only past MONTHS are rejected)', async () => {
    const r = await mk('E0008', SICK, '2026-03-02', '2026-03-02');
    expect(r.status).toBe(201);
    await c.as('E0008').post(`${A}/leave/requests/${r.body.data.id}/cancel`, {});
  });
  it('unknown leave type -> 404; inactive type -> 400', async () => {
    expectError(await mk('E0006', 99999, '2026-04-14', '2026-04-15'), 404, 'NOT_FOUND');
    const t = await c.as('hr').post(`${A}/leave/types`, { name: 'Dormant', is_paid: true, annual_quota: 3, is_active: false });
    expectError(await mk('E0006', t.body.data.id, '2026-04-14', '2026-04-15'), 400, 'VALIDATION_ERROR');
  });
  it('overlap with own pending/approved -> 409 LEAVE_OVERLAP (exact, partial, contained); rejected/cancelled do not block', async () => {
    const a = await mk('E0009', ANNUAL, '2026-05-11', '2026-05-13');
    expect(a.status).toBe(201);
    for (const [s, e] of [['2026-05-11', '2026-05-13'], ['2026-05-13', '2026-05-15'], ['2026-05-08', '2026-05-11'], ['2026-05-12', '2026-05-12']]) {
      expectError(await mk('E0009', SICK, s, e), 409, 'LEAVE_OVERLAP');
    }
    expect((await mk('E0009', ANNUAL, '2026-05-14', '2026-05-14')).status).toBe(201);   // adjacent, fine
    // reject first one -> range is free again
    expect((await c.as('E0005').post(`${A}/leave/requests/${a.body.data.id}/decide`, { decision: 'rejected', comment: 'No' })).status).toBe(200);
    expect((await mk('E0009', SICK, '2026-05-11', '2026-05-13')).status).toBe(201);
    // another employee may overlap freely
    expect((await mk('E0007', ANNUAL, '2026-05-11', '2026-05-13')).status).toBe(201);
  });
  it('paid type: insufficient balance -> 409; pending requests reserve balance; unpaid has no check', async () => {
    expectError(await mk('E0008', ANNUAL, '2026-06-01', '2026-08-31'), 409, 'INSUFFICIENT_BALANCE');   // ~65 days > 18
    const first = await mk('E0008', CASUAL, '2026-06-01', '2026-06-05');                                 // 5 of 6
    expect(first.status).toBe(201);
    expectError(await mk('E0008', CASUAL, '2026-06-08', '2026-06-09'), 409, 'INSUFFICIENT_BALANCE');    // 2 > remaining 1
    expect((await mk('E0008', CASUAL, '2026-06-08', '2026-06-08')).status).toBe(201);                    // exactly remaining
    const b = await balance('E0008', CASUAL);
    expect(b).toMatchObject({ allocated: 6, used: 0, pending: 6, remaining: 0 });
    const unpaid = await mk('E0008', UNPAID, '2026-09-01', '2026-10-30');                                // > quota 30, still ok
    expect(unpaid.status).toBe(201); expect(unpaid.body.data.is_paid).toBe(false);
  });
  it('unauthenticated -> 401', async () => {
    expectError(await c.anon.post(`${A}/leave/requests`, {}), 401, 'UNAUTHENTICATED');
  });
});

describe('decide / cancel lifecycle, balances and notices', () => {
  let reqId;
  it('new request notifies exactly one person: the direct manager (not the requester)', async () => {
    const mBefore = notices('E0004', 'leave_requested').length;
    const rBefore = notices('E0007', 'leave_requested').length;
    const hBefore = notices('hr', 'leave_requested').length;
    const r = await mk('E0007', ANNUAL, '2026-07-06', '2026-07-08');     // E0007 reports to E0004
    expect(r.status).toBe(201); reqId = r.body.data.id;
    const n = notices('E0004', 'leave_requested');
    expect(n.length).toBe(mBefore + 1);
    expect(n.at(-1)).toMatchObject({ related_type: 'leave_request', related_id: reqId, read_at: null });
    expect(notices('E0007', 'leave_requested').length).toBe(rBefore);
    expect(notices('hr', 'leave_requested').length).toBe(hBefore);
  });
  it('requester without a manager: notice goes to each active HR user', async () => {
    const hBefore = notices('hr', 'leave_requested').length;
    const aBefore = notices('admin', 'leave_requested').length;
    const r = await mk('admin', ANNUAL, '2026-07-06', '2026-07-06');    // Admin has no manager
    expect(r.status).toBe(201);
    expect(notices('hr', 'leave_requested').length).toBe(hBefore + 1);
    expect(notices('admin', 'leave_requested').length).toBe(aBefore);
  });
  it('who may decide: unrelated Employee 403, a different manager 403, requester 403 (also Admin/HR own request)', async () => {
    const d = { decision: 'approved' };
    expectError(await c.as('E0006').post(`${A}/leave/requests/${reqId}/decide`, d), 403, 'FORBIDDEN');
    expectError(await c.as('E0010').post(`${A}/leave/requests/${reqId}/decide`, d), 403, 'FORBIDDEN');
    expectError(await c.as('E0007').post(`${A}/leave/requests/${reqId}/decide`, d), 403, 'FORBIDDEN');
    const own = await mk('hr', ANNUAL, '2026-07-13', '2026-07-13');
    expectError(await c.as('hr').post(`${A}/leave/requests/${own.body.data.id}/decide`, d), 403, 'FORBIDDEN');
    const ownA = await mk('admin', ANNUAL, '2026-07-14', '2026-07-14');
    expectError(await c.as('admin').post(`${A}/leave/requests/${ownA.body.data.id}/decide`, d), 403, 'FORBIDDEN');
    expect((await c.as('hr').post(`${A}/leave/requests/${ownA.body.data.id}/decide`, d)).status).toBe(200);       // HR may decide Admin's
    expect((await c.as('admin').post(`${A}/leave/requests/${own.body.data.id}/decide`, d)).status).toBe(200);     // Admin may decide HR's
  });
  it('decide body validation: bad decision 400; reject requires non-empty comment; unknown id 404', async () => {
    expectError(await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'maybe' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, {}), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'rejected' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'rejected', comment: '   ' }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'approved', comment: 'c'.repeat(501) }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('E0004').post(`${A}/leave/requests/99999/decide`, { decision: 'approved' }), 404, 'NOT_FOUND');
    expectError(await c.as('E0004').post(`${A}/leave/requests/abc/decide`, { decision: 'approved' }), 400, 'VALIDATION_ERROR');
  });
  it('manager approves: used += days, status/decider recorded, requester notified once, second decision 409', async () => {
    const before = await balance('E0007', ANNUAL);
    const dBefore = notices('E0007', 'leave_decided').length;
    const r = await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'approved', comment: 'Enjoy' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ id: reqId, status: 'approved', decided_by: c.idOf('E0004'), decided_by_name: 'Rohan Iyer', comment: 'Enjoy', days: 3 });
    expect(r.body.data.decided_at).toMatch(/Z$/);
    const after = await balance('E0007', ANNUAL);
    expect(after.used).toBe(before.used + 3);
    expect(after.pending).toBe(before.pending - 3);
    expect(after.remaining).toBe(before.remaining - 0 - 0); // pending moved to used; remaining unchanged
    const n = notices('E0007', 'leave_decided');
    expect(n.length).toBe(dBefore + 1);
    expect(n.at(-1)).toMatchObject({ related_type: 'leave_request', related_id: reqId });
    expectError(await c.as('E0004').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'rejected', comment: 'no' }), 409, 'INVALID_STATE');
    expectError(await c.as('hr').post(`${A}/leave/requests/${reqId}/decide`, { decision: 'approved' }), 409, 'INVALID_STATE');
  });
  it('rejection: no deduction, comment stored, requester notified; HR may decide any request', async () => {
    const r = await mk('E0012', SICK, '2026-07-20', '2026-07-21');
    const before = await balance('E0012', SICK);
    const d = await c.as('hr').post(`${A}/leave/requests/${r.body.data.id}/decide`, { decision: 'rejected', comment: 'Coverage needed' });
    expect(d.status).toBe(200);
    expect(d.body.data).toMatchObject({ status: 'rejected', comment: 'Coverage needed', decided_by: c.idOf('hr') });
    const after = await balance('E0012', SICK);
    expect(after.used).toBe(before.used);
    expect(after.pending).toBe(before.pending - 2);
    expect(notices('E0012', 'leave_decided').at(-1).related_id).toBe(r.body.data.id);
  });
  it('approval re-validates balance at decision time -> 409 INSUFFICIENT_BALANCE (and state unchanged)', async () => {
    const r = await mk('E0013', CASUAL, '2026-08-03', '2026-08-04');
    c.db.prepare('UPDATE leave_balances SET allocated = 1 WHERE employee_id = ? AND leave_type_id = ? AND year = 2026').run(c.idOf('E0013'), CASUAL);
    expectError(await c.as('E0010').post(`${A}/leave/requests/${r.body.data.id}/decide`, { decision: 'approved' }), 409, 'INSUFFICIENT_BALANCE');
    expect((await c.as('hr').get(`${A}/leave/requests/${r.body.data.id}`)).body.data.status).toBe('pending');
    expect(c.db.prepare('SELECT used FROM leave_balances WHERE employee_id = ? AND leave_type_id = ? AND year = 2026').get(c.idOf('E0013'), CASUAL).used).toBe(0);
  });
  it('approval re-validates overlap at decision time -> 409 LEAVE_OVERLAP', async () => {
    const r = await mk('E0016', ANNUAL, '2026-08-10', '2026-08-11');
    c.db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, days, status) VALUES (?,?,?,?,?, 'approved')`).run(c.idOf('E0016'), SICK, '2026-08-11', '2026-08-12', 2);
    expectError(await c.as('E0015').post(`${A}/leave/requests/${r.body.data.id}/decide`, { decision: 'approved' }), 409, 'LEAVE_OVERLAP');
  });
  it('cancel: requester cancels pending (no balance change) and the manager is notified', async () => {
    const r = await mk('E0007', SICK, '2026-08-17', '2026-08-18');
    const before = await balance('E0007', SICK);
    const mBefore = notices('E0004', 'leave_cancelled').length;
    const x = await c.as('E0007').post(`${A}/leave/requests/${r.body.data.id}/cancel`, { comment: 'Plans changed' });
    expect(x.status).toBe(200);
    expect(x.body.data).toMatchObject({ status: 'cancelled', comment: 'Plans changed', decided_by: c.idOf('E0007') });
    const after = await balance('E0007', SICK);
    expect(after.used).toBe(before.used); expect(after.pending).toBe(before.pending - 2);
    expect(notices('E0004', 'leave_cancelled').length).toBe(mBefore + 1);
    expectError(await c.as('E0007').post(`${A}/leave/requests/${r.body.data.id}/cancel`, {}), 409, 'INVALID_STATE');
  });
  it('cancel approved future leave restores balance; HR cancelling notifies the requester; other Employee 403', async () => {
    const r = await mk('E0017', ANNUAL, '2026-09-07', '2026-09-09');
    await c.as('E0015').post(`${A}/leave/requests/${r.body.data.id}/decide`, { decision: 'approved' });
    const mid = await balance('E0017', ANNUAL);
    expectError(await c.as('E0018').post(`${A}/leave/requests/${r.body.data.id}/cancel`, {}), 403, 'FORBIDDEN');
    const nBefore = notices('E0017', 'leave_cancelled').length;
    const x = await c.as('hr').post(`${A}/leave/requests/${r.body.data.id}/cancel`);
    expect(x.status).toBe(200); expect(x.body.data.status).toBe('cancelled');
    const after = await balance('E0017', ANNUAL);
    expect(after.used).toBe(mid.used - 3);
    expect(after.remaining).toBe(mid.remaining + 3);
    expect(notices('E0017', 'leave_cancelled').length).toBe(nBefore + 1);
  });
  it('cannot cancel approved leave that already ended, nor a rejected one -> 409 INVALID_STATE', async () => {
    const past = await mk('E0018', ANNUAL, '2026-03-02', '2026-03-03');
    await c.as('E0015').post(`${A}/leave/requests/${past.body.data.id}/decide`, { decision: 'approved' });
    expectError(await c.as('E0018').post(`${A}/leave/requests/${past.body.data.id}/cancel`, {}), 409, 'INVALID_STATE');
    expectError(await c.as('hr').post(`${A}/leave/requests/${past.body.data.id}/cancel`, {}), 409, 'INVALID_STATE');
    const rej = await mk('E0018', SICK, '2026-09-14', '2026-09-14');
    await c.as('E0015').post(`${A}/leave/requests/${rej.body.data.id}/decide`, { decision: 'rejected', comment: 'x' });
    expectError(await c.as('E0018').post(`${A}/leave/requests/${rej.body.data.id}/cancel`, {}), 409, 'INVALID_STATE');
    expectError(await c.as('E0018').post(`${A}/leave/requests/99999/cancel`, {}), 404, 'NOT_FOUND');
  });
  it('approved leave on the last day (end_date == today) can still be cancelled', async () => {
    const r = await mk('E0021', SICK, '2026-03-10', '2026-03-10');
    await c.as('E0019').post(`${A}/leave/requests/${r.body.data.id}/decide`, { decision: 'approved' });
    expect((await c.as('E0021').post(`${A}/leave/requests/${r.body.data.id}/cancel`, {})).status).toBe(200);
  });
});

describe('GET /leave/requests', () => {
  it('Employee default scope=mine; scope=all or other employee_id -> 403', async () => {
    const r = await c.as('E0007').get(`${A}/leave/requests?pageSize=100`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.every((x) => x.employee_id === c.idOf('E0007'))).toBe(true);
    expectError(await c.as('E0007').get(`${A}/leave/requests?scope=all`), 403, 'FORBIDDEN');
    expectError(await c.as('E0007').get(`${A}/leave/requests?employee_id=${c.idOf('E0008')}`), 403, 'FORBIDDEN');
    expect((await c.as('E0007').get(`${A}/leave/requests?employee_id=${c.idOf('E0007')}`)).status).toBe(200);
  });
  it('scope=team lists direct reports only (any role); empty for non-managers', async () => {
    const r = await c.as('E0004').get(`${A}/leave/requests?scope=team&pageSize=100`);
    expect(r.status).toBe(200);
    const reports = new Set(c.db.prepare('SELECT id FROM employees WHERE manager_id = ?').all(c.idOf('E0004')).map((x) => x.id));
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.every((x) => reports.has(x.employee_id))).toBe(true);
    const none = await c.as('E0006').get(`${A}/leave/requests?scope=team`);
    expect(none.body).toMatchObject({ data: [], meta: { total: 0 } });
    const hrTeam = await c.as('hr').get(`${A}/leave/requests?scope=team&pageSize=100`);
    const hrReports = new Set(c.db.prepare('SELECT id FROM employees WHERE manager_id = ?').all(c.idOf('hr')).map((x) => x.id));
    expect(hrTeam.body.data.every((x) => hrReports.has(x.employee_id))).toBe(true);
  });
  it('Admin/HR default scope=all with filters, q, month intersection, sort', async () => {
    const all = await c.as('hr').get(`${A}/leave/requests?pageSize=100`);
    expect(all.body.meta.total).toBeGreaterThan(20);
    expect(new Set(all.body.data.map((x) => x.employee_id)).size).toBeGreaterThan(5);
    const pending = await c.as('admin').get(`${A}/leave/requests?status=pending&pageSize=100`);
    expect(pending.body.data.every((x) => x.status === 'pending')).toBe(true);
    const type = await c.as('admin').get(`${A}/leave/requests?leave_type_id=${UNPAID}&pageSize=100`);
    expect(type.body.data.length).toBeGreaterThan(0);
    expect(type.body.data.every((x) => x.leave_type_id === UNPAID)).toBe(true);
    const q = await c.as('admin').get(`${A}/leave/requests?q=Vacation`);
    expect(q.body.data.length).toBeGreaterThan(0);
    const q2 = await c.as('admin').get(`${A}/leave/requests?q=Dev%20Kapoor`);
    expect(q2.body.data.every((x) => x.employee_name === 'Dev Kapoor')).toBe(true);
    const month = await c.as('admin').get(`${A}/leave/requests?month=2026-07&pageSize=100`);
    expect(month.body.data.length).toBeGreaterThan(0);
    expect(month.body.data.every((x) => x.start_date <= '2026-07-31' && x.end_date >= '2026-07-01')).toBe(true);
    const sorted = await c.as('admin').get(`${A}/leave/requests?sort=start_date&pageSize=100`);
    const ds = sorted.body.data.map((x) => x.start_date);
    expect([...ds].sort()).toEqual(ds);
    const byEmp = await c.as('hr').get(`${A}/leave/requests?employee_id=${c.idOf('E0007')}&pageSize=100`);
    expect(byEmp.body.data.every((x) => x.employee_id === c.idOf('E0007'))).toBe(true);
  });
  it('invalid filters -> 400', async () => {
    for (const qs of ['status=bogus', 'month=2026-7', 'scope=everyone', 'sort=reason', 'leave_type_id=x']) {
      expectError(await c.as('hr').get(`${A}/leave/requests?${qs}`), 400, 'VALIDATION_ERROR');
    }
  });
  it('GET /leave/requests/:id visible to requester, direct manager, Admin/HR only', async () => {
    const r = await mk('E0007', ANNUAL, '2026-11-02', '2026-11-02');
    const id = r.body.data.id;
    for (const who of ['E0007', 'E0004', 'hr', 'admin']) expect((await c.as(who).get(`${A}/leave/requests/${id}`)).status).toBe(200);
    for (const who of ['E0006', 'E0003', 'E0008']) expectError(await c.as(who).get(`${A}/leave/requests/${id}`), 403, 'FORBIDDEN');
    expectError(await c.as('hr').get(`${A}/leave/requests/99999`), 404, 'NOT_FOUND');
    expectError(await c.as('hr').get(`${A}/leave/requests/0`), 400, 'VALIDATION_ERROR');
  });
  it('manager of a manager (skip level) has no rights: only DIRECT manager', async () => {
    const r = await mk('E0007', ANNUAL, '2026-11-03', '2026-11-03');   // E0007 -> E0004 -> E0003
    expectError(await c.as('E0003').post(`${A}/leave/requests/${r.body.data.id}/decide`, { decision: 'approved' }), 403, 'FORBIDDEN');
  });
});
