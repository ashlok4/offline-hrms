import { Router } from 'express';
import { z } from 'zod';
import { forbidden, notFound } from './errors.js';
import { validate, listQuery, idParams, boolStr } from './validate.js';
import { parsePaging, pageResult, likeTerm } from './pagination.js';
import { isAdminOrHr } from './util.js';

/**
 * notify(db, { recipientUserId | recipientEmployeeId, subject, body, type, relatedType?, relatedId?, now? })
 * Inserts one outbox row (never sends anything). Returns the new id, or null when the employee has no active user.
 */
export function notify(db, { recipientUserId, recipientEmployeeId, subject, body, type, relatedType = null, relatedId = null, now }) {
  let uid = recipientUserId;
  if (uid == null && recipientEmployeeId != null) {
    uid = db.prepare('SELECT id FROM users WHERE employee_id = ? AND is_active = 1').get(recipientEmployeeId)?.id;
  }
  if (uid == null) return null;
  if (!subject || !body || !type) throw new Error('notify: subject, body and type are required');
  const ts = (now ? now() : new Date()).toISOString();
  const r = db.prepare(`INSERT INTO outbox (recipient_user_id, subject, body, type, related_type, related_id, created_at)
    VALUES (?,?,?,?,?,?,?)`).run(uid, subject, body, type, relatedType, relatedId, ts);
  return Number(r.lastInsertRowid);
}

const SELECT = `SELECT o.id, o.recipient_user_id, u.email AS recipient_email,
  e.first_name || ' ' || e.last_name AS recipient_name, o.subject, o.body, o.type, o.related_type, o.related_id,
  o.created_at, o.read_at FROM outbox o JOIN users u ON u.id = o.recipient_user_id JOIN employees e ON e.id = u.employee_id`;

const query = listQuery.extend({
  unread: boolStr.optional(),
  type: z.string().max(40).optional(),
  scope: z.enum(['mine', 'all']).default('mine'),
});

export function createOutboxRouter(db, ctx) {
  const router = Router();
  const SORT = { created_at: 'o.created_at', read_at: 'o.read_at', id: 'o.id' };

  router.get('/', validate({ query }), (req, res) => {
    const v = req.valid.query;
    if (v.scope === 'all' && !isAdminOrHr(req.user)) throw forbidden();
    const p = parsePaging(v, { sortable: SORT, defaultSort: '-created_at' });
    const where = [], args = [];
    if (v.scope === 'mine') { where.push('o.recipient_user_id = ?'); args.push(req.user.id); }
    if (v.unread) where.push('o.read_at IS NULL');
    if (v.type) { where.push('o.type = ?'); args.push(v.type); }
    if (p.q) { where.push("(o.subject LIKE ? ESCAPE '\\' OR o.body LIKE ? ESCAPE '\\')"); args.push(likeTerm(p.q), likeTerm(p.q)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM outbox o ${w}`).get(...args).n;
    const rows = db.prepare(`${SELECT} ${w} ORDER BY ${p.orderBy}, o.id DESC LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
    res.json(pageResult(rows, total, p));
  });

  router.get('/unread-count', (req, res) => {
    const n = db.prepare('SELECT count(*) n FROM outbox WHERE recipient_user_id = ? AND read_at IS NULL').get(req.user.id).n;
    res.json({ data: { unread: n } });
  });

  router.post('/read-all', (req, res) => {
    const r = db.prepare('UPDATE outbox SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL')
      .run(ctx.now().toISOString(), req.user.id);
    res.json({ data: { updated: r.changes } });
  });

  router.post('/:id/read', validate({ params: idParams }), (req, res) => {
    const { id } = req.valid.params;
    const row = db.prepare('SELECT id FROM outbox WHERE id = ? AND recipient_user_id = ?').get(id, req.user.id);
    if (!row) throw notFound('Notice not found');
    db.prepare('UPDATE outbox SET read_at = COALESCE(read_at, ?) WHERE id = ?').run(ctx.now().toISOString(), id);
    res.json({ data: db.prepare(`${SELECT} WHERE o.id = ?`).get(id) });
  });

  return router;
}
