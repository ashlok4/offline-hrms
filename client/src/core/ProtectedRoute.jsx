import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import { Loading } from './components/states.jsx';

export function Forbidden() {
  return <div className="state state-error"><strong>403 — Not allowed</strong><p>Your role does not have access to this page.</p></div>;
}

/** Wrap children; requires login, and optionally one of `roles`. */
export default function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading label="Checking session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (roles && !roles.includes(user.role)) return <Forbidden />;
  return children;
}
