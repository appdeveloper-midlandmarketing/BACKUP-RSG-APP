import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Mail, AlertCircle, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import rsgLogo from '/RSG logo.png';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Card } from '../components/common/Card';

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
            'Unable to connect to the RSG Backend API. The server may not be started or is not listening on port 4000.',
          hint: 'Ensure the backend server is running: execute "npm run dev" or "npm start" in the backend directory.',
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
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        backgroundColor: 'var(--color-bg)',
        backgroundImage:
          'radial-gradient(circle at 50% 20%, rgba(235, 5, 5, 0.08) 0%, transparent 60%)',
      }}
    >
      <div style={{ width: '100%', maxWidth: '440px' }}>
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px',
            }}
          >
            <img
              src={rsgLogo}
              alt="RSG Logo"
              style={{
                width: '96px',
                height: '96px',
                objectFit: 'contain',
                borderRadius: 'var(--radius-lg)',
                filter: 'drop-shadow(0 4px 16px rgba(235,5,5,0.35))',
              }}
            />
          </div>
          <h1
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--color-text)',
              letterSpacing: '-0.02em',
              margin: '0 0 6px 0',
            }}
          >
            REGION SECURITY GUARDING
          </h1>
          <p style={{ color: 'var(--color-text-muted)', fontSize: '14px', margin: 0 }}>
            Operational Management Portal
          </p>
        </div>

        <Card style={{ borderTop: '3px solid var(--color-primary)' }}>
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {errorInfo && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  padding: '14px 16px',
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  fontSize: '13px',
                }}
              >
                <div style={{ color: 'var(--color-danger)', marginTop: '2px', flexShrink: 0 }}>
                  {errorInfo.type === 'network' ? <WifiOff size={20} /> : <AlertCircle size={20} />}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                  <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                    {errorInfo.title}
                  </span>
                  <span style={{ color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                    {errorInfo.message}
                  </span>
                  {errorInfo.hint && (
                    <span
                      style={{
                        marginTop: '4px',
                        padding: '6px 8px',
                        backgroundColor: 'var(--color-bg-darker)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px dashed var(--color-border)',
                        color: 'var(--color-warning)',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    >
                      {errorInfo.hint}
                    </span>
                  )}
                </div>
              </div>
            )}

            <Input
              label="Email Address"
              type="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              leftIcon={<Mail size={16} />}
              required
            />

            <Input
              label="Password"
              type="password"
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftIcon={<Lock size={16} />}
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isLoading}
              style={{ width: '100%', marginTop: '6px' }}
            >
              Sign In to Management Portal
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
};
