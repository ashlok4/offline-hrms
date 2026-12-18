import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import { api } from './api.js';
import { moduleNav } from './registry.js';

export function visibleNav(user, items = moduleNav) {
  return items.filter((n) => {
    if (!n.roles && !n.manager) return true;
    if (n.roles?.includes(user.role)) return true;
    if (n.manager && user.is_manager) return true;
    return false;
  });
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let live = true;
    api.get('/outbox/unread-count').then((r) => live && setUnread(r.data.unread)).catch(() => {});
    return () => { live = false; };
  }, [loc.pathname]);

  const nav = visibleNav(user);
  const onLogout = async () => { await logout(); navigate('/login', { replace: true }); };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">HRMS</div>
        <nav aria-label="Main">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>{n.label}</NavLink>
          ))}
          <NavLink to="/outbox" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
            Notices{unread > 0 && <span className="badge">{unread}</span>}
          </NavLink>
        </nav>
      </aside>
      <div className="main-col">
        <header className="topbar">
          <span className="who">{user.employee.full_name} <span className="role-pill">{user.role}</span></span>
          <button type="button" onClick={onLogout}>Log out</button>
        </header>
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
