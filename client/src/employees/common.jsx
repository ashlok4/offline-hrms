import React from 'react';
import { AuthedImage } from '../core/index.js';

export const initials = (e) => `${(e?.first_name || '?')[0]}${(e?.last_name || '')[0] || ''}`.toUpperCase();

const sizeClass = (s) => (s <= 32 ? 'avatar-sm' : s <= 44 ? '' : s <= 72 ? 'avatar-lg' : 'avatar-xl');

export function Avatar({ employee, size = 40 }) {
  const cls = `avatar ${sizeClass(size)}`.trim();
  return (
    <span className={cls}>
      <AuthedImage
        src={employee?.photo_url}
        alt={`${employee?.full_name || 'Employee'} photo`}
        fallback={<span aria-hidden="true">{initials(employee)}</span>}
      />
    </span>
  );
}

export const StatusBadge = ({ status }) => (
  <span className={`badge ${status === 'active' ? 'badge-green' : 'badge-gray'}`}>{status}</span>
);

export function FieldError({ details, name }) {
  const d = Array.isArray(details) ? details.filter((x) => x.path === name) : [];
  return d.length ? <span className="field-error" role="alert">{d.map((x) => x.message).join(', ')}</span> : null;
}
