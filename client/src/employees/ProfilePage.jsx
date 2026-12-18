import React, { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useApi, useAuth, Loading, ErrorState } from '../core/index.js';
import { Avatar, StatusBadge, FieldError } from './common.jsx';
import { formatDate } from '../core/index.js';

export default function ProfilePage() {
  const params = useParams();
  const navigate = useNavigate();
  const { user, role, refreshUser } = useAuth();
  const id = params.id ?? user?.employee_id;
  const isStaff = role === 'Admin' || role === 'HR';
  const isOwn = Number(id) === user?.employee_id;
  const fileRef = useRef(null);
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ phone: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  const { data, error, loading, reload } = useApi(() => api.get(`/employees/${id}`), [id]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const e = data.data;
  const canEdit = isStaff || isOwn;

  const run = async (fn) => {
    setBusy(true); setActionError(null);
    try { await fn(); await reload(); if (isOwn) refreshUser?.(); return true; } catch (err) { setActionError(err); return false; } finally { setBusy(false); }
  };
  const startEdit = () => { setForm({ phone: e.phone ?? '', address: e.address ?? '' }); setEdit(true); setActionError(null); };
  const save = async (ev) => {
    ev.preventDefault();
    const ok = await run(() => api.patch(`/employees/${e.id}`, { phone: form.phone.trim() || null, address: form.address.trim() || null }));
    if (ok) setEdit(false);
  };
  const upload = (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setActionError({ message: 'File is larger than 2 MB' }); return; }
    run(() => api.upload(`/employees/${e.id}/photo`, { photo: file }));
  };
  const removePhoto = () => run(() => api.delete(`/employees/${e.id}/photo`));
  const deactivate = async () => {
    if (!window.confirm(`Deactivate ${e.full_name}? Their login will be disabled.`)) return;
    if (await run(() => api.delete(`/employees/${e.id}`))) navigate('/employees');
  };

  const row = (label, value) => <tr><th scope="row" style={{ width: 180 }}>{label}</th><td>{value || '—'}</td></tr>;
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="toolbar">
        <h1 style={{ margin: 0, flex: 1 }}>{isOwn && !params.id ? 'My Profile' : 'Employee'}</h1>
        {isStaff && params.id && <Link to="/employees">← All employees</Link>}
      </div>
      <div className="card">
        <div className="toolbar">
          <Avatar employee={e} size={96} />
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0 }}>{e.full_name} <StatusBadge status={e.status} /></h2>
            <div>{e.designation_title || 'No designation'} · {e.department_name || 'No department'}</div>
          </div>
        </div>
        {canEdit && (
          <div className="toolbar">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} hidden aria-label="Upload photo" />
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>{e.photo_url ? 'Change photo' : 'Upload photo'}</button>
            {e.photo_url && <button type="button" disabled={busy} onClick={removePhoto}>Remove photo</button>}
            <small>JPEG, PNG or WebP, max 2 MB</small>
          </div>
        )}
        {actionError && <ErrorState error={actionError} />}
        <table><tbody>
          {row('Employee code', e.employee_code)}
          {row('Email', e.email)}
          {!edit && row('Phone', e.phone)}
          {!edit && row('Address', e.address)}
          {row('Date of birth', e.date_of_birth && formatDate(e.date_of_birth))}
          {row('Hire date', formatDate(e.hire_date))}
          {row('Manager', e.manager_id && (isStaff ? <Link to={`/employees/${e.manager_id}`}>{e.manager_name}</Link> : e.manager_name))}
        </tbody></table>
        {edit && (
          <form onSubmit={save} style={{ display: 'grid', gap: '.5rem', marginTop: '.75rem' }}>
            <label>Phone<input value={form.phone} maxLength={30} onChange={(ev) => setForm({ ...form, phone: ev.target.value })} /><FieldError details={actionError?.details} name="phone" /></label>
            <label>Address<textarea rows={3} maxLength={500} value={form.address} onChange={(ev) => setForm({ ...form, address: ev.target.value })} /><FieldError details={actionError?.details} name="address" /></label>
            <div className="toolbar"><button type="submit" disabled={busy}>Save</button><button type="button" onClick={() => setEdit(false)}>Cancel</button></div>
          </form>
        )}
        <div className="toolbar" style={{ marginTop: '.75rem' }}>
          {!edit && canEdit && <button type="button" onClick={startEdit}>Edit phone / address</button>}
          {isStaff && <Link to={`/employees/${e.id}/edit`}><button type="button">Edit all details</button></Link>}
          {isStaff && e.status === 'active' && !isOwn && <button type="button" disabled={busy} onClick={deactivate}>Deactivate</button>}
        </div>
      </div>
    </div>
  );
}
