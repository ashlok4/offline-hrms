import React, { useState, useEffect } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, Icon, formatDate } from '../core/index.js';
import { Pill, ErrorAlert, pad, currentMonth, timeOf, hhmm, errText } from './shared.jsx';

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  return now;
}

function TodayCard() {
  const { data, error, loading, reload } = useApi(() => api.get('/attendance-leave/attendance/today'), []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const now = useNow();
  const act = async (what) => {
    setBusy(true); setMsg(null);
    try { await api.post(`/attendance-leave/attendance/${what}`, {}); reload(); }
    catch (e) { setMsg(errText(e)); reload(); }
    finally { setBusy(false); }
  };
  if (loading && !data) return <div className="card mb-6"><Loading /></div>;
  if (error) return <div className="mb-6"><ErrorState error={error} onRetry={reload} /></div>;
  const rec = data?.data;
  const checkedIn = !!rec?.check_in;
  const done = !!rec?.check_out;
  const status = done ? 'Day complete' : checkedIn ? 'Checked in — working' : 'Not checked in yet';
  return (
    <div className="card mb-6">
      <div className="card-header">
        <h2>Today</h2>
        <span className={`al-live${checkedIn && !done ? '' : ' idle'}`}>{status}</span>
      </div>
      <div className="al-today">
        <div className="stack stack-sm">
          <div className="al-clock">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          <div className="muted">{now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        </div>
        <div className="al-today-times">
          <div><span className="stat-label">Check-in</span><strong>{timeOf(rec?.check_in)}</strong></div>
          <div><span className="stat-label">Check-out</span><strong>{timeOf(rec?.check_out)}</strong></div>
          {rec?.worked_minutes != null && <div><span className="stat-label">Worked</span><strong>{hhmm(rec.worked_minutes)}</strong></div>}
        </div>
        <div className="row">
          <button type="button" className="btn btn-primary al-big-btn" disabled={busy || checkedIn} onClick={() => act('check-in')}>
            <Icon name="clock" size={18} />Check in
          </button>
          <button type="button" className="btn btn-secondary al-big-btn" disabled={busy || !checkedIn || done} onClick={() => act('check-out')}>
            <Icon name="logout" size={18} />Check out
          </button>
        </div>
      </div>
      {msg && <div className="alert alert-error mt-4" role="alert"><div className="alert-body">{msg}</div></div>}
    </div>
  );
}

function EmployeePicker({ value, onChange }) {
  const { data, error } = useApi(() => api.get('/employees', { query: { pageSize: 100, sort: 'last_name' } }), []);
  if (error) return null; // picker is optional; viewing own attendance still works
  return (
    <select className="select" aria-label="Employee" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Me</option>
      {(data?.data || []).map((e) => <option key={e.id} value={e.id}>{e.full_name || `${e.first_name} ${e.last_name}`}</option>)}
    </select>
  );
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export default function AttendancePage() {
  const { user, hasRole } = useAuth();
  const [month, setMonth] = useState(currentMonth());
  const [empId, setEmpId] = useState('');
  const { data, error, loading, reload } = useApi(
    () => api.get('/attendance-leave/attendance/monthly', { query: { month, employee_id: empId || undefined } }), [month, empId]);
  const m = data?.data;
  const privileged = hasRole('Admin', 'HR');
  const stats = m ? [['Working days', m.summary.working_days], ['Present', m.summary.present], ['Half-day', m.summary.half_day],
    ['Absent', m.summary.absent], ['On leave', m.summary.on_leave], ['Weekend', m.summary.weekend]] : [];
  return (
    <div>
      <div className="page-header">
        <div><h1 className="page-title">Attendance</h1><p className="page-subtitle">Check in, check out and review your month</p></div>
      </div>
      {!!user && <TodayCard />}
      <h2 className="section-title">Monthly view</h2>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Month">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><span className="al-flip"><Icon name="chevron" size={14} /></span></button>
          <button type="button" className={month === currentMonth() ? 'active' : ''} onClick={() => setMonth(currentMonth())}>This month</button>
          <button type="button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron" size={14} /></button>
        </div>
        <input className="input" type="month" aria-label="Month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <span className="toolbar-spacer" />
        {privileged && <EmployeePicker value={empId} onChange={setEmpId} />}
      </div>
      {loading && !m ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !m || !m.days.length ? (
        <EmptyState icon="calendar" title="No attendance data" message="Nothing to show for this month." />
      ) : (
        <div className="stack">
          <div className="grid grid-3">
            {stats.map(([k, v]) => (
              <div className="stat-tile" key={k}><span className="stat-label">{k}</span><span className="stat-value">{v}</span></div>
            ))}
          </div>
          <div className="card card-flush">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Date</th><th>Day</th><th>Status</th><th className="num">Check-in</th><th className="num">Check-out</th><th className="num">Worked</th></tr></thead>
                <tbody>
                  {m.days.map((d) => (
                    <tr key={d.date} className={d.status === 'weekend' ? 'al-day-weekend' : undefined}>
                      <td>{formatDate(d.date)}</td><td>{d.weekday}</td><td><Pill value={d.status} /></td>
                      <td className="num">{timeOf(d.check_in)}</td><td className="num">{timeOf(d.check_out)}</td><td className="num">{hhmm(d.worked_minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
