import React, { useState, useEffect, useCallback, useRef } from 'react';
import { occurrenceBookApi } from './api';
import type { OccurrenceHandoverTemplate } from './types';
import { CreateHandoverModal } from './CreateHandoverModal';
import { occurrenceStorage } from './storage';

interface HandoverHomeCardProps {
  activeShift?: any;
  currentAttendance?: any;
  lastClockOutEvent?: {
    timestamp: number;
    branchId?: string;
    shiftId?: string | null;
  } | null;
}

export const HandoverHomeCard: React.FC<HandoverHomeCardProps> = ({
  activeShift,
  currentAttendance,
  lastClockOutEvent,
}) => {
  const [activeBranchId, setActiveBranchId] = useState<string>('');
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);
  const [createVisible, setCreateVisible] = useState(false);
  const [templates, setTemplates] = useState<OccurrenceHandoverTemplate[]>([]);
  const lastHandledClockOutRef = useRef<number>(0);

  // Sync branch/shift context directly from HomeScreen props to avoid duplicate API calls
  useEffect(() => {
    const propBranchId =
      currentAttendance?.shift?.branch?.id ||
      currentAttendance?.branch?.id ||
      activeShift?.branch?.id ||
      '';
    const propShiftId =
      currentAttendance?.shift_id ||
      currentAttendance?.shift?.id ||
      activeShift?.id ||
      null;
    if (propBranchId) setActiveBranchId(propBranchId);
    if (propShiftId) setActiveShiftId(propShiftId);
  }, [
    currentAttendance?.shift?.branch?.id,
    currentAttendance?.branch?.id,
    currentAttendance?.shift_id,
    currentAttendance?.shift?.id,
    activeShift?.branch?.id,
    activeShift?.id,
  ]);

  const loadTemplates = useCallback(async () => {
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
  }, []);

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
      loadTemplates();
      setCreateVisible(true);
    }
  }, [lastClockOutEvent, loadTemplates]);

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
