import React, { useState } from 'react';
import { api, useApi, Loading, EmptyState, ErrorState, Pagination } from '../core/index.js';

function ReferenceDataPage({ title, path, labelKey, labelName, singular }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // {id?, label, description}
  const [busy, setBusy] = useState(false);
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
    if (!window.confirm(`Delete ${singular} "${r[labelKey]}"?`)) return;
    setBusy(true); setActionError(null);
    try { await api.delete(`${path}/${r.id}`); list.reload(); } catch (e) { setActionError(e); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="toolbar">
        <h1 style={{ margin: 0, flex: 1 }}>{title}</h1>
        <input type="search" placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title}`} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <button type="button" className="primary" onClick={() => { setEditing({ label: '', description: '' }); setActionError(null); }}>+ New {singular}</button>
      </div>
      {editing && (
        <form className="card" onSubmit={save} style={{ display: 'grid', gap: '.5rem', maxWidth: 480, marginBottom: '.75rem' }}>
          <label>{labelName}<input required maxLength={100} value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} /></label>
          <label>Description<textarea rows={2} maxLength={500} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
          <div className="toolbar"><button type="submit" disabled={busy}>Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button></div>
        </form>
      )}
      {actionError && <ErrorState error={actionError} />}
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
        <EmptyState title={`No ${title.toLowerCase()} found`} message={q ? 'Try a different search.' : `Create the first ${singular}.`} />
      ) : (
        <>
          <table>
            <thead><tr><th>{labelName}</th><th>Description</th><th>Active employees</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r[labelKey]}</td><td>{r.description || '—'}</td><td>{r.employee_count}</td>
                  <td>
                    <button type="button" onClick={() => { setEditing({ id: r.id, label: r[labelKey], description: r.description ?? '' }); setActionError(null); }}>Edit</button>{' '}
                    <button type="button" disabled={busy} onClick={() => remove(r)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination meta={list.data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}

export const DepartmentsPage = () => <ReferenceDataPage title="Departments" path="/employees/departments" labelKey="name" labelName="Name" singular="department" />;
export const DesignationsPage = () => <ReferenceDataPage title="Designations" path="/employees/designations" labelKey="title" labelName="Title" singular="designation" />;
