import express from 'express';
import cors from 'cors';
import { createAuth } from './auth.js';
import { createUsersRouter } from './users.js';
import { createOutboxRouter } from './outbox.js';
import { createUploadsRouter } from './uploads.js';
import { errorHandler, notFoundHandler } from './errors.js';
import createEmployees from '../employees/index.js';
import createAttendanceLeave from '../attendance-leave/index.js';
import createPayrollDashboard from '../payroll-dashboard/index.js';

/**
 * Build the Express app (no listen). Tests pass an in-memory/temp db and config overrides, e.g.
 *   createApp({ db, config: loadConfig({ jwtSecret: 'x', uploadsDir: tmp }), now: () => new Date('2026-03-10T09:00:00Z') })
 */
export function createApp({ db, config, now = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  const ctx = { config, now, uploadsDir: config.uploadsDir };

  app.use(cors({ origin: [`http://127.0.0.1:${config.webPort}`, `http://localhost:${config.webPort}`] }));
  app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
  app.use(express.json({ limit: '100kb' }));

  const { authenticate, router: authRouter } = createAuth({ db, config, now });

  app.get('/api/v1/health', (req, res) => res.json({ data: { status: 'ok' } }));
  app.get('/api/v1/config', (req, res) => res.json({ data: { currency: config.currency, minor_unit_factor: 100 } }));
  app.use('/api/v1/auth', authRouter);

  // Core routers
  app.use('/api/v1/users', authenticate, createUsersRouter(db, ctx));
  app.use('/api/v1/outbox', authenticate, createOutboxRouter(db, ctx));
  app.use('/api/v1/uploads', authenticate, createUploadsRouter(db, ctx));

  // The ONLY place module routers are registered. authenticate runs first, so req.user is always set.
  app.use('/api/v1/employees', authenticate, createEmployees(db, ctx));
  app.use('/api/v1/attendance-leave', authenticate, createAttendanceLeave(db, ctx));
  app.use('/api/v1/payroll-dashboard', authenticate, createPayrollDashboard(db, ctx));

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
