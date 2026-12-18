import React, { useState } from 'react';
import { api, useApi, Loading, EmptyState, ErrorState, Pagination, Icon } from '../core/index.js';

import './employees.css';

function ReferenceDataPage({ title, path, labelKey, labelName, singular }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // {id?, label, description}
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [actionError, setActionError] = useState(null);
  const list = useApi(() => api.get(path, { query: { page, pageSize: 20, q } }), [page, q]);
  const rows = list.data?.data || [];

  const save = async (ev) => {
    ev.preventDefault(); setBusy(true); setActionError(null);
    const body = { [labelKey]: editing.label, description: editing.description.trim() || null };
    try {
      if (editing.id) await api.patch(`${path}/${editing.id}`, body); else await api.post(path, body);
      setEditing(null); list.reload();
    } catch (e) { setActionError(e); } finally { setBusy(false); }
  };
  const remove = async (r) => {
    setToDelete(null);
    setBusy(true); setActionError(null);
    try { await api.delete(`${path}/${r.id}`); list.reload(); } catch (e) { setActionError(e); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">Manage {title.toLowerCase()} used across the company</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => { setEditing({ label: '', description: '' }); setActionError(null); }}><Icon name="plus" size={16} />New {singular}</button>
        </div>
      </div>
      <div className="toolbar">
        <div className="search emp-toolbar-search">
          <Icon name="search" size={16} />
          <input type="search" className="input" placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title}`} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </div>
      {editing && (
        <form className="card emp-inline-form" onSubmit={save}>
          <h2 className="section-title">{editing.id ? `Edit ${singular}` : `New ${singular}`}</h2>
          <div className="stack">
            <div className="field">
              <label className="field-label" htmlFor="rd-label">{labelName}</label>
              <input id="rd-label" className="input" required maxLength={100} value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="rd-desc">Description</label>
              <textarea id="rd-desc" className="textarea" rows={2} maxLength={500} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </div>
          </div>
          <div className="form-actions"><button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>Save</button></div>
        </form>
      )}
      {actionError && <div className="mb-4"><ErrorState error={actionError} /></div>}
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
        <EmptyState icon="building" title={`No ${title.toLowerCase()} found`} message={q ? 'Try a different search.' : `Create the first ${singular}.`} />
      ) : (
        <>
          <div className="card card-flush">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{labelName}</th><th>Description</th><th className="num">Active employees</th><th></th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td><strong>{r[labelKey]}</strong></td><td className="muted">{r.description || '—'}</td><td className="num">{r.employee_count}</td>
                      <td>
                        <div className="row-actions">
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing({ id: r.id, label: r[labelKey], description: r.description ?? '' }); setActionError(null); }}><Icon name="edit" size={14} />Edit</button>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setToDelete(r)}><Icon name="trash" size={14} />Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination meta={list.data.meta} onPage={setPage} />
        </>
      )}
      {toDelete && (
        <div className="modal-backdrop">
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="rd-del-title">
            <h2 className="dialog-title" id="rd-del-title">Delete {singular}?</h2>
            <p className="muted">&ldquo;{toDelete[labelKey]}&rdquo; will be removed. This cannot be undone.</p>
            <div className="dialog-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setToDelete(null)}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={() => remove(toDelete)}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export const DepartmentsPage = () => <ReferenceDataPage title="Departments" path="/employees/departments" labelKey="name" labelName="Name" singular="department" />;
export const DesignationsPage = () => <ReferenceDataPage title="Designations" path="/employees/designations" labelKey="title" labelName="Title" singular="designation" />;
