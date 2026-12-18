import AttendancePage from './AttendancePage.jsx';
import LeavePage from './LeavePage.jsx';

/** See employees/index.js for the descriptor shape. */
export default {
  routes: [
    { path: '/attendance', Component: AttendancePage },
    { path: '/leave', Component: LeavePage },
  ],
  nav: [
    { label: 'Attendance', to: '/attendance', order: 30 },
    { label: 'Leave', to: '/leave', order: 31 },
  ],
};
