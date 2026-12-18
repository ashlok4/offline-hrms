// Payroll calculation (pure + DB reads). All money is integer minor units.
//
// ROUNDING RULE (single, explicit): every derived money amount is rounded exactly once with
// Math.round (round half up for non-negative values) at the point it is computed:
//   daily_rate       = Math.round(monthly_gross / working_days)            (informational only)
//   unpaid_deduction = Math.round(monthly_gross * unpaid_days / working_days)   (from gross, NOT from the rounded daily_rate,
//                                                                                   so rounding error never multiplies)
//   net_pay          = basic + allowances - fixed_deductions - unpaid_deduction   (pure integer arithmetic)
import { weekdaysOfMonth, monthEnd, weekdaysBetween } from './dates.js';
import { loadDayData, classifyDay } from './attendanceStatus.js';

export function computeFigures({ basic, allowances, fixed_deductions }, { working_days, absent_days, unpaid_leave_days }) {
  const gross = basic + allowances;
  const unpaid_days = absent_days + unpaid_leave_days;
  const daily_rate = Math.round(gross / working_days);
  const unpaid_deduction = Math.round((gross * unpaid_days) / working_days);
  const net_pay = gross - fixed_deductions - unpaid_deduction;
  return { working_days, absent_days, unpaid_leave_days, unpaid_days, daily_rate, unpaid_deduction, net_pay };
}

/** Structure effective at the end of `month` (greatest effective_from <= last day), or undefined. */
export function structureFor(db, employeeId, month) {
  return db.prepare(`SELECT * FROM salary_structures WHERE employee_id = ? AND effective_from <= ?
    ORDER BY effective_from DESC LIMIT 1`).get(employeeId, monthEnd(month));
}

/** absent / unpaid-leave day counts for an employee in a month (contract section 4 "Payroll rules"). */
export function attendanceCounts(db, emp, month, today) {
  const weekdays = weekdaysOfMonth(month);
  const first = `${month}-01`, last = monthEnd(month);
  const data = loadDayData(db, first, last);
  let absent_days = 0;
  for (const d of weekdays) {
    if (d >= today) continue; // only days strictly before today
    if (classifyDay(data, emp, d, today) === 'absent') absent_days++;
  }
  // unpaid leave: weekdays covered by approved leave of an unpaid type (union => no double counting)
  const unpaid = new Set();
  for (const l of data.leaves.get(emp.id) || []) {
    if (l.is_paid) continue;
    const a = l.start_date > first ? l.start_date : first;
    const b = l.end_date < last ? l.end_date : last;
    if (a <= b) for (const d of weekdaysBetween(a, b)) unpaid.add(d);
  }
  return { working_days: weekdays.length, absent_days, unpaid_leave_days: unpaid.size };
}

export const PAYSLIP_SELECT = `SELECT p.id, p.employee_id, e.first_name || ' ' || e.last_name AS employee_name, e.employee_code,
  d.name AS department_name, g.title AS designation_title, p.month, p.basic, p.allowances, p.fixed_deductions,
  p.working_days, p.absent_days, p.unpaid_leave_days, p.unpaid_days, p.daily_rate, p.unpaid_deduction, p.net_pay,
  p.status, p.generated_by, p.generated_at, p.finalized_by, p.finalized_at
  FROM payslips p JOIN employees e ON e.id = p.employee_id
  LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id`;

/**
 * Generate/replace the draft payslip for one employee+month. Caller wraps in a transaction.
 * Returns { payslip } or { skipped: 'NO_SALARY_STRUCTURE' | 'PAYSLIP_FINALIZED' | 'NOT_EMPLOYED' }.
 */
export function generateOne(db, ctx, emp, month, actorEmployeeId, today) {
  if (emp.hire_date > monthEnd(month)) return { skipped: 'NOT_EMPLOYED' };
  const existing = db.prepare('SELECT id, status FROM payslips WHERE employee_id = ? AND month = ?').get(emp.id, month);
  if (existing?.status === 'finalized') return { skipped: 'PAYSLIP_FINALIZED' };
  const s = structureFor(db, emp.id, month);
  if (!s) return { skipped: 'NO_SALARY_STRUCTURE' };
  const f = computeFigures(s, attendanceCounts(db, emp, month, today));
  const now = ctx.now().toISOString();
  let id;
  if (existing) {
    id = existing.id;
    db.prepare(`UPDATE payslips SET basic=?, allowances=?, fixed_deductions=?, working_days=?, absent_days=?, unpaid_leave_days=?,
      unpaid_days=?, daily_rate=?, unpaid_deduction=?, net_pay=?, generated_by=?, generated_at=? WHERE id=? AND status='draft'`)
      .run(s.basic, s.allowances, s.fixed_deductions, f.working_days, f.absent_days, f.unpaid_leave_days, f.unpaid_days,
        f.daily_rate, f.unpaid_deduction, f.net_pay, actorEmployeeId, now, id);
  } else {
    id = Number(db.prepare(`INSERT INTO payslips (employee_id, month, basic, allowances, fixed_deductions, working_days, absent_days,
      unpaid_leave_days, unpaid_days, daily_rate, unpaid_deduction, net_pay, status, generated_by, generated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'draft', ?, ?)`)
      .run(emp.id, month, s.basic, s.allowances, s.fixed_deductions, f.working_days, f.absent_days, f.unpaid_leave_days,
        f.unpaid_days, f.daily_rate, f.unpaid_deduction, f.net_pay, actorEmployeeId, now).lastInsertRowid);
  }
  return { payslip: db.prepare(`${PAYSLIP_SELECT} WHERE p.id = ?`).get(id) };
}
