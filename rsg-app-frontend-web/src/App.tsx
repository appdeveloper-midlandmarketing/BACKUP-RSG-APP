import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  getActiveLocationTimeZone,
  initBrowserGpsLocationTimeZone,
  subscribeLocationTimeZone,
} from './utils/timezone';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AppLayout } from './components/layout/AppLayout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Clients } from './pages/Clients';
import { ClientDetails } from './pages/ClientDetails';
import { Branches } from './pages/Branches';
import { Employees } from './pages/Employees';
import { EmployeeDetails } from './pages/EmployeeDetails';
import { Shifts } from './pages/Shifts';
import { ShiftHistory } from './pages/ShiftHistory';
import { Attendance } from './pages/Attendance';
import { Patrol } from './pages/Patrol';
import { Alerts } from './pages/Alerts';
import { LiveMap } from './pages/LiveMap';
import { getPluginRoutes } from './plugins';
import './theme.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error: any) => {
        const status = error?.status ?? error?.response?.status;
        // Never retry client/rate-limit errors (4xx)
        if (typeof status === 'number' && status >= 400 && status < 500) {
          return false;
        }
        return failureCount < 1;
      },
      staleTime: 5000,
    },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg)',
          color: 'var(--color-text-muted)',
        }}
      >
        <div
          style={{
            width: '36px',
            height: '36px',
            border: '3px solid var(--color-border)',
            borderTopColor: 'var(--color-primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
          }}
        />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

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
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <LocationTimezoneBoundary>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Public Login Route */}
              <Route path="/login" element={<Login />} />

              {/* Protected Management Routes */}
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<ErrorBoundary><Dashboard /></ErrorBoundary>} />
                <Route path="clients" element={<ErrorBoundary><Clients /></ErrorBoundary>} />
                <Route path="clients/:id" element={<ErrorBoundary><ClientDetails /></ErrorBoundary>} />
                <Route path="branches" element={<ErrorBoundary><Branches /></ErrorBoundary>} />
                <Route path="employees" element={<ErrorBoundary><Employees /></ErrorBoundary>} />
                <Route path="employees/:id" element={<ErrorBoundary><EmployeeDetails /></ErrorBoundary>} />
                <Route path="shifts" element={<ErrorBoundary><Shifts /></ErrorBoundary>} />
                <Route path="shifts/history" element={<ErrorBoundary><ShiftHistory /></ErrorBoundary>} />
                <Route path="attendance" element={<ErrorBoundary><Attendance /></ErrorBoundary>} />
                <Route path="patrol" element={<ErrorBoundary><Patrol /></ErrorBoundary>} />
                <Route path="alerts" element={<ErrorBoundary><Alerts /></ErrorBoundary>} />
                <Route path="live-map" element={<ErrorBoundary><LiveMap /></ErrorBoundary>} />

                {/* Dynamic Plugin Routes */}
                {getPluginRoutes().map((pluginRoute) => (
                  <Route
                    key={pluginRoute.path}
                    path={pluginRoute.path}
                    element={<ErrorBoundary>{pluginRoute.element}</ErrorBoundary>}
                  />
                ))}
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
        </LocationTimezoneBoundary>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
