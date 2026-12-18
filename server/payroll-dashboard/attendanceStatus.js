// Per-day attendance classification. Mirrors the rules in docs/API_CONTRACT.md section 3 ("Attendance rules")
// WITHOUT importing the attendance-leave module: reads the `attendance` and `leave_requests` tables directly.
import { isWeekend } from './dates.js';

/** Load approved leave ranges + attendance rows for [from,to] keyed for fast lookup. */
export function loadDayData(db, from, to) {
  const attendance = new Map(); // `${emp}|${date}` -> row
  for (const r of db.prepare('SELECT employee_id, date, check_in, check_out, status FROM attendance WHERE date >= ? AND date <= ?').all(from, to)) {
    attendance.set(`${r.employee_id}|${r.date}`, r);
  }
  const leaves = new Map(); // employee_id -> [{start_date,end_date,is_paid}]
  const rows = db.prepare(`SELECT lr.employee_id, lr.start_date, lr.end_date, lt.is_paid
    FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id
    WHERE lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?`).all(to, from);
  for (const r of rows) {
    if (!leaves.has(r.employee_id)) leaves.set(r.employee_id, []);
    leaves.get(r.employee_id).push(r);
  }
  return { attendance, leaves };
}

export const onApprovedLeave = (data, empId, date) =>
  (data.leaves.get(empId) || []).some((l) => l.start_date <= date && l.end_date >= date);

/**
 * Status of one employee on one date: 'weekend' | 'on-leave' | 'present' | 'half-day' | 'absent' | null.
 * (Contract priority: weekend, approved leave, attendance row, no row & past & >= hire date => absent, else null.)
 */
export function classifyDay(data, emp, date, today) {
  if (isWeekend(date)) return 'weekend';
  if (onApprovedLeave(data, emp.id, date)) return 'on-leave';
  const row = data.attendance.get(`${emp.id}|${date}`);
  if (row && row.check_in) {
    if (row.status === 'absent') return 'absent';
    if (!row.check_out) return 'present';
    const mins = (Date.parse(row.check_out) - Date.parse(row.check_in)) / 60000;
    return mins >= 240 ? 'present' : 'half-day';
  }
  if (row && row.status === 'absent') return 'absent';
  if (!row && date < today && date >= emp.hire_date) return 'absent';
  // A row without check_in on a past date also counts as absent (payroll rule: "no row with a check_in").
  if (row && !row.check_in && date < today && date >= emp.hire_date) return 'absent';
  return null;
}
