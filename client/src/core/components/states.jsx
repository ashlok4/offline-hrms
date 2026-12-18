import React from 'react';
import Icon from './Icon.jsx';

export function Loading({ label = 'Loading…' }) {
  return <div className="state state-loading" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" /><span>{label}</span></div>;
}

export function EmptyState({ title = 'Nothing here yet', message, action, icon = 'inbox' }) {
  return (
    <div className="state state-empty empty-state">
      <span className="empty-state-icon"><Icon name={icon} size={26} /></span>
      <strong className="empty-state-title">{title}</strong>
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  const msg = error?.message || 'Something went wrong';
  return (
    <div className="state state-error alert alert-error" role="alert">
      <Icon name="alert" size={18} />
      <div className="alert-body">
        <strong>Error{error?.status ? ` (${error.status})` : ''}</strong>
        <p>{msg}</p>
        {onRetry && <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>Retry</button>}
      </div>
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta) return null;
  const pages = Math.max(1, Math.ceil(meta.total / meta.pageSize));
  return (
    <div className="pagination">
      <button type="button" className="btn btn-secondary btn-sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Previous</button>
      <span className="muted">Page {meta.page} of {pages} · {meta.total} total</span>
      <button type="button" className="btn btn-secondary btn-sm" disabled={meta.page >= pages} onClick={() => onPage(meta.page + 1)}>Next</button>
    </div>
  );
}
