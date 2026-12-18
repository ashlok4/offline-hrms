import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, Loading, EmptyState, ErrorState, Pagination, Icon } from '../core/index.js';
import { Avatar, StatusBadge } from './common.jsx';
import './employees.css';

export default function EmployeesPage() {
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [department_id, setDept] = useState('');
  const [designation_id, setDesig] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('last_name');

  useEffect(() => { const t = setTimeout(() => { setQ(qInput); setPage(1); }, 300); return () => clearTimeout(t); }, [qInput]);

  const depts = useApi(() => api.get('/employees/departments', { query: { pageSize: 100 } }), []);
  const desigs = useApi(() => api.get('/employees/designations', { query: { pageSize: 100 } }), []);
  const list = useApi(
    () => api.get('/employees', { query: { page, pageSize: 20, q, department_id, designation_id, status, sort } }),
    [page, q, department_id, designation_id, status, sort],
  );
  const reset = (set) => (e) => { set(e.target.value); setPage(1); };
  const rows = list.data?.data || [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Employees</h1>
          <p className="page-subtitle">Everyone in the company</p>
        </div>
        <div className="page-actions">
          <Link to="/employees/new" className="btn btn-primary"><Icon name="plus" size={16} />New employee</Link>
        </div>
      </div>
      <div className="toolbar">
        <div className="search emp-toolbar-search">
          <Icon name="search" size={16} />
          <input type="search" className="input" placeholder="Search name, email, code, phone" aria-label="Search employees" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <select className="select" aria-label="Department" value={department_id} onChange={reset(setDept)}>
          <option value="">All departments</option>
          {(depts.data?.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="select" aria-label="Designation" value={designation_id} onChange={reset(setDesig)}>
          <option value="">All designations</option>
          {(desigs.data?.data || []).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
        <div className="segmented" role="group" aria-label="Status">
          {[['', 'All'], ['active', 'Active'], ['inactive', 'Inactive']].map(([v, t]) => (
            <button key={v} type="button" className={status === v ? 'active' : ''} aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>{t}</button>
          ))}
        </div>
        <span className="toolbar-spacer" />
        <select className="select" aria-label="Sort" value={sort} onChange={reset(setSort)}>
          <option value="last_name">Sort: last name</option><option value="first_name">First name</option>
          <option value="employee_code">Code</option><option value="-hire_date">Newest hires</option><option value="hire_date">Oldest hires</option>
        </select>
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
        <EmptyState icon="users" title="No employees found" message="Try changing the search or filters." />
      ) : (
        <>
          <div className="card card-flush">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Name</th><th>Code</th><th>Department</th><th>Designation</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <div className="emp-person">
                          <Avatar employee={e} size={32} />
                          <div>
                            <Link to={`/employees/${e.id}`}>{e.full_name}</Link>
                            <div className="emp-person-sub">{e.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="mono">{e.employee_code}</td>
                      <td>{e.department_name || '—'}</td>
                      <td>{e.designation_title || '—'}</td>
                      <td><StatusBadge status={e.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination meta={list.data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
