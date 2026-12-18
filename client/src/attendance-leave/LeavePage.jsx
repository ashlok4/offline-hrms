import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Pagination, Icon, formatDate } from '../core/index.js';
import { Pill, LeaveTabs, ErrorAlert, Segmented, Modal, STATUS_OPTIONS, errText } from './shared.jsx';

const R = 30;
const C = 2 * Math.PI * R;
function Ring({ value, total }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, value / total)) : 0;
  return (
    <svg className="al-ring" viewBox="0 0 72 72" aria-hidden="true">
      <circle className="track" cx="36" cy="36" r={R} />
      <circle className="bar" cx="36" cy="36" r={R} transform="rotate(-90 36 36)" strokeDasharray={`${frac * C} ${C}`} />
      <text x="36" y="42" textAnchor="middle">{value}</text>
    </svg>
  );
}

function Balances() {
  const { data, error, loading, reload } = useApi(() => api.get('/attendance-leave/leave/balances'), []);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.data || [];
  if (!rows.length) return <EmptyState icon="calendar" title="No leave types" message="No active leave types are configured." />;
  return (
    <div className="grid">
      {rows.map((b) => (
        <div className="card" key={b.leave_type_id}>
          <div className="al-balance">
            <Ring value={b.is_paid ? b.remaining : b.used} total={b.is_paid ? b.allocated : 0} />
            <div className="al-balance-info">
              <strong>{b.leave_type_name}</strong>
              <span className="muted">{b.is_paid ? `remaining of ${b.allocated}` : 'days taken'}</span>
              <span className="muted">used {b.used} · pending {b.pending}</span>
              <span><span className={`badge ${b.is_paid ? 'badge-blue' : 'badge-gray'}`}>{b.is_paid ? 'paid' : 'unpaid'}</span></span>
            </div>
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
  if (types.loading && !types.data) return <div className="card"><Loading /></div>;
  if (types.error) return <ErrorState error={types.error} onRetry={types.reload} />;
  return (
    <form className="card" onSubmit={submit}>
      <div className="card-header"><h2>Request leave</h2></div>
      <div className="form-grid">
        <div className="field">
          <label className="field-label" htmlFor="lv-type">Type</label>
          <select id="lv-type" className="select" required value={f.leave_type_id} onChange={set('leave_type_id')}>
            <option value="">Select…</option>
            {(types.data?.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="lv-from">From</label>
          <input id="lv-from" className="input" type="date" required value={f.start_date} onChange={set('start_date')} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="lv-to">To</label>
          <input id="lv-to" className="input" type="date" required min={f.start_date} value={f.end_date} onChange={set('end_date')} />
        </div>
        <div className="field span-full">
          <label className="field-label" htmlFor="lv-reason">Reason</label>
          <input id="lv-reason" className="input" maxLength={500} value={f.reason} onChange={set('reason')} />
        </div>
      </div>
      <ErrorAlert>{err}</ErrorAlert>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="plus" size={16} />{busy ? 'Submitting…' : 'Submit request'}</button>
      </div>
    </form>
  );
}

function MyRequests({ refreshKey, onChanged }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useApi(
    () => api.get('/attendance-leave/leave/requests', { query: { scope: 'mine', page, status: status || undefined } }), [page, status, refreshKey]);
  const [err, setErr] = useState(null);
  const [target, setTarget] = useState(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => { setTarget(null); setComment(''); };
  const cancel = async () => {
    setErr(null); setBusy(true);
    try { await api.post(`/attendance-leave/leave/requests/${target.id}/cancel`, { comment: comment || null }); close(); reload(); onChanged(); }
    catch (e) { close(); setErr(errText(e)); } finally { setBusy(false); }
  };
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      <div className="row row-between mb-4">
        <h2 className="section-title">My requests</h2>
        <Segmented label="Status" value={status} options={STATUS_OPTIONS} onChange={(v) => { setStatus(v); setPage(1); }} />
      </div>
      <ErrorAlert>{err}</ErrorAlert>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? (
        <EmptyState icon="inbox" title="No leave requests" message="Requests you submit will appear here." />
      ) : (
        <>
          <div className="card card-flush">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Type</th><th>From</th><th>To</th><th className="num">Days</th><th>Status</th><th>Decided by</th><th>Comment</th><th /></tr></thead>
                <tbody>
                  {data.data.map((r) => (
                    <tr key={r.id}>
                      <td>{r.leave_type_name}</td><td>{formatDate(r.start_date)}</td><td>{formatDate(r.end_date)}</td><td className="num">{r.days}</td>
                      <td><Pill value={r.status} /></td><td>{r.decided_by_name || '—'}</td><td>{r.comment || '—'}</td>
                      <td>{(r.status === 'pending' || (r.status === 'approved' && r.end_date >= today)) &&
                        <div className="row-actions"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setTarget(r)}>Cancel</button></div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {target && (
        <Modal title="Cancel this request?" titleId="cancel-title" onClose={close} actions={<>
          <button type="button" className="btn btn-secondary" onClick={close}>Keep request</button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={cancel}>Cancel request</button>
        </>}>
          <p className="muted mb-4">{target.leave_type_name}, {formatDate(target.start_date)} – {formatDate(target.end_date)}</p>
          <div className="field">
            <label className="field-label" htmlFor="cancel-comment">Reason (optional)</label>
            <textarea id="cancel-comment" className="textarea" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function LeavePage() {
  const { user } = useAuth();
  const [key, setKey] = useState(0);
  const bump = () => setKey((k) => k + 1);
  return (
    <div className="stack stack-lg">
      <div>
        <div className="page-header">
          <div><h1 className="page-title">Leave</h1><p className="page-subtitle">Balances, requests and approvals</p></div>
        </div>
        <LeaveTabs user={user} />
      </div>
      <section>
        <h2 className="section-title">Balances ({new Date().getFullYear()})</h2>
        <BalancesKeyed k={key} />
      </section>
      <RequestForm onCreated={bump} />
      <MyRequests refreshKey={key} onChanged={bump} />
    </div>
  );
}

function BalancesKeyed({ k }) { return <Balances key={k} />; }
