import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, ArrowRight, CheckCircle2, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { clientApi } from '../api/client';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Logo } from '../components/common/Logo';
import { Modal } from '../components/common/Modal';
import { ErrorBanner } from '../components/common/ErrorBanner';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
        setErrorMessage('Client portal access is currently disabled for your organization.');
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
      setForgotSuccess(res.message || 'If an account matches this email, reset instructions have been sent.');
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
      setResetSuccess(res.message || 'Password has been reset successfully. You may now sign in.');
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
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)',
        padding: '1.5rem',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '440px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-xl)',
          padding: '2.5rem 2rem',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        {/* RSG Logo and Branding */}
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
            }}
          >
            <Logo size={64} alt="RSG Portal" />
          </div>
          <h1
            style={{
              fontSize: '1.5rem',
              fontWeight: 800,
              color: 'var(--color-text)',
              margin: '0 0 0.375rem 0',
              letterSpacing: '-0.02em',
            }}
          >
            Region Security Guarding
          </h1>
          <p
            style={{
              fontSize: '0.875rem',
              color: 'var(--color-text-muted)',
              margin: 0,
            }}
          >
            Client Portal - Secure Partner Access
          </p>
        </div>

        {errorMessage && (
          <ErrorBanner
            message={errorMessage}
            type="error"
            onDismiss={() => setErrorMessage(null)}
          />
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit}>
          <Input
            label="Contact Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="client@company.com"
            icon={<Mail size={16} />}
            autoComplete="email"
            required
          />

          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            icon={<Lock size={16} />}
            autoComplete="current-password"
            required
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              marginBottom: '1.5rem',
              marginTop: '-0.25rem',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setForgotEmail(email);
                setForgotError(null);
                setForgotSuccess(null);
                setIsForgotModalOpen(true);
              }}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--color-primary)',
                fontSize: '0.8125rem',
                cursor: 'pointer',
                fontWeight: 600,
                padding: 0,
              }}
            >
              Forgot password?
            </button>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={loading}
            icon={<ArrowRight size={18} />}
            style={{ width: '100%' }}
          >
            Sign In to Portal
          </Button>
        </form>

        <div
          style={{
            marginTop: '2rem',
            paddingTop: '1.25rem',
            borderTop: '1px solid var(--color-border)',
            textAlign: 'center',
            fontSize: '0.75rem',
            color: 'var(--color-text-dim)',
            lineHeight: 1.5,
          }}
        >
          Protected by Region Security Guarding Access Control.
          <br />
          Strict client data isolation is enforced.
        </div>
      </div>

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
              Enter the primary contact email registered with your client account. If portal access is active, password reset guidance will be provided.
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
