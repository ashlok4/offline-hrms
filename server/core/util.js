export const pad = (n) => String(n).padStart(2, '0');
/** Local calendar date YYYY-MM-DD of a Date. */
export const dateOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = (ctx) => dateOf(ctx.now());
export const toIsoTs = (d) => d.toISOString();
export const isAdminOrHr = (user) => user?.role === 'Admin' || user?.role === 'HR';
