import express from 'express';
import { Router } from 'express';
import createEmployees from '../employees/index.js';
import createAttendanceLeave from '../attendance-leave/index.js';
import createPayrollDashboard from '../payroll-dashboard/index.js';

/** Build the Express app. No listen() here. Tests pass an in-memory/temp db. */
export function createApp({ db, config, now = () => new Date() }) {
  const app = express();
  const ctx = { config, now, uploadsDir: config?.uploadsDir };
  app.use(express.json());
  const auth = Router(); // Phase 0 stub, replaced in Phase 1
  app.use('/api/v1/auth', auth);
  // The ONLY place module routers are registered.
  app.use('/api/v1/employees', createEmployees(db, ctx));
  app.use('/api/v1/attendance-leave', createAttendanceLeave(db, ctx));
  app.use('/api/v1/payroll-dashboard', createPayrollDashboard(db, ctx));
  return app;
}
