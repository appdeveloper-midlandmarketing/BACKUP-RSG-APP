import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Animated,
  Easing,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Button } from '../common/Button';
import { Shift } from '../../types/shift';
import {
  LocationSnapshot,
  GeofenceCheckResult,
  LocationErrorType,
} from '../../services/location';
import { formatShiftRangeInZone, resolveBranchTimeZone } from '../../utils/timezone';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface ShiftGpsCardProps {
  shift: Shift;
  branch?: {
    name: string;
    radius_m: number;
    timezone?: string | null;
    timeZone?: string | null;
    timeZoneLabel?: string | null;
  } | null;
  isClockedIn: boolean;
  locationSnapshot: LocationSnapshot | null;
  geofenceResult: GeofenceCheckResult | null;
  locationError: string | null;
  locationErrorType: LocationErrorType | null;
  isRefreshingGps: boolean;
  onRefreshGps: () => void;
  onOpenLocationSettings: () => void;
}

/**
 * Modern High-Contrast Geofence Range Meter Card.
 * Designed with a sleek dark capsule, glowing status badge,
 * spinning refresh indicator, and bottom-mounted range meter bar.
 */
export const ShiftGpsCard: React.FC<ShiftGpsCardProps> = ({
  shift,
  branch,
  isClockedIn,
  locationSnapshot,
  geofenceResult,
  locationError,
  locationErrorType,
  isRefreshingGps,
  onRefreshGps,
  onOpenLocationSettings,
}) => {
  const entranceOpacity = useRef(new Animated.Value(0)).current;
  const entranceTranslateY = useRef(new Animated.Value(10)).current;
  const liveDotPulse = useRef(new Animated.Value(1)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  const isWithinGeofence = Boolean(geofenceResult?.isWithinGeofence);
  const distanceMeters = geofenceResult?.distanceMeters;
  const maxRadius = branch?.radius_m ?? 150;

  // Smooth card entrance on mount
  useEffect(() => {
    Animated.parallel([
      Animated.timing(entranceOpacity, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(entranceTranslateY, {
        toValue: 0,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  }, [entranceOpacity, entranceTranslateY]);

  // Subtle live dot pulse on GPS indicator
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(liveDotPulse, {
          toValue: 0.35,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(liveDotPulse, {
          toValue: 1,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [liveDotPulse]);

  // Spinning refresh icon while acquiring GPS fix
  useEffect(() => {
    if (!isRefreshingGps) {
      spinAnim.stopAnimation();
      spinAnim.setValue(0);
      return;
    }

    spinAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 850,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [isRefreshingGps, spinAnim]);

  // Animate geofence proximity bar whenever distance updates
  useEffect(() => {
    let targetRatio = 0.12;
    if (!locationError && typeof distanceMeters === 'number' && maxRadius > 0) {
      if (isWithinGeofence) {
        // Inside geofence: high proximity (75% to 100% full as you get closer to 0m)
        const closeness = Math.max(0, 1 - distanceMeters / maxRadius);
        targetRatio = 0.75 + closeness * 0.25;
      } else {
        // Outside geofence: closer to boundary increases bar from 12% up to 65%
        const excessDistance = Math.max(0, distanceMeters - maxRadius);
        const outsideFactor = Math.max(0, 1 - excessDistance / (maxRadius * 2));
        targetRatio = 0.12 + outsideFactor * 0.53;
      }
    } else if (isWithinGeofence) {
      targetRatio = 1;
    }

    Animated.timing(progressAnim, {
      toValue: targetRatio,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [distanceMeters, maxRadius, locationError, isWithinGeofence, progressAnim]);

  const statusColor = locationError
    ? theme.colors.danger
    : !locationSnapshot
      ? theme.colors.warning
      : isWithinGeofence
        ? theme.colors.success
        : theme.colors.danger;

  const statusTextColor = locationError
    ? theme.colors.geoCardOutOfRangeText
    : !locationSnapshot
      ? theme.colors.geoCardGpsLocatingText
      : isWithinGeofence
        ? theme.colors.geoCardInRangeText
        : theme.colors.geoCardOutOfRangeText;

  const statusLabel = locationError
    ? 'GPS Issue'
    : !locationSnapshot
      ? 'Locating'
      : isWithinGeofence
        ? 'In Range'
        : 'Out of Range';

  const gpsPillStyle = locationError
    ? {
        bg: theme.colors.geoCardGpsErrorBg,
        dot: theme.colors.danger,
        text: theme.colors.geoCardGpsErrorText,
        label: 'GPS Issue',
      }
    : !locationSnapshot
      ? {
          bg: theme.colors.geoCardGpsLocatingBg,
          dot: theme.colors.warning,
          text: theme.colors.geoCardGpsLocatingText,
          label: 'Locating',
        }
      : {
          bg: theme.colors.geoCardGpsLiveBg,
          dot: theme.colors.geoCardGpsLiveDot,
          text: theme.colors.geoCardGpsLiveText,
          label: 'GPS Live',
        };

  const formatDistanceDisplay = (meters?: number) => {
    if (typeof meters !== 'number' || isNaN(meters)) return '...';
    if (meters >= 1000) {
      const km = meters / 1000;
      return `${km.toLocaleString(undefined, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })} km`;
    }
    return `${Math.round(meters)} m`;
  };

  const spinRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['12%', '100%'],
  });

  const branchName = branch?.name ?? 'HOMES';
  const branchTz = resolveBranchTimeZone(shift, branch);
  const shiftWindowLabel = formatShiftRangeInZone(shift.start_time, shift.end_time, branchTz);

  return (
    <Animated.View
      style={{
        opacity: entranceOpacity,
        transform: [{ translateY: entranceTranslateY }],
      }}
    >
      <View style={styles.cardContainer}>
        {/* Top Header Row: Rounded-Square Pin + Divider + Shift Details + GPS Live Pill */}
        <View style={styles.topRow}>
          <View style={styles.pinSquare}>
            <MaterialCommunityIcons
              name="map-marker"
              size={20}
              color={theme.colors.geoCardPinIcon}
            />
          </View>

          <View style={styles.headerDivider} />

          {/* Shift Name and Branch · Time Window */}
          <View style={styles.shiftDetails}>
            <Text style={styles.shiftTitle} numberOfLines={1}>
              {shift.name}
            </Text>
            <Text style={styles.shiftSubtitle} numberOfLines={1}>
              {branchName} · {shiftWindowLabel}
            </Text>
          </View>

          {/* GPS Status Pill */}
          <View style={[styles.gpsPill, { backgroundColor: gpsPillStyle.bg }]}>
            <Animated.View
              style={[
                styles.gpsDot,
                {
                  backgroundColor: gpsPillStyle.dot,
                  opacity: liveDotPulse,
                },
              ]}
            />
            <Text style={[styles.gpsText, { color: gpsPillStyle.text }]}>
              {gpsPillStyle.label}
            </Text>
          </View>
        </View>

        {/* Inset Geofence Range Capsule */}
        <View style={styles.insetCapsule}>
          {locationError ? (
            <>
              <View style={styles.statusSection}>
                <View style={[styles.statusCircle, { backgroundColor: statusColor }]}>
                  <MaterialCommunityIcons
                    name="crosshairs-off"
                    size={16}
                    color={theme.colors.geoCardActionBtnIcon}
                  />
                </View>
                <View style={styles.errorTextCol}>
                  <Text style={[styles.statusLabelText, { color: statusTextColor }]}>
                    {statusLabel}
                  </Text>
                  <Text style={styles.errorSubText} numberOfLines={2}>
                    {locationError}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <>
              {/* Left: Status Icon + Status Label */}
              <View style={styles.statusSection}>
                <View style={[styles.statusCircle, { backgroundColor: statusColor }]}>
                  <MaterialCommunityIcons
                    name={shift.check_type === 'qr' ? 'qrcode-scan' : 'crosshairs-gps'}
                    size={16}
                    color={theme.colors.geoCardActionBtnIcon}
                  />
                </View>
                <Text
                  style={[styles.statusLabelText, { color: statusTextColor }]}
                  numberOfLines={1}
                >
                  {statusLabel}
                </Text>
              </View>

              <View style={styles.capsuleDivider} />

              {/* Middle-Left: Allowed Range */}
              <View style={styles.metricCol}>
                <View style={styles.metricValueRow}>
                  <MaterialCommunityIcons
                    name="map-marker-outline"
                    size={14}
                    color={theme.colors.geoCardTitle}
                  />
                  <Text style={styles.metricValue} numberOfLines={1}>
                    {maxRadius} m
                  </Text>
                </View>
                <Text style={styles.metricLabel} numberOfLines={1}>
                  Allowed Range
                </Text>
              </View>

              <View style={styles.capsuleDivider} />

              {/* Middle-Right: From Assignment */}
              <View style={styles.metricCol}>
                <View style={styles.metricValueRow}>
                  <MaterialCommunityIcons
                    name="navigation-variant-outline"
                    size={14}
                    color={theme.colors.geoCardTitle}
                  />
                  <Text style={styles.metricValue} numberOfLines={1}>
                    {locationSnapshot && branch
                      ? formatDistanceDisplay(distanceMeters)
                      : '...'}
                  </Text>
                </View>
                <Text style={styles.metricLabel} numberOfLines={1}>
                  From Assignment
                </Text>
              </View>
            </>
          )}

          {/* Right: Rounded-Square Refresh GPS Button */}
          <Pressable
            onPress={onRefreshGps}
            disabled={isRefreshingGps}
            accessibilityRole="button"
            accessibilityLabel="Refresh GPS location"
            style={({ pressed }) => [
              styles.refreshBtn,
              pressed && styles.refreshBtnPressed,
            ]}
          >
            <Animated.View style={{ transform: [{ rotate: spinRotate }] }}>
              <MaterialCommunityIcons
                name="refresh"
                size={18}
                color={theme.colors.geoCardRefreshIcon}
              />
            </Animated.View>
          </Pressable>
        </View>

        {/* Bottom Geofence Proximity Meter */}
        <View style={styles.meterTrack}>
          <Animated.View
            style={[
              styles.meterFill,
              {
                width: progressWidth,
                backgroundColor: statusColor,
                shadowColor: statusColor,
              },
            ]}
          />
        </View>

        {/* Location Error Action if permission disabled */}
        {locationError &&
          (locationErrorType === 'PERMISSION_DENIED' ||
            locationErrorType === 'SERVICES_DISABLED') && (
            <Button
              title="Open Location Settings"
              variant="secondary"
              size="sm"
              onPress={onOpenLocationSettings}
              style={styles.settingsBtn}
            />
          )}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  cardContainer: {
    backgroundColor: theme.colors.geoCardBg,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.geoCardBorder,
    padding: 14,
    marginBottom: theme.spacing.base,
    shadowColor: theme.colors.geoCardShadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
    elevation: 8,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pinSquare: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: theme.colors.geoCardPinBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerDivider: {
    width: 1,
    height: 28,
    backgroundColor: theme.colors.geoCardBorder,
  },
  shiftDetails: {
    flex: 1,
    minWidth: 0,
  },
  shiftTitle: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.geoCardTitle,
  },
  shiftSubtitle: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '500',
    color: theme.colors.geoCardSubtitle,
    marginTop: 2,
  },
  gpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  gpsText: {
    fontSize: 11,
    fontWeight: '700',
  },
  insetCapsule: {
    backgroundColor: theme.colors.geoCardInsetBg,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: theme.colors.geoCardInsetBorder,
    paddingHorizontal: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 8,
  },
  statusSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  statusCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusLabelText: {
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  errorTextCol: {
    flex: 1,
  },
  errorSubText: {
    fontSize: 11,
    color: theme.colors.geoCardDistanceText,
    marginTop: 1,
  },
  capsuleDivider: {
    width: 1,
    height: 28,
    backgroundColor: theme.colors.geoCardInsetBorder,
  },
  metricCol: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    flexShrink: 1,
  },
  metricValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metricValue: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.geoCardTitle,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '500',
    color: theme.colors.geoCardSubtitle,
    marginTop: 2,
  },
  refreshBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.geoCardInsetBorder,
    backgroundColor: theme.colors.geoCardRefreshBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  refreshBtnPressed: {
    opacity: 0.7,
  },
  meterTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: theme.colors.geoCardMeterTrack,
    marginTop: 12,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 3,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 5,
    elevation: 3,
  },
  settingsBtn: {
    marginTop: 12,
    alignSelf: 'flex-start',
  },
});
