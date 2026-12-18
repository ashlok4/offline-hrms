import { createContext, useContext, useEffect, useState, createElement } from 'react';
import { api } from './api.js';

/** Format integer minor units (1/100) as currency, e.g. formatMoney(123456,'INR') -> "₹1,234.56". */
export function formatMoney(minor, currency = 'INR') {
  if (minor === null || minor === undefined) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100);
}

const ConfigContext = createContext({ currency: 'INR', minor_unit_factor: 100 });
export const useConfig = () => useContext(ConfigContext);
export function ConfigProvider({ children }) {
  const [cfg, setCfg] = useState({ currency: 'INR', minor_unit_factor: 100 });
  useEffect(() => { api.get('/config').then((r) => setCfg(r.data)).catch(() => {}); }, []);
  return createElement(ConfigContext.Provider, { value: cfg }, children);
}

export const formatDate = (d) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString() : '—');
export const formatDateTime = (ts) => (ts ? new Date(ts).toLocaleString() : '—');
