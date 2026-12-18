import EmployeesPage from './EmployeesPage.jsx';
import EmployeeFormPage from './EmployeeFormPage.jsx';
import ProfilePage from './ProfilePage.jsx';
import { DepartmentsPage, DesignationsPage } from './ReferenceDataPage.jsx';

/**
 * Module descriptor consumed ONLY by client/src/core/registry.js.
 */
export default {
  routes: [
    { path: '/employees', Component: EmployeesPage, roles: ['Admin', 'HR'] },
    { path: '/employees/new', Component: EmployeeFormPage, roles: ['Admin', 'HR'] },
    { path: '/employees/departments', Component: DepartmentsPage, roles: ['Admin', 'HR'] },
    { path: '/employees/designations', Component: DesignationsPage, roles: ['Admin', 'HR'] },
    { path: '/employees/:id/edit', Component: EmployeeFormPage, roles: ['Admin', 'HR'] },
    { path: '/employees/:id', Component: ProfilePage },
    { path: '/profile', Component: ProfilePage },
  ],
  nav: [
    { label: 'Employees', to: '/employees', icon: 'users', roles: ['Admin', 'HR'], order: 20 },
    { label: 'Departments', to: '/employees/departments', icon: 'building', roles: ['Admin', 'HR'], order: 22 },
    { label: 'Designations', to: '/employees/designations', icon: 'badge', roles: ['Admin', 'HR'], order: 23 },
    { label: 'My Profile', to: '/profile', icon: 'user', order: 21 },
  ],
};
