import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { permissionsApi } from './api';
import type { HalfDayPeriod, PermissionDurationType } from './types';
import { useAuth } from '../../context/AuthContext';
import {
  formatShiftRangeInZone,
  getTodayInZone,
  resolveBranchTimeZone,
} from '../../utils/timezone';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSubmitted: () => void;
  defaultDate?: string;
}

const HOUR_PRESETS = [1, 2, 3, 4];

function addHoursToTime(start: string, hrs: number): string {
  const [h, m] = start.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return start;
  const total = (h * 60 + m + Math.round(hrs * 60)) % (24 * 60);
  const eh = String(Math.floor(total / 60)).padStart(2, '0');
  const em = String(total % 60).padStart(2, '0');
  return `${eh}:${em}`;
}

export const RequestPermissionModal: React.FC<Props> = ({
  visible,
  onClose,
  onSubmitted,
  defaultDate,
}) => {
  const { user } = useAuth();
  const branchTz = useMemo(() => resolveBranchTimeZone(user?.branch), [user?.branch]);
  const today = useMemo(() => getTodayInZone(branchTz), [branchTz]);
  const [durationType, setDurationType] = useState<PermissionDurationType>('hourly');
  const [permissionDate, setPermissionDate] = useState(defaultDate || today);
  const [startTime, setStartTime] = useState('22:00');
  const [hours, setHours] = useState(2);
  const [halfDayPeriod, setHalfDayPeriod] = useState<HalfDayPeriod>('first_half');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible && defaultDate) {
      setPermissionDate(defaultDate);
    }
  }, [visible, defaultDate]);

  const computedEndTime = useMemo(() => {
    const hrs = durationType === 'half_day' ? 4 : hours;
    return addHoursToTime(startTime, hrs);
  }, [durationType, startTime, hours]);

  const handleSubmit = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(permissionDate.trim())) {
      AppAlert.alert('Invalid Date', 'Please enter date as YYYY-MM-DD');
      return;
    }
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(startTime.trim())) {
      AppAlert.alert('Invalid Time', 'Please enter start time as HH:mm (24-hour, e.g. 22:00)');
      return;
    }
    if (reason.trim().length < 3) {
      AppAlert.alert('Reason Required', 'Please enter a brief reason (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const requestId = `perm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await permissionsApi.createRequest({
        duration_type: durationType,
        permission_date: permissionDate.trim(),
        start_time: startTime.trim(),
        end_time: computedEndTime,
        hours: durationType === 'half_day' ? 4 : hours,
        half_day_period: durationType === 'half_day' ? halfDayPeriod : null,
        reason: reason.trim(),
        request_id: requestId,
      });

      setReason('');
      AppAlert.alert(
        'Permission Requested',
        'Same-branch guards have been notified to cover your permission time.'
      );
      onSubmitted();
      onClose();
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to submit permission request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Request Permission</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <MaterialCommunityIcons name="close" size={24} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>Permission Type</Text>
            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.chip, durationType === 'hourly' && styles.chipActive]}
                onPress={() => setDurationType('hourly')}
              >
                <Text style={[styles.chipText, durationType === 'hourly' && styles.chipTextActive]}>
                  Hourly Permission
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.chip, durationType === 'half_day' && styles.chipActive]}
                onPress={() => setDurationType('half_day')}
              >
                <Text style={[styles.chipText, durationType === 'half_day' && styles.chipTextActive]}>
                  Half Day (4h)
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={permissionDate}
              onChangeText={setPermissionDate}
              placeholder="2026-12-05"
              placeholderTextColor={theme.colors.textDim}
            />

            <Text style={styles.label}>Start Time (24h HH:mm)</Text>
            <TextInput
              style={styles.input}
              value={startTime}
              onChangeText={setStartTime}
              placeholder="22:00"
              placeholderTextColor={theme.colors.textDim}
            />

            {durationType === 'hourly' ? (
              <>
                <Text style={styles.label}>Duration (Hours)</Text>
                <View style={styles.row}>
                  {HOUR_PRESETS.map((h) => (
                    <TouchableOpacity
                      key={h}
                      style={[styles.presetBtn, hours === h && styles.chipActive]}
                      onPress={() => setHours(h)}
                    >
                      <Text style={[styles.chipText, hours === h && styles.chipTextActive]}>
                        {h}h
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : (
              <>
                <Text style={styles.label}>Half Day Period</Text>
                <View style={styles.row}>
                  <TouchableOpacity
                    style={[styles.chip, halfDayPeriod === 'first_half' && styles.chipActive]}
                    onPress={() => setHalfDayPeriod('first_half')}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        halfDayPeriod === 'first_half' && styles.chipTextActive,
                      ]}
                    >
                      First Half
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.chip, halfDayPeriod === 'second_half' && styles.chipActive]}
                    onPress={() => setHalfDayPeriod('second_half')}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        halfDayPeriod === 'second_half' && styles.chipTextActive,
                      ]}
                    >
                      Second Half
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            <View style={styles.previewBox}>
              <MaterialCommunityIcons name="clock-outline" size={18} color={theme.colors.primary} />
              <Text style={styles.previewText}>
                Cover Window: {formatShiftRangeInZone(startTime, computedEndTime, branchTz, permissionDate)} ({durationType === 'half_day' ? 4 : hours}h)
              </Text>
            </View>

            <Text style={styles.label}>Reason</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={reason}
              onChangeText={setReason}
              placeholder="Reason for permission..."
              placeholderTextColor={theme.colors.textDim}
              multiline
              numberOfLines={3}
            />

            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={theme.colors.textOnPrimary} />
              ) : (
                <Text style={styles.submitText}>Submit & Notify Branch Guards</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlayDark,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
    marginBottom: 6,
    marginTop: 12,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  chip: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  presetBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  chipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  chipTextActive: {
    color: theme.colors.textOnPrimary,
  },
  input: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: theme.colors.text,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  previewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: 10,
    padding: 12,
    marginTop: 14,
  },
  previewText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  submitBtn: {
    backgroundColor: theme.colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 12,
  },
  submitText: {
    color: theme.colors.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
});
