import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, LineChart, Line } from 'recharts';
import { api, useApi, useAuth, Icon, Loading, EmptyState, ErrorState, formatDate } from '../core/index.js';
import { Money } from './util.jsx';
import './payroll.css';

const Stat = ({ label, value, to }) => (
  <div className="stat-tile">
    <span className="stat-label">{label}</span>
    <span className="stat-value">{to ? <Link className="stat-link" to={to}>{value}</Link> : value}</span>
  </div>
);

// Chart styling: theme variables only, so charts follow light/dark mode.
const C = { accent: 'var(--accent)', soft: 'var(--blue)', green: 'var(--green)', orange: 'var(--orange)', red: 'var(--red)' };
const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--muted)', fontSize: 12 } };
const grid = <CartesianGrid stroke="var(--line)" strokeDasharray="0" vertical={false} />;
const tip = (
  <Tooltip cursor={{ fill: 'var(--surface-2)', stroke: 'var(--line)' }}
    contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, boxShadow: 'var(--shadow-md)', fontSize: 13, color: 'var(--fg)' }}
    labelStyle={{ color: 'var(--muted)', fontWeight: 500 }} itemStyle={{ color: 'var(--fg)' }} />
);
const legend = <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: 'var(--muted)' }} />;

function AdminDashboard() {
  const [days, setDays] = useState(30);
  const ov = useApi(() => api.get('/payroll-dashboard/dashboard/overview'), []);
  const tr = useApi(() => {
    const to = new Date(); const from = new Date(); from.setDate(to.getDate() - (days - 1));
    const f = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return api.get('/payroll-dashboard/dashboard/attendance-trends', { query: { from: f(from), to: f(to) } });
  }, [days]);

  if (ov.loading) return <Loading />;
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  const d = ov.data.data;
  const a = d.attendance_today;
  const types = d.leave_summary.by_type;
  return (
    <>
      <div className="grid grid-4 mb-6">
        <Stat label="Active employees" value={d.headcount.active} to="/employees" />
        <Stat label="Inactive" value={d.headcount.inactive} />
        <Stat label="Pending leave requests" value={d.pending_leave_requests} to="/leave/approvals" />
        <Stat label={`Payslips ${d.payroll.month}: draft / final / missing`} value={`${d.payroll.draft} / ${d.payroll.finalized} / ${d.payroll.missing}`} to="/payroll" />
      </div>
      <div className="card mb-6">
        <div className="card-header"><h2>Attendance today ({formatDate(a.date)})</h2></div>
        {a.is_weekend ? <p className="muted">Weekend — no attendance expected.</p> : (
          <p>Present {a.present} · Half-day {a.half_day} · On leave {a.on_leave} · Absent {a.absent} · Not checked in {a.not_checked_in}</p>
        )}
      </div>
      <div className="grid grid-2">
        <div className="chart-card pd-chart">
          <div className="card-header"><h2>Headcount by department</h2></div>
          {d.headcount_by_department.length === 0 ? <EmptyState title="No employees" /> : (
            <ResponsiveContainer width="100%" height="85%">
              <BarChart data={d.headcount_by_department} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid stroke="var(--line)" horizontal={false} />
                <XAxis type="number" allowDecimals={false} {...axis} />
                <YAxis type="category" dataKey="department_name" width={110} {...axis} />
                {tip}
                <Bar dataKey="count" name="Employees" fill={C.accent} radius={[0, 6, 6, 0]} barSize={14} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="chart-card pd-chart">
          <div className="card-header"><h2>Leave this month ({d.leave_summary.month}) — pending {d.leave_summary.by_status.pending}, approved {d.leave_summary.by_status.approved}, rejected {d.leave_summary.by_status.rejected}, cancelled {d.leave_summary.by_status.cancelled}</h2></div>
          {types.length === 0 ? <EmptyState title="No leave types" /> : (
            <ResponsiveContainer width="100%" height="80%">
              <BarChart data={types}>
                {grid}
                <XAxis dataKey="leave_type_name" {...axis} />
                <YAxis allowDecimals={false} {...axis} />
                {tip}{legend}
                <Bar dataKey="requests" name="Requests" fill={C.accent} radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="approved_days" name="Approved days" fill={C.green} radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="chart-card pd-chart pd-chart-wide">
          <div className="card-header">
            <h2>Attendance trend (weekdays)</h2>
            <label className="row row-sm muted">Range
              <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={14}>14 days</option><option value={30}>30 days</option><option value={60}>60 days</option><option value={92}>92 days</option>
              </select>
            </label>
          </div>
          {tr.loading ? <Loading /> : tr.error ? <ErrorState error={tr.error} onRetry={tr.reload} /> : tr.data.data.days.length === 0 ? <EmptyState title="No attendance data" message="No weekdays in this range yet." /> : (
            <ResponsiveContainer width="100%" height="80%">
              <LineChart data={tr.data.data.days}>
                {grid}
                <XAxis dataKey="date" tickFormatter={(s) => s.slice(5)} {...axis} />
                <YAxis allowDecimals={false} {...axis} />
                {tip}{legend}
                <Line type="monotone" dataKey="present" name="Present" stroke={C.green} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="half_day" name="Half-day" stroke={C.orange} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="on_leave" name="On leave" stroke={C.accent} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="absent" name="Absent" stroke={C.red} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </>
  );
}

function MyDashboard() {
  const { data, error, loading, reload } = useApi(() => api.get('/payroll-dashboard/dashboard/me'), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const d = data.data;
  const att = d.today.attendance;
  return (
    <>
      <div className="grid grid-4 mb-6">
        <Stat label="Today" value={d.today.on_leave ? 'On leave' : att ? (att.check_out ? 'Checked out' : 'Checked in') : 'Not checked in'} to="/attendance" />
        <Stat label="My pending requests" value={d.my_pending_requests} to="/leave" />
        {d.pending_approvals > 0 && <Stat label="Pending approvals" value={d.pending_approvals} to="/leave/approvals" />}
        <Stat label="Unread notices" value={d.unread_notices} to="/outbox" />
        <div className="stat-tile">
          <span className="stat-label">Latest payslip</span>
          {d.latest_payslip ? <><span className="stat-value"><Link className="stat-link" to={`/payslips/${d.latest_payslip.id}`}><Money v={d.latest_payslip.net_pay} /></Link></span><span className="stat-label">{d.latest_payslip.month}</span></> : <span className="muted">None yet</span>}
        </div>
      </div>
      <div className="card">
        <div className="card-header"><h2>Leave balances ({new Date().getFullYear()})</h2></div>
        {d.leave_balances.length === 0 ? <EmptyState title="No leave types" /> : (
          <div className="table-wrap"><table className="table"><thead><tr><th>Type</th><th className="num">Allocated</th><th className="num">Used</th><th className="num">Remaining</th></tr></thead>
            <tbody>{d.leave_balances.map((b) => (
              <tr key={b.leave_type_id}><td>{b.leave_type_name}{!b.is_paid && <span className="muted"> (unpaid)</span>}</td><td className="num">{b.allocated}</td><td className="num">{b.used}</td><td className="num">{b.remaining}</td></tr>
            ))}</tbody></table></div>
        )}
      </div>
    </>
  );
}

export default function DashboardPage() {
  const { hasRole } = useAuth();
  return (
    <div>
      <div className="page-header"><div><h1 className="page-title">Dashboard</h1><p className="page-subtitle">{hasRole('Admin', 'HR') ? 'Company overview at a glance' : 'Your day at a glance'}</p></div></div>
      {hasRole('Admin', 'HR') ? <AdminDashboard /> : <MyDashboard />}
    </div>
  );
}
