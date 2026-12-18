import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, Loading, EmptyState, ErrorState, Pagination, formatDateTime } from '../core/index.js';
import { Money, StatusPill, currentMonth, errMsg } from './util.jsx';
import './payroll.css';

/** Admin/HR: generate, list, finalize payslips for a month. */
export default function PayrollPage() {
  const [month, setMonth] = useState(currentMonth());
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi(
    () => api.get('/payroll-dashboard/payslips', { query: { month, status, q, page, pageSize: 20, sort: 'employee_id' } }), [month, status, q, page]);

  const run = async (fn, okText) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setMsg({ ok: true, text: okText(r) }); reload(); }
    catch (e) { setMsg({ ok: false, text: errMsg(e) }); }
    finally { setBusy(false); }
  };
  const generate = () => run(() => api.post('/payroll-dashboard/payslips/generate', { month }),
    (r) => `Generated ${r.data.length} payslip(s). Skipped: ${r.skipped.length}${r.skipped.length ? ' (' + r.skipped.map((s) => `#${s.employee_id} ${s.reason}`).join(', ') + ')' : ''}.`);
  const finalize = (id) => { if (window.confirm('Finalize this payslip? It cannot be changed afterwards.')) run(() => api.post(`/payroll-dashboard/payslips/${id}/finalize`), () => 'Payslip finalized.'); };
  const regenerate = (p) => run(() => api.post('/payroll-dashboard/payslips/generate', { month: p.month, employee_id: p.employee_id }), () => 'Draft regenerated.');

  return (
    <div>
      <h1>Payroll</h1>
      <div className="pd-tabs">
        <Link to="/payroll/salary-structures"><button type="button">Salary structures</button></Link>
      </div>
      <div className="toolbar">
        <label>Month <input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} /></label>
        <label>Status <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All</option><option value="draft">Draft</option><option value="finalized">Finalized</option></select></label>
        <label>Search <input value={q} placeholder="Name or code" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <button type="button" className="primary" disabled={busy || !month} onClick={generate}>Generate for all active employees</button>
      </div>
      {msg && <p role="status" className={msg.ok ? 'muted' : 'form-error'}>{msg.text}</p>}
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data.data.length === 0 ? (
        <EmptyState title="No payslips" message={`No payslips for ${month}. Use “Generate” to create drafts (employees need a salary structure).`} />
      ) : (
        <>
          <table>
            <thead><tr><th>Employee</th><th>Month</th><th className="num">Gross</th><th className="num">Unpaid days</th><th className="num">Net pay</th><th>Status</th><th>Generated</th><th /></tr></thead>
            <tbody>{data.data.map((p) => (
              <tr key={p.id}>
                <td>{p.employee_name} <span className="muted">{p.employee_code}</span></td><td>{p.month}</td>
                <td className="num"><Money v={p.basic + p.allowances} /></td><td className="num">{p.unpaid_days}</td>
                <td className="num"><Money v={p.net_pay} /></td><td><StatusPill status={p.status} /></td><td>{formatDateTime(p.generated_at)}</td>
                <td>
                  <Link to={`/payslips/${p.id}`}>View</Link>
                  {p.status === 'draft' && <> <button type="button" disabled={busy} onClick={() => regenerate(p)}>Regenerate</button> <button type="button" className="primary" disabled={busy} onClick={() => finalize(p.id)}>Finalize</button></>}
                </td>
              </tr>))}</tbody>
          </table>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
