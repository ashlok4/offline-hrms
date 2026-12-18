import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, Icon, Loading, EmptyState, ErrorState, Pagination, formatDate } from '../core/index.js';
import { Money, errMsg, toMinor, fromMinor } from './util.jsx';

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
    <form className="card mb-4" onSubmit={submit}>
      <div className="card-header"><h2>{editing ? `Edit structure — ${editing.employee_name}` : 'New salary structure'}</h2></div>
      <div className="form-grid">
        {!editing && (
          <div className="field"><label className="field-label" htmlFor="ss-emp">Employee</label>
            <select id="ss-emp" className="select" value={f.employee_id} onChange={set('employee_id')} required>
              <option value="">Select…</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
            </select>
          </div>)}
        <div className="field"><label className="field-label" htmlFor="ss-basic">Basic (monthly)</label><input id="ss-basic" className="input" inputMode="decimal" value={f.basic} onChange={set('basic')} required /></div>
        <div className="field"><label className="field-label" htmlFor="ss-allow">Allowances</label><input id="ss-allow" className="input" inputMode="decimal" value={f.allowances} onChange={set('allowances')} /></div>
        <div className="field"><label className="field-label" htmlFor="ss-ded">Fixed deductions</label><input id="ss-ded" className="input" inputMode="decimal" value={f.fixed_deductions} onChange={set('fixed_deductions')} /></div>
        <div className="field"><label className="field-label" htmlFor="ss-eff">Effective from</label><input id="ss-eff" className="input" type="date" value={f.effective_from} onChange={set('effective_from')} required /></div>
      </div>
      {err && <div className="alert alert-error mt-4" role="alert"><Icon name="alert" /><div className="alert-body">{err}</div></div>}
      <p className="field-hint mt-4">Changes do not alter payslips that were already generated; regenerate drafts to pick them up.</p>
      <div className="form-actions"><button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>{editing ? 'Save' : 'Create'}</button></div>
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
      <div className="page-header">
        <div><h1 className="page-title">Salary structures</h1><p className="page-subtitle">Monthly pay components per employee</p></div>
        <div className="page-actions">
          <Link className="btn btn-secondary" to="/payroll">← Payslips</Link>
          <button type="button" className="btn btn-primary" onClick={() => setForm('new')}><Icon name="plus" size={16} />Add structure</button>
        </div>
      </div>
      <div className="toolbar">
        <label className="search"><Icon name="search" size={16} /><input className="input" value={q} placeholder="Name or code" aria-label="Search" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
      </div>
      {form && <StructureForm key={form === 'new' ? 'new' : form.id} editing={form === 'new' ? null : form} employees={emps.data?.data || []}
        onDone={() => { setForm(null); reload(); }} onCancel={() => setForm(null)} />}
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data.data.length === 0 ? (
        <EmptyState icon="wallet" title="No salary structures" message="Add one so payslips can be generated." />
      ) : (
        <>
          <div className="card card-flush"><div className="table-wrap"><table className="table">
            <thead><tr><th>Employee</th><th>Effective from</th><th className="num">Basic</th><th className="num">Allowances</th><th className="num">Fixed deductions</th><th /></tr></thead>
            <tbody>{data.data.map((s) => (
              <tr key={s.id}><td>{s.employee_name}</td><td>{formatDate(s.effective_from)}</td>
                <td className="num"><Money v={s.basic} /></td><td className="num"><Money v={s.allowances} /></td><td className="num"><Money v={s.fixed_deductions} /></td>
                <td><div className="row-actions"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(s)}><Icon name="edit" size={14} />Edit</button></div></td></tr>))}</tbody>
          </table></div></div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
