import { Router } from 'express';
import { z } from 'zod';
import { forbidden, notFound, conflict } from './errors.js';
import { validate, listQuery, idParams, idParam, boolStr } from './validate.js';
import { parsePaging, pageResult, likeTerm } from './pagination.js';
import { hashPassword, requireRole } from './auth.js';

const ROLES = ['Admin', 'HR', 'Employee'];
const SELECT = `SELECT u.id, u.employee_id, e.first_name || ' ' || e.last_name AS employee_name, u.email, u.role,
  u.is_active, u.last_login_at, u.created_at, u.updated_at FROM users u JOIN employees e ON e.id = u.employee_id`;
const shape = (r) => r && { ...r, is_active: !!r.is_active };

const listQ = listQuery.extend({ role: z.enum(ROLES).optional(), is_active: boolStr.optional() });
const createBody = z.object({
  employee_id: idParam, email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(72), role: z.enum(ROLES),
});
const patchBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  role: z.enum(ROLES).optional(), is_active: z.boolean().optional(), password: z.string().min(8).max(72).optional(),
}).refine((b) => Object.keys(b).length > 0, 'At least one field is required');

/** Admin-only user & role management. Mounted at /api/v1/users behind authenticate. */
export function createUsersRouter(db, ctx) {
  const router = Router();
  router.use(requireRole('Admin'));
  const get = (id) => shape(db.prepare(`${SELECT} WHERE u.id = ?`).get(id));

  router.get('/', validate({ query: listQ }), (req, res) => {
    const v = req.valid.query;
    const p = parsePaging(v, { sortable: { email: 'u.email', role: 'u.role', created_at: 'u.created_at', last_login_at: 'u.last_login_at' }, defaultSort: 'email' });
    const where = [], args = [];
    if (v.role) { where.push('u.role = ?'); args.push(v.role); }
    if (v.is_active !== undefined) { where.push('u.is_active = ?'); args.push(v.is_active ? 1 : 0); }
    if (p.q) { where.push("(u.email LIKE ? ESCAPE '\\' OR (e.first_name || ' ' || e.last_name) LIKE ? ESCAPE '\\')"); args.push(likeTerm(p.q), likeTerm(p.q)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM users u JOIN employees e ON e.id = u.employee_id ${w}`).get(...args).n;
    const rows = db.prepare(`${SELECT} ${w} ORDER BY ${p.orderBy}, u.id LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
    res.json(pageResult(rows.map(shape), total, p));
  });

  router.get('/:id', validate({ params: idParams }), (req, res) => {
    const u = get(req.valid.params.id);
    if (!u) throw notFound('User not found');
    res.json({ data: u });
  });

  router.post('/', validate({ body: createBody }), async (req, res, next) => {
    try {
      const b = req.valid.body;
      if (!db.prepare('SELECT 1 FROM employees WHERE id = ?').get(b.employee_id)) throw notFound('Employee not found');
      if (db.prepare('SELECT 1 FROM users WHERE employee_id = ?').get(b.employee_id)) throw conflict('CONFLICT', 'Employee already has a user');
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(b.email)) throw conflict('CONFLICT', 'Email already in use');
      const hash = await hashPassword(b.password, ctx.config.bcryptCost);
      const ts = ctx.now().toISOString();
      const r = db.prepare(`INSERT INTO users (employee_id, email, password_hash, role, created_at, updated_at) VALUES (?,?,?,?,?,?)`)
        .run(b.employee_id, b.email, hash, b.role, ts, ts);
      res.status(201).json({ data: get(r.lastInsertRowid) });
    } catch (e) { next(e); }
  });

  router.patch('/:id', validate({ params: idParams, body: patchBody }), async (req, res, next) => {
    try {
      const { id } = req.valid.params; const b = req.valid.body;
      const cur = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!cur) throw notFound('User not found');
      if (id === req.user.id && ((b.role && b.role !== cur.role) || b.is_active === false)) {
        throw forbidden('You cannot change your own role or deactivate yourself');
      }
      const newRole = b.role ?? cur.role;
      const newActive = b.is_active ?? !!cur.is_active;
      if (cur.role === 'Admin' && cur.is_active && (newRole !== 'Admin' || !newActive)) {
        const others = db.prepare("SELECT count(*) n FROM users WHERE role='Admin' AND is_active=1 AND id <> ?").get(id).n;
        if (others === 0) throw conflict('LAST_ADMIN', 'At least one active Admin is required');
      }
      if (b.email && b.email !== cur.email && db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(b.email, id)) {
        throw conflict('CONFLICT', 'Email already in use');
      }
      const hash = b.password ? await hashPassword(b.password, ctx.config.bcryptCost) : cur.password_hash;
      db.prepare('UPDATE users SET email=?, role=?, is_active=?, password_hash=?, updated_at=? WHERE id=?')
        .run(b.email ?? cur.email, newRole, newActive ? 1 : 0, hash, ctx.now().toISOString(), id);
      res.json({ data: get(id) });
    } catch (e) { next(e); }
  });

  return router;
}
