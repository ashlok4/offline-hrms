// Demo data seed. DUMMY DATA ONLY: fake people, fake addresses, *.test e-mail addresses, dummy passwords.
//
//   CLI:   node db/seed.js            (npm run seed; also called by npm run setup)
//   Code:  import { seed } from '../db/seed.js';  seed(db, { now: () => new Date('2026-03-10T09:00:00Z') });
//
// Idempotent: if the demo admin user already exists the seed does nothing (returns { skipped: true }).
// Everything is generated relative to `now` (3 full previous months + current month up to yesterday),
// with a deterministic PRNG so two runs on the same day produce the same data.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashPasswordSync, notify } from '../server/core/index.js';

export const DEMO_PASSWORDS = {
  Admin: 'Admin@12345',
  HR: 'HrDemo@12345',
  Employee: 'Employee@12345',
};
export const DEMO_DOMAIN = 'hrms.test';
export const DEMO_ADMIN_EMAIL = `admin@${DEMO_DOMAIN}`;
export const DEMO_HR_EMAIL = `hr@${DEMO_DOMAIN}`;

// ---------- small date helpers (calendar math on YYYY-MM-DD strings, no timezone surprises) ----------
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toUtc = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fromUtc = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (s, n) => { const d = toUtc(s); d.setUTCDate(d.getUTCDate() + n); return fromUtc(d); };
const isWeekend = (s) => { const w = toUtc(s).getUTCDay(); return w === 0 || w === 6; };
const addMonthsFirst = (s, n) => { const d = toUtc(s); return fromUtc(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))); };
const monthOf = (s) => s.slice(0, 7);
const lastDayOfMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return fromUtc(new Date(Date.UTC(y, m, 0))); };
function* eachDay(from, to) { for (let d = from; d <= to; d = addDays(d, 1)) yield d; }
const weekdaysIn = (from, to) => { let n = 0; for (const d of eachDay(from, to)) if (!isWeekend(d)) n++; return n; };
/** UTC timestamp for a local wall-clock time on a local calendar date (matches "server-local date" rule). */
const ts = (date, h, mi) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, h, mi, 0, 0).toISOString(); };

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- fixed demo content ----------
const DEPARTMENTS = [
  ['Engineering', 'Builds and maintains the product'],
  ['Sales', 'Customer acquisition and accounts'],
  ['Finance', 'Accounting, payroll and budgeting'],
  ['Operations', 'Facilities, procurement and administration'],
  ['People & HR', 'Recruitment, onboarding and employee relations'],
];
const DESIGNATIONS = [
  'Director', 'Department Head', 'HR Manager', 'Senior Engineer', 'Engineer', 'Sales Executive',
  'Accountant', 'Operations Associate', 'HR Associate',
];
const LEAVE_TYPES = [
  // name, is_paid, annual_quota
  ['Annual Leave', 1, 18],
  ['Sick Leave', 1, 10],
  ['Casual Leave', 1, 6],
  ['Unpaid Leave', 0, 30],
];

