import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActiveWelfareCheck } from './types';
import { theme } from '../../theme';
import { formatTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface WelfareFullScreenModalProps {
  visible: boolean;
  activeCheck: ActiveWelfareCheck | null;
  branchTimeZone?: string | null;
  remainingSeconds: number;
  isSubmitting: boolean;
  successMessage: string | null;
  errorMessage: string | null;
  onConfirmSafe: () => void;
  onDismiss?: () => void;
}

export const WelfareFullScreenModal: React.FC<WelfareFullScreenModalProps> = ({
  visible,
  activeCheck,
  branchTimeZone,
  remainingSeconds,
  isSubmitting,
  successMessage,
  errorMessage,
  onConfirmSafe,
  onDismiss,
}) => {
  if (!visible || !activeCheck) return null;

  const resolvedTz = resolveBranchTimeZone(activeCheck, branchTimeZone);
  const scheduledDisplay = activeCheck.scheduled_time
    ? formatTimeInZone(activeCheck.scheduled_time, resolvedTz)
    : null;

  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const isUrgent = remainingSeconds <= 300; // 5 minutes or less

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={() => {
        // Modal is mandatory safety protocol while check is pending
        if (successMessage && onDismiss) {
          onDismiss();
        }
      }}
    >
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.container}>
          {/* Header Badge */}
          <View style={styles.header}>
            <View style={[styles.pulseIconWrap, isUrgent && styles.pulseIconWrapUrgent]}>
              <Ionicons
                name="heart"
                size={40}
                color={isUrgent ? '#eb0505' : theme.colors.primary}
              />
            </View>
            <Text style={styles.title}>WELFARE SAFETY CHECK</Text>
            <Text style={styles.subtitle}>
              Officer Safety Protocol — Please confirm your safety on duty
            </Text>
          </View>

          {/* Details Card */}
          <View style={styles.card}>
            <View style={styles.cardRow}>
              <Text style={styles.label}>Shift:</Text>
              <Text style={styles.value} numberOfLines={1}>
                {activeCheck.shift_name}
              </Text>
            </View>
            <View style={styles.cardRow}>
              <Text style={styles.label}>Branch:</Text>
              <Text style={styles.value} numberOfLines={1}>
                {activeCheck.branch_name}
              </Text>
            </View>
            {scheduledDisplay && scheduledDisplay !== '—' && (
              <View style={styles.cardRow}>
                <Text style={styles.label}>Scheduled:</Text>
                <Text style={styles.value} numberOfLines={1}>
                  {scheduledDisplay}
                </Text>
              </View>
            )}
          </View>

          {/* Countdown Clock Display */}
          <View style={[styles.timerBox, isUrgent && styles.timerBoxUrgent]}>
            <Text style={styles.timerLabel}>
              {isUrgent ? 'URGENT: TIME REMAINING' : 'RESPONSE WINDOW'}
            </Text>
            <Text style={[styles.timerDigits, isUrgent && styles.timerDigitsUrgent]}>
              {timeFormatted}
            </Text>
            <Text style={styles.timerHint}>
              {isUrgent
                ? 'High-priority alert escalates to a manager in under 5 mins'
                : '10-minute automated verification window'}
            </Text>
          </View>

          {/* Error Banner */}
          {errorMessage ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color="#eb0505" />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {/* Success Banner */}
          {successMessage ? (
            <View style={styles.successBox}>
              <Ionicons name="checkmark-circle" size={28} color="#059669" />
              <Text style={styles.successText}>{successMessage}</Text>
              {onDismiss && (
                <TouchableOpacity style={styles.dismissButton} onPress={onDismiss}>
                  <Text style={styles.dismissButtonText}>Done</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            /* Big Green "I AM SAFE" Button */
            <View style={styles.actionSection}>
              <TouchableOpacity
                style={[styles.bigGreenButton, isSubmitting && styles.bigGreenButtonDisabled]}
                onPress={onConfirmSafe}
                disabled={isSubmitting}
                activeOpacity={0.85}
              >
                {isSubmitting ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color="#ffffff" />
                    <Text style={styles.bigGreenButtonText}>Verifying Location...</Text>
                  </View>
                ) : (
                  <View style={styles.loadingRow}>
                    <Ionicons name="checkmark-circle" size={28} color="#ffffff" />
                    <Text style={styles.bigGreenButtonText}>I AM SAFE</Text>
                  </View>
                )}
              </TouchableOpacity>
              <Text style={styles.gpsHint}>
                Records GPS location and timestamp to confirm safety
              </Text>
            </View>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#333333',
  },
  container: {
    flex: 1,
    backgroundColor: '#333333',
    paddingHorizontal: 24,
    paddingVertical: 20,
    justifyContent: 'space-between',
  },
  header: {
    alignItems: 'center',
    marginTop: Platform.OS === 'android' ? 20 : 10,
  },
  pulseIconWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(235, 5, 5, 0.15)',
    borderWidth: 2,
    borderColor: '#eb0505',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  pulseIconWrapUrgent: {
    backgroundColor: 'rgba(235, 5, 5, 0.25)',
    borderColor: '#eb0505',
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: '#bdbdbd',
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 16,
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#3d3d3d',
    borderWidth: 1,
    borderColor: '#4a4a4a',
    borderRadius: 12,
    padding: 16,
    gap: 8,
  },
  cardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: 13,
    color: '#bdbdbd',
    fontWeight: '600',
  },
  value: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  timerBox: {
    backgroundColor: '#3d3d3d',
    borderWidth: 2,
    borderColor: '#4a4a4a',
    borderRadius: 16,
    paddingVertical: 24,
    alignItems: 'center',
  },
  timerBoxUrgent: {
    borderColor: '#eb0505',
    backgroundColor: 'rgba(235, 5, 5, 0.12)',
  },
  timerLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#bdbdbd',
    letterSpacing: 1,
  },
  timerDigits: {
    fontSize: 48,
    fontWeight: '900',
    color: '#ffffff',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginVertical: 4,
  },
  timerDigitsUrgent: {
    color: '#eb0505',
  },
  timerHint: {
    fontSize: 12,
    color: '#bdbdbd',
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(235, 5, 5, 0.15)',
    borderWidth: 1,
    borderColor: '#eb0505',
    borderRadius: 8,
    padding: 12,
  },
  errorText: {
    fontSize: 13,
    color: '#ffffff',
    flex: 1,
  },
  successBox: {
    alignItems: 'center',
    backgroundColor: 'rgba(5, 150, 105, 0.18)',
    borderWidth: 1,
    borderColor: '#059669',
    borderRadius: 14,
    padding: 20,
    gap: 10,
  },
  successText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
  },
  dismissButton: {
    backgroundColor: '#059669',
    paddingHorizontal: 28,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 6,
  },
  dismissButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  actionSection: {
    gap: 10,
    marginBottom: Platform.OS === 'android' ? 12 : 0,
  },
  bigGreenButton: {
    backgroundColor: '#059669',
    height: 62,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  bigGreenButtonDisabled: {
    opacity: 0.65,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bigGreenButtonText: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  gpsHint: {
    fontSize: 11,
    color: '#bdbdbd',
    textAlign: 'center',
  },
});
