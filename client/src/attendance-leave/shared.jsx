import React from 'react';
import { NavLink } from 'react-router-dom';
import './al.css';

const TONE = {
  present: 'green', approved: 'green',
  'half-day': 'orange', pending: 'orange',
  absent: 'red', rejected: 'red',
  'on-leave': 'blue',
  weekend: 'gray', cancelled: 'gray',
};
export const Pill = ({ value }) => (
  <span className={`badge badge-${TONE[value] || 'gray'}`}>{value || '—'}</span>
);

export const pad = (n) => String(n).padStart(2, '0');
export const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const timeOf = (ts) => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
export const hhmm = (m) => (m == null ? '—' : `${Math.floor(m / 60)}h ${pad(m % 60)}m`);

export function errText(e) {
  const d = Array.isArray(e?.details) ? e.details.map((x) => x.message).join('; ') : '';
  return d ? `${e.message}: ${d}` : e?.message || 'Something went wrong';
}

export const ErrorAlert = ({ children }) => (children ? (
  <div className="alert alert-error mb-4" role="alert"><div className="alert-body">{children}</div></div>
) : null);

/** Segmented control: options = [[value, label], ...] */
export function Segmented({ value, onChange, options, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className={value === v ? 'active' : ''} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export const STATUS_OPTIONS = [['', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled']];

export function Modal({ title, titleId, children, actions, onClose }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 className="dialog-title" id={titleId}>{title}</h2>
        {children}
        <div className="dialog-actions">{actions}</div>
      </div>
    </div>
  );
}

export function LeaveTabs({ user }) {
  const privileged = user.role === 'Admin' || user.role === 'HR';
  return (
    <nav className="segmented mb-4" aria-label="Leave sections">
      <NavLink to="/leave" end>My leave</NavLink>
      {(privileged || user.is_manager) && <NavLink to="/leave/approvals">Approvals</NavLink>}
      {privileged && <NavLink to="/leave/types">Leave types</NavLink>}
    </nav>
  );
}
