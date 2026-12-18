import React from 'react';
import { AuthedImage } from '../core/index.js';

export const initials = (e) => `${(e?.first_name || '?')[0]}${(e?.last_name || '')[0] || ''}`.toUpperCase();

export function Avatar({ employee, size = 40 }) {
  const style = { width: size, height: size, borderRadius: '50%', objectFit: 'cover', background: '#e4e7ec', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: size / 2.6, fontWeight: 600, flex: 'none' };
  const fallback = <span style={style} aria-hidden="true">{initials(employee)}</span>;
  return <AuthedImage src={employee?.photo_url} alt={`${employee?.full_name || 'Employee'} photo`} style={style} fallback={fallback} />;
}

export const StatusBadge = ({ status }) => (
  <span style={{ padding: '0 .5rem', borderRadius: 999, fontSize: '.75rem', background: status === 'active' ? '#d1fadf' : '#eaecf0', color: status === 'active' ? '#05603a' : '#475467' }}>{status}</span>
);

export function FieldError({ details, name }) {
  const d = Array.isArray(details) ? details.filter((x) => x.path === name) : [];
  return d.length ? <small role="alert" style={{ color: '#b42318' }}>{d.map((x) => x.message).join(', ')}</small> : null;
}
