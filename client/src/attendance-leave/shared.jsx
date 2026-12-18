import React from 'react';
import { NavLink } from 'react-router-dom';
import './al.css';

export const Pill = ({ value }) => (value ? <span className={`al-pill ${value}`}>{value}</span> : <span className="al-pill">—</span>);

export const pad = (n) => String(n).padStart(2, '0');
export const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const timeOf = (ts) => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
export const hhmm = (m) => (m == null ? '—' : `${Math.floor(m / 60)}h ${pad(m % 60)}m`);

export function errText(e) {
  const d = Array.isArray(e?.details) ? e.details.map((x) => x.message).join('; ') : '';
  return d ? `${e.message}: ${d}` : e?.message || 'Something went wrong';
}

export function LeaveTabs({ user }) {
  const privileged = user.role === 'Admin' || user.role === 'HR';
  return (
    <nav className="al-tabs" aria-label="Leave sections">
      <NavLink to="/leave" end>My leave</NavLink>
      {(privileged || user.is_manager) && <NavLink to="/leave/approvals">Approvals</NavLink>}
      {privileged && <NavLink to="/leave/types">Leave types</NavLink>}
    </nav>
  );
}
