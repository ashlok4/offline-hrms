import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, Loading, EmptyState, ErrorState, Pagination } from '../core/index.js';
import { Avatar, StatusBadge } from './common.jsx';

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
      <div className="toolbar">
        <h1 style={{ margin: 0, flex: 1 }}>Employees</h1>
        <Link to="/employees/new"><button type="button" className="primary">+ New employee</button></Link>
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search name, email, code, phone" aria-label="Search employees" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        <select aria-label="Department" value={department_id} onChange={reset(setDept)}>
          <option value="">All departments</option>
          {(depts.data?.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select aria-label="Designation" value={designation_id} onChange={reset(setDesig)}>
          <option value="">All designations</option>
          {(desigs.data?.data || []).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
        <select aria-label="Status" value={status} onChange={reset(setStatus)}>
          <option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={reset(setSort)}>
          <option value="last_name">Sort: last name</option><option value="first_name">First name</option>
          <option value="employee_code">Code</option><option value="-hire_date">Newest hires</option><option value="hire_date">Oldest hires</option>
        </select>
      </div>
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
        <EmptyState title="No employees found" message="Try changing the search or filters." />
      ) : (
        <>
          <table>
            <thead><tr><th></th><th>Code</th><th>Name</th><th>Email</th><th>Department</th><th>Designation</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td><Avatar employee={e} size={32} /></td>
                  <td>{e.employee_code}</td>
                  <td><Link to={`/employees/${e.id}`}>{e.full_name}</Link></td>
                  <td>{e.email}</td>
                  <td>{e.department_name || '—'}</td>
                  <td>{e.designation_title || '—'}</td>
                  <td><StatusBadge status={e.status} /></td>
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
