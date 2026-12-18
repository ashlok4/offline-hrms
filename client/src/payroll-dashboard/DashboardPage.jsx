import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, LineChart, Line } from 'recharts';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, formatDate } from '../core/index.js';
import { Money } from './util.jsx';
import './payroll.css';

const Stat = ({ label, value, to }) => (
  <div className="card pd-stat">
    <div className="muted">{label}</div>
    <div className="pd-num">{to ? <Link to={to}>{value}</Link> : value}</div>
  </div>
);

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
      <div className="pd-grid">
        <Stat label="Active employees" value={d.headcount.active} to="/employees" />
        <Stat label="Inactive" value={d.headcount.inactive} />
        <Stat label="Pending leave requests" value={d.pending_leave_requests} to="/leave/approvals" />
        <Stat label={`Payslips ${d.payroll.month}: draft / final / missing`} value={`${d.payroll.draft} / ${d.payroll.finalized} / ${d.payroll.missing}`} to="/payroll" />
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1rem', margin: 0 }}>Attendance today ({formatDate(a.date)})</h2>
        {a.is_weekend ? <p className="muted">Weekend — no attendance expected.</p> : (
          <p>Present {a.present} · Half-day {a.half_day} · On leave {a.on_leave} · Absent {a.absent} · Not checked in {a.not_checked_in}</p>
        )}
      </div>
      <div className="pd-charts">
        <div className="card pd-chart">
          <h2>Headcount by department</h2>
          {d.headcount_by_department.length === 0 ? <EmptyState title="No employees" /> : (
            <ResponsiveContainer width="100%" height="85%">
              <BarChart data={d.headcount_by_department} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" allowDecimals={false} />
                <YAxis type="category" dataKey="department_name" width={110} />
                <Tooltip />
                <Bar dataKey="count" name="Employees" fill="#2f5bea" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="card pd-chart">
          <h2>Leave this month ({d.leave_summary.month}) — pending {d.leave_summary.by_status.pending}, approved {d.leave_summary.by_status.approved}, rejected {d.leave_summary.by_status.rejected}, cancelled {d.leave_summary.by_status.cancelled}</h2>
          {types.length === 0 ? <EmptyState title="No leave types" /> : (
            <ResponsiveContainer width="100%" height="80%">
              <BarChart data={types}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="leave_type_name" />
                <YAxis allowDecimals={false} />
                <Tooltip /><Legend />
                <Bar dataKey="requests" name="Requests" fill="#7a8cf0" isAnimationActive={false} />
                <Bar dataKey="approved_days" name="Approved days" fill="#12b76a" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="card pd-chart" style={{ gridColumn: '1 / -1', height: 340 }}>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <h2 style={{ margin: 0 }}>Attendance trend (weekdays)</h2>
            <label>Range
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={14}>14 days</option><option value={30}>30 days</option><option value={60}>60 days</option><option value={92}>92 days</option>
              </select>
            </label>
          </div>
          {tr.loading ? <Loading /> : tr.error ? <ErrorState error={tr.error} onRetry={tr.reload} /> : tr.data.data.days.length === 0 ? <EmptyState title="No attendance data" message="No weekdays in this range yet." /> : (
            <ResponsiveContainer width="100%" height="80%">
              <LineChart data={tr.data.data.days}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tickFormatter={(s) => s.slice(5)} />
                <YAxis allowDecimals={false} />
                <Tooltip /><Legend />
                <Line type="monotone" dataKey="present" name="Present" stroke="#12b76a" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="half_day" name="Half-day" stroke="#f79009" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="on_leave" name="On leave" stroke="#2f5bea" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="absent" name="Absent" stroke="#d92d20" dot={false} isAnimationActive={false} />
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
      <div className="pd-grid">
        <Stat label="Today" value={d.today.on_leave ? 'On leave' : att ? (att.check_out ? 'Checked out' : 'Checked in') : 'Not checked in'} to="/attendance" />
        <Stat label="My pending requests" value={d.my_pending_requests} to="/leave" />
        {d.pending_approvals > 0 && <Stat label="Pending approvals" value={d.pending_approvals} to="/leave/approvals" />}
        <Stat label="Unread notices" value={d.unread_notices} to="/outbox" />
        <div className="card pd-stat">
          <div className="muted">Latest payslip</div>
          {d.latest_payslip ? <div className="pd-num"><Link to={`/payslips/${d.latest_payslip.id}`}><Money v={d.latest_payslip.net_pay} /></Link><div className="muted">{d.latest_payslip.month}</div></div> : <div className="muted">None yet</div>}
        </div>
      </div>
      <div className="card">
        <h2 style={{ fontSize: '1rem', margin: '0 0 .5rem' }}>Leave balances ({new Date().getFullYear()})</h2>
        {d.leave_balances.length === 0 ? <EmptyState title="No leave types" /> : (
          <table><thead><tr><th>Type</th><th className="num">Allocated</th><th className="num">Used</th><th className="num">Remaining</th></tr></thead>
            <tbody>{d.leave_balances.map((b) => (
              <tr key={b.leave_type_id}><td>{b.leave_type_name}{!b.is_paid && <span className="muted"> (unpaid)</span>}</td><td className="num">{b.allocated}</td><td className="num">{b.used}</td><td className="num">{b.remaining}</td></tr>
            ))}</tbody></table>
        )}
      </div>
    </>
  );
}

export default function DashboardPage() {
  const { hasRole } = useAuth();
  return (
    <div>
      <h1>Dashboard</h1>
      {hasRole('Admin', 'HR') ? <AdminDashboard /> : <MyDashboard />}
    </div>
  );
}
