import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useApi, Loading, ErrorState, Icon } from '../core/index.js';
import { FieldError } from './common.jsx';
import './employees.css';

const EMPTY = { employee_code: '', first_name: '', last_name: '', email: '', phone: '', address: '', date_of_birth: '', hire_date: '', department_id: '', designation_id: '', manager_id: '', status: 'active' };
const NULLABLE = ['phone', 'address', 'date_of_birth', 'department_id', 'designation_id', 'manager_id'];
const INTS = ['department_id', 'designation_id', 'manager_id'];

export default function EmployeeFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const existing = useApi(() => (editing ? api.get(`/employees/${id}`) : Promise.resolve(null)), [id]);
  const depts = useApi(() => api.get('/employees/departments', { query: { pageSize: 100 } }), []);
  const desigs = useApi(() => api.get('/employees/designations', { query: { pageSize: 100 } }), []);
  const mgrs = useApi(() => api.get('/employees', { query: { pageSize: 100, status: 'active', sort: 'first_name' } }), []);

  useEffect(() => {
    const e = existing.data?.data;
    if (e) setForm(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, e[k] ?? ''])));
  }, [existing.data]);

  const set = (k) => (ev) => setForm((f) => ({ ...f, [k]: ev.target.value }));

  const submit = async (ev) => {
    ev.preventDefault();
    setSaving(true); setSaveError(null);
    const body = {};
    for (const [k, v] of Object.entries(form)) {
      if (k === 'employee_code' && !editing && v === '') continue;
      if (NULLABLE.includes(k)) body[k] = v === '' ? null : INTS.includes(k) ? Number(v) : v;
      else body[k] = v;
    }
    try {
      const r = editing ? await api.patch(`/employees/${id}`, body) : await api.post('/employees', body);
      navigate(`/employees/${r.data.id}`);
    } catch (e) { setSaveError(e); setSaving(false); }
  };

  if (editing && existing.loading) return <Loading />;
  if (editing && existing.error) return <ErrorState error={existing.error} onRetry={existing.reload} />;
  const d = saveError?.details;
  const field = (label, name, props = {}) => (
    <div className="field">
      <label className="field-label" htmlFor={`f-${name}`}>{label}</label>
      <input id={`f-${name}`} className="input" value={form[name]} onChange={set(name)} aria-invalid={d?.some?.((x) => x.path === name) || undefined} {...props} />
      <FieldError details={d} name={name} />
    </div>
  );
  const select = (label, name, opts, blank) => (
    <div className="field">
      <label className="field-label" htmlFor={`f-${name}`}>{label}</label>
      <select id={`f-${name}`} className="select" value={form[name]} onChange={set(name)}>
        <option value="">{blank}</option>
        {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <FieldError details={d} name={name} />
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{editing ? 'Edit employee' : 'New employee'}</h1>
          <p className="page-subtitle">{editing ? 'Update personal and job details' : 'Add someone to the company'}</p>
        </div>
      </div>
      <form className="card emp-form-card" onSubmit={submit}>
        <h2 className="section-title">Personal</h2>
        <div className="form-grid">
          {field('First name', 'first_name', { required: true, maxLength: 100 })}
          {field('Last name', 'last_name', { required: true, maxLength: 100 })}
          {field('Email', 'email', { type: 'email', required: true })}
          {field('Phone', 'phone', { maxLength: 30 })}
          {field('Date of birth', 'date_of_birth', { type: 'date' })}
          <div className="field span-full">
            <label className="field-label" htmlFor="f-address">Address</label>
            <textarea id="f-address" className="textarea" value={form.address} onChange={set('address')} maxLength={500} rows={3} />
            <FieldError details={d} name="address" />
          </div>
        </div>
        <h2 className="section-title mt-6">Job</h2>
        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="f-employee_code">Employee code</label>
            <input id="f-employee_code" className="input" value={form.employee_code} onChange={set('employee_code')} maxLength={20} />
            <span className="field-hint">Auto-generated if left blank</span>
            <FieldError details={d} name="employee_code" />
          </div>
          {field('Hire date', 'hire_date', { type: 'date', required: true })}
          {select('Department', 'department_id', (depts.data?.data || []).map((x) => [x.id, x.name]), '— none —')}
          {select('Designation', 'designation_id', (desigs.data?.data || []).map((x) => [x.id, x.title]), '— none —')}
          {select('Manager', 'manager_id', (mgrs.data?.data || []).filter((x) => String(x.id) !== String(id)).map((x) => [x.id, `${x.full_name} (${x.employee_code})`]), '— none —')}
          <div className="field">
            <label className="field-label" htmlFor="f-status">Status</label>
            <select id="f-status" className="select" value={form.status} onChange={set('status')}><option value="active">Active</option><option value="inactive">Inactive</option></select>
          </div>
        </div>
        {saveError && <div className="mt-4"><ErrorState error={saveError} /></div>}
        <div className="form-actions">
          <Link to={editing ? `/employees/${id}` : '/employees'} className="btn btn-secondary">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : <><Icon name="check" size={16} />Save</>}</button>
        </div>
      </form>
    </div>
  );
}
