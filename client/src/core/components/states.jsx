import React from 'react';

export function Loading({ label = 'Loading…' }) {
  return <div className="state state-loading" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{label}</div>;
}

export function EmptyState({ title = 'Nothing here yet', message, action }) {
  return (
    <div className="state state-empty">
      <strong>{title}</strong>
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  const msg = error?.message || 'Something went wrong';
  return (
    <div className="state state-error" role="alert">
      <strong>Error{error?.status ? ` (${error.status})` : ''}</strong>
      <p>{msg}</p>
      {onRetry && <button type="button" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta) return null;
  const pages = Math.max(1, Math.ceil(meta.total / meta.pageSize));
  return (
    <div className="pagination">
      <button type="button" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Previous</button>
      <span>Page {meta.page} of {pages} · {meta.total} total</span>
      <button type="button" disabled={meta.page >= pages} onClick={() => onPage(meta.page + 1)}>Next</button>
    </div>
  );
}
