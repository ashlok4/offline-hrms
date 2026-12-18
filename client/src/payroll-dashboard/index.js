import DashboardPage from './DashboardPage.jsx';
import PayrollPage from './PayrollPage.jsx';

/** See employees/index.js for the descriptor shape. */
export default {
  routes: [
    { path: '/dashboard', Component: DashboardPage },
    { path: '/payroll', Component: PayrollPage },
  ],
  nav: [
    { label: 'Dashboard', to: '/dashboard', order: 10 },
    { label: 'Payroll', to: '/payroll', order: 40 },
  ],
};
