import AttendancePage from './AttendancePage.jsx';
import LeavePage from './LeavePage.jsx';
import ApprovalsPage from './ApprovalsPage.jsx';
import LeaveTypesPage from './LeaveTypesPage.jsx';

/** Descriptor consumed only by client/src/core/registry.js (default export); named exports provided too. */
export const routes = [
  { path: '/attendance', Component: AttendancePage },
  { path: '/leave', Component: LeavePage },
  { path: '/leave/approvals', Component: ApprovalsPage },
  { path: '/leave/types', Component: LeaveTypesPage, roles: ['Admin', 'HR'] },
];

export const nav = [
  { label: 'Attendance', to: '/attendance', order: 30 },
  { label: 'Leave', to: '/leave', order: 31 },
  { label: 'Leave Approvals', to: '/leave/approvals', roles: ['Admin', 'HR'], manager: true, order: 32 },
  { label: 'Leave Types', to: '/leave/types', roles: ['Admin', 'HR'], order: 33 },
];

export default { routes, nav };