// [code, first, last, dept index, designation, manager code | null, role, hire_date, status, basic(units), allowances(units), deductions(units)]
const PEOPLE = [
  ['E0001', 'Aarav', 'Admin', 3, 'Director', null, 'Admin', '2019-04-01', 'active', 120000, 30000, 5000],
  ['E0002', 'Hema', 'Rao', 4, 'HR Manager', 'E0001', 'HR', '2019-09-16', 'active', 80000, 20000, 4000],
  // Engineering (head: E0003)
  ['E0003', 'Kavya', 'Menon', 0, 'Department Head', 'E0001', 'Employee', '2020-01-06', 'active', 100000, 25000, 5000],
  ['E0004', 'Rohan', 'Iyer', 0, 'Senior Engineer', 'E0003', 'Employee', '2020-08-17', 'active', 75000, 15000, 3500],
  ['E0005', 'Meera', 'Nair', 0, 'Senior Engineer', 'E0003', 'Employee', '2021-02-01', 'active', 72000, 14000, 3500],
  ['E0006', 'Dev', 'Kapoor', 0, 'Engineer', 'E0003', 'Employee', '2022-06-13', 'active', 55000, 10000, 2500],
  ['E0007', 'Isha', 'Verma', 0, 'Engineer', 'E0004', 'Employee', '2023-03-20', 'active', 52000, 10000, 2500],
  ['E0008', 'Nikhil', 'Bose', 0, 'Engineer', 'E0004', 'Employee', '2024-01-08', 'active', 50000, 9000, 2500],
  ['E0009', 'Tara', 'Pillai', 0, 'Engineer', 'E0005', 'Employee', '2025-07-07', 'active', 48000, 9000, 2000],
  // Sales (head: E0010)
  ['E0010', 'Vikram', 'Sethi', 1, 'Department Head', 'E0001', 'Employee', '2020-03-02', 'active', 95000, 25000, 5000],
  ['E0011', 'Anita', 'Joshi', 1, 'Sales Executive', 'E0010', 'Employee', '2021-05-10', 'active', 45000, 12000, 2000],
  ['E0012', 'Sameer', 'Khan', 1, 'Sales Executive', 'E0010', 'Employee', '2022-09-05', 'active', 42000, 11000, 2000],
  ['E0013', 'Lata', 'Desai', 1, 'Sales Executive', 'E0010', 'Employee', '2023-11-13', 'active', 40000, 10000, 2000],
  ['E0014', 'Arjun', 'Malik', 1, 'Sales Executive', 'E0010', 'Employee', '2025-02-03', 'inactive', 38000, 9000, 1800],
  // Finance (head: E0015)
  ['E0015', 'Priya', 'Shah', 2, 'Department Head', 'E0001', 'Employee', '2019-11-04', 'active', 98000, 24000, 5000],
  ['E0016', 'Rahul', 'Gupta', 2, 'Accountant', 'E0015', 'Employee', '2021-08-23', 'active', 52000, 10000, 2500],
  ['E0017', 'Neha', 'Reddy', 2, 'Accountant', 'E0015', 'Employee', '2022-12-01', 'active', 50000, 10000, 2500],
  ['E0018', 'Kunal', 'Das', 2, 'Accountant', 'E0015', 'Employee', '2024-04-15', 'active', 46000, 9000, 2200],
  // Operations (head: E0019)
  ['E0019', 'Sunita', 'Patil', 3, 'Department Head', 'E0001', 'Employee', '2020-06-01', 'active', 90000, 22000, 4500],
  ['E0020', 'Manoj', 'Singh', 3, 'Operations Associate', 'E0019', 'Employee', '2021-10-11', 'active', 38000, 8000, 1800],
  ['E0021', 'Pooja', 'Chawla', 3, 'Operations Associate', 'E0019', 'Employee', '2023-01-16', 'active', 36000, 8000, 1800],
  ['E0022', 'Faisal', 'Ahmed', 3, 'Operations Associate', 'E0019', 'Employee', '2023-08-28', 'inactive', 35000, 7500, 1700],
  // People & HR (reports to HR manager E0002)
  ['E0023', 'Divya', 'Krishnan', 4, 'HR Associate', 'E0002', 'Employee', '2022-02-14', 'active', 42000, 9000, 2000],
  ['E0024', 'Sanjay', 'Mishra', 4, 'HR Associate', 'E0002', 'Employee', '2024-09-02', 'active', 40000, 8500, 2000],
  ['E0025', 'Ritu', 'Bhatt', 1, 'Sales Executive', 'E0010', 'Employee', '2025-10-06', 'active', 39000, 9000, 1900],
  ['E0026', 'Yash', 'Trivedi', 0, 'Engineer', 'E0003', 'Employee', '2026-01-12', 'active', 47000, 9000, 2000],
  ['E0027', 'Zoya', 'Qureshi', 2, 'Accountant', 'E0015', 'Employee', '2026-02-02', 'active', 44000, 8500, 2000],
];

