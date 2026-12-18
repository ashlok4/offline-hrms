import { badRequest } from './errors.js';

/**
 * parsePaging(validQuery, { sortable: { apiName: 'sql_expr' }, defaultSort: '-id', defaultPageSize = 20 })
 * -> { page, pageSize, limit, offset, q, orderBy } ; orderBy built only from the whitelist (safe to interpolate).
 */
export function parsePaging(query = {}, { sortable = {}, defaultSort = 'id', defaultPageSize = 20 } = {}) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? defaultPageSize;
  const sort = query.sort || defaultSort;
  const desc = sort.startsWith('-');
  const field = desc ? sort.slice(1) : sort;
  if (!Object.prototype.hasOwnProperty.call(sortable, field)) {
    throw badRequest('Invalid sort field', [{ path: 'sort', message: `Allowed: ${Object.keys(sortable).join(', ')}` }]);
  }
  return {
    page, pageSize, limit: pageSize, offset: (page - 1) * pageSize,
    q: query.q || undefined,
    orderBy: `${sortable[field]} ${desc ? 'DESC' : 'ASC'}`,
  };
}

export const pageResult = (data, total, { page, pageSize }) => ({ data, meta: { page, pageSize, total } });

/** Escape a user string for LIKE ... ESCAPE '\' and wrap as %q%. */
export const likeTerm = (q) => `%${String(q).replace(/[\\%_]/g, (c) => '\\' + c)}%`;
