import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, useAuth, Icon, Loading, EmptyState, ErrorState, Pagination } from '../core/index.js';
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
      <div className="page-header"><div><h1 className="page-title">My payslips</h1><p className="page-subtitle">Your monthly earnings statements</p></div></div>
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data.data.length === 0 ? (
        <EmptyState icon="receipt" title="No payslips yet" message="Finalized payslips will appear here." />
      ) : (
        <>
          <div className="card card-flush"><div className="table-wrap"><table className="table">
            <thead><tr><th>Month</th><th className="num">Net pay</th><th>Status</th><th /></tr></thead>
            <tbody>{data.data.map((p) => (
              <tr key={p.id}><td>{p.month}</td><td className="num"><Money v={p.net_pay} /></td><td><StatusPill status={p.status} /></td><td><div className="row-actions"><Link className="btn btn-ghost btn-sm" to={`/payslips/${p.id}`}><Icon name="file" size={14} />View / print</Link></div></td></tr>))}</tbody>
          </table></div></div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
