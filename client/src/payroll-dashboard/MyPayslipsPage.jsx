import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Pagination } from '../core/index.js';
import { Money, StatusPill } from './util.jsx';
import './payroll.css';

/** Own payslips. Employees get only finalized ones from the server; Admin/HR are filtered to own employee_id. */
export default function MyPayslipsPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(
    () => api.get('/payroll-dashboard/payslips', { query: { employee_id: user.employee_id, page, pageSize: 20 } }), [page]);
  return (
    <div>
      <h1>My payslips</h1>
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data.data.length === 0 ? (
        <EmptyState title="No payslips yet" message="Finalized payslips will appear here." />
      ) : (
        <>
          <table>
            <thead><tr><th>Month</th><th className="num">Net pay</th><th>Status</th><th /></tr></thead>
            <tbody>{data.data.map((p) => (
              <tr key={p.id}><td>{p.month}</td><td className="num"><Money v={p.net_pay} /></td><td><StatusPill status={p.status} /></td><td><Link to={`/payslips/${p.id}`}>View / print</Link></td></tr>))}</tbody>
          </table>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
