import React, { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useApi, useAuth, Loading, ErrorState, Icon } from '../core/index.js';
import { Avatar, StatusBadge, FieldError } from './common.jsx';
import { formatDate } from '../core/index.js';
import './employees.css';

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
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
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
    setConfirmDeactivate(false);
    if (await run(() => api.delete(`/employees/${e.id}`))) navigate('/employees');
  };

  const row = (label, value) => <div><dt>{label}</dt><dd>{value || '—'}</dd></div>;
  return (
    <div className="emp-profile">
      <div className="page-header">
        <div>
          <h1 className="page-title">{isOwn && !params.id ? 'My Profile' : 'Employee'}</h1>
        </div>
        <div className="page-actions">
          {isStaff && params.id && <Link to="/employees" className="btn btn-ghost"><Icon name="chevron" size={16} />All employees</Link>}
        </div>
      </div>
      <div className="card">
        <div className="emp-hero">
          <Avatar employee={e} size={96} />
          <div className="emp-hero-text">
            <h2 className="emp-hero-name">{e.full_name} <StatusBadge status={e.status} /></h2>
            <div className="emp-hero-sub">{e.designation_title || 'No designation'} · {e.department_name || 'No department'}</div>
          </div>
        </div>
        {canEdit && (
          <div className="emp-photo-actions">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} hidden aria-label="Upload photo" />
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}><Icon name="plus" size={14} />{e.photo_url ? 'Change photo' : 'Upload photo'}</button>
            {e.photo_url && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={removePhoto}>Remove photo</button>}
            <span className="field-hint">JPEG, PNG or WebP, max 2 MB</span>
          </div>
        )}
        {actionError && <div className="mt-4"><ErrorState error={actionError} /></div>}
        <dl className="emp-details">
          {row('Employee code', e.employee_code)}
          {row('Email', e.email)}
          {!edit && row('Phone', e.phone)}
          {!edit && row('Address', e.address)}
          {row('Date of birth', e.date_of_birth && formatDate(e.date_of_birth))}
          {row('Hire date', formatDate(e.hire_date))}
          {row('Manager', e.manager_id && (isStaff ? <Link to={`/employees/${e.manager_id}`}>{e.manager_name}</Link> : e.manager_name))}
        </dl>
        {edit && (
          <form onSubmit={save} className="mt-6">
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="p-phone">Phone</label>
                <input id="p-phone" className="input" value={form.phone} maxLength={30} onChange={(ev) => setForm({ ...form, phone: ev.target.value })} />
                <FieldError details={actionError?.details} name="phone" />
              </div>
              <div className="field span-full">
                <label className="field-label" htmlFor="p-address">Address</label>
                <textarea id="p-address" className="textarea" rows={3} maxLength={500} value={form.address} onChange={(ev) => setForm({ ...form, address: ev.target.value })} />
                <FieldError details={actionError?.details} name="address" />
              </div>
            </div>
            <div className="form-actions"><button type="button" className="btn btn-secondary" onClick={() => setEdit(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>Save</button></div>
          </form>
        )}
        <div className="emp-card-actions">
          {!edit && canEdit && <button type="button" className="btn btn-secondary" onClick={startEdit}><Icon name="edit" size={16} />Edit phone / address</button>}
          {isStaff && <Link to={`/employees/${e.id}/edit`} className="btn btn-secondary">Edit all details</Link>}
          {isStaff && e.status === 'active' && !isOwn && <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setConfirmDeactivate(true)}>Deactivate</button>}
        </div>
      </div>
      {confirmDeactivate && (
        <div className="modal-backdrop">
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="deact-title">
            <h2 className="dialog-title" id="deact-title">Deactivate {e.full_name}?</h2>
            <p className="muted">Their login will be disabled.</p>
            <div className="dialog-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmDeactivate(false)}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={deactivate}>Deactivate</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
