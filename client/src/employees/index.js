import EmployeesPage from './EmployeesPage.jsx';
import ProfilePage from './ProfilePage.jsx';

/**
 * Module descriptor consumed ONLY by client/src/core/registry.js.
 * routes: { path, Component, roles? }  (roles omitted = any authenticated user; no JSX in this file)
 * nav:    { label, to, roles?, manager?, order }  (manager:true => also shown to employees who have direct reports)
 * Add more routes (e.g. '/employees/:id') as you build; keep paths under your own prefix.
 */
export default {
  routes: [
    { path: '/employees', Component: EmployeesPage, roles: ['Admin', 'HR'] },
    { path: '/profile', Component: ProfilePage },
  ],
  nav: [
    { label: 'Employees', to: '/employees', roles: ['Admin', 'HR'], order: 20 },
    { label: 'My Profile', to: '/profile', order: 21 },
  ],
};
