import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Mail,
  Lock,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  AlertCircle,
  Eye,
  EyeOff,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { clientApi } from '../api/client';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Logo } from '../components/common/Logo';
import { Modal } from '../components/common/Modal';
import { ErrorBanner } from '../components/common/ErrorBanner';
import './login.css';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Forgot password state
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);

  // Reset password state (triggered via /reset-password?token=...)
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetConfirmVal, setResetConfirmVal] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    const tokenParam = searchParams.get('token');
    if (tokenParam) {
      setResetToken(tokenParam);
      setIsResetModalOpen(true);
    }
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email and password.');
      return;
    }

    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err: any) {
      const code = err.code || '';
      if (code === 'ACCOUNT_INACTIVE') {
        setErrorMessage('Your account is currently inactive. Please contact support.');
      } else if (code === 'ACCOUNT_ARCHIVED') {
        setErrorMessage('Your account has been archived. Access is restricted.');
      } else if (code === 'PORTAL_ACCESS_DISABLED') {
        setErrorMessage('Client portal access is currently disabled for your organisation.');
      } else if (code === 'INVALID_CREDENTIALS') {
        setErrorMessage('Invalid contact email or password. Please verify and try again.');
      } else {
        setErrorMessage(err.message || 'Login failed. Please try again or contact support.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotSuccess(null);

    if (!forgotEmail.trim()) {
      setForgotError('Please enter your contact email address.');
      return;
    }

    setForgotLoading(true);
    try {
      const res = await clientApi.forgotPassword(forgotEmail.trim());
      setForgotSuccess(
        res.message || 'If an account matches this email, reset instructions have been sent.'
      );
    } catch (err: any) {
      setForgotError(err.message || 'Unable to process reset request at this time.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSuccess(null);

    if (!resetToken.trim()) {
      setResetError('Reset token is required.');
      return;
    }
    if (resetPasswordVal.length < 6) {
      setResetError('New password must be at least 6 characters.');
      return;
    }
    if (resetPasswordVal !== resetConfirmVal) {
      setResetError('Passwords do not match.');
      return;
    }

    setResetLoading(true);
    try {
      const res = await clientApi.resetPassword(resetToken.trim(), resetPasswordVal);
      setResetSuccess(
        res.message || 'Password has been reset successfully. You may now sign in.'
      );
      setResetPasswordVal('');
      setResetConfirmVal('');
      setSearchParams({}, { replace: true });
    } catch (err: any) {
      setResetError(err.message || 'Invalid or expired reset token.');
    } finally {
      setResetLoading(false);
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
              <Logo size={52} alt="Region Security Guarding" className="rsg-login-logo-img" />
            </div>
          </div>

          <div className="rsg-login-portal-pill">
            <span className="rsg-login-status-dot" aria-hidden="true" />
            <span>Client Portal</span>
          </div>

          <h1 className="rsg-login-title">REGION SECURITY GUARDING</h1>
          <p className="rsg-login-subtitle">Client Portal — Secure Partner Access</p>
        </div>

        {/* Sign-In Card */}
        <section className="rsg-login-card" aria-label="Client partner sign in">
          <div className="rsg-login-accent-bar" aria-hidden="true" />

          <div className="rsg-login-card-body">
            <div className="rsg-login-card-header">
              <h2 className="rsg-login-card-heading">Welcome back</h2>
              <p className="rsg-login-card-desc">
                Sign in with your partner credentials to view live site security.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="rsg-login-form">
              {errorMessage && (
                <div className="rsg-login-alert" role="alert" aria-live="polite">
                  <div className="rsg-login-alert-icon" aria-hidden="true">
                    <AlertCircle size={18} />
                  </div>
                  <div className="rsg-login-alert-content">
                    <span className="rsg-login-alert-title">Sign In Failed</span>
                    <span className="rsg-login-alert-msg">{errorMessage}</span>
                  </div>
                  <button
                    type="button"
                    className="rsg-login-alert-close"
                    onClick={() => setErrorMessage(null)}
                    aria-label="Dismiss error"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <div className="rsg-login-field rsg-login-field--1">
                <div className="rsg-login-label-row">
                  <label htmlFor="client-login-email" className="rsg-login-label">
                    Contact Email
                  </label>
                </div>
                <div className="rsg-login-input-wrap">
                  <span className="rsg-login-input-icon" aria-hidden="true">
                    <Mail size={17} />
                  </span>
                  <input
                    id="client-login-email"
                    type="email"
                    className="rsg-login-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="client@company.com"
                    autoComplete="email"
                    disabled={loading}
                    required
                  />
                </div>
              </div>

              <div className="rsg-login-field rsg-login-field--2">
                <div className="rsg-login-label-row">
                  <label htmlFor="client-login-password" className="rsg-login-label">
                    Password
                  </label>
                  <button
                    type="button"
                    className="rsg-login-link-btn"
                    onClick={() => {
                      setForgotEmail(email);
                      setForgotError(null);
                      setForgotSuccess(null);
                      setIsForgotModalOpen(true);
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="rsg-login-input-wrap">
                  <span className="rsg-login-input-icon" aria-hidden="true">
                    <Lock size={17} />
                  </span>
                  <input
                    id="client-login-password"
                    type={showPassword ? 'text' : 'password'}
                    className="rsg-login-input rsg-login-input--with-toggle"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    disabled={loading}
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
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="rsg-login-spinner" aria-hidden="true" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Client Portal</span>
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
                Strict client data isolation is enforced.
              </span>
            </div>
          </div>
        </section>

        {/* Bottom Trust Indicators */}
        <footer className="rsg-login-trust-strip" aria-label="Security highlights">
          <span className="rsg-login-trust-item">Encrypted Session</span>
          <span className="rsg-login-trust-sep" aria-hidden="true" />
          <span className="rsg-login-trust-item">Isolated Partner Data</span>
          <span className="rsg-login-trust-sep" aria-hidden="true" />
          <span className="rsg-login-trust-item">24/7 Operations</span>
        </footer>
      </main>

      {/* Forgot Password Modal */}
      <Modal
        isOpen={isForgotModalOpen}
        onClose={() => setIsForgotModalOpen(false)}
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.625rem' }}>
            <Logo size={26} alt="RSG Portal" />
            <span>Reset Client Password</span>
          </span>
        }
      >
        {forgotSuccess ? (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <CheckCircle2
              size={48}
              color="var(--color-success)"
              style={{ marginBottom: '1rem' }}
            />
            <h4 style={{ margin: '0 0 0.5rem 0', color: 'var(--color-text)' }}>
              Request Received
            </h4>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
              {forgotSuccess}
            </p>
            <Button
              variant="secondary"
              onClick={() => setIsForgotModalOpen(false)}
              style={{ marginTop: '1.25rem' }}
            >
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={handleForgotPassword}>
            <p
              style={{
                fontSize: '0.875rem',
                color: 'var(--color-text-muted)',
                marginTop: 0,
                marginBottom: '1.25rem',
                lineHeight: 1.5,
              }}
            >
              Enter the primary contact email registered with your client account. If portal access
              is active, password reset guidance will be provided.
            </p>

            {forgotError && (
              <ErrorBanner
                message={forgotError}
                type="error"
                onDismiss={() => setForgotError(null)}
              />
            )}

            <Input
              label="Contact Email"
              type="email"
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              placeholder="client@company.com"
              icon={<Mail size={16} />}
              required
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.75rem',
                marginTop: '1.5rem',
              }}
            >
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsForgotModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={forgotLoading}>
                Send Reset Link
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Complete Password Reset Modal */}
      <Modal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.625rem' }}>
            <Logo size={26} alt="RSG Portal" />
            <span>Set New Client Password</span>
          </span>
        }
      >
        {resetSuccess ? (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <CheckCircle2
              size={48}
              color="var(--color-success)"
              style={{ marginBottom: '1rem' }}
            />
            <h4 style={{ margin: '0 0 0.5rem 0', color: 'var(--color-text)' }}>
              Password Updated
            </h4>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
              {resetSuccess}
            </p>
            <Button
              variant="primary"
              onClick={() => {
                setIsResetModalOpen(false);
                navigate('/login', { replace: true });
              }}
              style={{ marginTop: '1.25rem' }}
            >
              Return to Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleResetPassword}>
            {resetError && (
              <ErrorBanner
                message={resetError}
                type="error"
                onDismiss={() => setResetError(null)}
              />
            )}

            <Input
              label="Reset Token"
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              placeholder="Paste reset token"
              icon={<KeyRound size={16} />}
              required
            />

            <Input
              label="New Password"
              type="password"
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              placeholder="Minimum 6 characters"
              icon={<Lock size={16} />}
              required
            />

            <Input
              label="Confirm New Password"
              type="password"
              value={resetConfirmVal}
              onChange={(e) => setResetConfirmVal(e.target.value)}
              placeholder="Re-enter new password"
              icon={<Lock size={16} />}
              required
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.75rem',
                marginTop: '1.5rem',
              }}
            >
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsResetModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={resetLoading}>
                Reset Password
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
