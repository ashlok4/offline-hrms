import { Router } from 'express';
import { z } from 'zod';
import {
  validate, listQuery, idParams, idParam, dateStr, monthStr, boolStr, parsePaging, pageResult, likeTerm,
  badRequest, forbidden, notFound, conflict, isAdminOrHr, requireRole, notify, todayStr,
} from '../core/index.js';
import { weekdaysBetween, yearOf, firstOfMonth, monthDays } from './dates.js';

const REQ_SELECT = `SELECT r.id, r.employee_id, e.first_name || ' ' || e.last_name AS employee_name,
  r.leave_type_id, t.name AS leave_type_name, t.is_paid, r.start_date, r.end_date, r.days, r.reason, r.status,
  r.decided_by, d.first_name || ' ' || d.last_name AS decided_by_name, r.decided_at, r.comment, r.created_at, r.updated_at
  FROM leave_requests r JOIN employees e ON e.id = r.employee_id JOIN leave_types t ON t.id = r.leave_type_id
  LEFT JOIN employees d ON d.id = r.decided_by`;

const toType = (t) => ({ id: t.id, name: t.name, is_paid: !!t.is_paid, annual_quota: t.annual_quota, is_active: !!t.is_active, created_at: t.created_at, updated_at: t.updated_at });
const toReq = (r) => ({ ...r, is_paid: !!r.is_paid });

const typeCreate = z.object({
  name: z.string().trim().min(1).max(100), is_paid: z.boolean(),
  annual_quota: z.number().int().min(0).max(365), is_active: z.boolean().optional(),
}).strict();
const typePatch = z.object({
  name: z.string().trim().min(1).max(100), is_paid: z.boolean(),
  annual_quota: z.number().int().min(0).max(365), is_active: z.boolean(),
}).partial().strict().refine((o) => Object.keys(o).length > 0, 'At least one field is required');

const typesQuery = listQuery.extend({ is_active: boolStr.optional() });
const balancesQuery = z.object({ employee_id: idParam.optional(), year: z.coerce.number().int().min(2000).max(2100).optional() });
const createBody = z.object({
  leave_type_id: z.number().int().positive(), start_date: dateStr, end_date: dateStr,
  reason: z.string().trim().max(500).nullish(),
});
const decideBody = z.object({
  decision: z.enum(['approved', 'rejected']), comment: z.string().trim().max(500).nullish(),
});
const cancelBody = z.object({ comment: z.string().trim().max(500).nullish() });
const requestsQuery = listQuery.extend({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  leave_type_id: idParam.optional(), employee_id: idParam.optional(), month: monthStr.optional(),
  scope: z.enum(['mine', 'team', 'all']).optional(),
});

