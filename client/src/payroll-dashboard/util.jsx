import React from 'react';
import { useConfig, formatMoney } from '../core/index.js';

export const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const Money = ({ v }) => { const { currency } = useConfig(); return <>{formatMoney(v, currency)}</>; };
const STATUS_BADGE = { draft: 'badge-orange', finalized: 'badge-green' };
export const StatusPill = ({ status }) => <span className={`badge ${STATUS_BADGE[status] || 'badge-gray'}`}>{status}</span>;
export const errMsg = (e) => (e?.details?.length ? `${e.message}: ${e.details.map((d) => `${d.path} ${d.message}`).join('; ')}` : e?.message || 'Request failed');
/** minor units <-> major-unit text input. Returns integer minor units or null when invalid. */
export const toMinor = (s) => {
  const t = String(s).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ''] = t.split('.');
  return Number(w) * 100 + Number((f + '00').slice(0, 2));
};
export const fromMinor = (n) => (n / 100).toFixed(2);
