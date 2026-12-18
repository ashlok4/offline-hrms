// Pure calendar helpers (UTC arithmetic on YYYY-MM-DD strings; no timezone surprises).
const pad = (n) => String(n).padStart(2, '0');
export const toDate = (s) => new Date(`${s}T00:00:00Z`);
export const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
export const isWeekend = (s) => { const w = toDate(s).getUTCDay(); return w === 0 || w === 6; };
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
export const monthOf = (s) => s.slice(0, 7);
export const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return fmt(new Date(Date.UTC(y, mo, 0))); };
export const monthStart = (m) => `${m}-01`;
/** All dates (YYYY-MM-DD) in the month. */
export function monthDates(m) {
  const out = []; const end = monthEnd(m);
  for (let d = monthStart(m); d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}
export const weekdaysOfMonth = (m) => monthDates(m).filter((d) => !isWeekend(d));
/** Weekday dates in [a,b] inclusive. */
export function weekdaysBetween(a, b) {
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) if (!isWeekend(d)) out.push(d);
  return out;
}
