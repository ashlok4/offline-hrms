import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, Loading, EmptyState, ErrorState, Pagination, formatDate } from '../core/index.js';
import { Money, errMsg, toMinor, fromMinor } from './util.jsx';
import './payroll.css';

const blank = { employee_id: '', basic: '', allowances: '0', fixed_deductions: '0', effective_from: '' };

function StructureForm({ editing, employees, onDone, onCancel }) {
  const [f, setF] = useState(editing ? {
    employee_id: String(editing.employee_id), basic: fromMinor(editing.basic), allowances: fromMinor(editing.allowances),
    fixed_deductions: fromMinor(editing.fixed_deductions), effective_from: editing.effective_from } : blank);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr(null);
    const [basic, allowances, fixed_deductions] = [f.basic, f.allowances, f.fixed_deductions].map(toMinor);
    if (basic === null || allowances === null || fixed_deductions === null) return setErr('Amounts must be non-negative numbers with at most 2 decimals.');
    if (!f.effective_from) return setErr('Effective date is required.');
    if (!editing && !f.employee_id) return setErr('Choose an employee.');
    setBusy(true);
    try {
      const body = { basic, allowances, fixed_deductions, effective_from: f.effective_from };
      if (editing) await api.put(`/payroll-dashboard/salary-structures/${editing.id}`, body);
      else await api.post('/payroll-dashboard/salary-structures', { ...body, employee_id: Number(f.employee_id) });
      onDone();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit} style={{ marginBottom: '1rem' }}>
      <h2 style={{ fontSize: '1rem', marginTop: 0 }}>{editing ? `Edit structure — ${editing.employee_name}` : 'New salary structure'}</h2>
      <div className="form-grid">
        {!editing && (
          <label>Employee
            <select value={f.employee_id} onChange={set('employee_id')} required>
              <option value="">Select…</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
            </select>
          </label>)}
        <label>Basic (monthly)<input inputMode="decimal" value={f.basic} onChange={set('basic')} required /></label>
        <label>Allowances<input inputMode="decimal" value={f.allowances} onChange={set('allowances')} /></label>
        <label>Fixed deductions<input inputMode="decimal" value={f.fixed_deductions} onChange={set('fixed_deductions')} /></label>
        <label>Effective from<input type="date" value={f.effective_from} onChange={set('effective_from')} required /></label>
      </div>
      {err && <p className="form-error" role="alert">{err}</p>}
      <button type="submit" disabled={busy}>{editing ? 'Save' : 'Create'}</button> <button type="button" onClick={onCancel}>Cancel</button>
      <p className="muted">Changes do not alter payslips that were already generated; regenerate drafts to pick them up.</p>
    </form>
  );
}

export default function SalaryStructuresPage() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(null); // null | 'new' | structure
  const { data, error, loading, reload } = useApi(() => api.get('/payroll-dashboard/salary-structures', { query: { q, page, pageSize: 20 } }), [q, page]);
  const emps = useApi(() => api.get('/employees', { query: { status: 'active', pageSize: 100, sort: 'last_name' } }), []);

  return (
    <div>
      <h1>Salary structures</h1>
      <div className="pd-tabs"><Link to="/payroll"><button type="button">← Payslips</button></Link></div>
      <div className="toolbar">
        <label>Search <input value={q} placeholder="Name or code" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <button type="button" className="primary" onClick={() => setForm('new')}>Add structure</button>
      </div>
      {form && <StructureForm key={form === 'new' ? 'new' : form.id} editing={form === 'new' ? null : form} employees={emps.data?.data || []}
        onDone={() => { setForm(null); reload(); }} onCancel={() => setForm(null)} />}
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data.data.length === 0 ? (
        <EmptyState title="No salary structures" message="Add one so payslips can be generated." />
      ) : (
        <>
          <table>
            <thead><tr><th>Employee</th><th>Effective from</th><th className="num">Basic</th><th className="num">Allowances</th><th className="num">Fixed deductions</th><th /></tr></thead>
            <tbody>{data.data.map((s) => (
              <tr key={s.id}><td>{s.employee_name}</td><td>{formatDate(s.effective_from)}</td>
                <td className="num"><Money v={s.basic} /></td><td className="num"><Money v={s.allowances} /></td><td className="num"><Money v={s.fixed_deductions} /></td>
                <td><button type="button" onClick={() => setForm(s)}>Edit</button></td></tr>))}</tbody>
          </table>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
