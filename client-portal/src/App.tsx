import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  getActiveLocationTimeZone,
  initBrowserGpsLocationTimeZone,
  subscribeLocationTimeZone,
} from './utils/timezone';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { getAccessToken } from './api/client';
import { AppLayout } from './components/layout/AppLayout';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Branches } from './pages/Branches';
import { Attendance } from './pages/Attendance';
import { Incidents } from './pages/Incidents';
import { Reports } from './pages/Reports';
import { Profile } from './pages/Profile';
import { Requests } from './pages/Requests';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, client, isAuthenticated, loading, isLoading } = useAuth();
  const token = getAccessToken();

  if (loading || isLoading) {
    return (
      <div
        style={{
          display: 'flex',
          height: '100vh',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg)',
          color: 'var(--color-text-muted)',
          fontSize: '0.875rem',
        }}
      >
        Initialising RSG Client Portal...
      </div>
    );
  }

  // Require a valid saved access token
  if (!token && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const PublicRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, client, isAuthenticated, loading, isLoading } = useAuth();
  const token = getAccessToken();

  if (loading || isLoading) {
    return (
      <div
        style={{
          display: 'flex',
          height: '100vh',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg)',
        }}
      />
    );
  }

  // If saved token exists, navigate directly to Dashboard
  if (token && (user || client || isAuthenticated)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

const appQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const LocationTimezoneBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const qc = useQueryClient();
  const [activeTz, setActiveTz] = useState<string>(() => getActiveLocationTimeZone());

  useEffect(() => {
    initBrowserGpsLocationTimeZone();
    return subscribeLocationTimeZone((nextTz) => {
      setActiveTz(nextTz);
      qc.invalidateQueries();
    });
  }, [qc]);

  return <React.Fragment key={activeTz}>{children}</React.Fragment>;
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary scope="root">
      <QueryClientProvider client={appQueryClient}>
      <LocationTimezoneBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
          <Routes>
            {/* Public Login & Reset Password Routes */}
            <Route
              path="/login"
              element={
                <PublicRoute>
                  <Login />
                </PublicRoute>
              }
            />
            <Route
              path="/reset-password"
              element={
                <PublicRoute>
                  <Login />
                </PublicRoute>
              }
            />

            {/* Protected Portal Routes */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="branches" element={<Branches />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="patrols" element={<Navigate to="/dashboard" replace />} />
              <Route path="patrols/*" element={<Navigate to="/dashboard" replace />} />
              <Route path="incidents" element={<Incidents />} />
              <Route path="reports" element={<Reports />} />
              <Route path="profile" element={<Profile />} />
              <Route path="requests" element={<Requests />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
      </LocationTimezoneBoundary>
    </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
