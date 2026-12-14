import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Shift } from '../../types/shift';
import {
  formatCountdown,
  useWelfareCheck,
  welfareController,
} from './useWelfareCheck';

interface WelfareCountdownBadgeProps {
  isClockedIn: boolean;
  activeShift?: Shift | null;
  currentAttendance?: any | null;
}

export const WelfareCountdownBadge: React.FC<WelfareCountdownBadgeProps> = ({
  isClockedIn,
  activeShift,
  currentAttendance,
}) => {
  const welfare = useWelfareCheck();
  const pulseAnim = useRef(new Animated.Value(1)).current;

  const activeShiftId = activeShift?.id ?? null;
  const attendanceId = currentAttendance?.id ?? null;
  const attendanceCheckInAt = currentAttendance?.check_in_at ?? null;
  const attendanceShiftId = currentAttendance?.shift_id ?? currentAttendance?.shift?.id ?? null;

  useEffect(() => {
    welfareController.syncDutyContext({
      isClockedIn,
      activeShift: activeShift ?? null,
      currentAttendance: currentAttendance ?? null,
    });
    // Depend on stable primitive identifiers rather than fresh object references from re-fetches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClockedIn, activeShiftId, attendanceId, attendanceCheckInAt, attendanceShiftId]);

  const isDue = Boolean(isClockedIn && welfare.activeCheck && welfare.activeCheck.status === 'pending');

  // Subtle pulse animation when welfare check is due and unanswered (red badge)
  useEffect(() => {
    if (!isDue) {
      pulseAnim.setValue(1);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.04,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();

    return () => {
      loop.stop();
    };
  }, [isDue, pulseAnim]);

  const isPendingSync = Boolean(isClockedIn && !isDue && welfare.pendingOffline);
  const isWelfareDisabled = Boolean(
    isClockedIn && !isDue && welfare.settings && !welfare.settings.enabled
  );

  const timerText = !isClockedIn
    ? '00:00'
    : isDue
      ? formatCountdown(welfare.remainingSeconds)
      : !welfare.settings
        ? '--:--'
        : isWelfareDisabled
          ? 'OFF'
          : formatCountdown(welfare.nextCheckSeconds);

  const badgeStyle = isDue
    ? styles.badgeDue
    : isPendingSync
      ? styles.badgeWarning
      : isClockedIn
        ? styles.badgeSafe
        : styles.badgeStandby;

  const iconColor = isDue
    ? theme.colors.textOnPrimary
    : isPendingSync
      ? theme.colors.warning
      : theme.colors.textOnPrimary;

  const textColor = isDue
    ? theme.colors.textOnPrimary
    : isPendingSync
      ? theme.colors.warning
      : theme.colors.textOnPrimary;

  const dotColor = isDue
    ? theme.colors.textOnPrimary
    : isPendingSync
      ? theme.colors.warning
      : theme.colors.textOnPrimary;

  const iconName: keyof typeof MaterialCommunityIcons.glyphMap = !isClockedIn
    ? 'shield-check-outline'
    : 'shield-check';

  return (
    <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
      <Pressable
        onPress={() => {
          if (isDue) {
            welfareController.reopenBanner();
          } else if (isPendingSync) {
            welfareController.retryOfflineSync();
          }
        }}
        style={({ pressed }) => [
          styles.badge,
          badgeStyle,
          pressed && isDue && styles.badgePressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={
          isDue
            ? `Welfare check due, ${timerText} remaining`
            : isClockedIn
              ? `Welfare check countdown ${timerText}`
              : 'Welfare check standby'
        }
      >
        <View style={[styles.iconWrap, isDue && styles.iconWrapDue]}>
          <MaterialCommunityIcons name={iconName} size={14} color={iconColor} />
        </View>

        <Text style={[styles.labelText, { color: textColor }]}>
          {isDue ? 'WELFARE' : isClockedIn ? 'WELFARE CHECK' : 'WELFARE CHECK'}
        </Text>

        <View style={[styles.dividerDot, { backgroundColor: dotColor }]} />

        <Text style={[styles.timerText, { color: textColor }]}>
          {timerText}
        </Text>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    gap: 5,
  },
  badgeSafe: {
    backgroundColor: theme.colors.welfareBadgeBg,
    borderColor: theme.colors.welfareBadgeBg,
    shadowColor: theme.colors.welfareBadgeBg,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.32,
    shadowRadius: 6,
    elevation: 4,
  },
  badgeDue: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primaryHover,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 5,
  },
  badgeWarning: {
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    shadowColor: theme.colors.warning,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
  },
  badgeStandby: {
    backgroundColor: theme.colors.welfareBadgeBg,
    borderColor: theme.colors.welfareBadgeBg,
    shadowColor: theme.colors.welfareBadgeBg,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.32,
    shadowRadius: 6,
    elevation: 4,
  },
  badgePressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapDue: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 10,
    padding: 2,
  },
  labelText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  dividerDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    opacity: 0.65,
  },
  timerText: {
    fontSize: 12,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.4,
  },
});
