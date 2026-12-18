import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import { api } from './api.js';
import { moduleNav } from './registry.js';
import Icon from './components/Icon.jsx';

export function visibleNav(user, items = moduleNav) {
  return items.filter((n) => {
    if (!n.roles && !n.manager) return true;
    if (n.roles?.includes(user.role)) return true;
    if (n.manager && user.is_manager) return true;
    return false;
  });
}

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    api.get('/outbox/unread-count').then((r) => live && setUnread(r.data.unread)).catch(() => {});
    return () => { live = false; };
  }, [loc.pathname]);

  useEffect(() => { setOpen(false); }, [loc.pathname]);

  const nav = visibleNav(user);
  const onLogout = async () => { await logout(); navigate('/login', { replace: true }); };
  const linkClass = ({ isActive }) => (isActive ? 'nav-link active' : 'nav-link');

  return (
    <div className={open ? 'app-shell nav-open' : 'app-shell'}>
      <aside className="sidebar" id="app-sidebar">
        <div className="brand"><span className="brand-mark" aria-hidden="true"><Icon name="users" size={16} /></span>HRMS</div>
        <nav aria-label="Main">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} className={linkClass}>
              <Icon name={n.icon || 'dot'} size={18} />
              <span className="nav-label">{n.label}</span>
            </NavLink>
          ))}
          <NavLink to="/outbox" className={linkClass}>
            <Icon name="bell" size={18} />
            <span className="nav-label">Notices</span>
            {unread > 0 && <span className="nav-badge" aria-label={`${unread} unread`}>{unread}</span>}
          </NavLink>
        </nav>
      </aside>
      <button type="button" className="sidebar-scrim" aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <div className="main-col">
        <header className="topbar">
          <button type="button" className="btn btn-ghost btn-icon menu-toggle" aria-label="Toggle navigation" aria-expanded={open} aria-controls="app-sidebar" onClick={() => setOpen((o) => !o)}>
            <Icon name="menu" size={20} />
          </button>
          <span className="topbar-spacer" />
          <span className="who">
            <span className="avatar avatar-sm" aria-hidden="true">{initials(user.employee.full_name)}</span>
            <span className="who-name">{user.employee.full_name}</span>
            <span className="role-pill badge badge-blue">{user.role}</span>
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}><Icon name="logout" size={16} />Log out</button>
        </header>
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
