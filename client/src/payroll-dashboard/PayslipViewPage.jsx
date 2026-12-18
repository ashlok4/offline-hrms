import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useApi, Icon, Loading, ErrorState, formatDateTime, useAuth } from '../core/index.js';
import { Money, StatusPill } from './util.jsx';
import './payroll.css';

export default function PayslipViewPage() {
  const { id } = useParams();
  const { hasRole } = useAuth();
  const { data, error, loading, reload } = useApi(() => api.get(`/payroll-dashboard/payslips/${id}`), [id]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const p = data.data;
  const gross = p.basic + p.allowances;
  return (
    <div>
      <div className="page-header no-print">
        <div><h1 className="page-title">Payslip</h1><p className="page-subtitle">{p.month}</p></div>
        <div className="page-actions">
          <Link className="btn btn-secondary" to={hasRole('Admin', 'HR') ? '/payroll' : '/payslips'}>← Back</Link>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}><Icon name="print" size={16} />Print</button>
        </div>
      </div>
      <article className="card payslip" aria-label={`Payslip ${p.month}`}>
        <header className="payslip-head"><div><strong>Payslip</strong><div className="muted">{p.month}</div></div><StatusPill status={p.status} /></header>
        <dl>
          <div><dt>Employee</dt><dd>{p.employee_name}</dd></div>
          <div><dt>Employee code</dt><dd>{p.employee_code}</dd></div>
          <div><dt>Department</dt><dd>{p.department_name || '—'}</dd></div>
          <div><dt>Designation</dt><dd>{p.designation_title || '—'}</dd></div>
        </dl>
        <table className="table">
          <thead><tr><th>Earnings / deductions</th><th className="num">Amount</th></tr></thead>
          <tbody>
            <tr><td>Basic</td><td className="num"><Money v={p.basic} /></td></tr>
            <tr><td>Allowances</td><td className="num"><Money v={p.allowances} /></td></tr>
            <tr><td><strong>Gross</strong></td><td className="num"><strong><Money v={gross} /></strong></td></tr>
            <tr><td>Fixed deductions</td><td className="num">− <Money v={p.fixed_deductions} /></td></tr>
            <tr><td>Unpaid-day deduction ({p.unpaid_days} day(s) × {p.working_days} working days; absent {p.absent_days}, unpaid leave {p.unpaid_leave_days})</td><td className="num">− <Money v={p.unpaid_deduction} /></td></tr>
          </tbody>
          <tfoot><tr><th>Net pay</th><td className="num"><Money v={p.net_pay} /></td></tr></tfoot>
        </table>
        <p className="muted payslip-foot">Daily rate <Money v={p.daily_rate} /> · Working days {p.working_days}<br />
          Generated {formatDateTime(p.generated_at)}{p.finalized_at && <> · Finalized {formatDateTime(p.finalized_at)}</>}</p>
      </article>
    </div>
  );
}
