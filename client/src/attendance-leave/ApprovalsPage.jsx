import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Pagination, Icon, formatDate } from '../core/index.js';
import { Pill, LeaveTabs, ErrorAlert, Segmented, STATUS_OPTIONS, errText } from './shared.jsx';

export default function ApprovalsPage() {
  const { user, hasRole } = useAuth();
  const privileged = hasRole('Admin', 'HR');
  const [scope, setScope] = useState(privileged ? 'all' : 'team');
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [note, setNote] = useState({}); // id -> comment text
  const [err, setErr] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const { data, error, loading, reload } = useApi(
    () => api.get('/attendance-leave/leave/requests', { query: { scope, status: status || undefined, page, sort: 'start_date' } }), [scope, status, page]);

  const decide = async (r, decision) => {
    const comment = (note[r.id] || '').trim();
    if (decision === 'rejected' && !comment) { setErr('Enter a comment before rejecting.'); return; }
    setErr(null); setBusyId(r.id);
    try {
      await api.post(`/attendance-leave/leave/requests/${r.id}/decide`, { decision, comment: comment || null });
      reload();
    } catch (e) { setErr(errText(e)); } finally { setBusyId(null); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1 className="page-title">Leave approvals</h1><p className="page-subtitle">Review and decide on leave requests</p></div>
      </div>
      <LeaveTabs user={user} />
      <div className="toolbar">
        {privileged && (
          <Segmented label="Scope" value={scope} options={[['all', 'All employees'], ['team', 'My team']]} onChange={(v) => { setScope(v); setPage(1); }} />
        )}
        <span className="toolbar-spacer" />
        <Segmented label="Status" value={status} options={STATUS_OPTIONS} onChange={(v) => { setStatus(v); setPage(1); }} />
      </div>
      <ErrorAlert>{err}</ErrorAlert>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? (
        <EmptyState icon="check-circle" title="Nothing to review" message="No leave requests match these filters." />
      ) : (
        <>
          <div className="card card-flush">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th><th className="num">Days</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead>
                <tbody>
                  {data.data.map((r) => {
                    const mine = r.employee_id === user.employee_id;
                    return (
                      <tr key={r.id}>
                        <td>{r.employee_name}</td><td>{r.leave_type_name}</td><td>{formatDate(r.start_date)}</td><td>{formatDate(r.end_date)}</td>
                        <td className="num">{r.days}</td><td>{r.reason || '—'}</td><td><Pill value={r.status} /></td>
                        <td>
                          {r.status !== 'pending' ? (r.comment || '—') : mine ? <span className="muted">Cannot decide own request</span> : (
                            <div className="row row-sm">
                              <input className="input al-note" placeholder="Comment (required to reject)" maxLength={500} aria-label={`Comment for request ${r.id}`}
                                value={note[r.id] || ''} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                              <button type="button" className="btn btn-primary btn-sm" disabled={busyId === r.id} onClick={() => decide(r, 'approved')}><Icon name="check" size={14} />Approve</button>
                              <button type="button" className="btn btn-danger btn-sm" disabled={busyId === r.id} onClick={() => decide(r, 'rejected')}><Icon name="x" size={14} />Reject</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
