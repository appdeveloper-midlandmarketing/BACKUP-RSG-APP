import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../services/api';
import { occurrenceBookApi } from './api';
import type { OccurrenceHandoverTemplate } from './types';
import { CreateHandoverModal } from './CreateHandoverModal';
import { occurrenceStorage } from './storage';

interface HandoverHomeCardProps {
  lastClockOutEvent?: {
    timestamp: number;
    branchId?: string;
    shiftId?: string | null;
  } | null;
}

export const HandoverHomeCard: React.FC<HandoverHomeCardProps> = ({
  lastClockOutEvent,
}) => {
  const [activeBranchId, setActiveBranchId] = useState<string>('');
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);
  const [createVisible, setCreateVisible] = useState(false);
  const [templates, setTemplates] = useState<OccurrenceHandoverTemplate[]>([]);
  const lastHandledClockOutRef = useRef<number>(0);

  const loadTemplatesAndContext = useCallback(async () => {
    try {
      let branchId = '';
      let shiftId: string | null = null;
      try {
        const att = await api.getCurrentAttendance();
        const attBranchId = att?.shift?.branch?.id || att?.branch?.id;
        if (attBranchId) {
          branchId = attBranchId;
          shiftId = att.shift_id || null;
        }
      } catch {
        // fallback
      }

      if (!branchId) {
        try {
          const rota = await api.getMyRota();
          if (rota && rota.length > 0 && rota[0].shift?.branch?.id) {
            branchId = rota[0].shift.branch.id;
            shiftId = rota[0].shift.id || null;
          }
        } catch {
          // fallback
        }
      }

      if (branchId) setActiveBranchId(branchId);
      if (shiftId) setActiveShiftId(shiftId);

      try {
        const tmpls = await occurrenceBookApi.getHandoverTemplates();
        if (tmpls && tmpls.length > 0) {
          setTemplates(tmpls);
          await occurrenceStorage.cacheHandoverTemplates(tmpls);
        }
      } catch {
        const cached = await occurrenceStorage.getCachedHandoverTemplates();
        if (cached.length > 0) setTemplates(cached);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadTemplatesAndContext();
  }, [loadTemplatesAndContext]);

  useEffect(() => {
    if (
      lastClockOutEvent &&
      lastClockOutEvent.timestamp > lastHandledClockOutRef.current
    ) {
      lastHandledClockOutRef.current = lastClockOutEvent.timestamp;
      if (lastClockOutEvent.branchId) {
        setActiveBranchId(lastClockOutEvent.branchId);
      }
      if (lastClockOutEvent.shiftId !== undefined) {
        setActiveShiftId(lastClockOutEvent.shiftId);
      }
      setCreateVisible(true);
    }
  }, [lastClockOutEvent]);

  if (!createVisible) {
    return null;
  }

  return (
    <CreateHandoverModal
      visible={createVisible}
      onClose={() => setCreateVisible(false)}
      branchId={activeBranchId}
      shiftId={activeShiftId}
      checklistTemplates={templates}
      onSuccess={() => setCreateVisible(false)}
    />
  );
};
