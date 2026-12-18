import { Router } from 'express';
import createAttendanceRouter from './attendance.js';
import createLeaveRouter from './leave.js';

/**
 * attendance-leave module router. Mounted by core at /api/v1/attendance-leave (behind authenticate()).
 * See docs/API_CONTRACT.md section 3.
 */
export default function create(db, ctx) {
  const router = Router();
  router.use('/attendance', createAttendanceRouter(db, ctx));
  router.use('/leave', createLeaveRouter(db, ctx));
  return router;
}
