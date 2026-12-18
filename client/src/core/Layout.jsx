import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import { api } from './api.js';
import { moduleNav } from './registry.js';
import Icon from './components/Icon.jsx';
import { springTo, project, rubberband } from './spring.js';

export function visibleNav(user, items = moduleNav) {
  return items.filter((n) => {
    if (!n.roles && !n.manager) return true;
    if (n.roles?.includes(user.role)) return true;
    if (n.manager && user.is_manager) return true;
    return false;
  });
}


// Mobile drawer: tracks the finger 1:1, projects momentum on release, springs to rest with the
// release velocity, and can be grabbed again mid-flight (animation starts from the live value).
function useDrawer(open, setOpen) {
  const shell = useRef(null);
  const side = useRef(null);
  const x = useRef(null);       // current translateX in px (-W..0)
  const anim = useRef(null);
  const handoff = useRef(0);    // release velocity for the next spring
  const mobile = () => window.matchMedia('(max-width: 900px)').matches;
  const width = () => side.current?.offsetWidth || 248;

  const apply = (v) => {
    x.current = v;
    const el = shell.current; if (!el) return;
    const W = width();
    if (!mobile()) { el.style.removeProperty('--dx'); el.style.removeProperty('--p'); side.current.style.visibility = ''; return; }
    el.style.setProperty('--dx', `${v}px`);
    el.style.setProperty('--p', String(Math.max(0, Math.min(1, 1 + v / W))));
    side.current.style.visibility = v <= -W + 0.5 ? 'hidden' : '';
  };

  useEffect(() => { // follow `open` (button, route change, gesture result)
    if (!mobile()) { apply(0); return; }
    const W = width();
    const from = x.current ?? -W;
    anim.current?.cancel();
    anim.current = springTo({ from, to: open ? 0 : -W, velocity: handoff.current, response: 0.4, onUpdate: apply });
    handoff.current = 0;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onResize = () => apply(mobile() ? (open ? 0 : -width()) : 0);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = (e) => {
    if (!mobile() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const W = width();
    const startX = e.clientX; const startY = e.clientY;
    const cur = anim.current?.cancel?.() ?? x.current ?? (open ? 0 : -W);
    const grab = cur; // keep the offset from where it was grabbed
    let dragging = false; let decided = false;
    const hist = [{ t: performance.now(), v: cur }];
    const move = (ev) => {
      const dx = ev.clientX - startX; const dy = ev.clientY - startY;
      if (!decided) {
        if (Math.hypot(dx, dy) < 10) return;          // hysteresis
        decided = true; dragging = Math.abs(dx) > Math.abs(dy);
        if (!dragging) { cleanup(); return; }
        if (!open && dx < 0) { cleanup(); return; }    // closed drawer: only an opening swipe counts
      }
      if (!dragging) return;
      let v = grab + dx;
      if (v > 0) v = rubberband(v, W); else if (v < -W) v = -W + rubberband(v + W, W);
      apply(v);
      hist.push({ t: performance.now(), v }); if (hist.length > 6) hist.shift();
    };
    const end = () => {
      cleanup();
      if (!dragging) { // a tap, or a grab released without moving: resume toward the current target
        if (x.current !== (open ? 0 : -W)) anim.current = springTo({ from: x.current, to: open ? 0 : -W, response: 0.4, onUpdate: apply });
        return;
      }
      const a = hist[0]; const b = hist[hist.length - 1];
      const vel = b.t > a.t ? ((b.v - a.v) / (b.t - a.t)) * 1000 : 0;
      const rest = x.current + project(vel);         // where the flick is heading
      const next = rest > -W / 2;
      handoff.current = vel;
      if (next === open) {                            // same state: re-run the spring from the live value
        anim.current = springTo({ from: x.current, to: open ? 0 : -W, velocity: vel, response: 0.4, onUpdate: apply });
      } else setOpen(next);
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  return { shell, side, onPointerDown };
}

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

function useTheme() {
  const sys = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || sys());
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.add('theme-transition');
    root.dataset.theme = next;
    window.setTimeout(() => root.classList.remove('theme-transition'), 350);
    try { localStorage.setItem('theme', next); } catch { /* ignore */ }
    setTheme(next);
  };
  return [theme, toggle];
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const drawer = useDrawer(open, setOpen);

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
    <div ref={drawer.shell} className={open ? 'app-shell nav-open' : 'app-shell'}>
      <aside className="sidebar" id="app-sidebar" ref={drawer.side} onPointerDown={drawer.onPointerDown}>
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
      <div className="sidebar-edge" aria-hidden="true" onPointerDown={drawer.onPointerDown} />
      <button type="button" className="sidebar-scrim" onPointerDown={drawer.onPointerDown} aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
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
          <button type="button" className="btn btn-ghost btn-icon" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}><Icon name="logout" size={16} />Log out</button>
        </header>
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
