import React from 'react';
import { Lock } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { Card } from '../../../components/common/Card';

export const PayrollAdminGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  if (user?.role === 'admin') {
    return <>{children}</>;
  }

  return (
    <div style={{ maxWidth: '580px', margin: '48px auto' }}>
      <Card>
        <div style={{ textAlign: 'center', padding: '24px 12px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '16px',
            }}
          >
            <Lock size={28} />
          </div>
          <h2
            style={{
              fontSize: '20px',
              fontWeight: 700,
              color: 'var(--color-text)',
              marginBottom: '8px',
            }}
          >
            Administrator Access Only
          </h2>
          <p style={{ fontSize: '14px', color: 'var(--color-text-muted)', margin: 0 }}>
            Payroll management is restricted to the <strong>admin</strong> role. Your account (
            {user?.role || 'unknown'}) does not have permission to view or manage payroll data.
          </p>
        </div>
      </Card>
    </div>
  );
};
