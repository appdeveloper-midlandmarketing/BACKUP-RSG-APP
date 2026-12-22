import React, { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Settings, CheckCircle2 } from 'lucide-react';
import { api } from '../../../api/client';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Input } from '../../../components/common/Input';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { welfareApi } from '../api';

interface ShiftWelfareSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShiftWelfareSettingsModal: React.FC<ShiftWelfareSettingsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [intervalMinutes, setIntervalMinutes] = useState('60');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const { data: shiftsData, isLoading: shiftsLoading } = useQuery({
    queryKey: ['welfareModalShifts'],
    queryFn: () => api.getShifts({ is_active: true }),
    enabled: isOpen,
  });

  const shifts = shiftsData?.items ?? [];

  useEffect(() => {
    if (isOpen && !selectedShiftId && shifts.length > 0) {
      setSelectedShiftId(shifts[0].id);
    }
  }, [isOpen, selectedShiftId, shifts]);

  const { data: shiftSettings, isFetching: settingsLoading } = useQuery({
    queryKey: ['shiftWelfareSettings', selectedShiftId],
    queryFn: () => welfareApi.getShiftSettings(selectedShiftId),
    enabled: isOpen && Boolean(selectedShiftId),
  });

  useEffect(() => {
    if (shiftSettings) {
      setEnabled(Boolean(shiftSettings.enabled));
      setIntervalMinutes(String(shiftSettings.interval_minutes || 60));
      setFormError(null);
      setSavedBanner(null);
    }
  }, [shiftSettings]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const parsed = Number(intervalMinutes);
      if (!Number.isInteger(parsed) || parsed < 5 || parsed > 720) {
        throw new Error('Interval must be a whole number between 5 and 720 minutes.');
      }
      return welfareApi.updateShiftSettings(selectedShiftId, {
        enabled,
        interval_minutes: parsed,
      });
    },
    onSuccess: (updated) => {
      setFormError(null);
      setSavedBanner(
        updated.enabled
          ? `Saved: checks every ${updated.interval_minutes} minutes.`
          : 'Saved: welfare checks disabled for this shift.'
      );
    },
    onError: (err: any) => {
      setSavedBanner(null);
      setFormError(err?.message || 'Failed to save shift welfare settings.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShiftId) return;
    setFormError(null);
    setSavedBanner(null);
    saveMutation.mutate();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Settings size={18} style={{ color: 'var(--color-primary)' }} />
          <span>Configure Shift Welfare Intervals</span>
        </div>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <ErrorBanner message={formError} />

        {savedBanner && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid var(--color-success)',
              color: 'var(--color-success)',
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <CheckCircle2 size={16} />
            <span>{savedBanner}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
            Select Shift
          </label>
          <select
            value={selectedShiftId}
            onChange={(e) => setSelectedShiftId(e.target.value)}
            disabled={shiftsLoading}
            style={{
              height: '38px',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text)',
              padding: '0 10px',
              fontSize: '13px',
            }}
          >
            {shifts.map((s: any) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.start_time} - {s.end_time})
              </option>
            ))}
          </select>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 12px',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <label
            htmlFor="modalWelfareEnabled"
            style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)', cursor: 'pointer' }}
          >
            Enable Welfare Checks for Shift
          </label>
          <input
            id="modalWelfareEnabled"
            type="checkbox"
            checked={enabled}
            disabled={settingsLoading}
            onChange={(e) => setEnabled(e.target.checked)}
            style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
          />
        </div>

        <Input
          label="Check Interval (Minutes, 5–720)"
          type="number"
          min="5"
          max="720"
          value={intervalMinutes}
          onChange={(e) => setIntervalMinutes(e.target.value)}
          disabled={!enabled || settingsLoading}
          required
        />

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={saveMutation.isPending}
            disabled={!selectedShiftId || settingsLoading}
          >
            Save Interval
          </Button>
        </div>
      </form>
    </Modal>
  );
};
