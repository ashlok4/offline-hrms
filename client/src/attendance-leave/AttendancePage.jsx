import React, { useState } from 'react';
import { api, useApi, useAuth, Loading, EmptyState, ErrorState, formatDate } from '../core/index.js';
import { Pill, currentMonth, timeOf, hhmm, errText } from './shared.jsx';

function TodayCard() {
  const { data, error, loading, reload } = useApi(() => api.get('/attendance-leave/attendance/today'), []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const act = async (what) => {
    setBusy(true); setMsg(null);
    try { await api.post(`/attendance-leave/attendance/${what}`, {}); reload(); }
    catch (e) { setMsg(errText(e)); reload(); }
    finally { setBusy(false); }
  };
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rec = data?.data;
  return (
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>Today</h2>
      <p>Check-in: <strong>{timeOf(rec?.check_in)}</strong> · Check-out: <strong>{timeOf(rec?.check_out)}</strong>
        {rec?.worked_minutes != null && <> · Worked: <strong>{hhmm(rec.worked_minutes)}</strong></>}</p>
      <div className="al-actions">
        <button type="button" disabled={busy || !!rec?.check_in} onClick={() => act('check-in')}>Check in</button>
        <button type="button" disabled={busy || !rec?.check_in || !!rec?.check_out} onClick={() => act('check-out')}>Check out</button>
      </div>
      {msg && <p className="al-form-error" role="alert">{msg}</p>}
    </div>
  );
}

function EmployeePicker({ value, onChange }) {
  const { data, error } = useApi(() => api.get('/employees', { query: { pageSize: 100, sort: 'last_name' } }), []);
  if (error) return null; // picker is optional; viewing own attendance still works
  return (
    <label>Employee
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Me</option>
        {(data?.data || []).map((e) => <option key={e.id} value={e.id}>{e.full_name || `${e.first_name} ${e.last_name}`}</option>)}
      </select>
    </label>
  );
}

export default function AttendancePage() {
  const { user, hasRole } = useAuth();
  const [month, setMonth] = useState(currentMonth());
  const [empId, setEmpId] = useState('');
  const { data, error, loading, reload } = useApi(
    () => api.get('/attendance-leave/attendance/monthly', { query: { month, employee_id: empId || undefined } }), [month, empId]);
  const m = data?.data;
  const privileged = hasRole('Admin', 'HR');
  return (
    <div>
      <h1>Attendance</h1>
      {!!user && <TodayCard />}
      <h2>Monthly view</h2>
      <div className="al-row">
        <label>Month<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        {privileged && <EmployeePicker value={empId} onChange={setEmpId} />}
      </div>
      {loading && !m ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !m || !m.days.length ? (
        <EmptyState title="No attendance data" message="Nothing to show for this month." />
      ) : (
        <>
          <div className="al-grid">
            {[['Working days', m.summary.working_days], ['Present', m.summary.present], ['Half-day', m.summary.half_day],
              ['Absent', m.summary.absent], ['On leave', m.summary.on_leave], ['Weekend', m.summary.weekend]].map(([k, v]) => (
              <div className="card" key={k}><div>{k}</div><div className="al-stat">{v}</div></div>
            ))}
          </div>
          <div className="al-scroll">
            <table>
              <thead><tr><th>Date</th><th>Day</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Worked</th></tr></thead>
              <tbody>
                {m.days.map((d) => (
                  <tr key={d.date}>
                    <td>{formatDate(d.date)}</td><td>{d.weekday}</td><td><Pill value={d.status} /></td>
                    <td>{timeOf(d.check_in)}</td><td>{timeOf(d.check_out)}</td><td>{hhmm(d.worked_minutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
