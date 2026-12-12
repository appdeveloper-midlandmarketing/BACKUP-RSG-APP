import React, { useState } from 'react';
import { HelpCircle, Lock } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';

export const PeriodStagesHelpLink: React.FC = () => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '12.5px',
          fontWeight: 600,
          color: 'var(--color-info)',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          padding: '2px 4px',
        }}
      >
        <HelpCircle size={13} />
        <span>What do these mean?</span>
      </button>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Pay week stages"
        maxWidth="520px"
        footer={
          <Button variant="primary" size="sm" onClick={() => setOpen(false)}>
            Got it
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13.5px', lineHeight: 1.5 }}>
          <div className="pr-section-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="badge badge-neutral">1. Week running</span>
            </div>
            <p style={{ margin: '4px 0 0', color: 'var(--color-text-muted)' }}>
              The week is still going on. Daily pay updates automatically as guards finish shifts.
              When the week is ready to review, click <strong>Start check</strong>.
            </p>
          </div>

          <div className="pr-section-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="badge badge-info">2. Check</span>
            </div>
            <p style={{ margin: '4px 0 0', color: 'var(--color-text-muted)' }}>
              Review the week&apos;s hours and gross pay, fix any problems, and answer open pay
              queries. Once every item in the checklist is green, click{' '}
              <strong>Approve week</strong>.
            </p>
          </div>

          <div className="pr-section-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                className="badge badge-success"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <Lock size={11} /> 3. Approved
              </span>
            </div>
            <p style={{ margin: '4px 0 0', color: 'var(--color-text-muted)' }}>
              The pay numbers are frozen, ready to export, and the worked hours appear in{' '}
              <strong>Billing</strong> automatically. If you ever need to make a change, click{' '}
              <strong>Reopen week</strong> and record why.
            </p>
          </div>
        </div>
      </Modal>
    </>
  );
};
