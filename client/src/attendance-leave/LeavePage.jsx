import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Pagination, formatDate } from '../core/index.js';
import { Pill, LeaveTabs, errText } from './shared.jsx';

function Balances() {
  const { data, error, loading, reload } = useApi(() => api.get('/attendance-leave/leave/balances'), []);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.data || [];
  if (!rows.length) return <EmptyState title="No leave types" message="No active leave types are configured." />;
  return (
    <div className="al-grid">
      {rows.map((b) => (
        <div className="card" key={b.leave_type_id}>
          <strong>{b.leave_type_name}</strong> <span className="al-pill">{b.is_paid ? 'paid' : 'unpaid'}</span>
          <div className="al-stat">{b.is_paid ? b.remaining : b.used}</div>
          <div style={{ fontSize: '.85rem' }}>
            {b.is_paid ? `remaining of ${b.allocated}` : 'days taken'} · used {b.used} · pending {b.pending}
          </div>
        </div>
      ))}
    </div>
  );
}

function RequestForm({ onCreated }) {
  const types = useApi(() => api.get('/attendance-leave/leave/types', { query: { is_active: true } }), []);
  const [f, setF] = useState({ leave_type_id: '', start_date: '', end_date: '', reason: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      await api.post('/attendance-leave/leave/requests', {
        leave_type_id: Number(f.leave_type_id), start_date: f.start_date, end_date: f.end_date || f.start_date, reason: f.reason || null,
      });
      setF({ leave_type_id: '', start_date: '', end_date: '', reason: '' });
      onCreated();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  if (types.loading && !types.data) return <Loading />;
  if (types.error) return <ErrorState error={types.error} onRetry={types.reload} />;
  return (
    <form className="card" onSubmit={submit} style={{ marginBottom: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>Request leave</h2>
      <div className="al-row">
        <label>Type
          <select required value={f.leave_type_id} onChange={set('leave_type_id')}>
            <option value="">Select…</option>
            {(types.data?.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label>From<input type="date" required value={f.start_date} onChange={set('start_date')} /></label>
        <label>To<input type="date" required min={f.start_date} value={f.end_date} onChange={set('end_date')} /></label>
        <label style={{ flex: 1, minWidth: 200 }}>Reason<input maxLength={500} value={f.reason} onChange={set('reason')} /></label>
        <button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit request'}</button>
      </div>
      {err && <p className="al-form-error" role="alert">{err}</p>}
    </form>
  );
}

function MyRequests({ refreshKey, onChanged }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useApi(
    () => api.get('/attendance-leave/leave/requests', { query: { scope: 'mine', page, status: status || undefined } }), [page, status, refreshKey]);
  const [err, setErr] = useState(null);
  const cancel = async (r) => {
    const comment = window.prompt('Reason for cancelling (optional):', '');
    if (comment === null) return;
    setErr(null);
    try { await api.post(`/attendance-leave/leave/requests/${r.id}/cancel`, { comment: comment || null }); reload(); onChanged(); }
    catch (e) { setErr(errText(e)); }
  };
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      <h2>My requests</h2>
      <div className="al-row">
        <label>Status
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {['pending', 'approved', 'rejected', 'cancelled'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
      {err && <p className="al-form-error" role="alert">{err}</p>}
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? (
        <EmptyState title="No leave requests" message="Requests you submit will appear here." />
      ) : (
        <>
          <div className="al-scroll">
            <table>
              <thead><tr><th>Type</th><th>From</th><th>To</th><th>Days</th><th>Status</th><th>Decided by</th><th>Comment</th><th /></tr></thead>
              <tbody>
                {data.data.map((r) => (
                  <tr key={r.id}>
                    <td>{r.leave_type_name}</td><td>{formatDate(r.start_date)}</td><td>{formatDate(r.end_date)}</td><td>{r.days}</td>
                    <td><Pill value={r.status} /></td><td>{r.decided_by_name || '—'}</td><td>{r.comment || '—'}</td>
                    <td>{(r.status === 'pending' || (r.status === 'approved' && r.end_date >= today)) &&
                      <button type="button" onClick={() => cancel(r)}>Cancel</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}

export default function LeavePage() {
  const { user } = useAuth();
  const [key, setKey] = useState(0);
  const bump = () => setKey((k) => k + 1);
  return (
    <div>
      <h1>Leave</h1>
      <LeaveTabs user={user} />
      <h2>Balances ({new Date().getFullYear()})</h2>
      <BalancesKeyed k={key} />
      <RequestForm onCreated={bump} />
      <MyRequests refreshKey={key} onChanged={bump} />
    </div>
  );
}

function BalancesKeyed({ k }) { return <Balances key={k} />; }
