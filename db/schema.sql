-- HRMS schema (SQLite). Idempotent: safe to run repeatedly (migrate script does so).
-- Conventions: ids INTEGER PK; money = INTEGER minor units (1/100); dates 'YYYY-MM-DD';
-- months 'YYYY-MM'; timestamps UTC ISO-8601 'YYYY-MM-DDTHH:MM:SS.sssZ'.
-- All "actor" columns (decided_by, generated_by, finalized_by) reference employees(id).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS departments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) BETWEEN 1 AND 100),
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS designations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(title)) BETWEEN 1 AND 100),
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS employees (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_code  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  first_name     TEXT NOT NULL CHECK (length(trim(first_name)) > 0),
  last_name      TEXT NOT NULL CHECK (length(trim(last_name)) > 0),
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone          TEXT,
  address        TEXT,
  date_of_birth  TEXT CHECK (date_of_birth IS NULL OR date_of_birth GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  hire_date      TEXT NOT NULL CHECK (hire_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  department_id  INTEGER REFERENCES departments(id) ON DELETE RESTRICT,
  designation_id INTEGER REFERENCES designations(id) ON DELETE RESTRICT,
  manager_id     INTEGER REFERENCES employees(id) ON DELETE SET NULL,   -- "manager" = direct manager, NOT a role
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  photo_path     TEXT,   -- bare random filename inside UPLOADS_DIR (never a full path)
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (manager_id IS NULL OR manager_id <> id)
);
CREATE INDEX IF NOT EXISTS idx_employees_department ON employees(department_id);
CREATE INDEX IF NOT EXISTS idx_employees_designation ON employees(designation_id);
CREATE INDEX IF NOT EXISTS idx_employees_manager ON employees(manager_id);
CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
CREATE INDEX IF NOT EXISTS idx_employees_name ON employees(last_name, first_name);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id   INTEGER NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,  -- 1 user per employee
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- login name
  password_hash TEXT NOT NULL,                          -- bcrypt; NEVER returned by any API
  role          TEXT NOT NULL CHECK (role IN ('Admin','HR','Employee')),
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  last_login_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS attendance (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date        TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  check_in    TEXT,   -- UTC timestamp
  check_out   TEXT,   -- UTC timestamp
  status      TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present','half-day','absent')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (employee_id, date),                       -- one record per employee per day
  CHECK (check_out IS NULL OR check_in IS NOT NULL),
  CHECK (check_out IS NULL OR check_out >= check_in)
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);

CREATE TABLE IF NOT EXISTS leave_types (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  is_paid      INTEGER NOT NULL DEFAULT 1 CHECK (is_paid IN (0,1)),
  annual_quota INTEGER NOT NULL DEFAULT 0 CHECK (annual_quota >= 0),   -- working days per year
  is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS leave_balances (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id) ON DELETE RESTRICT,
  year          INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  allocated     INTEGER NOT NULL DEFAULT 0 CHECK (allocated >= 0),
  used          INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),    -- sum of APPROVED days
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (employee_id, leave_type_id, year)
);
CREATE INDEX IF NOT EXISTS idx_leave_balances_employee ON leave_balances(employee_id, year);

CREATE TABLE IF NOT EXISTS leave_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id) ON DELETE RESTRICT,
  start_date    TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  end_date      TEXT NOT NULL CHECK (end_date   GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  days          INTEGER NOT NULL CHECK (days > 0),   -- weekdays (Mon-Fri) in [start,end]
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by    INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  decided_at    TEXT,
  comment       TEXT,   -- decision comment from approver
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (start_date <= end_date)
);
CREATE INDEX IF NOT EXISTS idx_leave_requests_employee ON leave_requests(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_leave_requests_dates ON leave_requests(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_leave_requests_status ON leave_requests(status);

CREATE TABLE IF NOT EXISTS salary_structures (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id      INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  basic            INTEGER NOT NULL CHECK (basic >= 0),             -- minor units, per month
  allowances       INTEGER NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  fixed_deductions INTEGER NOT NULL DEFAULT 0 CHECK (fixed_deductions >= 0),
  effective_from   TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (employee_id, effective_from)
);

CREATE TABLE IF NOT EXISTS payslips (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id      INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month            TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  basic            INTEGER NOT NULL CHECK (basic >= 0),
  allowances       INTEGER NOT NULL CHECK (allowances >= 0),
  fixed_deductions INTEGER NOT NULL CHECK (fixed_deductions >= 0),
  working_days     INTEGER NOT NULL CHECK (working_days > 0),
  absent_days      INTEGER NOT NULL DEFAULT 0 CHECK (absent_days >= 0),
  unpaid_leave_days INTEGER NOT NULL DEFAULT 0 CHECK (unpaid_leave_days >= 0),
  unpaid_days      INTEGER NOT NULL DEFAULT 0 CHECK (unpaid_days >= 0),   -- absent + unpaid leave
  daily_rate       INTEGER NOT NULL CHECK (daily_rate >= 0),
  unpaid_deduction INTEGER NOT NULL DEFAULT 0 CHECK (unpaid_deduction >= 0),
  net_pay          INTEGER NOT NULL,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','finalized')),
  generated_by     INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  generated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finalized_by     INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  finalized_at     TEXT,
  UNIQUE (employee_id, month),
  CHECK ((status = 'finalized') = (finalized_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_payslips_month ON payslips(month, status);

CREATE TABLE IF NOT EXISTS outbox (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject           TEXT NOT NULL,
  body              TEXT NOT NULL,
  type              TEXT NOT NULL,            -- e.g. leave_requested, leave_decided, payslip_finalized, system
  related_type      TEXT,                     -- e.g. 'leave_request', 'payslip'
  related_id        INTEGER,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  read_at           TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_recipient ON outbox(recipient_user_id, read_at, created_at);
