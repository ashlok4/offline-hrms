import { Router } from 'express';
import { z } from 'zod';
import { requireRole, validate, monthStr, dateStr, badRequest, todayStr } from '../core/index.js';
import { addDays, daysBetween, isWeekend, monthOf, monthEnd, weekdaysBetween } from './dates.js';
import { loadDayData, classifyDay, onApprovedLeave } from './attendanceStatus.js';
import { structureFor } from './payroll.js';

const activeEmployees = (db) => db.prepare("SELECT id, hire_date FROM employees WHERE status = 'active'").all();

function headcountByDepartment(db) {
  return db.prepare(`SELECT d.id AS department_id, COALESCE(d.name, 'Unassigned') AS department_name, count(*) AS count
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id WHERE e.status = 'active'
    GROUP BY d.id ORDER BY count DESC, department_name ASC`).all();
}

function leaveSummary(db, month) {
  const from = `${month}-01`, to = monthEnd(month);
  const by_status = { pending: 0, approved: 0, rejected: 0, cancelled: 0 };
  for (const r of db.prepare('SELECT status, count(*) n FROM leave_requests WHERE start_date >= ? AND start_date <= ? GROUP BY status').all(from, to)) {
    by_status[r.status] = r.n;
  }
  const by_type = db.prepare(`SELECT lt.id AS leave_type_id, lt.name AS leave_type_name, count(lr.id) AS requests,
      COALESCE(SUM(CASE WHEN lr.status = 'approved' THEN lr.days END), 0) AS approved_days
    FROM leave_types lt LEFT JOIN leave_requests lr ON lr.leave_type_id = lt.id AND lr.start_date >= ? AND lr.start_date <= ?
    GROUP BY lt.id HAVING lt.is_active = 1 OR count(lr.id) > 0 ORDER BY lt.name`).all(from, to);
  return { month, by_status, by_type };
}

function attendanceToday(db, today) {
  const out = { date: today, present: 0, half_day: 0, absent: 0, on_leave: 0, not_checked_in: 0, is_weekend: isWeekend(today) };
  if (out.is_weekend) return out;
  const data = loadDayData(db, today, today);
  for (const e of activeEmployees(db).filter((x) => x.hire_date <= today)) {
    const s = classifyDay(data, e, today, today);
    if (s === 'present') out.present++;
    else if (s === 'half-day') out.half_day++;
    else if (s === 'on-leave') out.on_leave++;
    else if (s === 'absent') out.absent++;
    else out.not_checked_in++;
  }
  return out;
}

function attendanceTrends(db, from, to, today) {
  const end = to > today ? addDays(today, 0) : to; // dates after today are omitted
  const days = [];
  if (from <= end) {
    const data = loadDayData(db, from, end);
    const emps = activeEmployees(db);
    for (const date of weekdaysBetween(from, end)) {
      const row = { date, present: 0, half_day: 0, absent: 0, on_leave: 0, total: 0 };
      for (const e of emps) {
        if (e.hire_date > date) continue;
        row.total++;
        const s = classifyDay(data, e, date, today);
        if (s === 'present') row.present++;
        else if (s === 'half-day') row.half_day++;
        else if (s === 'on-leave') row.on_leave++;
        else if (s === 'absent') row.absent++;
      }
      days.push(row);
    }
  }
  return { from, to, days };
}

export function createDashboardRouter(db, ctx) {
  const router = Router();
  const adminHr = requireRole('Admin', 'HR');
  const month = () => monthOf(todayStr(ctx));

  router.get('/overview', adminHr, (req, res) => {
    const today = todayStr(ctx), m = month();
    const hc = db.prepare("SELECT count(*) total, COALESCE(SUM(status='active'),0) active, COALESCE(SUM(status='inactive'),0) inactive FROM employees").get();
    const ps = Object.fromEntries(db.prepare('SELECT status, count(*) n FROM payslips WHERE month = ? GROUP BY status').all(m).map((r) => [r.status, r.n]));
    let missing = 0;
    for (const e of activeEmployees(db)) {
      if (!structureFor(db, e.id, m)) continue;
      if (!db.prepare('SELECT 1 FROM payslips WHERE employee_id = ? AND month = ?').get(e.id, m)) missing++;
    }
    res.json({ data: {
      headcount: { total: hc.total, active: hc.active, inactive: hc.inactive },
      headcount_by_department: headcountByDepartment(db),
      attendance_today: attendanceToday(db, today),
      leave_summary: leaveSummary(db, m),
      pending_leave_requests: db.prepare("SELECT count(*) n FROM leave_requests WHERE status = 'pending'").get().n,
      payroll: { month: m, draft: ps.draft || 0, finalized: ps.finalized || 0, missing },
    } });
  });

  router.get('/headcount-by-department', adminHr, (req, res) => res.json({ data: headcountByDepartment(db) }));

  router.get('/leave-summary', adminHr, validate({ query: z.object({ month: monthStr.optional() }) }), (req, res) => {
    res.json({ data: leaveSummary(db, req.valid.query.month || month()) });
  });

  router.get('/attendance-trends', adminHr, validate({ query: z.object({ from: dateStr.optional(), to: dateStr.optional() }) }), (req, res) => {
    const today = todayStr(ctx);
    const to = req.valid.query.to || today;
    const from = req.valid.query.from || addDays(to, -29);
    if (from > to) throw badRequest('from must be on or before to', [{ path: 'from', message: 'from > to' }]);
    if (daysBetween(from, to) + 1 > 92) throw badRequest('Maximum span is 92 days', [{ path: 'to', message: 'span > 92 days' }]);
    res.json({ data: attendanceTrends(db, from, to, today) });
  });

  router.get('/me', (req, res) => {
    const empId = req.user.employee_id, today = todayStr(ctx), year = Number(today.slice(0, 4));
    const att = db.prepare('SELECT id, employee_id, date, check_in, check_out, status FROM attendance WHERE employee_id = ? AND date = ?').get(empId, today);
    const attendance = att ? { ...att, worked_minutes: att.check_in && att.check_out ? Math.floor((Date.parse(att.check_out) - Date.parse(att.check_in)) / 60000) : null } : null;
    const data = loadDayData(db, today, today);
    const balances = db.prepare(`SELECT lt.id AS leave_type_id, lt.name AS leave_type_name, lt.is_paid,
        COALESCE(b.allocated, lt.annual_quota) AS allocated, COALESCE(b.used, 0) AS used
      FROM leave_types lt LEFT JOIN leave_balances b ON b.leave_type_id = lt.id AND b.employee_id = ? AND b.year = ?
      WHERE lt.is_active = 1 ORDER BY lt.name`).all(empId, year)
      .map((b) => ({ ...b, is_paid: !!b.is_paid, remaining: b.allocated - b.used }));
    const latest = db.prepare("SELECT id, month, net_pay FROM payslips WHERE employee_id = ? AND status = 'finalized' ORDER BY month DESC LIMIT 1").get(empId);
    res.json({ data: {
      employee_id: empId,
      today: { date: today, attendance, on_leave: onApprovedLeave(data, empId, today) },
      leave_balances: balances,
      my_pending_requests: db.prepare("SELECT count(*) n FROM leave_requests WHERE employee_id = ? AND status = 'pending'").get(empId).n,
      pending_approvals: db.prepare(`SELECT count(*) n FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id
        WHERE lr.status = 'pending' AND e.manager_id = ?`).get(empId).n,
      latest_payslip: latest || null,
      unread_notices: db.prepare('SELECT count(*) n FROM outbox WHERE recipient_user_id = ? AND read_at IS NULL').get(req.user.id).n,
    } });
  });

  return router;
}
