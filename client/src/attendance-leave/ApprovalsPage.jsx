import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Pagination, formatDate } from '../core/index.js';
import { Pill, LeaveTabs, errText } from './shared.jsx';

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
      <h1>Leave approvals</h1>
      <LeaveTabs user={user} />
      <div className="al-row">
        {privileged && (
          <label>Scope
            <select value={scope} onChange={(e) => { setScope(e.target.value); setPage(1); }}>
              <option value="all">All employees</option><option value="team">My team</option>
            </select>
          </label>
        )}
        <label>Status
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {['pending', 'approved', 'rejected', 'cancelled'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
      {err && <p className="al-form-error" role="alert">{err}</p>}
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? (
        <EmptyState title="Nothing to review" message="No leave requests match these filters." />
      ) : (
        <>
          <div className="al-scroll">
            <table>
              <thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th><th>Days</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead>
              <tbody>
                {data.data.map((r) => {
                  const mine = r.employee_id === user.employee_id;
                  return (
                    <tr key={r.id}>
                      <td>{r.employee_name}</td><td>{r.leave_type_name}</td><td>{formatDate(r.start_date)}</td><td>{formatDate(r.end_date)}</td>
                      <td>{r.days}</td><td>{r.reason || '—'}</td><td><Pill value={r.status} /></td>
                      <td>
                        {r.status !== 'pending' ? (r.comment || '—') : mine ? <em>Cannot decide own request</em> : (
                          <div className="al-actions">
                            <input placeholder="Comment (required to reject)" maxLength={500} aria-label={`Comment for request ${r.id}`}
                              value={note[r.id] || ''} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                            <button type="button" disabled={busyId === r.id} onClick={() => decide(r, 'approved')}>Approve</button>
                            <button type="button" disabled={busyId === r.id} onClick={() => decide(r, 'rejected')}>Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
