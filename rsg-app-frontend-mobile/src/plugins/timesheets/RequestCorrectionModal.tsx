import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ApiError } from '../../api/client';
import { generateRequestId } from '../../utils/uuid';
import { timesheetsApi } from './api';
import {
  isRetryableTransportOrServerError,
  timesheetsSyncManager,
} from './syncManager';
import type { TimesheetDay, TimesheetStatus } from './types';

interface RequestCorrectionModalProps {
  visible: boolean;
  day: TimesheetDay | null;
  timesheetId: string | null;
  timesheetStatus: TimesheetStatus;
  branchTimezone: string;
  onClose: () => void;
  onSubmittedOnline: () => void;
  onQueuedOffline: (message: string) => void;
}

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const RequestCorrectionModal: React.FC<RequestCorrectionModalProps> = ({
  visible,
  day,
  timesheetId,
  timesheetStatus,
  branchTimezone,
  onClose,
  onSubmittedOnline,
  onQueuedOffline,
}) => {
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [breakMinutes, setBreakMinutes] = useState('0');
  const [reason, setReason] = useState('');
  const [requestId, setRequestId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible && day) {
      const initialIn =
        (day.is_corrected ? day.corrected_check_in : day.actual_check_in) ||
        day.shift_start_time ||
        '08:00';
      const initialOut =
        (day.is_corrected ? day.corrected_check_out : day.actual_check_out) ||
        day.shift_end_time ||
        '16:00';
      setCheckIn(initialIn);
      setCheckOut(initialOut);
      setBreakMinutes(String(day.break_minutes || 0));
      setReason('');
      setRequestId(generateRequestId());
      setErrorMessage(null);
      setIsSubmitting(false);
    }
  }, [visible, day]);

  if (!day) return null;

  const isBlockedStatus = timesheetStatus === 'locked' || timesheetStatus === 'approved';
  const blockedReason =
    timesheetStatus === 'locked'
      ? 'This timesheet is locked by management. Corrections are not allowed unless a manager unlocks the week.'
      : timesheetStatus === 'approved'
        ? 'This timesheet is already approved. Ask a manager to unlock/reopen it before requesting a correction.'
        : null;

  const handleSubmit = async () => {
    if (isSubmitting || isBlockedStatus) return;
    setErrorMessage(null);

    const trimmedIn = checkIn.trim();
    const trimmedOut = checkOut.trim();
    const trimmedReason = reason.trim();
    const parsedBreak = Number(breakMinutes.trim() || '0');

    if (!TIME_REGEX.test(trimmedIn)) {
      setErrorMessage('Check-in time must be in 24h HH:mm format (e.g. 08:00).');
      return;
    }
    if (!TIME_REGEX.test(trimmedOut)) {
      setErrorMessage('Check-out time must be in 24h HH:mm format (e.g. 16:30).');
      return;
    }
    if (!Number.isInteger(parsedBreak) || parsedBreak < 0 || parsedBreak > 480) {
      setErrorMessage('Break minutes must be a whole number between 0 and 480.');
      return;
    }
    if (trimmedReason.length < 3) {
      setErrorMessage('Please enter a reason (at least 3 characters).');
      return;
    }

    const activeRequestId = requestId || generateRequestId();
    setRequestId(activeRequestId);
    setIsSubmitting(true);

    try {
      await timesheetsApi.requestCorrection({
        timesheet_id: timesheetId,
        timesheet_day_id: day.id,
        date: day.work_date,
        requested_check_in: trimmedIn,
        requested_check_out: trimmedOut,
        requested_break_minutes: parsedBreak,
        reason: trimmedReason,
        request_id: activeRequestId,
      });

      onSubmittedOnline();
      onClose();
    } catch (err: any) {
      const status = err instanceof ApiError ? err.status : err?.response?.status ?? 0;
      const realMsg =
        (err instanceof ApiError && err.message) ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to submit correction request.';

      if (isRetryableTransportOrServerError(err)) {
        await timesheetsSyncManager.queueCorrection({
          timesheet_id: timesheetId,
          timesheet_day_id: day.id,
          date: day.work_date,
          shift_name: day.shift_name,
          original_check_in: day.actual_check_in,
          original_check_out: day.actual_check_out,
          requested_check_in: trimmedIn,
          requested_check_out: trimmedOut,
          requested_break_minutes: parsedBreak,
          reason: trimmedReason,
          request_id: activeRequestId,
          last_error: realMsg,
          last_error_status: status,
        });
        onQueuedOffline(
          'Offline or server unavailable. Correction saved as "Pending upload" and will send automatically when connected.'
        );
        onClose();
      } else {
        // 4xx server rejection: show real server error, never retry or queue
        setErrorMessage(realMsg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.header}>
          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle}>Request Correction</Text>
            <Text style={styles.headerSub}>
              {day.work_date} • {branchTimezone}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            disabled={isSubmitting}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close correction modal"
          >
            <MaterialCommunityIcons name="close" size={22} color={theme.colors.ink} />
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <Card style={styles.summaryCard}>
              <Text style={styles.summaryTitle}>
                {day.shift_name || 'Unscheduled Day'}
              </Text>
              <Text style={styles.summaryText}>
                Recorded: {day.actual_check_in || '--:--'} –{' '}
                {day.is_missing_checkout ? 'MISSING CHECK-OUT' : day.actual_check_out || '--:--'}
              </Text>
              <Text style={styles.summaryText}>
                Planned: {day.planned_hours.toFixed(2)}h • Actual: {day.actual_hours.toFixed(2)}h
              </Text>
              <Text style={styles.noteHint}>
                Approved corrections update your timesheet only; original attendance logs stay unchanged.
              </Text>
            </Card>

            {blockedReason && (
              <Card style={styles.lockedCard}>
                <View style={styles.lockedRow}>
                  <MaterialCommunityIcons
                    name="lock"
                    size={20}
                    color={theme.colors.danger}
                  />
                  <Text style={styles.lockedText}>{blockedReason}</Text>
                </View>
              </Card>
            )}

            {errorMessage && (
              <Card style={styles.errorCard}>
                <View style={styles.lockedRow}>
                  <MaterialCommunityIcons
                    name="alert-circle-outline"
                    size={20}
                    color={theme.colors.danger}
                  />
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              </Card>
            )}

            <View style={styles.rowTwo}>
              <View style={styles.halfCol}>
                <Text style={styles.label}>Check-In (HH:mm) *</Text>
                <TextInput
                  style={styles.input}
                  value={checkIn}
                  onChangeText={setCheckIn}
                  placeholder="08:00"
                  placeholderTextColor={theme.colors.textDim}
                  editable={!isBlockedStatus && !isSubmitting}
                  maxLength={5}
                />
              </View>
              <View style={styles.halfCol}>
                <Text style={styles.label}>Check-Out (HH:mm) *</Text>
                <TextInput
                  style={styles.input}
                  value={checkOut}
                  onChangeText={setCheckOut}
                  placeholder="16:30"
                  placeholderTextColor={theme.colors.textDim}
                  editable={!isBlockedStatus && !isSubmitting}
                  maxLength={5}
                />
              </View>
            </View>

            <View style={styles.fieldBlock}>
              <Text style={styles.label}>Extra Break Minutes (optional)</Text>
              <TextInput
                style={styles.input}
                value={breakMinutes}
                onChangeText={setBreakMinutes}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={theme.colors.textDim}
                editable={!isBlockedStatus && !isSubmitting}
              />
            </View>

            <View style={styles.fieldBlock}>
              <Text style={styles.label}>Reason *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={reason}
                onChangeText={setReason}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                placeholder="Explain why the times need correction..."
                placeholderTextColor={theme.colors.textDim}
                editable={!isBlockedStatus && !isSubmitting}
              />
            </View>

            <Button
              title={isSubmitting ? 'Submitting...' : 'Submit Correction Request'}
              size="lg"
              variant="primary"
              isLoading={isSubmitting}
              disabled={isSubmitting || isBlockedStatus}
              onPress={handleSubmit}
              leftIcon={
                <MaterialCommunityIcons
                  name="send-check-outline"
                  size={20}
                  color={theme.colors.textOnPrimary}
                />
              }
              style={styles.submitBtn}
            />

            <Button
              title="Cancel"
              size="lg"
              variant="outline"
              disabled={isSubmitting}
              onPress={onClose}
              style={styles.cancelBtn}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.base,
    paddingVertical: theme.spacing.md,
    backgroundColor: theme.colors.background,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  headerSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.backgroundDarker,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    padding: theme.spacing.base,
    paddingBottom: theme.spacing.xxl,
  },
  summaryCard: {
    marginBottom: theme.spacing.md,
  },
  summaryTitle: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.ink,
    marginBottom: 4,
  },
  summaryText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
    marginBottom: 2,
  },
  noteHint: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    marginTop: 6,
  },
  lockedCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    marginBottom: theme.spacing.md,
  },
  lockedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  lockedText: {
    flex: 1,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    marginBottom: theme.spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  rowTwo: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  halfCol: {
    flex: 1,
  },
  fieldBlock: {
    marginBottom: theme.spacing.md,
  },
  label: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.ink,
    marginBottom: 6,
  },
  input: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    fontSize: theme.typography.fontSizes.base,
    color: theme.colors.text,
    minHeight: theme.touchTargets.minHeight,
  },
  textArea: {
    minHeight: 108,
    paddingTop: theme.spacing.md,
  },
  submitBtn: {
    marginTop: theme.spacing.sm,
  },
  cancelBtn: {
    marginTop: theme.spacing.sm,
  },
});
