import { Router } from 'express';

/**
 * payroll-dashboard module router factory. Mounted by server/core/app.js at /api/v1/payroll-dashboard
 * (already behind authenticate(); req.user = { id, email, role, employee_id }).
 * Replace this stub; follow docs/API_CONTRACT.md exactly.
 */
export default function create(db, ctx) {
  const router = Router();
  return router;
}