export default function createLeaveRouter(db, ctx) {
  const router = Router();
  const me = (req) => req.user.employee_id;
  const nowIso = () => ctx.now().toISOString();

  const getReq = (id) => db.prepare(`${REQ_SELECT} WHERE r.id = ?`).get(id);
  const empName = (id) => db.prepare("SELECT first_name || ' ' || last_name AS n FROM employees WHERE id = ?").get(id)?.n ?? 'Employee';
  const managerOf = (empId) => db.prepare('SELECT manager_id FROM employees WHERE id = ?').get(empId)?.manager_id ?? null;

  // ---- balances ----
  function ensureBalance(empId, typeId, year, quota) {
    const ts = nowIso();
    db.prepare(`INSERT OR IGNORE INTO leave_balances (employee_id, leave_type_id, year, allocated, used, created_at, updated_at)
      VALUES (?,?,?,?,0,?,?)`).run(empId, typeId, year, quota, ts, ts);
    return db.prepare('SELECT * FROM leave_balances WHERE employee_id = ? AND leave_type_id = ? AND year = ?').get(empId, typeId, year);
  }
  const pendingDays = (empId, typeId, year, excludeId = 0) => db.prepare(
    `SELECT COALESCE(SUM(days),0) n FROM leave_requests WHERE employee_id = ? AND leave_type_id = ? AND status = 'pending'
     AND substr(start_date,1,4) = ? AND id <> ?`).get(empId, typeId, String(year), excludeId).n;
  const hasOverlap = (empId, start, end, excludeId = 0) => !!db.prepare(
    `SELECT 1 FROM leave_requests WHERE employee_id = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ? AND id <> ? LIMIT 1`)
    .get(empId, end, start, excludeId);
  function assertBalance(empId, type, days, year, excludeId = 0) {
    if (!type.is_paid) return;
    const b = ensureBalance(empId, type.id, year, type.annual_quota);
    const remaining = b.allocated - b.used - pendingDays(empId, type.id, year, excludeId);
    if (days > remaining) throw conflict('INSUFFICIENT_BALANCE', `Insufficient ${type.name} balance: ${remaining} day(s) available, ${days} requested`);
  }

  // ---- notices ----
  function approversFor(empId) {
    const mgr = managerOf(empId);
    if (mgr && mgr !== empId) {
      const u = db.prepare('SELECT u.id FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.employee_id = ? AND u.is_active = 1 AND e.status = \'active\'').get(mgr);
      if (u) return [u.id];
    }
    const find = (role) => db.prepare(`SELECT u.id FROM users u JOIN employees e ON e.id = u.employee_id
      WHERE u.role = ? AND u.is_active = 1 AND e.status = 'active' AND u.employee_id <> ?`).all(role, empId).map((x) => x.id);
    const hr = find('HR');
    return hr.length ? hr : find('Admin');
  }
  const noticeToApprovers = (empId, subject, body, type, requestId) => {
    for (const uid of approversFor(empId)) notify(db, { recipientUserId: uid, subject, body, type, relatedType: 'leave_request', relatedId: requestId, now: ctx.now });
  };

  // ---- types ----
  const TYPE_SORT = { name: 'name', id: 'id', annual_quota: 'annual_quota' };
  router.get('/types', validate({ query: typesQuery }), (req, res) => {
    const v = req.valid.query;
    const p = parsePaging(v, { sortable: TYPE_SORT, defaultSort: 'name', defaultPageSize: 100 });
    const where = [], args = [];
    if (!isAdminOrHr(req.user)) where.push('is_active = 1');
    else if (v.is_active !== undefined) { where.push('is_active = ?'); args.push(v.is_active ? 1 : 0); }
    if (p.q) { where.push("name LIKE ? ESCAPE '\\'"); args.push(likeTerm(p.q)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM leave_types ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT * FROM leave_types ${w} ORDER BY ${p.orderBy}, id LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
    res.json(pageResult(rows.map(toType), total, p));
  });

  const nameTaken = (name, exceptId = 0) => !!db.prepare('SELECT 1 FROM leave_types WHERE name = ? COLLATE NOCASE AND id <> ?').get(name, exceptId);
  router.post('/types', requireRole('Admin', 'HR'), validate({ body: typeCreate }), (req, res) => {
    const b = req.valid.body;
    if (nameTaken(b.name)) throw conflict('CONFLICT', 'A leave type with this name already exists');
    const ts = nowIso();
    const r = db.prepare('INSERT INTO leave_types (name, is_paid, annual_quota, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run(b.name, b.is_paid ? 1 : 0, b.annual_quota, b.is_active === false ? 0 : 1, ts, ts);
    res.status(201).json({ data: toType(db.prepare('SELECT * FROM leave_types WHERE id = ?').get(Number(r.lastInsertRowid))) });
  });

  router.patch('/types/:id', requireRole('Admin', 'HR'), validate({ params: idParams, body: typePatch }), (req, res) => {
    const { id } = req.valid.params;
    const b = req.valid.body;
    if (!db.prepare('SELECT 1 FROM leave_types WHERE id = ?').get(id)) throw notFound('Leave type not found');
    if (b.name !== undefined && nameTaken(b.name, id)) throw conflict('CONFLICT', 'A leave type with this name already exists');
    const sets = [], args = [];
    for (const [k, v] of Object.entries(b)) { sets.push(`${k} = ?`); args.push(typeof v === 'boolean' ? (v ? 1 : 0) : v); }
    db.prepare(`UPDATE leave_types SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...args, nowIso(), id);
    res.json({ data: toType(db.prepare('SELECT * FROM leave_types WHERE id = ?').get(id)) });
  });

  // ---- balances ----
  router.get('/balances', validate({ query: balancesQuery }), (req, res) => {
    const v = req.valid.query;
    const empId = v.employee_id ?? me(req);
    if (!isAdminOrHr(req.user) && empId !== me(req)) throw forbidden();
    if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(empId)) throw notFound('Employee not found');
    const year = v.year ?? yearOf(todayStr(ctx));
    const out = db.transaction(() => db.prepare('SELECT * FROM leave_types WHERE is_active = 1 ORDER BY name').all().map((t) => {
      const b = ensureBalance(empId, t.id, year, t.annual_quota);
      const pending = pendingDays(empId, t.id, year);
      return { employee_id: empId, leave_type_id: t.id, leave_type_name: t.name, is_paid: !!t.is_paid, year,
        allocated: b.allocated, used: b.used, pending, remaining: b.allocated - b.used - pending };
    }))();
    res.json({ data: out });
  });

  // ---- requests ----
  router.post('/requests', validate({ body: createBody }), (req, res) => {
    const b = req.valid.body;
    const empId = me(req);
    const today = todayStr(ctx);
    const issues = [];
    if (b.start_date > b.end_date) issues.push({ path: 'end_date', message: 'end_date must be on or after start_date' });
    if (b.start_date < firstOfMonth(today)) issues.push({ path: 'start_date', message: 'Cannot request leave for a past month' });
    if (b.start_date.slice(0, 4) !== b.end_date.slice(0, 4)) issues.push({ path: 'end_date', message: 'Leave must start and end in the same calendar year' });
    if (issues.length) throw badRequest('Validation failed', issues);
    const type = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(b.leave_type_id);
    if (!type) throw notFound('Leave type not found');
    if (!type.is_active) throw badRequest('Validation failed', [{ path: 'leave_type_id', message: 'Leave type is not active' }]);
    const days = weekdaysBetween(b.start_date, b.end_date);
    if (days === 0) throw badRequest('Validation failed', [{ path: 'start_date', message: 'Selected range contains no working days' }]);

    const id = db.transaction(() => {
      if (hasOverlap(empId, b.start_date, b.end_date)) throw conflict('LEAVE_OVERLAP', 'Overlaps with an existing pending or approved leave request');
      assertBalance(empId, type, days, yearOf(b.start_date));
      const ts = nowIso();
      const r = db.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, days, reason, status, created_at, updated_at)
        VALUES (?,?,?,?,?,?, 'pending', ?, ?)`).run(empId, type.id, b.start_date, b.end_date, days, b.reason || null, ts, ts);
      const rid = Number(r.lastInsertRowid);
      noticeToApprovers(empId, `Leave request from ${empName(empId)}`,
        `${empName(empId)} requested ${type.name} from ${b.start_date} to ${b.end_date} (${days} day${days === 1 ? '' : 's'}).`, 'leave_requested', rid);
      return rid;
    })();
    res.status(201).json({ data: toReq(getReq(id)) });
  });

  const REQ_SORT = { created_at: 'r.created_at', start_date: 'r.start_date', end_date: 'r.end_date', status: 'r.status' };
  router.get('/requests', validate({ query: requestsQuery }), (req, res) => {
    const v = req.valid.query;
    const admin = isAdminOrHr(req.user);
    const scope = v.scope ?? (admin ? 'all' : 'mine');
    if (scope === 'all' && !admin) throw forbidden();
    if (v.employee_id !== undefined && !admin && v.employee_id !== me(req)) throw forbidden();
    const p = parsePaging(v, { sortable: REQ_SORT, defaultSort: '-created_at' });
    const where = [], args = [];
    if (scope === 'mine') { where.push('r.employee_id = ?'); args.push(me(req)); }
    else if (scope === 'team') { where.push('e.manager_id = ?'); args.push(me(req)); }
    if (v.employee_id !== undefined) { where.push('r.employee_id = ?'); args.push(v.employee_id); }
    if (v.status) { where.push('r.status = ?'); args.push(v.status); }
    if (v.leave_type_id !== undefined) { where.push('r.leave_type_id = ?'); args.push(v.leave_type_id); }
    if (v.month) { const d = monthDays(v.month); where.push('r.start_date <= ? AND r.end_date >= ?'); args.push(d[d.length - 1], d[0]); }
    if (p.q) {
      where.push("((e.first_name || ' ' || e.last_name) LIKE ? ESCAPE '\\' OR r.reason LIKE ? ESCAPE '\\')");
      args.push(likeTerm(p.q), likeTerm(p.q));
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM leave_requests r JOIN employees e ON e.id = r.employee_id ${w}`).get(...args).n;
    const rows = db.prepare(`${REQ_SELECT} ${w} ORDER BY ${p.orderBy}, r.id DESC LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
    res.json(pageResult(rows.map(toReq), total, p));
  });

  router.get('/requests/:id', validate({ params: idParams }), (req, res) => {
    const r = getReq(req.valid.params.id);
    if (!r) throw notFound('Leave request not found');
    if (!isAdminOrHr(req.user) && r.employee_id !== me(req) && managerOf(r.employee_id) !== me(req)) throw forbidden();
    res.json({ data: toReq(r) });
  });

  router.post('/requests/:id/decide', validate({ params: idParams, body: decideBody }), (req, res) => {
    const { id } = req.valid.params;
    const { decision, comment } = req.valid.body;
    const r = getReq(id);
    if (!r) throw notFound('Leave request not found');
    const actor = me(req);
    if (r.employee_id === actor) throw forbidden('You cannot decide your own leave request');
    if (!isAdminOrHr(req.user) && managerOf(r.employee_id) !== actor) throw forbidden();
    if (decision === 'rejected' && !comment) throw badRequest('Validation failed', [{ path: 'comment', message: 'A comment is required when rejecting' }]);

    db.transaction(() => {
      const cur = db.prepare('SELECT status FROM leave_requests WHERE id = ?').get(id);
      if (cur.status !== 'pending') throw conflict('INVALID_STATE', `Request is already ${cur.status}`);
      const ts = nowIso();
      if (decision === 'approved') {
        const type = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(r.leave_type_id);
        const year = yearOf(r.start_date);
        if (db.prepare(`SELECT 1 FROM leave_requests WHERE employee_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ? AND id <> ?`)
          .get(r.employee_id, r.end_date, r.start_date, id)) throw conflict('LEAVE_OVERLAP', 'Overlaps with an approved leave request');
        assertBalance(r.employee_id, type, r.days, year, id);
        ensureBalance(r.employee_id, type.id, year, type.annual_quota);
        db.prepare('UPDATE leave_balances SET used = used + ?, updated_at = ? WHERE employee_id = ? AND leave_type_id = ? AND year = ?')
          .run(r.days, ts, r.employee_id, type.id, year);
      }
      db.prepare('UPDATE leave_requests SET status = ?, decided_by = ?, decided_at = ?, comment = ?, updated_at = ? WHERE id = ?')
        .run(decision, actor, ts, comment || null, ts, id);
      notify(db, {
        recipientEmployeeId: r.employee_id, type: 'leave_decided', relatedType: 'leave_request', relatedId: id, now: ctx.now,
        subject: `Your leave request was ${decision}`,
        body: `Your ${r.leave_type_name} request (${r.start_date} to ${r.end_date}) was ${decision} by ${empName(actor)}.${comment ? ` Comment: ${comment}` : ''}`,
      });
    })();
    res.json({ data: toReq(getReq(id)) });
  });

  router.post('/requests/:id/cancel', validate({ params: idParams, body: cancelBody }), (req, res) => {
    const { id } = req.valid.params;
    const comment = req.valid.body.comment || null;
    const r = getReq(id);
    if (!r) throw notFound('Leave request not found');
    const actor = me(req);
    const isOwner = r.employee_id === actor;
    if (!isOwner && !isAdminOrHr(req.user)) throw forbidden();

    db.transaction(() => {
      const cur = db.prepare('SELECT status FROM leave_requests WHERE id = ?').get(id).status;
      const today = todayStr(ctx);
      if (!(cur === 'pending' || (cur === 'approved' && r.end_date >= today))) throw conflict('INVALID_STATE', `Cannot cancel a ${cur} request`);
      const ts = nowIso();
      if (cur === 'approved') {
        db.prepare('UPDATE leave_balances SET used = MAX(0, used - ?), updated_at = ? WHERE employee_id = ? AND leave_type_id = ? AND year = ?')
          .run(r.days, ts, r.employee_id, r.leave_type_id, yearOf(r.start_date));
      }
      db.prepare("UPDATE leave_requests SET status = 'cancelled', decided_by = ?, decided_at = ?, comment = ?, updated_at = ? WHERE id = ?")
        .run(actor, ts, comment, ts, id);
      if (isOwner) {
        noticeToApprovers(r.employee_id, `Leave request cancelled by ${r.employee_name}`,
          `${r.employee_name} cancelled ${r.leave_type_name} (${r.start_date} to ${r.end_date}).${comment ? ` Reason: ${comment}` : ''}`, 'leave_cancelled', id);
      } else {
        notify(db, { recipientEmployeeId: r.employee_id, type: 'leave_cancelled', relatedType: 'leave_request', relatedId: id, now: ctx.now,
          subject: 'Your leave request was cancelled',
          body: `Your ${r.leave_type_name} request (${r.start_date} to ${r.end_date}) was cancelled by ${empName(actor)}.${comment ? ` Reason: ${comment}` : ''}` });
      }
    })();
    res.json({ data: toReq(getReq(id)) });
  });

  return router;
}
