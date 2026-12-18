import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext.jsx';
import ProtectedRoute from './ProtectedRoute.jsx';
import Layout from './Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import OutboxPage from './pages/OutboxPage.jsx';
import { moduleRoutes } from './registry.js';
import { ConfigProvider } from './format.js';

function NotFound() {
  return <div className="state state-empty"><strong>Page not found</strong></div>;
}

export default function App() {
  return (
    <BrowserRouter>
      <ConfigProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="/outbox" element={<OutboxPage />} />
              {moduleRoutes.map((r) => (
                <Route
                  key={r.path}
                  path={r.path}
                  element={<ProtectedRoute roles={r.roles}><r.Component /></ProtectedRoute>}
                />
              ))}
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </AuthProvider>
      </ConfigProvider>
    </BrowserRouter>
  );
}
