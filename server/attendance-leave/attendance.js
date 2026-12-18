import { Router } from 'express';
import { z } from 'zod';
import { validate, monthStr, idParam, forbidden, notFound, conflict, isAdminOrHr, todayStr } from '../core/index.js';
import { monthDays, weekdayName, isWeekend } from './dates.js';

const HALF_DAY_MINUTES = 240;
const minutesBetween = (a, b) => Math.max(0, Math.floor((Date.parse(b) - Date.parse(a)) / 60000));

export function toRecord(r) {
  if (!r) return null;
  return {
    id: r.id, employee_id: r.employee_id, date: r.date, check_in: r.check_in, check_out: r.check_out, status: r.status,
    worked_minutes: r.check_in && r.check_out ? minutesBetween(r.check_in, r.check_out) : null,
  };
}

export default function createAttendanceRouter(db, ctx) {
  const router = Router();
  const own = (req) => req.user.employee_id;

  const getToday = (empId, date) => db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(empId, date);
  const onApprovedLeave = (empId, date) => !!db.prepare(
    "SELECT 1 FROM leave_requests WHERE employee_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ? LIMIT 1").get(empId, date, date);

  router.post('/check-in', (req, res) => {
    const empId = own(req);
    const now = ctx.now();
    const date = todayStr(ctx);
    if (isWeekend(date)) throw conflict('NOT_WORKING_DAY', 'Cannot check in on a weekend');
    if (onApprovedLeave(empId, date)) throw conflict('ON_LEAVE', 'You are on approved leave today');
    const existing = getToday(empId, date);
    if (existing?.check_in) throw conflict('ALREADY_CHECKED_IN', 'Already checked in today');
    const ts = now.toISOString();
    if (existing) {
      db.prepare("UPDATE attendance SET check_in = ?, check_out = NULL, status = 'present', updated_at = ? WHERE id = ?").run(ts, ts, existing.id);
    } else {
      db.prepare("INSERT INTO attendance (employee_id, date, check_in, status, created_at, updated_at) VALUES (?,?,?,'present',?,?)").run(empId, date, ts, ts, ts);
    }
    res.status(201).json({ data: toRecord(getToday(empId, date)) });
  });

  router.post('/check-out', (req, res) => {
    const empId = own(req);
    const date = todayStr(ctx);
    const rec = getToday(empId, date);
    if (!rec || !rec.check_in) throw conflict('NOT_CHECKED_IN', 'You have not checked in today');
    if (rec.check_out) throw conflict('ALREADY_CHECKED_OUT', 'Already checked out today');
    let ts = ctx.now().toISOString();
    if (ts < rec.check_in) ts = rec.check_in; // never out of order
    const status = minutesBetween(rec.check_in, ts) >= HALF_DAY_MINUTES ? 'present' : 'half-day';
    db.prepare('UPDATE attendance SET check_out = ?, status = ?, updated_at = ? WHERE id = ?').run(ts, status, ts, rec.id);
    res.json({ data: toRecord(getToday(empId, date)) });
  });

  router.get('/today', (req, res) => {
    res.json({ data: toRecord(getToday(own(req), todayStr(ctx))) });
  });

  const monthlyQuery = z.object({ month: monthStr, employee_id: idParam.optional() });
  router.get('/monthly', validate({ query: monthlyQuery }), (req, res) => {
    const { month, employee_id } = req.valid.query;
    const empId = employee_id ?? own(req);
    if (!isAdminOrHr(req.user) && empId !== own(req)) throw forbidden();
    const emp = db.prepare('SELECT id, hire_date FROM employees WHERE id = ?').get(empId);
    if (!emp) throw notFound('Employee not found');

    const dates = monthDays(month);
    const rows = new Map(db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date BETWEEN ? AND ?')
      .all(empId, dates[0], dates[dates.length - 1]).map((r) => [r.date, r]));
    const leaves = db.prepare(`SELECT start_date, end_date FROM leave_requests WHERE employee_id = ? AND status = 'approved'
      AND start_date <= ? AND end_date >= ?`).all(empId, dates[dates.length - 1], dates[0]);
    const today = todayStr(ctx);

    const summary = { working_days: 0, present: 0, half_day: 0, absent: 0, on_leave: 0, weekend: 0 };
    const days = dates.map((date) => {
      const weekend = isWeekend(date);
      if (!weekend) summary.working_days++;
      const r = rows.get(date);
      let status = null;
      if (weekend) status = 'weekend';
      else if (leaves.some((l) => l.start_date <= date && l.end_date >= date)) status = 'on-leave';
      else if (r?.check_in) {
        status = !r.check_out ? 'present' : (minutesBetween(r.check_in, r.check_out) >= HALF_DAY_MINUTES ? 'present' : 'half-day');
      } else if (r?.status === 'absent') status = 'absent';
      else if (!r && date < today && date >= emp.hire_date) status = 'absent';
      const key = { present: 'present', 'half-day': 'half_day', absent: 'absent', 'on-leave': 'on_leave', weekend: 'weekend' }[status];
      if (key) summary[key]++;
      const rec = toRecord(r);
      return { date, weekday: weekdayName(date), status, check_in: rec?.check_in ?? null, check_out: rec?.check_out ?? null, worked_minutes: rec?.worked_minutes ?? null };
    });
    res.json({ data: { employee_id: empId, month, days, summary } });
  });

  return router;
}
