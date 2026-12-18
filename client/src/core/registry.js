// The ONLY file that imports client modules. Add a module = add one line here.
import employees from '../employees/index.js';
import attendanceLeave from '../attendance-leave/index.js';
import payrollDashboard from '../payroll-dashboard/index.js';

export const modules = [employees, attendanceLeave, payrollDashboard];
export const moduleRoutes = modules.flatMap((m) => m.routes);
export const moduleNav = modules.flatMap((m) => m.nav).sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
