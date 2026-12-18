import React, { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Loading, EmptyState, ErrorState, Pagination } from '../components/states.jsx';
import { formatDateTime } from '../format.js';
import Icon from '../components/Icon.jsx';

export default function OutboxPage() {
  const { hasRole } = useAuth();
  const canSeeAll = hasRole('Admin', 'HR');
  const [scope, setScope] = useState('mine');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState(null);
  const { data, error, loading, reload } = useApi(
    () => api.get('/outbox', { query: { scope, unread: unreadOnly ? 'true' : undefined, page, pageSize: 20 } }),
    [scope, unreadOnly, page],
  );

  const mark = async (id) => { setActionError(null); try { await api.post(`/outbox/${id}/read`); reload(); } catch (e) { setActionError(e.message); } };
  const markAll = async () => { setActionError(null); try { await api.post('/outbox/read-all'); reload(); } catch (e) { setActionError(e.message); } };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Notices</h1>
          <p className="page-subtitle">In-app notices only — no email is ever sent.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={markAll}><Icon name="check" size={16} />Mark all read</button>
        </div>
      </div>
      <div className="toolbar">
        {canSeeAll && (
          <select className="select" value={scope} onChange={(e) => { setScope(e.target.value); setPage(1); }} aria-label="Scope">
            <option value="mine">My notices</option>
            <option value="all">All users</option>
          </select>
        )}
        <label className="check"><input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} /> Unread only</label>
      </div>
      {actionError && <ErrorState error={{ message: actionError }} />}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.data.length === 0 && <EmptyState title="No notices" message="You're all caught up." icon="bell" />}
      {data && data.data.length > 0 && (
        <>
          <ul className="notice-list">
            {data.data.map((n) => (
              <li key={n.id} className={n.read_at ? 'notice' : 'notice unread'}>
                <div className="notice-head">
                  <strong>{n.subject}</strong>
                  <span className="muted">{formatDateTime(n.created_at)}</span>
                </div>
                {scope === 'all' && <div className="muted">To: {n.recipient_name} ({n.recipient_email})</div>}
                <p>{n.body}</p>
                {!n.read_at && scope === 'mine' && <button type="button" className="btn btn-secondary btn-sm" onClick={() => mark(n.id)}>Mark read</button>}
              </li>
            ))}
          </ul>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
