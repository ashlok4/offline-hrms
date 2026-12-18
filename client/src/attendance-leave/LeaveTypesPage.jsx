import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Icon } from '../core/index.js';
import { LeaveTabs, ErrorAlert, Modal, errText } from './shared.jsx';

export default function LeaveTypesPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi(() => api.get('/attendance-leave/leave/types'), []);
  const [f, setF] = useState({ name: '', is_paid: true, annual_quota: 0 });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [quota, setQuota] = useState('');
  const [qErr, setQErr] = useState(null);

  const create = async (e) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      await api.post('/attendance-leave/leave/types', { name: f.name, is_paid: f.is_paid, annual_quota: Number(f.annual_quota) });
      setF({ name: '', is_paid: true, annual_quota: 0 }); reload();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  const patch = async (t, body) => {
    setErr(null);
    try { await api.patch(`/attendance-leave/leave/types/${t.id}`, body); reload(); return true; } catch (x) { setErr(errText(x)); return false; }
  };
  const openQuota = (t) => { setEditing(t); setQuota(String(t.annual_quota)); setQErr(null); };
  const saveQuota = async (e) => {
    e.preventDefault();
    const n = Number(quota);
    if (quota.trim() === '' || !Number.isInteger(n) || n < 0 || n > 365) { setQErr('Quota must be a whole number between 0 and 365.'); return; }
    const t = editing; setEditing(null);
    patch(t, { annual_quota: n });
  };

  return (
    <div>
      <div className="page-header">
        <div><h1 className="page-title">Leave types</h1><p className="page-subtitle">Configure the kinds of leave employees can request</p></div>
      </div>
      <LeaveTabs user={user} />
      <form className="card mb-6" onSubmit={create}>
        <div className="card-header"><h2>Add leave type</h2></div>
        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="lt-name">Name</label>
            <input id="lt-name" className="input" required maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="lt-quota">Annual quota (days)</label>
            <input id="lt-quota" className="input" type="number" min="0" max="365" required value={f.annual_quota} onChange={(e) => setF({ ...f, annual_quota: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="lt-paid">Paid</label>
            <select id="lt-paid" className="select" value={f.is_paid ? 'yes' : 'no'} onChange={(e) => setF({ ...f, is_paid: e.target.value === 'yes' })}>
              <option value="yes">Paid</option><option value="no">Unpaid</option>
            </select>
          </div>
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="plus" size={16} />Add type</button>
        </div>
      </form>
      <ErrorAlert>{err}</ErrorAlert>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? (
        <EmptyState icon="calendar" title="No leave types" message="Add one using the form above." />
      ) : (
        <div className="card card-flush">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Paid</th><th className="num">Annual quota</th><th>Active</th><th /></tr></thead>
              <tbody>
                {data.data.map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td><span className={`badge ${t.is_paid ? 'badge-blue' : 'badge-gray'}`}>{t.is_paid ? 'Paid' : 'Unpaid'}</span></td>
                    <td className="num">{t.annual_quota}</td>
                    <td><span className={`badge ${t.is_active ? 'badge-green' : 'badge-gray'}`}>{t.is_active ? 'Yes' : 'No'}</span></td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openQuota(t)}><Icon name="edit" size={14} />Edit quota</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => patch(t, { is_active: !t.is_active })}>{t.is_active ? 'Deactivate' : 'Activate'}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {editing && (
        <Modal title={`Annual quota for ${editing.name}`} titleId="quota-title" onClose={() => setEditing(null)} actions={<>
          <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          <button type="submit" form="quota-form" className="btn btn-primary">Save</button>
        </>}>
          <form id="quota-form" onSubmit={saveQuota}>
            <div className="field">
              <label className="field-label" htmlFor="quota-input">Days (applies to balances created from now on)</label>
              <input id="quota-input" className="input" type="number" min="0" max="365" autoFocus value={quota} aria-invalid={!!qErr} onChange={(e) => setQuota(e.target.value)} />
              {qErr && <span className="field-error">{qErr}</span>}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
