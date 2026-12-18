# HRMS API Contract (source of truth)

Owner: Architect. Changes only via the process in "Changes" at the bottom. Teammates build **strictly** from this file.

## 0. Conventions (apply to every endpoint)

- Base URL: `/api/v1`. Backend binds `127.0.0.1:3001` (`API_PORT`); the Vite dev server proxies `/api` to it.
- JSON in/out (`Content-Type: application/json`) except photo upload (multipart). Field names are **snake_case**.
- **Auth**: every endpoint except `POST /auth/login` and `GET /config`, `GET /health` requires `Authorization: Bearer <jwt>`. Core's `authenticate` middleware is applied by `core/app.js` in front of **every module router**, so inside a module `req.user` is always set: `{ id, email, role, employee_id }` (loaded fresh from DB per request; role changes / deactivation take effect immediately).
- **Roles**: `Admin`, `HR`, `Employee` (exact strings). "Admin/HR" below = either. "Any" = any authenticated user.
- **Manager**: NOT a role. A manager is an employee `M` such that `employees.manager_id = M.id` for the subject employee ("direct manager"). Only direct reports (one level) count; no transitive hierarchy.
- **Employee-only-own enforcement**: for users with role `Employee`, the server resolves "own" from the token (`req.user.employee_id`), never from client input. If a path/query/body references another `employee_id`, respond `403 FORBIDDEN` (not 404). Admin/HR may target any employee. If an `employee_id` is omitted where allowed, it defaults to the caller's own employee.
- **Money**: integers in minor units (1/100 of the currency unit; e.g. INR paise). Never floats. Currency code from `GET /config` (`CURRENCY` in `.env`, default `INR`). UI divides by 100 for display.
- **Dates**: `YYYY-MM-DD` (calendar date, no timezone). **Months**: `YYYY-MM` everywhere (query, body, DB, responses). **Timestamps**: UTC ISO-8601 with ms and `Z` (e.g. `2026-03-02T09:15:00.000Z`).
- **"Today"** = the server's local calendar date (from `ctx.now()`), which tests may override.
- **Weekends** = Saturday and Sunday. **Weekdays** = Mon–Fri. No public-holiday calendar.
- **Success envelope**: single resource → `{ "data": { ... } }` (201 for create). List → `{ "data": [ ... ], "meta": { "page", "pageSize", "total" } }`. Delete/logout → `204` empty body. Non-list collections that are naturally bounded (e.g. leave balances) → `{ "data": [ ... ] }` without `meta` (stated per endpoint).
- **Error envelope** (always, with correct HTTP status): `{ "error": { "code": "STRING", "message": "human readable", "details": <optional> } }`.
  - `400 VALIDATION_ERROR` (zod/body/query/path problems; `details` = `[{ "path": "start_date", "message": "..." }]`), `401 UNAUTHENTICATED` (missing/invalid/expired/revoked token, deactivated user), `401 INVALID_CREDENTIALS`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT` (unique/FK violations) or a specific 409 code, `413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMITED`, `500 INTERNAL`.
  - Specific codes are listed per endpoint. Unknown `/api/*` route → `404 NOT_FOUND`. Malformed JSON → `400 VALIDATION_ERROR`.
  - Never leak stack traces or SQL in `message`.
- **List query params** (all list endpoints): `page` (default 1, ≥1), `pageSize` (default 20, 1–100), `q` (case-insensitive substring search over the fields stated per endpoint), `sort` (a field name from the endpoint's allowed list; prefix `-` for descending, e.g. `sort=-created_at`; unknown field → 400). Endpoint-specific filters are listed per endpoint. `meta.total` = total rows matching filters (before paging).
- IDs are integers. Path ids that are not positive integers → `400 VALIDATION_ERROR`. Unknown id → `404 NOT_FOUND`.
- Booleans in JSON are real booleans (`is_paid: true`); DB stores 0/1.
- Password hashes never appear in any response.

### Shared object shapes

**EmployeeSummary** (embedded wherever noted): `{ "id", "employee_code", "first_name", "last_name", "full_name" }`.

**Employee**
```json
{
  "id": 1, "employee_code": "E0001", "first_name": "Asha", "last_name": "Rao", "full_name": "Asha Rao",
  "email": "asha.rao@hrms.local", "phone": "+91-9000000000" | null, "address": "..." | null,
  "date_of_birth": "1990-04-12" | null, "hire_date": "2021-06-01",
  "department_id": 2 | null, "department_name": "Engineering" | null,
  "designation_id": 3 | null, "designation_title": "Engineer" | null,
  "manager_id": 7 | null, "manager_name": "Ravi Kumar" | null,
  "status": "active" | "inactive",
  "photo_url": "/api/v1/uploads/<random>.jpg" | null,
  "created_at": "...Z", "updated_at": "...Z"
}
```

**LeaveRequest**
```json
{
  "id": 1, "employee_id": 5, "employee_name": "Asha Rao",
  "leave_type_id": 1, "leave_type_name": "Annual Leave", "is_paid": true,
  "start_date": "2026-03-02", "end_date": "2026-03-04", "days": 3, "reason": "..." | null,
  "status": "pending" | "approved" | "rejected" | "cancelled",
  "decided_by": 7 | null, "decided_by_name": "Ravi Kumar" | null, "decided_at": "...Z" | null,
  "comment": "..." | null,
  "created_at": "...Z", "updated_at": "...Z"
}
```
(`decided_by` = employee id of the decider. For `cancelled`, `decided_by` = the canceller and `comment` = optional cancel reason.)

**Payslip**
```json
{
  "id": 1, "employee_id": 5, "employee_name": "Asha Rao", "employee_code": "E0005",
  "department_name": "Engineering" | null, "designation_title": "Engineer" | null,
  "month": "2026-03",
  "basic": 5000000, "allowances": 1000000, "fixed_deductions": 200000,
  "working_days": 22, "absent_days": 1, "unpaid_leave_days": 2, "unpaid_days": 3,
  "daily_rate": 272727, "unpaid_deduction": 818182, "net_pay": 4981818,
  "status": "draft" | "finalized",
  "generated_by": 2, "generated_at": "...Z", "finalized_by": 2 | null, "finalized_at": "...Z" | null
}
```

---

## 1. Core: config, health, auth, users, outbox, uploads  (mounted by core)

### GET /config  (public)
→ `200 { "data": { "currency": "INR", "minor_unit_factor": 100 } }`

### GET /health  (public)
→ `200 { "data": { "status": "ok" } }`

### POST /auth/login  (public, rate limited)
Body: `{ "email": string, "password": string }`.
→ `200 { "data": { "token": "<jwt>", "expires_in": 28800, "user": AuthUser } }`.
- JWT: HS256, 8h expiry, claims `sub` (user id), `jti`.
- Errors: `400 VALIDATION_ERROR`; `401 INVALID_CREDENTIALS` (same message for unknown email, bad password, inactive user, or inactive employee — no enumeration); `429 RATE_LIMITED` after `LOGIN_RATE_MAX` (10) **failed** attempts per (ip,email) in `LOGIN_RATE_WINDOW_MS` (15 min); response has `Retry-After` header; success clears the counter.

**AuthUser**
```json
{ "id": 1, "email": "admin@hrms.local", "role": "Admin", "employee_id": 1,
  "is_manager": true,
  "employee": { "id": 1, "employee_code": "E0001", "first_name": "...", "last_name": "...", "full_name": "...",
                "department_id": 1 | null, "manager_id": null, "photo_url": null } }
```
`is_manager` = the employee has ≥1 direct report (`employees.manager_id = employee_id`, any status active). UI uses it to show "Leave approvals".

### POST /auth/logout  (Any)
Revokes the presented token's `jti` (server-side, until its natural expiry). → `204`.

### GET /auth/me  (Any)
→ `200 { "data": AuthUser }`. Errors: `401 UNAUTHENTICATED`.

### POST /auth/change-password  (Any, own)
Body: `{ "current_password": string, "new_password": string (8–72 chars) }` → `204`. Errors: `400`, `401 INVALID_CREDENTIALS` (wrong current password — note: this does NOT log the user out).

### Users / roles admin  (Admin only)

**User** = `{ "id", "employee_id", "employee_name", "email", "role", "is_active": bool, "last_login_at": "...Z"|null, "created_at", "updated_at" }`.

- `GET /users` — Admin. Query: standard list params; `q` searches email + employee name; filters `role` (`Admin|HR|Employee`), `is_active` (`true|false`); `sort` ∈ `email, role, created_at, last_login_at` (default `email`). → `{ data: User[], meta }`.
- `GET /users/:id` — Admin. → `{ data: User }`.
- `POST /users` — Admin. Body `{ "employee_id": int, "email": string(email), "password": string(8–72), "role": "Admin"|"HR"|"Employee" }` → `201 { data: User }`. Errors: `400`; `404 NOT_FOUND` (employee); `409 CONFLICT` (employee already has a user, or email taken).
- `PATCH /users/:id` — Admin. Body (all optional, ≥1 required): `{ "email", "role", "is_active": bool, "password" (reset, 8–72) }` → `{ data: User }`. Errors: `400`; `404`; `409 CONFLICT` (email taken); `403 FORBIDDEN` (admin editing own `role`/`is_active`); `409 LAST_ADMIN` (would leave zero active Admins).
- No delete endpoint (deactivate with `is_active:false`).
- Non-Admin on any `/users*` → `403 FORBIDDEN`.

### Outbox  (no email is ever sent; this is the in-app notice list)

**OutboxItem**
```json
{ "id": 1, "recipient_user_id": 3, "recipient_email": "a@hrms.local", "recipient_name": "Asha Rao",
  "subject": "...", "body": "...", "type": "leave_requested", "related_type": "leave_request" | null,
  "related_id": 12 | null, "created_at": "...Z", "read_at": "...Z" | null }
```
Defined `type` values: `leave_requested`, `leave_decided`, `leave_cancelled`, `payslip_finalized`, `system`. `related_type` values: `leave_request`, `payslip`.

- `GET /outbox` — Any. Query: standard list params (`q` over subject/body; `sort` ∈ `created_at` (default `-created_at`), `read_at`), `unread` (`true` → only `read_at IS NULL`), `type`, `scope` (`mine` default | `all`). `scope=all` is Admin/HR only (Employee → `403 FORBIDDEN`); with `scope=all` rows of every user are returned. → `{ data: OutboxItem[], meta }`.
- `GET /outbox/unread-count` — Any. Own only. → `{ data: { "unread": 3 } }`.
- `POST /outbox/:id/read` — Any. Recipient only (even Admin/HR cannot mark someone else's). Idempotent. → `{ data: OutboxItem }`. Errors: `404 NOT_FOUND` (missing **or** not own — no existence leak), `400`.
- `POST /outbox/read-all` — Any. Marks all own unread as read. → `{ data: { "updated": 5 } }`.

Server helper for modules (not HTTP): `notify(db, { recipientUserId | recipientEmployeeId, subject, body, type, relatedType?, relatedId?, now? })`. With `recipientEmployeeId` it resolves the employee's **active** user; no user → no-op returning `null`. Returns inserted outbox id.

### Uploads (serve)
- `GET /uploads/:filename` — Any authenticated. `filename` must match `^[a-f0-9]{32}\.(jpg|png|webp)$` else `404`. Role `Employee` may fetch only the file that is its **own** `employees.photo_path` (others → `403 FORBIDDEN`); Admin/HR may fetch any referenced file. Served with `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=300`, content type from extension. Browsers cannot send the Bearer header from `<img src>`: the client must fetch with the api client (`api.blob(path)`) and use an object URL (core exports `<AuthedImage src=... />`).
- Upload rules (enforced by core helper `photoUpload`): multipart field name `photo`; ≤ 2 MB; only jpeg/png/webp **verified by magic bytes** (client-sent mimetype/extension ignored); stored under `UPLOADS_DIR` with random 32-hex filename; errors: `400 VALIDATION_ERROR` (no file / wrong type / signature mismatch), `413 PAYLOAD_TOO_LARGE`.

---

## 2. Employees module  (`/api/v1/employees`)

Reference-data lists (`departments`, `designations`) are readable by **any** authenticated user; writes are Admin/HR.

### Employees
- `GET /employees` — **Admin/HR only** (Employee → `403`; Employees see only their own profile via `GET /employees/:id`). Query: standard; `q` over `first_name, last_name, email, employee_code, phone`; filters `department_id`, `designation_id`, `manager_id`, `status` (`active|inactive`); `sort` ∈ `id, employee_code, first_name, last_name, email, hire_date, status, created_at` (default `last_name`). → `{ data: Employee[], meta }`.
- `GET /employees/:id` — Admin/HR any; Employee own only (else `403`). → `{ data: Employee }`; `404`.
- `POST /employees` — Admin/HR. Body:
  ```
  { employee_code?: string (1–20; auto-generated "E%04d" if omitted),
    first_name: string(1–100), last_name: string(1–100), email: string(email),
    phone?: string(≤30)|null, address?: string(≤500)|null, date_of_birth?: date|null,
    hire_date: date, department_id?: int|null, designation_id?: int|null, manager_id?: int|null,
    status?: "active"|"inactive" (default active) }
  ```
  → `201 { data: Employee }`. Errors: `400` (incl. `manager_id` equals self / refers to nonexistent employee / `department_id`/`designation_id` nonexistent — `details` names the field); `409 CONFLICT` (duplicate email or employee_code).
- `PATCH /employees/:id` — Body: any subset of the POST fields (≥1 field). **Admin/HR**: all fields. **Employee (own profile)**: only `phone`, `address`; if the body contains any other field → `403 FORBIDDEN` (details lists the fields). Employee targeting another employee → `403`. Setting `manager_id` that would create a cycle (A manages B, B manages A, or longer chain) → `400 VALIDATION_ERROR`. → `{ data: Employee }`; `404`; `409` (duplicate email/code).
- `DELETE /employees/:id` — Admin/HR. **Soft delete**: sets `status='inactive'` (history/FKs preserved); also deactivates that employee's user (`users.is_active=0`) — employees module does this with a direct SQL update. → `204`. A manager with active direct reports can still be deactivated (reports' `manager_id` set to NULL). Employee role → `403`. Self-deactivation → `409 CONFLICT`.
- `POST /employees/:id/photo` — multipart `photo`. Admin/HR any; Employee own only (else `403`). Replaces previous photo (old file deleted). → `200 { data: Employee }` (with new `photo_url`). Errors per upload rules above.
- `DELETE /employees/:id/photo` — same permissions. → `204` (file deleted, `photo_path` NULL).
- Photo is displayed via `photo_url` → `GET /uploads/:filename` (section 1).

### Departments
**Department** = `{ "id", "name", "description": string|null, "employee_count": int (active employees), "created_at", "updated_at" }`
- `GET /employees/departments` — Any. Query standard (`q` over name; `sort` ∈ `name, id, employee_count`; default `name`; **default pageSize here = 100**). → `{ data, meta }`.
- `GET /employees/departments/:id` — Any. → `{ data }`.
- `POST /employees/departments` — Admin/HR. `{ name: string(1–100), description?: string(≤500)|null }` → `201`. `409 CONFLICT` duplicate name (case-insensitive).
- `PATCH /employees/departments/:id` — Admin/HR. Subset body → `{ data }`. `404`, `409`.
- `DELETE /employees/departments/:id` — Admin/HR. → `204`; `409 CONFLICT` if any employee (any status) references it.

### Designations
**Designation** = `{ "id", "title", "description": string|null, "employee_count", "created_at", "updated_at" }`. Same five endpoints and rules as departments under `/employees/designations` (body field `title` instead of `name`; sort ∈ `title, id, employee_count`, default `title`).

(Route-order note: `/employees/departments` and `/employees/designations` must be registered before `/employees/:id`.)

---

## 3. Attendance & Leave module  (`/api/v1/attendance-leave`)

### Attendance rules
- One record per employee per calendar date (`UNIQUE(employee_id,date)`); `date` = server-local date at the moment of check-in; `check_in`/`check_out` are UTC timestamps.
- Derived status per date (for the monthly view), in priority order: (1) date is Sat/Sun → `weekend`; (2) employee has an **approved** leave request covering the date → `on-leave`; (3) attendance row exists: `check_in` present: `present` if `check_out` is null (still open) or worked minutes ≥ 240, else `half-day` (worked < 240 min); row with status `absent` → `absent`; (4) no row and date < today and date ≥ employee `hire_date` → `absent`; (5) no row and date ≥ today (or before hire date) → `null` (no status). On check-out the server stores `status` (`present`/`half-day`) in the row.
- Check-in/out only for the caller's own employee. Not on weekends (`409 NOT_WORKING_DAY`) nor on an approved-leave day (`409 ON_LEAVE`).

### Endpoints
**AttendanceRecord** = `{ "id", "employee_id", "date", "check_in": "...Z"|null, "check_out": "...Z"|null, "status": "present"|"half-day"|"absent", "worked_minutes": int|null }`

- `POST /attendance/check-in` — Any (own). No body (or `{}`). → `201 { data: AttendanceRecord }` (`check_out:null`). Errors: `409 ALREADY_CHECKED_IN`, `409 NOT_WORKING_DAY`, `409 ON_LEAVE`.
- `POST /attendance/check-out` — Any (own). No body. → `200 { data: AttendanceRecord }`. Errors: `409 NOT_CHECKED_IN` (no record today), `409 ALREADY_CHECKED_OUT`.
- `GET /attendance/today` — Any (own). → `200 { data: AttendanceRecord | null }`.
- `GET /attendance/monthly?month=YYYY-MM&employee_id=` — `month` required (`400` if bad); `employee_id` optional (default own). Admin/HR any employee; Employee own only (else `403`). `404` unknown employee. →
  ```json
  { "data": { "employee_id": 5, "month": "2026-03",
      "days": [ { "date": "2026-03-01", "weekday": "Sun", "status": "weekend" | "present" | "half-day" | "absent" | "on-leave" | null,
                  "check_in": "...Z"|null, "check_out": "...Z"|null, "worked_minutes": int|null } ],
      "summary": { "working_days": 22, "present": 18, "half_day": 1, "absent": 1, "on_leave": 2, "weekend": 9 } } }
  ```
  `days` has one entry per calendar day of the month. `summary.working_days` = weekdays in month. `summary` counts only days with a non-null status (`present` counts open records too).

### Leave rules
- Leave days = **weekdays (Mon–Fri) in `[start_date,end_date]`**, whole days only (no half-day leave). `days` stored on the request. A range containing zero weekdays → `400`.
- Validation on create (all `400 VALIDATION_ERROR` unless noted): `start_date <= end_date`; `start_date` must not be in a past month (i.e. `start_date >= first day of current month`); start and end in the same calendar year; leave type exists and `is_active`; no overlap with the same employee's **pending or approved** requests → `409 LEAVE_OVERLAP`; for **paid** types (`is_paid=true`): `days <= allocated − used − (days of the employee's other pending requests of that type that year)` else `409 INSUFFICIENT_BALANCE`. Unpaid types: no balance check.
- Balances: row per (employee, leave type, year); created lazily from `annual_quota` when first needed (`allocated = annual_quota`). `used` = sum of **approved** days. Approval adds `days` to `used` (for all types, paid or unpaid), rejection of a pending request changes nothing (never deducted), cancel of an approved request subtracts `days` from `used` ("restores"). Approval re-validates balance and overlap at decision time (`409 INSUFFICIENT_BALANCE` / `409 LEAVE_OVERLAP`).
- **Who can decide** a request: the requester's direct manager (`requester.manager_id = decider.employee_id`), or HR, or Admin — **never the requester themself** (`403 FORBIDDEN`, even if Admin/HR). Only `pending` requests can be decided (`409 INVALID_STATE`).
- **Who can cancel**: the requester (own), or Admin/HR. Allowed from `pending`, or from `approved` when `end_date >= today`; else `409 INVALID_STATE`.
- **Notices (outbox)**: new request → ONE notice (`type: leave_requested`, related `leave_request`/id) to the requester's direct manager's user if a manager exists (and ≠ requester); otherwise one notice to each active HR user (if none, each active Admin), never to the requester. Decision → one notice (`leave_decided`) to the requester. Cancel → one notice (`leave_cancelled`) to the manager (or HR as above) when the canceller is the requester; to the requester when cancelled by someone else.

### Leave types
**LeaveType** = `{ "id", "name", "is_paid": bool, "annual_quota": int, "is_active": bool, "created_at", "updated_at" }`
- `GET /leave/types` — Any. Query: `is_active` (`true|false`), `q`, standard paging (default pageSize 100), `sort` ∈ `name,id,annual_quota` (default `name`). → `{ data, meta }`. (Employee role sees only active ones regardless of filter.)
- `POST /leave/types` — Admin/HR. `{ name: string(1–100), is_paid: bool, annual_quota: int(0–365), is_active?: bool (default true) }` → `201`. `409 CONFLICT` duplicate name.
- `PATCH /leave/types/:id` — Admin/HR. Subset → `{ data }`. Changing `annual_quota` affects only balances created afterwards. `404`, `409`.

### Leave balances
**LeaveBalance** = `{ "employee_id", "leave_type_id", "leave_type_name", "is_paid": bool, "year": 2026, "allocated": int, "used": int, "pending": int, "remaining": int }` where `pending` = days of pending requests of that type/year, `remaining = allocated − used − pending` (for unpaid types still computed but not enforced).
- `GET /leave/balances?employee_id=&year=` — `year` default current year; `employee_id` default own; Employee own only (else `403`); Admin/HR any. Returns one row per **active** leave type (creating missing balance rows lazily). → `200 { "data": LeaveBalance[] }` (no meta).

### Leave requests
- `POST /leave/requests` — Any (own). Body `{ "leave_type_id": int, "start_date": date, "end_date": date, "reason"?: string(≤500)|null }` → `201 { data: LeaveRequest }` (status `pending`). Errors per rules above (`400`, `404` leave type, `409 LEAVE_OVERLAP`, `409 INSUFFICIENT_BALANCE`).
- `GET /leave/requests` — Any. Query: standard (`q` over employee name/reason); filters `status`, `leave_type_id`, `employee_id`, `month` (`YYYY-MM`; requests whose date range intersects the month); `scope`:
  - `mine` — own requests (default for Employee role).
  - `team` — requests of the caller's **direct reports** (any role; empty if none). Used for the manager approvals page.
  - `all` — all employees; **Admin/HR only** (default for Admin/HR; Employee → `403`).
  - `employee_id` filter: Admin/HR any; Employee only own (else `403`).
  - `sort` ∈ `created_at, start_date, end_date, status` (default `-created_at`). → `{ data: LeaveRequest[], meta }`.
- `GET /leave/requests/:id` — requester, requester's direct manager, Admin/HR; else `403`. `404`.
- `POST /leave/requests/:id/decide` — Body `{ "decision": "approved"|"rejected", "comment"?: string(≤500)|null }` (comment **required**, non-empty, when rejecting). → `200 { data: LeaveRequest }`. Errors: `403 FORBIDDEN` (not manager/HR/Admin, or is the requester), `404`, `409 INVALID_STATE`, `409 INSUFFICIENT_BALANCE`, `409 LEAVE_OVERLAP`, `400`. Atomic (single DB transaction incl. balance update + notice).
- `POST /leave/requests/:id/cancel` — Body `{ "comment"?: string(≤500)|null }` (optional). → `200 { data: LeaveRequest }` (`status: cancelled`). Errors: `403`, `404`, `409 INVALID_STATE`.

---

## 4. Payroll & Dashboard module  (`/api/v1/payroll-dashboard`)

Reads other modules' data **directly from DB tables** (employees, attendance, leave_requests, leave_types, leave_balances, outbox) — never imports their code.

### Payroll rules (exact)
- `working_days` = number of Mon–Fri dates in the month (all weekdays; no holidays).
- `monthly_gross = basic + allowances`. `daily_rate = round(monthly_gross / working_days)` (integer minor units; informational).
- `absent_days` = weekdays of the month that are **before today**, on/after `hire_date`, not covered by an approved leave request, and that either have no attendance row with a `check_in` or have a row with status `absent`. (Same "absent" rule as section 3: a past month is fully evaluated, the current month only up to yesterday, a future month → 0.) Half-days count as present (not unpaid).
- `unpaid_leave_days` = weekdays in the month covered by **approved** requests whose leave type has `is_paid=false`.
- `unpaid_days = absent_days + unpaid_leave_days`.
- `unpaid_deduction = round(monthly_gross * unpaid_days / working_days)`.
- `net_pay = basic + allowances − fixed_deductions − unpaid_deduction` (integer; not clamped, may be negative only if inputs are extreme).
- Salary used = the structure with the greatest `effective_from <= last day of the month`. No structure → employee is skipped with reason `NO_SALARY_STRUCTURE`. Employees whose `hire_date` is after the month end are skipped with `NOT_EMPLOYED`. Inactive employees are skipped in bulk generation (not reported) unless explicitly targeted by `employee_id`. Hire date mid-month: `working_days` is still the full month's weekdays; days before `hire_date` are not counted as absent.
- Rounding: `Math.round` (half up for positives). Payslip stores a snapshot of all figures.
- Payslips are unique per (employee, month). Regenerate **replaces the draft** (same id kept, fields overwritten, `generated_at/by` updated); if the existing one is `finalized` → `409 PAYSLIP_FINALIZED`.

### Salary structures
**SalaryStructure** = `{ "id", "employee_id", "employee_name", "basic": int, "allowances": int, "fixed_deductions": int, "effective_from": date, "created_at", "updated_at" }`
- `GET /salary-structures` — Admin/HR. Query: standard; `q` over employee name/code; filter `employee_id`; `sort` ∈ `effective_from, employee_id, basic, created_at` (default `-effective_from`). → `{ data, meta }`.
- `GET /salary-structures/current/:employeeId` — Admin/HR any; Employee own only (else `403`). Query `month` optional (`YYYY-MM`, default current month) selects structure effective at that month's end. → `{ data: SalaryStructure | null }`; `404` unknown employee.
- `POST /salary-structures` — Admin/HR. `{ employee_id: int, basic: int ≥0, allowances: int ≥0 (default 0), fixed_deductions: int ≥0 (default 0), effective_from: date }` → `201 { data }`. Errors: `400` (non-integers/negatives), `404` employee, `409 CONFLICT` (same employee + `effective_from` exists).
- `PUT /salary-structures/:id` — Admin/HR. Same fields (all optional, ≥1) → `{ data }`. `404`, `409`. Does **not** alter already-generated payslips.

### Payslips
- `POST /payslips/generate` — Admin/HR. Body `{ "month": "YYYY-MM", "employee_id"?: int }`. Without `employee_id`: all **active** employees. Future months (after the current month) → `400`. →
  - with `employee_id`: `200 { "data": Payslip }`; errors: `404` employee, `409 PAYSLIP_FINALIZED`, `422 NO_SALARY_STRUCTURE`.
  - without: `200 { "data": Payslip[] , "skipped": [ { "employee_id": 3, "reason": "NO_SALARY_STRUCTURE" | "PAYSLIP_FINALIZED" | "NOT_EMPLOYED" } ] }`.
  Runs in one transaction.
- `GET /payslips` — Admin/HR: all; Employee: **only own and only `finalized`** (drafts invisible to employees). Query: standard; `q` over employee name/code; filters `month`, `employee_id` (Employee: only own else `403`), `status`; `sort` ∈ `month, employee_id, net_pay, status, generated_at` (default `-month`). → `{ data: Payslip[], meta }`.
- `GET /payslips/:id` — Admin/HR any; Employee own **finalized** only (own draft → `404`; someone else's → `403`). → `{ data: Payslip }`; `404`.
- `POST /payslips/:id/finalize` — Admin/HR. Draft → finalized (sets `finalized_at/by`), writes outbox notice `payslip_finalized` to the employee's user. → `{ data: Payslip }`; `409 PAYSLIP_FINALIZED` if already finalized; `404`. Finalized payslips are immutable (no endpoint modifies them).
- No delete endpoint.

### Dashboard (read-only)
`month` params are `YYYY-MM`. Counts are integers.
- `GET /dashboard/overview` — **Admin/HR only** (Employee → `403`). →
  ```json
  { "data": {
      "headcount": { "total": 27, "active": 25, "inactive": 2 },
      "headcount_by_department": [ { "department_id": 1 | null, "department_name": "Engineering" | "Unassigned", "count": 6 } ],
      "attendance_today": { "date": "2026-03-10", "present": 12, "half_day": 1, "absent": 3, "on_leave": 2, "not_checked_in": 7, "is_weekend": false },
      "leave_summary": { "month": "2026-03", "by_status": { "pending": 2, "approved": 5, "rejected": 1, "cancelled": 0 },
                         "by_type": [ { "leave_type_id": 1, "leave_type_name": "Annual Leave", "requests": 4, "approved_days": 9 } ] },
      "pending_leave_requests": 2,
      "payroll": { "month": "2026-03", "draft": 3, "finalized": 20, "missing": 2 } } }
  ```
  `headcount_by_department` counts **active** employees only (sorted by count desc, then name). `attendance_today` is over active employees hired ≤ today: `present` (incl. open check-ins), `half_day`, `on_leave` (approved leave today), `absent` (weekday-only: no row & not on leave **and** it is past — for *today* itself this is always 0 and unchecked people are `not_checked_in`), on weekends all zero with `is_weekend:true`. `leave_summary` uses requests whose `start_date` lies in the current month (current month by default). `payroll.missing` = active employees with a salary structure but no payslip for the current month.
- `GET /dashboard/headcount-by-department` — Admin/HR. → `{ data: [ { department_id, department_name, count } ] }` (same as in overview).
- `GET /dashboard/leave-summary?month=YYYY-MM` — Admin/HR; `month` default current. → `{ data: { month, by_status, by_type } }` (shape as above).
- `GET /dashboard/attendance-trends?from=YYYY-MM-DD&to=YYYY-MM-DD` — Admin/HR. Defaults: `to` = today, `from` = `to − 29 days`. Max span 92 days (`400` otherwise; `from > to` → `400`). → `{ data: { from, to, days: [ { "date": "2026-03-02", "present": 20, "half_day": 1, "absent": 2, "on_leave": 2, "total": 25 } ] } }`. `days` includes **weekdays only**, ascending; dates after today are omitted. Per-day classification identical to the monthly status rules, over active employees hired on/before that date (an inactive employee is excluded).
- `GET /dashboard/me` — Any (own data). →
  ```json
  { "data": {
      "employee_id": 5,
      "today": { "date": "2026-03-10", "attendance": AttendanceRecord | null, "on_leave": false },
      "leave_balances": [ { "leave_type_id": 1, "leave_type_name": "Annual Leave", "is_paid": true, "allocated": 18, "used": 3, "remaining": 12 } ],
      "my_pending_requests": 1,
      "pending_approvals": 2,
      "latest_payslip": { "id": 9, "month": "2026-02", "net_pay": 4981818 } | null,
      "unread_notices": 3 } }
  ```
  `pending_approvals` = pending leave requests from the caller's direct reports (0 if none; for Admin/HR **excludes** non-report requests). `leave_balances` for the current year over active leave types (read-only; **does not create rows**: missing row ⇒ `allocated = annual_quota, used = 0`; `remaining = allocated − used` here, pending not subtracted). `latest_payslip` = latest **finalized** one.

---

## 5. Resolved ambiguities (decisions)

1. **Manager** = `employees.manager_id` (direct manager only, one level). Not a role; no extra permission except deciding/viewing leave of direct reports (`scope=team`).
2. **Employee-only-own**: enforced server-side from token's `employee_id`; foreign ids → `403`. Employees cannot list the employee directory (`GET /employees` is Admin/HR). Reference lists (departments, designations, leave types) are readable by all.
3. **Users ↔ employees**: every user belongs to exactly one employee (`users.employee_id` UNIQUE); creating an employee does **not** create a user (Admin uses `POST /users`). Login name is `users.email` (seed makes it equal to the employee email).
4. **Roles management**: only Admin (`/users`). Role change takes effect on the next request.
5. **Money**: integer minor units (×100). Currency code only from `/config`.
6. **Month**: `YYYY-MM` always. Dates `YYYY-MM-DD`. Timestamps UTC.
7. **Actor columns** (`decided_by`, `generated_by`, `finalized_by`) hold **employee ids**.
8. **Draft payslips are hidden from Employees**; Employees see finalized only.
9. **Leave balance** `used` counts approved days; pending days are reserved (subtracted in `remaining`) but not stored.
10. **Photos** are served at `/api/v1/uploads/<file>`; `photo_url` is that path (relative, no host).
11. **Soft delete** for employees; no hard delete anywhere.
12. **Time zone**: attendance `date` is the server-local date at check-in; the server and its clock are the single source of "today".
13. **Pagination default**: pageSize 20 (100 for departments/designations/leave types), max 100.
14. **Route ownership** (client): `/login`, `/outbox`, `/` (→ redirect `/dashboard`) = core; `/employees*`, `/profile` = employees; `/attendance*`, `/leave*` = attendance-leave; `/dashboard*`, `/payroll*`, `/payslips*` = payroll-dashboard. Suggested: `/leave/approvals` (manager/HR), `/payslips/:id` (view + print).

## 6. Server module-authoring guide (core helpers)

`import { ... } from '../core/index.js'`:
- `ApiError(status, code, message, details?)` + helpers `badRequest, forbidden, notFound, conflict(code,msg)`. Throw them (Express 5 forwards async errors); the global handler emits the standard envelope. Zod errors, malformed JSON, multer limits and SQLite UNIQUE/FK violations are mapped automatically.
- `requireRole('Admin','HR')` middleware; `isAdminOrHr(user)`.
- `validate({ body?, query?, params? })` (zod schemas) → parsed values on `req.valid.{body,query,params}` (never mutate `req.query`). Schemas: `idParam`, `dateStr`, `monthStr`, `listQuery` (page/pageSize/q/sort; `.extend()` it).
- `parsePaging(validQuery, { sortable: { apiName: 'sql_expr' }, defaultSort: '-id', defaultPageSize? })` → `{ page, pageSize, limit, offset, q, orderBy }` (`orderBy` is a safe SQL fragment) and `pageResult(rows, total, paging)` → `{ data, meta }`.
- `notify(db, {...})` as described in section 1.
- `photoUpload(ctx)` middleware → sets `req.savedFile = { filename, mime, size }`; `removeUpload(ctx, filename)`.
- `ctx` (2nd arg of every module factory `(db, ctx)`): `{ config, now: () => Date, uploadsDir }`. Always use `ctx.now()` for "today"/timestamps so tests can freeze time. Helper `todayStr(ctx)` / `toIsoTs(date)` exported from core.
- SQL: parameterized statements only.

## 7. Client conventions

- Module descriptor (`client/src/<module>/index.js`): `{ routes: [{ path, Component, roles? }], nav: [{ label, to, roles?, manager?, order }] }`. `roles` omitted = any authenticated. `manager:true` = also shown to non-Admin/HR users with `user.is_manager`. Registered only in `client/src/core/registry.js`.
- Import shared client pieces from `../core/index.js`: `api` (`get/post/put/patch/delete/upload/blob`; paths relative to `/api/v1`, e.g. `api.get('/employees', { query: { page: 1 } })`; returns the parsed JSON body, i.e. `{data, meta}`), `ApiError` (`status, code, message, details`), `useAuth()` (`user, role, hasRole(...roles), logout, refreshUser`), `useApi(fn, deps)` (`{ data, error, loading, reload }`), `Loading`, `EmptyState`, `ErrorState`, `Pagination`, `AuthedImage`, `formatMoney(minor, currency)`, `useConfig()`.
- 401 anywhere → token cleared and redirect to `/login`.

---

## 8. Clarifications (added after Phase 0; no shape changes)

1. `POST /payslips/generate` for a single employee hired after the month end returns `422 NOT_EMPLOYED`. Bulk generation lists that employee in `skipped` with reason `NOT_EMPLOYED`.
2. `dashboard.pending_leave_requests` counts all pending requests across all months (an action queue, not month-scoped).
3. `payroll.missing` = active employees whose salary structure has `effective_from <= month end` and who have no payslip for the month.
4. `attendance-trends` accepts at most 92 days inclusive (`to - from + 1 <= 92`); longer spans return `400`.
5. `leave_summary.by_type` includes every active leave type (zero counts included), plus any inactive type that has requests.
6. In `/dashboard/me`, `worked_minutes = floor((check_out - check_in)/60000)`, and `null` while the employee is still checked in.
7. For payroll, an attendance row on a past weekday with no `check_in` counts as absent.
8. Employees reach their own payslips via `GET /payslips?employee_id=<own employee id>` (own finalized only).
9. Canonical client routes: `/attendance`, `/leave`, `/leave/approvals`, `/employees`, `/profile`, `/dashboard`, `/payroll`, `/payslips/:id`, `/outbox`, `/login`.

## Changes

| # | Date | Change | Affects |
|---|------|--------|---------|
| 0 | 2026-12-18 | Initial contract (Phase 0). | all |
| 1 | 2026-12-18 | Core implemented as specified (no shape changes). Clarifications: `authenticate` also rejects users whose employee is `inactive`; client treats only `401 UNAUTHENTICATED` as "session expired" (login/change-password `INVALID_CREDENTIALS` do not redirect); `/api/*` unknown route message includes method+path. | core, all |
| 2 | 2026-12-18 | Added section 8 (payroll/dashboard clarifications 1-8, canonical client routes). No shape changes; payroll-dashboard already implements them. | payroll-dashboard, attendance-leave, employees |
