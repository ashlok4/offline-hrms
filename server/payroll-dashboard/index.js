import { Router } from 'express';
import { z } from 'zod';
import {
  validate, listQuery, idParams, idParam, monthStr, dateStr, parsePaging, pageResult, likeTerm,
  requireRole, isAdminOrHr, forbidden, notFound, conflict, badRequest, ApiError, notify, todayStr,
} from '../core/index.js';
import { createDashboardRouter } from './dashboard.js';
import { generateOne, PAYSLIP_SELECT, structureFor } from './payroll.js';
import { monthOf } from './dates.js';

const money = z.number().int().min(0).max(1_000_000_000_000);
const SS_SELECT = `SELECT s.id, s.employee_id, e.first_name || ' ' || e.last_name AS employee_name, s.basic, s.allowances,
  s.fixed_deductions, s.effective_from, s.created_at, s.updated_at FROM salary_structures s JOIN employees e ON e.id = s.employee_id`;

/**
 * payroll-dashboard module. Mounted at /api/v1/payroll-dashboard (behind authenticate()).
 * Spec: docs/API_CONTRACT.md section 4.
 */
export default function create(db, ctx) {
  const router = Router();
  const adminHr = requireRole('Admin', 'HR');
  const employeeRow = (id) => db.prepare('SELECT id, hire_date, status FROM employees WHERE id = ?').get(id);

  router.use('/dashboard', createDashboardRouter(db, ctx));

  // ---------------- Salary structures ----------------
  const ssSort = { effective_from: 's.effective_from', employee_id: 's.employee_id', basic: 's.basic', created_at: 's.created_at' };
  router.get('/salary-structures', adminHr, validate({ query: listQuery.extend({ employee_id: idParam.optional() }) }), (req, res) => {
    const v = req.valid.query;
    const p = parsePaging(v, { sortable: ssSort, defaultSort: '-effective_from' });
    const where = [], args = [];
    if (v.employee_id) { where.push('s.employee_id = ?'); args.push(v.employee_id); }
    if (p.q) { where.push("(e.first_name || ' ' || e.last_name LIKE ? ESCAPE '\\' OR e.employee_code LIKE ? ESCAPE '\\')"); args.push(likeTerm(p.q), likeTerm(p.q)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM salary_structures s JOIN employees e ON e.id = s.employee_id ${w}`).get(...args).n;
    const rows = db.prepare(`${SS_SELECT} ${w} ORDER BY ${p.orderBy}, s.id DESC LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
    res.json(pageResult(rows, total, p));
  });

  router.get('/salary-structures/current/:employeeId',
    validate({ params: z.object({ employeeId: idParam }), query: z.object({ month: monthStr.optional() }) }), (req, res) => {
      const { employeeId } = req.valid.params;
      if (!isAdminOrHr(req.user) && employeeId !== req.user.employee_id) throw forbidden();
      if (!employeeRow(employeeId)) throw notFound('Employee not found');
      const s = structureFor(db, employeeId, req.valid.query.month || monthOf(todayStr(ctx)));
      res.json({ data: s ? db.prepare(`${SS_SELECT} WHERE s.id = ?`).get(s.id) : null });
    });

  const ssCreate = z.object({
    employee_id: idParam, basic: money, allowances: money.default(0), fixed_deductions: money.default(0), effective_from: dateStr,
  });
  router.post('/salary-structures', adminHr, validate({ body: ssCreate }), (req, res) => {
    const b = req.valid.body;
    if (!employeeRow(b.employee_id)) throw notFound('Employee not found');
    if (db.prepare('SELECT 1 FROM salary_structures WHERE employee_id = ? AND effective_from = ?').get(b.employee_id, b.effective_from)) {
      throw conflict('CONFLICT', 'A salary structure with this effective date already exists for the employee');
    }
    const now = ctx.now().toISOString();
    const id = Number(db.prepare(`INSERT INTO salary_structures (employee_id, basic, allowances, fixed_deductions, effective_from, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?)`).run(b.employee_id, b.basic, b.allowances, b.fixed_deductions, b.effective_from, now, now).lastInsertRowid);
    res.status(201).json({ data: db.prepare(`${SS_SELECT} WHERE s.id = ?`).get(id) });
  });

  const ssUpdate = z.object({
    employee_id: idParam.optional(), basic: money.optional(), allowances: money.optional(),
    fixed_deductions: money.optional(), effective_from: dateStr.optional(),
  }).refine((o) => Object.keys(o).length > 0, 'At least one field is required');
  router.put('/salary-structures/:id', adminHr, validate({ params: idParams, body: ssUpdate }), (req, res) => {
    const { id } = req.valid.params;
    const cur = db.prepare('SELECT * FROM salary_structures WHERE id = ?').get(id);
    if (!cur) throw notFound('Salary structure not found');
    const n = { ...cur, ...req.valid.body };
    if (n.employee_id !== cur.employee_id && !employeeRow(n.employee_id)) throw notFound('Employee not found');
    const dup = db.prepare('SELECT 1 FROM salary_structures WHERE employee_id = ? AND effective_from = ? AND id <> ?').get(n.employee_id, n.effective_from, id);
    if (dup) throw conflict('CONFLICT', 'A salary structure with this effective date already exists for the employee');
    db.prepare(`UPDATE salary_structures SET employee_id=?, basic=?, allowances=?, fixed_deductions=?, effective_from=?, updated_at=? WHERE id=?`)
      .run(n.employee_id, n.basic, n.allowances, n.fixed_deductions, n.effective_from, ctx.now().toISOString(), id);
    res.json({ data: db.prepare(`${SS_SELECT} WHERE s.id = ?`).get(id) });
  });

  // ---------------- Payslips ----------------
  const generateBody = z.object({ month: monthStr, employee_id: idParam.optional() });
  router.post('/payslips/generate', adminHr, validate({ body: generateBody }), (req, res) => {
    const { month, employee_id } = req.valid.body;
    const today = todayStr(ctx);
    if (month > monthOf(today)) throw badRequest('Cannot generate payslips for a future month', [{ path: 'month', message: 'Future month' }]);
    const actor = req.user.employee_id;

    if (employee_id !== undefined) {
      const emp = employeeRow(employee_id);
      if (!emp) throw notFound('Employee not found');
      const r = db.transaction(() => generateOne(db, ctx, emp, month, actor, today))();
      if (r.skipped === 'PAYSLIP_FINALIZED') throw conflict('PAYSLIP_FINALIZED', 'Payslip for this month is already finalized');
      if (r.skipped === 'NO_SALARY_STRUCTURE') throw new ApiError(422, 'NO_SALARY_STRUCTURE', 'Employee has no salary structure effective for this month');
      if (r.skipped === 'NOT_EMPLOYED') throw new ApiError(422, 'NOT_EMPLOYED', 'Employee was hired after the end of this month');
      return res.json({ data: r.payslip });
    }

    const out = db.transaction(() => {
      const data = [], skipped = [];
      for (const emp of db.prepare("SELECT id, hire_date, status FROM employees WHERE status = 'active' ORDER BY id").all()) {
        const r = generateOne(db, ctx, emp, month, actor, today);
        if (r.payslip) data.push(r.payslip); else skipped.push({ employee_id: emp.id, reason: r.skipped });
      }
      return { data, skipped };
    })();
    res.json(out);
  });

  const psSort = { month: 'p.month', employee_id: 'p.employee_id', net_pay: 'p.net_pay', status: 'p.status', generated_at: 'p.generated_at' };
  const psQuery = listQuery.extend({ month: monthStr.optional(), employee_id: idParam.optional(), status: z.enum(['draft', 'finalized']).optional() });
  router.get('/payslips', validate({ query: psQuery }), (req, res) => {
    const v = req.valid.query;
    const hr = isAdminOrHr(req.user);
    if (!hr && v.employee_id !== undefined && v.employee_id !== req.user.employee_id) throw forbidden();
    const p = parsePaging(v, { sortable: psSort, defaultSort: '-month' });
    const where = [], args = [];
    if (!hr) { where.push('p.employee_id = ?', "p.status = 'finalized'"); args.push(req.user.employee_id); }
    else if (v.employee_id) { where.push('p.employee_id = ?'); args.push(v.employee_id); }
    if (v.month) { where.push('p.month = ?'); args.push(v.month); }
    if (v.status) { where.push('p.status = ?'); args.push(v.status); }
    if (p.q) { where.push("(e.first_name || ' ' || e.last_name LIKE ? ESCAPE '\\' OR e.employee_code LIKE ? ESCAPE '\\')"); args.push(likeTerm(p.q), likeTerm(p.q)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM payslips p JOIN employees e ON e.id = p.employee_id ${w}`).get(...args).n;
    const rows = db.prepare(`${PAYSLIP_SELECT} ${w} ORDER BY ${p.orderBy}, p.id DESC LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
    res.json(pageResult(rows, total, p));
  });

  router.get('/payslips/:id', validate({ params: idParams }), (req, res) => {
    const row = db.prepare(`${PAYSLIP_SELECT} WHERE p.id = ?`).get(req.valid.params.id);
    if (!row) throw notFound('Payslip not found');
    if (!isAdminOrHr(req.user)) {
      if (row.employee_id !== req.user.employee_id) throw forbidden();
      if (row.status !== 'finalized') throw notFound('Payslip not found');
    }
    res.json({ data: row });
  });

  router.post('/payslips/:id/finalize', adminHr, validate({ params: idParams }), (req, res) => {
    const { id } = req.valid.params;
    const out = db.transaction(() => {
      const cur = db.prepare('SELECT id, employee_id, month, status FROM payslips WHERE id = ?').get(id);
      if (!cur) throw notFound('Payslip not found');
      if (cur.status === 'finalized') throw conflict('PAYSLIP_FINALIZED', 'Payslip is already finalized');
      const now = ctx.now().toISOString();
      db.prepare("UPDATE payslips SET status='finalized', finalized_by=?, finalized_at=? WHERE id=? AND status='draft'").run(req.user.employee_id, now, id);
      notify(db, {
        recipientEmployeeId: cur.employee_id, subject: `Payslip for ${cur.month} is available`,
        body: `Your payslip for ${cur.month} has been finalized. You can view it under Payslips.`,
        type: 'payslip_finalized', relatedType: 'payslip', relatedId: id, now: ctx.now,
      });
      return db.prepare(`${PAYSLIP_SELECT} WHERE p.id = ?`).get(id);
    })();
    res.json({ data: out });
  });

  return router;
}
