import { z } from 'zod';
import { badRequest, zodDetails } from './errors.js';

const isRealDate = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD').refine(isRealDate, 'Invalid calendar date');
export const monthStr = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');
export const idParam = z.coerce.number().int().positive();
export const idParams = z.object({ id: idParam });
export const boolStr = z.enum(['true', 'false']).transform((v) => v === 'true');

export const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.string().trim().max(40).optional(),
});

/** validate({ body, query, params }) -> sets req.valid.{body,query,params}. Never mutates req.query (Express 5). */
export function validate(schemas = {}) {
  return (req, res, next) => {
    const valid = {};
    const issues = [];
    for (const key of ['params', 'query', 'body']) {
      if (!schemas[key]) continue;
      const r = schemas[key].safeParse(req[key] ?? {});
      if (r.success) valid[key] = r.data;
      else issues.push(...zodDetails(r.error).map((d) => ({ ...d, path: d.path ? `${key === 'body' ? '' : key + '.'}${d.path}` : key })));
    }
    if (issues.length) return next(badRequest('Validation failed', issues));
    req.valid = valid;
    next();
  };
}
