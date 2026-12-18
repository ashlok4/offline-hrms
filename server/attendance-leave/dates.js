// Pure calendar-date helpers (YYYY-MM-DD strings, UTC arithmetic so no DST/timezone surprises).
const MS = 86400000;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n) => String(n).padStart(2, '0');

export const toTime = (s) => Date.parse(`${s}T00:00:00Z`);
export const fromTime = (t) => new Date(t).toISOString().slice(0, 10);
export const weekdayIdx = (s) => new Date(toTime(s)).getUTCDay();
export const weekdayName = (s) => WD[weekdayIdx(s)];
export const isWeekend = (s) => { const w = weekdayIdx(s); return w === 0 || w === 6; };
export const monthOf = (s) => s.slice(0, 7);
export const yearOf = (s) => Number(s.slice(0, 4));
export const firstOfMonth = (s) => `${s.slice(0, 7)}-01`;

export function monthDays(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`);
}

/** Number of Mon-Fri days in [start,end] inclusive. */
export function weekdaysBetween(start, end) {
  let n = 0;
  for (let t = toTime(start); t <= toTime(end); t += MS) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}
