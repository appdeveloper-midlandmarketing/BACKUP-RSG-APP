import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Lock,
  Mail,
  AlertCircle,
  WifiOff,
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import rsgLogo from '/RSG logo.png';
import './login.css';

interface LoginErrorInfo {
  type: 'network' | 'credentials' | 'suspended' | 'server' | 'general';
  title: string;
  message: string;
  hint?: string;
}

const sanitizeErrorMessage = (msg?: string): string => {
  if (!msg) return '';
  if (
    msg.toLowerCase().includes('prisma') ||
    msg.includes(':\\') ||
    msg.includes('dist/') ||
    msg.includes('dist\\') ||
    msg.includes('node_modules') ||
    msg.includes('findUnique') ||
    msg.includes('invocation in') ||
    msg.includes('does not exist in the current database')
  ) {
    return 'A database error occurred on the server. Please contact an administrator.';
  }
  return msg;
};

export const Login: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorInfo, setErrorInfo] = useState<LoginErrorInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);
    setIsLoading(true);

    const cleanEmail = (email || '').trim().toLowerCase().replace(/\s+/g, '');
    try {
      await login({ email: cleanEmail, password });
      navigate('/dashboard');
    } catch (err: any) {
      const isNetwork =
        err.isNetworkError ||
        err.status === 502 ||
        err.status === 503 ||
        err.status === 504 ||
        err.code === 'NETWORK_ERROR' ||
        err.code === 'SERVER_UNAVAILABLE' ||
        err.message?.includes('502') ||
        err.message?.toLowerCase().includes('failed to fetch') ||
        err.message?.toLowerCase().includes('network');

      const isForbiddenEmployee =
        err.status === 403 &&
        (err.message?.toLowerCase().includes('administrators only') ||
          err.message?.toLowerCase().includes('portal is for administrators'));

      // Only show "Account Suspended" for the real 403 ACCOUNT_SUSPENDED code
      const isSuspended =
        !isForbiddenEmployee &&
        (err.code === 'ACCOUNT_SUSPENDED' ||
          (err.status === 403 && (err.code === 'ACCOUNT_SUSPENDED' || !err.code)));

      const isInvalidCreds =
        err.status === 401 ||
        err.code === 'INVALID_CREDENTIALS';

      const isServerError =
        err.status === 500 ||
        err.code === 'INTERNAL_SERVER_ERROR' ||
        err.code === 'DATABASE_ERROR';

      if (isNetwork) {
        setErrorInfo({
          type: 'network',
          title: 'Backend Unreachable (502 / Network Error)',
          message:
            'Unable to connect to the server. Please try again or contact support.',
          hint: 'Check that the service is running, or contact your administrator.',
        });
      } else if (isForbiddenEmployee) {
        setErrorInfo({
          type: 'suspended',
          title: 'Access Denied',
          message: 'This portal is for administrators only. Please use the mobile app.',
        });
      } else if (isSuspended) {
        setErrorInfo({
          type: 'suspended',
          title: 'Account Suspended (403)',
          message:
            sanitizeErrorMessage(err.message) ||
            'This account is suspended and cannot log in. Please contact administration.',
        });
      } else if (isInvalidCreds) {
        setErrorInfo({
          type: 'credentials',
          title: 'Invalid Credentials (401)',
          message:
            sanitizeErrorMessage(err.message) ||
            'Incorrect email or password. Please verify your credentials.',
        });
      } else if (isServerError) {
        setErrorInfo({
          type: 'server',
          title: 'Database / Server Error (500)',
          message:
            sanitizeErrorMessage(err.message) ||
            'A database or internal server error occurred. Please check server logs or try again later.',
        });
      } else {
        setErrorInfo({
          type: 'general',
          title: `Authentication Error${err.status ? ` (${err.status})` : ''}`,
          message:
            sanitizeErrorMessage(err.message) ||
            'An unexpected error occurred during login. Please try again.',
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="rsg-login-page" data-theme="light">
      {/* Ambient animated white architectural background */}
      <div className="rsg-login-backdrop" aria-hidden="true">
        <div className="rsg-login-grid" />
        <div className="rsg-login-orb rsg-login-orb--primary" />
        <div className="rsg-login-orb rsg-login-orb--secondary" />
        <div className="rsg-login-orb rsg-login-orb--neutral" />
        <div className="rsg-login-orbit-ring rsg-login-orbit-ring--outer" />
        <div className="rsg-login-orbit-ring rsg-login-orbit-ring--inner" />
      </div>

      <main className="rsg-login-shell">
        {/* Brand Header */}
        <div className="rsg-login-brand">
          <div className="rsg-login-logo-stage">
            <span className="rsg-login-logo-pulse" aria-hidden="true" />
            <span
              className="rsg-login-logo-pulse rsg-login-logo-pulse--delayed"
              aria-hidden="true"
            />
            <div className="rsg-login-logo-frame">
              <img src={rsgLogo} alt="Region Security Guarding" className="rsg-login-logo-img" />
            </div>
          </div>

          <div className="rsg-login-portal-pill">
            <span className="rsg-login-status-dot" aria-hidden="true" />
            <span>Management Portal</span>
          </div>

          <h1 className="rsg-login-title">REGION SECURITY GUARDING</h1>
          <p className="rsg-login-subtitle">Operational Management Portal</p>
        </div>

        {/* Sign-In Card */}
        <section className="rsg-login-card" aria-label="Administrator sign in">
          <div className="rsg-login-accent-bar" aria-hidden="true" />

          <div className="rsg-login-card-body">
            <div className="rsg-login-card-header">
              <h2 className="rsg-login-card-heading">Welcome back</h2>
              <p className="rsg-login-card-desc">
                Sign in with your administrator credentials to manage operations.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="rsg-login-form" noValidate={false}>
              {errorInfo && (
                <div className="rsg-login-alert" role="alert" aria-live="polite">
                  <div className="rsg-login-alert-icon" aria-hidden="true">
                    {errorInfo.type === 'network' ? (
                      <WifiOff size={18} />
                    ) : (
                      <AlertCircle size={18} />
                    )}
                  </div>
                  <div className="rsg-login-alert-content">
                    <span className="rsg-login-alert-title">{errorInfo.title}</span>
                    <span className="rsg-login-alert-msg">{errorInfo.message}</span>
                    {errorInfo.hint && (
                      <span className="rsg-login-alert-hint">{errorInfo.hint}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="rsg-login-alert-close"
                    onClick={() => setErrorInfo(null)}
                    aria-label="Dismiss error"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <div className="rsg-login-field rsg-login-field--1">
                <div className="rsg-login-label-row">
                  <label htmlFor="admin-login-email" className="rsg-login-label">
                    Email Address
                  </label>
                </div>
                <div className="rsg-login-input-wrap">
                  <span className="rsg-login-input-icon" aria-hidden="true">
                    <Mail size={17} />
                  </span>
                  <input
                    id="admin-login-email"
                    type="email"
                    className="rsg-login-input"
                    placeholder="name@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    disabled={isLoading}
                    required
                  />
                </div>
              </div>

              <div className="rsg-login-field rsg-login-field--2">
                <div className="rsg-login-label-row">
                  <label htmlFor="admin-login-password" className="rsg-login-label">
                    Password
                  </label>
                </div>
                <div className="rsg-login-input-wrap">
                  <span className="rsg-login-input-icon" aria-hidden="true">
                    <Lock size={17} />
                  </span>
                  <input
                    id="admin-login-password"
                    type={showPassword ? 'text' : 'password'}
                    className="rsg-login-input rsg-login-input--with-toggle"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    disabled={isLoading}
                    required
                  />
                  <button
                    type="button"
                    className="rsg-login-toggle-pw"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    tabIndex={0}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="rsg-login-submit"
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <span className="rsg-login-spinner" aria-hidden="true" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Management Portal</span>
                    <span className="rsg-login-submit-arrow" aria-hidden="true">
                      <ArrowRight size={18} />
                    </span>
                  </>
                )}
              </button>
            </form>

            <div className="rsg-login-card-footer">
              <ShieldCheck
                size={15}
                className="rsg-login-card-footer-icon"
                aria-hidden="true"
              />
              <span>
                Protected by Region Security Guarding Access Control.
                <br />
                Role-based operational access is enforced.
              </span>
            </div>
          </div>
        </section>

        {/* Bottom Trust Indicators */}
        <footer className="rsg-login-trust-strip" aria-label="Security highlights">
          <span className="rsg-login-trust-item">Encrypted Session</span>
          <span className="rsg-login-trust-sep" aria-hidden="true" />
          <span className="rsg-login-trust-item">Role-Based Access</span>
          <span className="rsg-login-trust-sep" aria-hidden="true" />
          <span className="rsg-login-trust-item">24/7 Operations</span>
        </footer>
      </main>
    </div>
  );
};
