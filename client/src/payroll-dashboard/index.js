import DashboardPage from './DashboardPage.jsx';
import PayrollPage from './PayrollPage.jsx';
import SalaryStructuresPage from './SalaryStructuresPage.jsx';
import MyPayslipsPage from './MyPayslipsPage.jsx';
import PayslipViewPage from './PayslipViewPage.jsx';

export const routes = [
  { path: '/dashboard', Component: DashboardPage },
  { path: '/payroll', Component: PayrollPage, roles: ['Admin', 'HR'] },
  { path: '/payroll/salary-structures', Component: SalaryStructuresPage, roles: ['Admin', 'HR'] },
  { path: '/payslips', Component: MyPayslipsPage },
  { path: '/payslips/:id', Component: PayslipViewPage },
];

export const nav = [
  { label: 'Dashboard', to: '/dashboard', icon: 'home', order: 10 },
  { label: 'Payroll', to: '/payroll', icon: 'wallet', roles: ['Admin', 'HR'], order: 40 },
  { label: 'Salary Structures', to: '/payroll/salary-structures', icon: 'briefcase', roles: ['Admin', 'HR'], order: 41 },
  { label: 'My Payslips', to: '/payslips', icon: 'receipt', order: 42 },
];

// registry.js imports the default export; named exports satisfy the contract wording too.
export default { routes, nav };
