import { Router } from 'express';
import { z } from 'zod';
import {
  badRequest, forbidden, notFound, conflict, requireRole, isAdminOrHr,
  validate, listQuery, idParams, dateStr,
  parsePaging, pageResult, likeTerm, photoUpload, removeUpload, photoUrl, toIsoTs,
} from '../core/index.js';

const EMPLOYEE_SELECT = `
  SELECT e.id, e.employee_code, e.first_name, e.last_name, e.first_name || ' ' || e.last_name AS full_name,
         e.email, e.phone, e.address, e.date_of_birth, e.hire_date,
         e.department_id, d.name AS department_name,
         e.designation_id, g.title AS designation_title,
         e.manager_id, m.first_name || ' ' || m.last_name AS manager_name,
         e.status, e.photo_path, e.created_at, e.updated_at
  FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations g ON g.id = e.designation_id
  LEFT JOIN employees m ON m.id = e.manager_id`;

const shapeEmployee = ({ photo_path, ...rest }) => ({ ...rest, photo_url: photoUrl(photo_path) });

const EMPLOYEE_SORT = {
  id: 'e.id', employee_code: 'e.employee_code COLLATE NOCASE', first_name: 'e.first_name COLLATE NOCASE',
  last_name: 'e.last_name COLLATE NOCASE', email: 'e.email COLLATE NOCASE', hire_date: 'e.hire_date',
  status: 'e.status', created_at: 'e.created_at',
};

const optInt = z.coerce.number().int().positive();
const nullableId = z.number().int().positive().nullable();
const text = (max) => z.string().trim().max(max).nullable();

const employeeFields = {
  employee_code: z.string().trim().min(1).max(20),
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).email(),
  phone: text(30),
  address: text(500),
  date_of_birth: dateStr.nullable(),
  hire_date: dateStr,
  department_id: nullableId,
  designation_id: nullableId,
  manager_id: nullableId,
  status: z.enum(['active', 'inactive']),
};
const createSchema = z.object({
  ...employeeFields,
  employee_code: employeeFields.employee_code.optional(),
  phone: employeeFields.phone.optional(),
  address: employeeFields.address.optional(),
  date_of_birth: employeeFields.date_of_birth.optional(),
  department_id: employeeFields.department_id.optional(),
  designation_id: employeeFields.designation_id.optional(),
  manager_id: employeeFields.manager_id.optional(),
  status: employeeFields.status.optional(),
});
const patchSchema = z.object(employeeFields).partial()
  .refine((o) => Object.keys(o).length > 0, 'At least one field is required');
const EMPLOYEE_SELF_FIELDS = ['phone', 'address'];

