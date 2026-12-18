import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState } from '../core/index.js';
import { LeaveTabs, errText } from './shared.jsx';

export default function LeaveTypesPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi(() => api.get('/attendance-leave/leave/types'), []);
  const [f, setF] = useState({ name: '', is_paid: true, annual_quota: 0 });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const create = async (e) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      await api.post('/attendance-leave/leave/types', { name: f.name, is_paid: f.is_paid, annual_quota: Number(f.annual_quota) });
      setF({ name: '', is_paid: true, annual_quota: 0 }); reload();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  const patch = async (t, body) => {
    setErr(null);
    try { await api.patch(`/attendance-leave/leave/types/${t.id}`, body); reload(); } catch (x) { setErr(errText(x)); }
  };
  const editQuota = (t) => {
    const v = window.prompt(`Annual quota for ${t.name} (applies to balances created from now on):`, String(t.annual_quota));
    if (v === null) return;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 365) { setErr('Quota must be a whole number between 0 and 365.'); return; }
    patch(t, { annual_quota: n });
  };

  return (
    <div>
      <h1>Leave types</h1>
      <LeaveTabs user={user} />
      <form className="card" onSubmit={create} style={{ marginBottom: '1rem' }}>
        <div className="al-row">
          <label>Name<input required maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Annual quota (days)<input type="number" min="0" max="365" required value={f.annual_quota} onChange={(e) => setF({ ...f, annual_quota: e.target.value })} /></label>
          <label>Paid
            <select value={f.is_paid ? 'yes' : 'no'} onChange={(e) => setF({ ...f, is_paid: e.target.value === 'yes' })}>
              <option value="yes">Paid</option><option value="no">Unpaid</option>
            </select>
          </label>
          <button type="submit" disabled={busy}>Add type</button>
        </div>
      </form>
      {err && <p className="al-form-error" role="alert">{err}</p>}
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? (
        <EmptyState title="No leave types" message="Add one using the form above." />
      ) : (
        <table>
          <thead><tr><th>Name</th><th>Paid</th><th>Annual quota</th><th>Active</th><th /></tr></thead>
          <tbody>
            {data.data.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td><td>{t.is_paid ? 'Paid' : 'Unpaid'}</td><td>{t.annual_quota}</td><td>{t.is_active ? 'Yes' : 'No'}</td>
                <td className="al-actions">
                  <button type="button" onClick={() => editQuota(t)}>Edit quota</button>
                  <button type="button" onClick={() => patch(t, { is_active: !t.is_active })}>{t.is_active ? 'Deactivate' : 'Activate'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
