import React from 'react';
import { CheckCircle2, Clock, Lock, Send, XCircle } from 'lucide-react';
import type { CorrectionStatus, TimesheetStatus } from '../types';

export const TimesheetStatusBadge: React.FC<{ status: TimesheetStatus }> = ({ status }) => {
  const configs: Record<
    TimesheetStatus,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    open: {
      label: 'Open',
      className: 'badge badge-neutral',
      icon: <Clock size={12} />,
    },
    submitted: {
      label: 'Submitted',
      className: 'badge badge-info',
      icon: <Send size={12} />,
    },
    approved: {
      label: 'Approved',
      className: 'badge badge-success',
      icon: <CheckCircle2 size={12} />,
    },
    locked: {
      label: 'Locked',
      className: 'badge badge-warning',
      icon: <Lock size={12} />,
    },
  };

  const cfg = configs[status] || configs.open;

  return (
    <span className={cfg.className}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
};

export const CorrectionStatusBadge: React.FC<{ status: CorrectionStatus }> = ({ status }) => {
  const configs: Record<
    CorrectionStatus,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    pending: {
      label: 'Pending',
      className: 'badge badge-warning',
      icon: <Clock size={12} />,
    },
    approved: {
      label: 'Approved',
      className: 'badge badge-success',
      icon: <CheckCircle2 size={12} />,
    },
    rejected: {
      label: 'Rejected',
      className: 'badge badge-danger',
      icon: <XCircle size={12} />,
    },
  };

  const cfg = configs[status] || configs.pending;

  return (
    <span className={cfg.className}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
};