const listEmployeesQuery = listQuery.extend({
  department_id: optInt.optional(), designation_id: optInt.optional(), manager_id: optInt.optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export default function create(db, ctx) {
  const router = Router();
  const nowTs = () => toIsoTs(ctx.now());
  const getEmployee = (id) => {
    const row = db.prepare(`${EMPLOYEE_SELECT} WHERE e.id = ?`).get(id);
    return row ? shapeEmployee(row) : null;
  };

  const assertRefs = (b) => {
    const bad = [];
    if (b.department_id != null && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(b.department_id)) bad.push({ path: 'department_id', message: 'Department does not exist' });
    if (b.designation_id != null && !db.prepare('SELECT 1 FROM designations WHERE id = ?').get(b.designation_id)) bad.push({ path: 'designation_id', message: 'Designation does not exist' });
    if (b.manager_id != null && !db.prepare('SELECT 1 FROM employees WHERE id = ?').get(b.manager_id)) bad.push({ path: 'manager_id', message: 'Manager does not exist' });
    if (bad.length) throw badRequest('Invalid reference', bad);
  };
  const assertNoCycle = (id, managerId) => {
    if (managerId == null) return;
    if (managerId === id) throw badRequest('Invalid manager', [{ path: 'manager_id', message: 'An employee cannot manage themself' }]);
    const up = db.prepare('SELECT manager_id FROM employees WHERE id = ?');
    let cur = managerId; const seen = new Set();
    while (cur != null && !seen.has(cur)) {
      if (cur === id) throw badRequest('Invalid manager', [{ path: 'manager_id', message: 'Would create a management cycle' }]);
      seen.add(cur);
      cur = up.get(cur)?.manager_id ?? null;
    }
  };
  const nextCode = () => {
    let n = (db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM employees').get().m) + 1;
    const exists = db.prepare('SELECT 1 FROM employees WHERE employee_code = ?');
    let code;
    do { code = `E${String(n++).padStart(4, '0')}`; } while (exists.get(code));
    return code;
  };
  const deactivate = (id, now) => {
    db.prepare("UPDATE employees SET status='inactive', updated_at=? WHERE id=?").run(now, id);
    db.prepare('UPDATE users SET is_active=0, updated_at=? WHERE employee_id=?').run(now, id);
    db.prepare('UPDATE employees SET manager_id=NULL, updated_at=? WHERE manager_id=?').run(now, id);
  };
  const selfOrAdminHr = (req, id) => {
    if (!isAdminOrHr(req.user) && req.user.employee_id !== id) throw forbidden();
  };

  // ---------- Reference data (departments / designations) ----------
  function refData(path, table, labelCol, label) {
    const sortable = { [labelCol]: `${labelCol} COLLATE NOCASE`, id: 'id', employee_count: 'employee_count' };
    const SEL = `SELECT t.id, t.${labelCol}, t.description,
        (SELECT COUNT(*) FROM employees e WHERE e.${table === 'departments' ? 'department_id' : 'designation_id'} = t.id AND e.status='active') AS employee_count,
        t.created_at, t.updated_at FROM ${table} t`;
    const fk = table === 'departments' ? 'department_id' : 'designation_id';
    const get = (id) => db.prepare(`${SEL} WHERE t.id = ?`).get(id);
    const body = z.object({ [labelCol]: z.string().trim().min(1).max(100), description: text(500).optional() });
    const patch = body.partial().refine((o) => Object.keys(o).length > 0, 'At least one field is required');

    router.get(path, validate({ query: listQuery }), (req, res) => {
      const paging = parsePaging(req.valid.query, { sortable, defaultSort: labelCol, defaultPageSize: 100 });
      const where = paging.q ? `WHERE t.${labelCol} LIKE @q ESCAPE '\\'` : '';
      const args = paging.q ? { q: likeTerm(paging.q) } : {};
      const total = db.prepare(`SELECT COUNT(*) c FROM ${table} t ${where}`).get(args).c;
      const rows = db.prepare(`SELECT * FROM (${SEL} ${where}) ORDER BY ${paging.orderBy}, id LIMIT @limit OFFSET @offset`)
        .all({ ...args, limit: paging.limit, offset: paging.offset });
      res.json(pageResult(rows, total, paging));
    });
    router.get(`${path}/:id`, validate({ params: idParams }), (req, res) => {
      const row = get(req.valid.params.id);
      if (!row) throw notFound(`${label} not found`);
      res.json({ data: row });
    });
    router.post(path, requireRole('Admin', 'HR'), validate({ body }), (req, res) => {
      const b = req.valid.body; const now = nowTs();
      const r = db.prepare(`INSERT INTO ${table} (${labelCol}, description, created_at, updated_at) VALUES (?,?,?,?)`)
        .run(b[labelCol], b.description ?? null, now, now);
      res.status(201).json({ data: get(Number(r.lastInsertRowid)) });
    });
    router.patch(`${path}/:id`, requireRole('Admin', 'HR'), validate({ params: idParams, body: patch }), (req, res) => {
      const { id } = req.valid.params; const b = req.valid.body;
      if (!get(id)) throw notFound(`${label} not found`);
      const sets = Object.keys(b).map((k) => `${k} = @${k}`);
      db.prepare(`UPDATE ${table} SET ${sets.join(', ')}, updated_at = @now WHERE id = @id`).run({ ...b, now: nowTs(), id });
      res.json({ data: get(id) });
    });
    router.delete(`${path}/:id`, requireRole('Admin', 'HR'), validate({ params: idParams }), (req, res) => {
      const { id } = req.valid.params;
      if (!get(id)) throw notFound(`${label} not found`);
      if (db.prepare(`SELECT 1 FROM employees WHERE ${fk} = ? LIMIT 1`).get(id)) {
        throw conflict('CONFLICT', `${label} is in use by one or more employees`);
      }
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
      res.status(204).end();
    });
  }
  // Must be registered before /:id
  refData('/departments', 'departments', 'name', 'Department');
  refData('/designations', 'designations', 'title', 'Designation');

  // ---------- Employees ----------
  router.get('/', requireRole('Admin', 'HR'), validate({ query: listEmployeesQuery }), (req, res) => {
    const f = req.valid.query;
    const paging = parsePaging(f, { sortable: EMPLOYEE_SORT, defaultSort: 'last_name' });
    const conds = []; const args = {};
    if (paging.q) {
      conds.push(`(e.first_name LIKE @q ESCAPE '\\' OR e.last_name LIKE @q ESCAPE '\\' OR e.email LIKE @q ESCAPE '\\'
        OR e.employee_code LIKE @q ESCAPE '\\' OR COALESCE(e.phone,'') LIKE @q ESCAPE '\\'
        OR (e.first_name || ' ' || e.last_name) LIKE @q ESCAPE '\\')`);
      args.q = likeTerm(paging.q);
    }
    for (const k of ['department_id', 'designation_id', 'manager_id', 'status']) {
      if (f[k] !== undefined) { conds.push(`e.${k} = @${k}`); args[k] = f[k]; }
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) c FROM employees e ${where}`).get(args).c;
    const rows = db.prepare(`${EMPLOYEE_SELECT} ${where} ORDER BY ${paging.orderBy}, e.id LIMIT @limit OFFSET @offset`)
      .all({ ...args, limit: paging.limit, offset: paging.offset });
    res.json(pageResult(rows.map(shapeEmployee), total, paging));
  });

  router.post('/', requireRole('Admin', 'HR'), validate({ body: createSchema }), (req, res) => {
    const b = req.valid.body;
    assertRefs(b);
    const now = nowTs();
    const code = b.employee_code ?? nextCode();
    const r = db.prepare(`INSERT INTO employees (employee_code, first_name, last_name, email, phone, address, date_of_birth,
        hire_date, department_id, designation_id, manager_id, status, created_at, updated_at)
        VALUES (@code,@first_name,@last_name,@email,@phone,@address,@dob,@hire_date,@department_id,@designation_id,@manager_id,@status,@now,@now)`)
      .run({
        code, first_name: b.first_name, last_name: b.last_name, email: b.email, phone: b.phone ?? null, address: b.address ?? null,
        dob: b.date_of_birth ?? null, hire_date: b.hire_date, department_id: b.department_id ?? null,
        designation_id: b.designation_id ?? null, manager_id: b.manager_id ?? null, status: b.status ?? 'active', now,
      });
    res.status(201).json({ data: getEmployee(Number(r.lastInsertRowid)) });
  });

  router.get('/:id', validate({ params: idParams }), (req, res) => {
    const { id } = req.valid.params;
    selfOrAdminHr(req, id);
    const e = getEmployee(id);
    if (!e) throw notFound('Employee not found');
    res.json({ data: e });
  });

  router.patch('/:id', validate({ params: idParams }), (req, res) => {
    const { id } = req.valid.params;
    selfOrAdminHr(req, id);
    const raw = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (!isAdminOrHr(req.user)) {
      const extra = Object.keys(raw).filter((k) => !EMPLOYEE_SELF_FIELDS.includes(k));
      if (extra.length) throw forbidden('Employees may only update phone and address', extra.map((k) => ({ path: k, message: 'Not permitted' })));
    }
    const b = patchSchema.parse(raw);
    const cur = db.prepare('SELECT id FROM employees WHERE id = ?').get(id);
    if (!cur) throw notFound('Employee not found');
    assertRefs(b);
    if ('manager_id' in b) assertNoCycle(id, b.manager_id);
    if (b.status === 'inactive' && id === req.user.employee_id) throw conflict('CONFLICT', 'You cannot deactivate yourself');
    const { status, ...rest } = b;
    const now = nowTs();
    db.transaction(() => {
      const sets = Object.keys(rest).map((k) => `${k} = @${k}`);
      if (status !== undefined) sets.push('status = @status');
      db.prepare(`UPDATE employees SET ${[...sets, 'updated_at = @now'].join(', ')} WHERE id = @id`)
        .run({ ...rest, ...(status !== undefined ? { status } : {}), now, id });
      if (status === 'inactive') deactivate(id, now);
    })();
    res.json({ data: getEmployee(id) });
  });

  router.delete('/:id', requireRole('Admin', 'HR'), validate({ params: idParams }), (req, res) => {
    const { id } = req.valid.params;
    if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(id)) throw notFound('Employee not found');
    if (id === req.user.employee_id) throw conflict('CONFLICT', 'You cannot deactivate yourself');
    db.transaction(() => deactivate(id, nowTs()))();
    res.status(204).end();
  });

  // ---------- Photo ----------
  const photoGuard = (req, res, next) => {
    try {
      const parsed = idParams.safeParse(req.params);
      if (!parsed.success) throw badRequest('Invalid id', [{ path: 'id', message: 'Must be a positive integer' }]);
      selfOrAdminHr(req, parsed.data.id);
      req.targetId = parsed.data.id;
      if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(req.targetId)) throw notFound('Employee not found');
      next();
    } catch (e) { next(e); }
  };
  router.post('/:id/photo', photoGuard, photoUpload(ctx), (req, res, next) => {
    try {
      const id = req.targetId;
      const old = db.prepare('SELECT photo_path FROM employees WHERE id = ?').get(id)?.photo_path;
      db.prepare('UPDATE employees SET photo_path=?, updated_at=? WHERE id=?').run(req.savedFile.filename, nowTs(), id);
      removeUpload(ctx, old);
      res.json({ data: getEmployee(id) });
    } catch (e) { removeUpload(ctx, req.savedFile?.filename); next(e); }
  });
  router.delete('/:id/photo', photoGuard, (req, res) => {
    const id = req.targetId;
    const old = db.prepare('SELECT photo_path FROM employees WHERE id = ?').get(id)?.photo_path;
    db.prepare('UPDATE employees SET photo_path=NULL, updated_at=? WHERE id=?').run(nowTs(), id);
    removeUpload(ctx, old);
    res.status(204).end();
  });

  return router;
}
