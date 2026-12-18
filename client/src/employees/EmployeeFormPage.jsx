import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useApi, Loading, ErrorState } from '../core/index.js';
import { FieldError } from './common.jsx';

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
    <label>{label}
      <input value={form[name]} onChange={set(name)} {...props} />
      <FieldError details={d} name={name} />
    </label>
  );
  const select = (label, name, opts, blank) => (
    <label>{label}
      <select value={form[name]} onChange={set(name)}>
        <option value="">{blank}</option>
        {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <FieldError details={d} name={name} />
    </label>
  );

  return (
    <form className="card" onSubmit={submit} style={{ maxWidth: 640, display: 'grid', gap: '.75rem' }}>
      <h1>{editing ? 'Edit employee' : 'New employee'}</h1>
      {field('Employee code (auto if blank)', 'employee_code', { maxLength: 20 })}
      {field('First name', 'first_name', { required: true, maxLength: 100 })}
      {field('Last name', 'last_name', { required: true, maxLength: 100 })}
      {field('Email', 'email', { type: 'email', required: true })}
      {field('Phone', 'phone', { maxLength: 30 })}
      <label>Address
        <textarea value={form.address} onChange={set('address')} maxLength={500} rows={3} />
        <FieldError details={d} name="address" />
      </label>
      {field('Date of birth', 'date_of_birth', { type: 'date' })}
      {field('Hire date', 'hire_date', { type: 'date', required: true })}
      {select('Department', 'department_id', (depts.data?.data || []).map((x) => [x.id, x.name]), '— none —')}
      {select('Designation', 'designation_id', (desigs.data?.data || []).map((x) => [x.id, x.title]), '— none —')}
      {select('Manager', 'manager_id', (mgrs.data?.data || []).filter((x) => String(x.id) !== String(id)).map((x) => [x.id, `${x.full_name} (${x.employee_code})`]), '— none —')}
      <label>Status
        <select value={form.status} onChange={set('status')}><option value="active">Active</option><option value="inactive">Inactive</option></select>
      </label>
      {saveError && <ErrorState error={saveError} />}
      <div className="toolbar">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <Link to={editing ? `/employees/${id}` : '/employees'}>Cancel</Link>
      </div>
    </form>
  );
}
