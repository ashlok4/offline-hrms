# HRMS – local, offline Human Resource Management System

A single-tenant HRMS for three roles (**Admin**, **HR**, **Employee**): employees, attendance, leave, payroll and a dashboard.
It runs entirely on your own machine: one SQLite file, no cloud services, no e-mail, no CDN, no telemetry.
**All data shipped with the project is dummy demo data.**

## Prerequisites

- Node.js **20 or newer** (and npm). Nothing else: no Docker, no database server.
- An internet connection is needed **once**, only for `npm install` (dependencies). After that the app works fully offline.

## Setup

```bash
npm run setup
```

This single command:

1. creates `.env` from `.env.example` (if missing) and generates a random `JWT_SECRET` (never committed; `.env` is git-ignored),
2. runs `npm install` if `node_modules` is absent,
3. creates/migrates the SQLite database `db/hrms.db` (git-ignored),
4. seeds demo data (`db/seed.js`). Seeding is **idempotent**: running it again does nothing.

To start from scratch, stop the servers and delete `db/hrms.db*`, then run `npm run setup` again.

Settings in `.env` (see `.env.example`): `API_PORT` (3001), `WEB_PORT` (5173), `CURRENCY` (default `INR`; money is stored as integers in minor units, i.e. paise/cents), `JWT_EXPIRES_IN` (8h), login rate-limit values.

## Run

```bash
npm run dev
```

Starts the API on `http://127.0.0.1:3001` and the web UI on `http://127.0.0.1:5173` (Vite proxies `/api` to the API). Open **http://127.0.0.1:5173** and sign in with a demo login below.
Both servers bind to the loopback address only, so they are not reachable from other machines.

Other scripts: `npm start` (API only), `npm run build` (production build of the UI into `client/dist`), `npm run seed`, `npm run migrate`.

## Test

```bash
npm test                 # Vitest + Supertest: auth, role permissions for every route, employees, attendance/leave, payroll, dashboard
npm run check:offline    # static scan: fails on non-local URLs, CDN/remote fonts/external APIs, or non-loopback binding
```

- Tests use a fresh **in-memory SQLite database** and a temp uploads folder per test file, seeded with the same demo seed and a frozen clock (Tuesday 2026-03-10). They never touch `db/hrms.db` or `uploads/`.
- `server/tests/permissions.test.js` contains a negative test (401 unauthenticated / 403 wrong role) for every protected endpoint listed in `docs/API_CONTRACT.md` and fails if the contract gains an endpoint that is not in its table.
- `npm run check:offline` prints `file:line` for each violation and exits non-zero.

## Demo logins (dummy credentials)

> These accounts and passwords exist **only in the generated demo data**. They are dummy values for local evaluation – change or deactivate them (Admin-only `/api/v1/users` API; the UI has no user-management page) before using the system for anything real. All e-mail addresses use the reserved `.test` domain and are not real.

| Role | Email | Password | Notes |
|---|---|---|---|
| Admin | `admin@hrms.test` | `Admin@12345` | Manages users/roles; sees everything |
| HR | `hr@hrms.test` | `HrDemo@12345` | Employees, leave types, salary structures, payroll, dashboard |
| Employee (also a manager) | `kavya.menon@hrms.test` | `Employee@12345` | Engineering head; has direct reports, so sees **Leave Approvals** |
| Employee (also a manager) | `rohan.iyer@hrms.test` | `Employee@12345` | Manages two engineers |
| Employee | `dev.kapoor@hrms.test` | `Employee@12345` | Regular employee, reports to Kavya |

Every other seeded employee uses `firstname.lastname@hrms.test` with the Employee password above (see the Employees list as Admin/HR). Two seeded employees are inactive and cannot log in.
"Manager" is not a role: it is simply an employee that other employees report to (`manager_id`).

Seed contents: 1 Admin, 1 HR, 25 further employees (27 total, 2 inactive) in 5 departments with reporting lines, ~3 months of attendance history, leave requests in every status (pending, approved, rejected, cancelled) with consistent balances, salary structures, finalized payslips for one past month, and a few in-app notices.

## Features

- **Authentication & roles** – JWT (8 h), bcrypt (cost ≥ 10), login rate limiting, logout revokes the token, change password; Admin-only user & role management (API: `/api/v1/users`).
- **Employees** – directory with search, filters, sorting and pagination; create/edit/soft-delete (deactivate); departments and designations; profile page where employees edit only their own phone/address and photo.
- **Photos** – local upload to `uploads/` (JPEG/PNG/WebP, ≤ 2 MB, verified by file signature, random file names, served only to authenticated users).
- **Attendance** – one record per employee per day, check-in / check-out (no duplicates, no out-of-order), derived status (present, half-day, absent, on-leave, weekend), monthly view.
- **Leave** – leave types (paid/unpaid, annual quota), balances, requests with validation (no overlap, sufficient balance, valid dates, no past months), approve/reject with comments by the direct manager, HR or Admin (never the requester), cancellation, balance deduction/restoration.
- **Payroll** – salary structures with effective dates, payslip generation (unpaid days = absences + unpaid leave), draft → finalized, regenerate drafts (blocked once finalized), employees see only their own finalized payslips, printable payslip page.
- **Dashboard** – headcount by department, today's attendance, leave summary, attendance trends, payroll status; personal dashboard for every user.
- **Notices (outbox)** – every leave request/decision and finalized payslip writes an in-app notice. **No email is ever sent.** Users see their own notices; Admin/HR can view all.
- Every list endpoint supports `page`, `pageSize`, `q`, `sort` and returns `{ data, meta }`; every error uses `{ error: { code, message, details? } }`. The full API is specified in `docs/API_CONTRACT.md`.

## Offline notes

- No external network calls at runtime: no CDN scripts/styles, remote fonts, icon fonts, remote images, analytics, OAuth, e-mail or third-party APIs. The UI uses system fonts and inline/bundled SVG.
- The API and the Vite dev server bind to `127.0.0.1` only (fixed in code, not configurable); CORS allows only the local web origin.
- Data lives in `db/hrms.db` (SQLite) and uploaded photos in `uploads/`; both are git-ignored.
- `npm run check:offline` enforces these rules statically (allow-list: `localhost`, `127.0.0.1`, and XML namespace identifiers such as `www.w3.org`, which are never fetched).

## Project layout

```
server/core               app factory, auth, middleware, outbox helper, uploads
server/employees          employees, departments, designations
server/attendance-leave   attendance, leave types/balances/requests
server/payroll-dashboard  salary structures, payslips, dashboard
server/tests              Vitest + Supertest suites
client/src/*              React + Vite UI (one folder per module + core)
db/schema.sql  db/seed.js scripts/  docs/
```