// Leave requests: [employee code, type, month offset (0=current), start day-of-month, length (calendar days), status, reason]
// Dates are clamped/validated at runtime (weekdays only counted, same calendar year, not overlapping).
const LEAVE_PLAN = [
  ['E0004', 'Annual Leave', -3, 6, 5, 'approved', 'Family trip'],
  ['E0005', 'Sick Leave', -3, 12, 2, 'approved', 'Fever'],
  ['E0011', 'Unpaid Leave', -3, 20, 3, 'approved', 'Personal errand'],
  ['E0016', 'Casual Leave', -2, 9, 1, 'approved', 'Bank work'],
  ['E0007', 'Annual Leave', -2, 15, 4, 'approved', 'Wedding'],
  ['E0012', 'Sick Leave', -2, 22, 3, 'rejected', 'Not feeling well'],
  ['E0020', 'Unpaid Leave', -2, 3, 2, 'approved', 'Moving house'],
  ['E0006', 'Annual Leave', -1, 4, 5, 'approved', 'Vacation'],
  ['E0013', 'Casual Leave', -1, 11, 1, 'cancelled', 'Plans changed'],
  ['E0017', 'Sick Leave', -1, 18, 2, 'approved', 'Flu'],
  ['E0021', 'Unpaid Leave', -1, 24, 2, 'approved', 'Family function'],
  ['E0008', 'Annual Leave', -1, 8, 3, 'rejected', 'Short break'],
  ['E0009', 'Annual Leave', 0, 20, 3, 'pending', 'Long weekend'],
  ['E0018', 'Casual Leave', 0, 19, 1, 'pending', 'Appointment'],
  ['E0023', 'Annual Leave', 0, 22, 4, 'pending', 'Holiday trip'],
  ['E0010', 'Annual Leave', 0, 24, 3, 'pending', 'Rest'],
  ['E0004', 'Casual Leave', 0, 14, 1, 'approved', 'Errand'],
  ['E0019', 'Sick Leave', 0, 23, 2, 'approved', 'Dental procedure'],
];

const ADDRESS_STREETS = ['12 Example Street', '45 Sample Road', '7 Demo Lane', '88 Placeholder Avenue', '23 Test Colony'];
const ADDRESS_CITIES = ['Springfield', 'Rivertown', 'Lakeview', 'Hillcrest', 'Maplewood'];

export function seed(db, opts = {}) {
  const now = opts.now || (() => new Date());
  const log = opts.log || (() => {});
  const withPayslips = opts.payslips !== false;
  const cost = Math.max(10, opts.bcryptCost ?? 10);

  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(DEMO_ADMIN_EMAIL)) {
    log('Seed skipped: demo data already present.');
    return { skipped: true };
  }

  const today = localDate(now());
  const yesterday = addDays(today, -1);
  const curMonthFirst = `${monthOf(today)}-01`;
  const startMonthFirst = addMonthsFirst(curMonthFirst, -3);
  const year = Number(today.slice(0, 4));
  const stamp = now().toISOString();
  const rand = mulberry32(Number(today.replace(/-/g, '')) % 100000 || 1);

  const run = db.transaction(() => {
    const deptId = [];
    for (const [name, desc] of DEPARTMENTS) {
      deptId.push(Number(db.prepare('INSERT INTO departments (name, description, created_at, updated_at) VALUES (?,?,?,?)').run(name, desc, stamp, stamp).lastInsertRowid));
    }
    const desigId = {};
    for (const t of DESIGNATIONS) {
      desigId[t] = Number(db.prepare('INSERT INTO designations (title, created_at, updated_at) VALUES (?,?,?)').run(t, stamp, stamp).lastInsertRowid);
    }
    const ltId = {}, ltInfo = {};
    for (const [name, paid, quota] of LEAVE_TYPES) {
      const id = Number(db.prepare('INSERT INTO leave_types (name, is_paid, annual_quota, is_active, created_at, updated_at) VALUES (?,?,?,1,?,?)').run(name, paid, quota, stamp, stamp).lastInsertRowid);
      ltId[name] = id; ltInfo[name] = { id, paid: !!paid, quota };
    }

    // Employees (insert without managers first, then set manager_id).
    const empId = {}, empInfo = {};
    PEOPLE.forEach(([code, first, last, dIdx, desig, , , hire, status], i) => {
      const email = code === 'E0001' ? DEMO_ADMIN_EMAIL : code === 'E0002' ? DEMO_HR_EMAIL : `${first}.${last}`.toLowerCase() + `@${DEMO_DOMAIN}`;
      const address = `${ADDRESS_STREETS[i % 5]}, ${ADDRESS_CITIES[i % 5]} (dummy address)`;
      const phone = `+91-90000${String(10000 + i).slice(-5)}`;
      const dob = `${1978 + (i * 7) % 24}-${pad(1 + (i * 5) % 12)}-${pad(1 + (i * 11) % 28)}`;
      const id = Number(db.prepare(`INSERT INTO employees
        (employee_code, first_name, last_name, email, phone, address, date_of_birth, hire_date, department_id, designation_id, status, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, first, last, email, phone, address, dob, hire, deptId[dIdx], desigId[desig], status, stamp, stamp).lastInsertRowid);
      empId[code] = id;
      empInfo[code] = { id, email, hire, status, name: `${first} ${last}` };
    });
    for (const [code, , , , , mgr] of PEOPLE) {
      if (mgr) db.prepare('UPDATE employees SET manager_id = ? WHERE id = ?').run(empId[mgr], empId[code]);
    }

    // Users (one password hash per role; demo passwords are dummy and documented in docs/README.md).
    const hashes = {};
    for (const role of Object.keys(DEMO_PASSWORDS)) hashes[role] = hashPasswordSync(DEMO_PASSWORDS[role], cost);
    const userId = {};
    for (const [code, , , , , , role, , status] of PEOPLE) {
      userId[code] = Number(db.prepare('INSERT INTO users (employee_id, email, password_hash, role, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(empId[code], empInfo[code].email, hashes[role], role, status === 'active' ? 1 : 0, stamp, stamp).lastInsertRowid);
    }

    // Salary structures: everyone has one; a few have an earlier structure + a later raise.
    const salary = {}; // code -> [{from, basic, allowances, fixed}] (minor units)
    PEOPLE.forEach(([code, , , , , , , hire, , basic, allow, ded], i) => {
      const list = [];
      const first = hire > '2025-01-01' ? hire : '2025-01-01';
      if (i % 5 === 0 && hire < '2024-01-01') {
        list.push({ from: '2025-01-01', basic: Math.round(basic * 0.92) * 100, allowances: Math.round(allow * 0.92) * 100, fixed: ded * 100 });
        list.push({ from: `${monthOf(addMonthsFirst(curMonthFirst, -2))}-01`, basic: basic * 100, allowances: allow * 100, fixed: ded * 100 });
      } else {
        list.push({ from: first, basic: basic * 100, allowances: allow * 100, fixed: ded * 100 });
      }
      salary[code] = list;
      for (const s of list) {
        db.prepare('INSERT INTO salary_structures (employee_id, basic, allowances, fixed_deductions, effective_from, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
          .run(empId[code], s.basic, s.allowances, s.fixed, s.from, stamp, stamp);
      }
    });

    // Leave requests (+ balances). Each request lives inside one month so never crosses a year.
    const leave = []; // accepted requests
    const leaveByEmp = {}; // code -> accepted pending/approved ranges (overlap guard)
    for (const [code, type, off, startDom, len, status, reason] of LEAVE_PLAN) {
      const info = empInfo[code];
      const mFirst = addMonthsFirst(curMonthFirst, off);
      let start = `${monthOf(mFirst)}-${pad(startDom)}`;
      while (isWeekend(start)) start = addDays(start, 1);
      let end = addDays(start, len - 1);
      while (isWeekend(end)) end = addDays(end, -1);
      if (end < start) end = start;
      if (monthOf(end) !== monthOf(start) || start < info.hire) continue;
      if (off === 0 && status === 'pending' && start <= today) continue;     // pending only in the future
      if (off === 0 && status === 'approved' && end >= today) {              // keep current-month approved ones in the past
        continue;
      }
      if (info.status !== 'active') continue;
      const days = weekdaysIn(start, end);
      if (!days) continue;
      const mine = (leaveByEmp[code] ||= []);
      if (mine.some((r) => !(end < r.start || start > r.end))) continue;
      if (status === 'pending' || status === 'approved') mine.push({ start, end });
      const mgr = PEOPLE.find((p) => p[0] === code)[5];
      const deciderCode = mgr || 'E0002';
      const decided = status !== 'pending';
      const created = `${addDays(start, -10)}T08:30:00.000Z`;
      const decidedAt = decided ? `${addDays(start, -6)}T10:00:00.000Z` : null;
      const comment = status === 'rejected' ? 'Team coverage is not available for these dates.' : status === 'cancelled' ? 'Cancelled by requester.' : status === 'approved' ? 'Approved.' : null;
      const id = Number(db.prepare(`INSERT INTO leave_requests
        (employee_id, leave_type_id, start_date, end_date, days, reason, status, decided_by, decided_at, comment, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(empId[code], ltId[type], start, end, days, reason, status,
        decided ? empId[status === 'cancelled' ? code : deciderCode] : null, decidedAt, comment,
        created < stamp ? created : stamp, decidedAt || (created < stamp ? created : stamp)).lastInsertRowid);
      leave.push({ id, code, type, start, end, days, status, deciderCode: status === 'cancelled' ? code : deciderCode });
    }

    // Balances for the current year: allocated = quota, used = approved days; one row per active employee x active type.
    for (const [code, info] of Object.entries(empInfo)) {
      if (info.status !== 'active') continue;
      for (const [tname, t] of Object.entries(ltInfo)) {
        const used = leave.filter((l) => l.code === code && l.type === tname && l.status === 'approved' && l.start.startsWith(String(year)))
          .reduce((s, l) => s + l.days, 0);
        db.prepare('INSERT INTO leave_balances (employee_id, leave_type_id, year, allocated, used, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
          .run(info.id, t.id, year, t.quota, used, stamp, stamp);
      }
    }
    // Approved leave in earlier years (if the 3-month window crosses a year boundary) also needs its own balance row.
    const otherYears = new Set(leave.filter((l) => l.status === 'approved' && !l.start.startsWith(String(year))).map((l) => `${l.code}|${l.type}|${l.start.slice(0, 4)}`));
    for (const key of otherYears) {
      const [code, tname, y] = key.split('|');
      const used = leave.filter((l) => l.code === code && l.type === tname && l.status === 'approved' && l.start.startsWith(y)).reduce((s, l) => s + l.days, 0);
      db.prepare('INSERT INTO leave_balances (employee_id, leave_type_id, year, allocated, used, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(empInfo[code].id, ltInfo[tname].id, Number(y), ltInfo[tname].quota, used, stamp, stamp);
    }

    // Attendance: weekdays from max(hire, window start) to yesterday, for every employee (inactive ones too, until a cut-off).
    const approvedDays = {}; // code -> Set(dates)
    for (const l of leave.filter((x) => x.status === 'approved')) {
      const set = (approvedDays[l.code] ||= new Set());
      for (const d of eachDay(l.start, l.end)) if (!isWeekend(d)) set.add(d);
    }
    const insAtt = db.prepare('INSERT INTO attendance (employee_id, date, check_in, check_out, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)');
    for (const [code, info] of Object.entries(empInfo)) {
      const from = info.hire > startMonthFirst ? info.hire : startMonthFirst;
      const to = info.status === 'inactive' ? addDays(startMonthFirst, 40) : yesterday; // inactive staff left mid-window
      for (const d of eachDay(from, to < yesterday ? to : yesterday)) {
        if (isWeekend(d) || approvedDays[code]?.has(d)) continue;
        const r = rand();
        if (r < 0.04) {            // explicit absent row (counts as absent)
          insAtt.run(info.id, d, null, null, 'absent', ts(d, 9, 0), ts(d, 9, 0));
        } else if (r < 0.07) {     // no row at all -> derived absent
          continue;
        } else if (r < 0.12) {     // half day (< 4h)
          const inM = Math.floor(rand() * 20);
          insAtt.run(info.id, d, ts(d, 9, inM), ts(d, 12, 30 + Math.floor(rand() * 20)), 'half-day', ts(d, 9, inM), ts(d, 13, 0));
        } else {                   // full day
          const inM = Math.floor(rand() * 40), outM = Math.floor(rand() * 50);
          insAtt.run(info.id, d, ts(d, 9, inM), ts(d, 17, 30 + (outM % 30)), 'present', ts(d, 9, inM), ts(d, 17, 30));
        }
      }
    }

    // Payslips: finalized for the month before last (computed exactly per the contract rules).
    const finalized = [];
    if (withPayslips) {
      const pm = monthOf(addMonthsFirst(curMonthFirst, -2));
      const first = `${pm}-01`, last = lastDayOfMonth(pm);
      const wd = weekdaysIn(first, last);
      for (const [code, info] of Object.entries(empInfo)) {
        if (info.status !== 'active' || info.hire > last) continue;
        const s = salary[code].filter((x) => x.from <= last).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
        if (!s) continue;
        const attRows = db.prepare('SELECT date, check_in, status FROM attendance WHERE employee_id = ? AND date BETWEEN ? AND ?').all(info.id, first, last);
        const att = new Map(attRows.map((r) => [r.date, r]));
        let absent = 0, unpaidLeave = 0;
        for (const d of eachDay(first, last)) {
          if (isWeekend(d)) continue;
          const onLeaveApproved = leave.some((l) => l.code === code && l.status === 'approved' && d >= l.start && d <= l.end);
          if (onLeaveApproved) { if (leave.some((l) => l.code === code && l.status === 'approved' && !ltInfo[l.type].paid && d >= l.start && d <= l.end)) unpaidLeave++; continue; }
          if (d < info.hire || d >= today) continue;
          const row = att.get(d);
          if (!row || !row.check_in || row.status === 'absent') absent++;
        }
        const gross = s.basic + s.allowances;
        const unpaidDays = absent + unpaidLeave;
        const dailyRate = Math.round(gross / wd);
        const deduction = Math.round((gross * unpaidDays) / wd);
        const net = gross - s.fixed - deduction;
        const at = `${addDays(last, 1)}T11:00:00.000Z`;
        const pid = Number(db.prepare(`INSERT INTO payslips
          (employee_id, month, basic, allowances, fixed_deductions, working_days, absent_days, unpaid_leave_days, unpaid_days, daily_rate, unpaid_deduction, net_pay, status, generated_by, generated_at, finalized_by, finalized_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'finalized', ?,?,?,?)`).run(info.id, pm, s.basic, s.allowances, s.fixed, wd, absent, unpaidLeave, unpaidDays, dailyRate, deduction, net,
          empId.E0002, at, empId.E0002, at).lastInsertRowid);
        finalized.push({ pid, code, pm });
      }
    }

    // Outbox notices (in-app only; nothing is ever emailed).
    for (const l of leave) {
      const mgrCode = PEOPLE.find((p) => p[0] === l.code)[5] || 'E0002';
      const requester = empInfo[l.code].name;
      notify(db, {
        recipientEmployeeId: empId[mgrCode], subject: `Leave request from ${requester}`,
        body: `${requester} requested ${l.type} from ${l.start} to ${l.end} (${l.days} working day(s)).`,
        type: 'leave_requested', relatedType: 'leave_request', relatedId: l.id, now: () => new Date(`${addDays(l.start, -10)}T08:30:00.000Z`),
      });
      if (l.status === 'approved' || l.status === 'rejected') {
        notify(db, {
          recipientEmployeeId: empId[l.code], subject: `Your leave request was ${l.status}`,
          body: `Your ${l.type} request (${l.start} to ${l.end}) was ${l.status}.`,
          type: 'leave_decided', relatedType: 'leave_request', relatedId: l.id, now: () => new Date(`${addDays(l.start, -6)}T10:00:00.000Z`),
        });
      }
    }
    for (const f of finalized.slice(0, 6)) {
      notify(db, {
        recipientEmployeeId: empId[f.code], subject: `Payslip for ${f.pm} is available`,
        body: `Your payslip for ${f.pm} has been finalized.`, type: 'payslip_finalized', relatedType: 'payslip', relatedId: f.pid,
        now: () => new Date(`${addDays(lastDayOfMonth(f.pm), 1)}T11:00:00.000Z`),
      });
    }
    notify(db, { recipientUserId: userId.E0001, subject: 'Welcome to the demo HRMS', body: 'This installation contains dummy demo data only.', type: 'system', now });
    // Mark the oldest notices as read so the inbox shows both states.
    db.prepare(`UPDATE outbox SET read_at = created_at WHERE id IN (SELECT id FROM outbox ORDER BY id LIMIT 4)`).run();

    return {
      skipped: false,
      employees: PEOPLE.length, departments: DEPARTMENTS.length, leaveRequests: leave.length,
      payslips: finalized.length, empId, userId,
    };
  });
  const result = run();
  log(`Seeded ${result.employees} employees, ${result.leaveRequests} leave requests, ${result.payslips} payslips.`);
  return result;
}

// CLI entry: node db/seed.js
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { loadConfig } = await import('../server/core/config.js');
  const { openDb, migrate } = await import('../server/core/db.js');
  const cfg = loadConfig();
  const db = openDb(cfg.dbPath);
  migrate(db);
  const r = seed(db, { log: console.log, bcryptCost: cfg.bcryptCost });
  if (r.skipped) console.log(`Already seeded (${path.relative(process.cwd(), cfg.dbPath)}); nothing to do.`);
  db.close();
}
