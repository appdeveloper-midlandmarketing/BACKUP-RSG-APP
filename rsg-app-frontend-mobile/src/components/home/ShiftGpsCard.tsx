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

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface ShiftGpsCardProps {
  shift: Shift;
  branch?: {
    name: string;
    radius_m: number;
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
    : isWithinGeofence
      ? theme.colors.success
      : locationSnapshot
        ? theme.colors.warning
        : theme.colors.primary;

  const statusLabel = locationError
    ? 'GPS ISSUE'
    : !locationSnapshot
      ? 'LOCATING'
      : isWithinGeofence
        ? 'IN RANGE'
        : 'OUT OF RANGE';

  const formatDistanceDisplay = (meters?: number) => {
    if (typeof meters !== 'number' || isNaN(meters)) return '...';
    if (meters >= 1000) {
      return `${(meters / 1000).toFixed(1)} km`;
    }
    return `${Math.round(meters)}m`;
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

  return (
    <Animated.View
      style={{
        opacity: entranceOpacity,
        transform: [{ translateY: entranceTranslateY }],
      }}
    >
      <View style={styles.cardContainer}>
        {/* Top Header Row: Pin Icon + Shift Details + GPS Status */}
        <View style={styles.topRow}>
          {/* White Circular Location Pin Badge */}
          <View style={styles.pinCircle}>
            <MaterialCommunityIcons
              name="map-marker"
              size={20}
              color={theme.colors.geoCardPinIcon}
            />
          </View>

          {/* Shift Name and Time Window */}
          <View style={styles.shiftDetails}>
            <Text style={styles.shiftTitle} numberOfLines={1}>
              {shift.name}
            </Text>
            <Text style={styles.shiftSubtitle} numberOfLines={1}>
              {branchName.toUpperCase()} • {shift.start_time} - {shift.end_time}
            </Text>
          </View>

          {/* GPS Status Indicator */}
          <View style={styles.gpsStatusGroup}>
            <Animated.View
              style={[
                styles.gpsDot,
                {
                  backgroundColor: statusColor,
                  opacity: liveDotPulse,
                },
              ]}
            />
            <Text style={styles.gpsText}>GPS LIVE</Text>
          </View>
        </View>

        {/* Inset Geofence Range Capsule */}
        <View style={styles.insetCapsule}>
          {/* Left Red Action / Scanner Badge */}
          <View style={styles.actionBtn}>
            <MaterialCommunityIcons
              name={shift.check_type === 'qr' ? 'qrcode-scan' : 'crosshairs-gps'}
              size={18}
              color={theme.colors.geoCardActionBtnIcon}
            />
          </View>

          {/* Center Status & Distance Metrics */}
          <View style={styles.metricsCol}>
            {/* Top row: Status Pill + Accuracy */}
            <View style={styles.badgeRow}>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: statusColor,
                    shadowColor: statusColor,
                  },
                ]}
              >
                <Text style={styles.statusBadgeText}>{statusLabel}</Text>
              </View>

              {locationSnapshot && !locationError && (
                <Text style={styles.accuracyText}>
                  {Math.round(locationSnapshot.accuracy_m)}m
                </Text>
              )}
            </View>

            {/* Bottom row: Distance from Branch (Max allowed) */}
            <Text style={styles.distanceText} numberOfLines={1}>
              {locationError
                ? locationError
                : locationSnapshot && branch
                  ? `${formatDistanceDisplay(distanceMeters)} from ${branch.name} (max ${branch.radius_m}m)`
                  : 'Acquiring GPS fix...'}
            </Text>
          </View>

          {/* Right Refresh GPS Button */}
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
                size={22}
                color={theme.colors.geoCardRefreshIcon}
              />
            </Animated.View>
          </Pressable>
        </View>

        {/* Bottom Glowing Geofence Proximity Meter */}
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
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.geoCardBorder,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.base,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 6,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pinCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.colors.geoCardPinBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  shiftDetails: {
    flex: 1,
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
    letterSpacing: 0.3,
  },
  gpsStatusGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  gpsDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.geoCardGpsDot,
  },
  gpsText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.geoCardGpsText,
    letterSpacing: 0.4,
  },
  insetCapsule: {
    backgroundColor: theme.colors.geoCardInsetBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.geoCardInsetBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 12,
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.geoCardActionBtnBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  metricsCol: {
    flex: 1,
    justifyContent: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.75,
    shadowRadius: 6,
    elevation: 3,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.textOnPrimary,
    letterSpacing: 0.5,
  },
  accuracyText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.geoCardAccuracyText,
  },
  distanceText: {
    fontSize: 12,
    fontWeight: '500',
    color: theme.colors.geoCardDistanceText,
  },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  refreshBtnPressed: {
    opacity: 0.7,
  },
  meterTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginTop: 12,
    marginHorizontal: 4,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 2,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
    elevation: 4,
  },
  settingsBtn: {
    marginTop: 12,
    alignSelf: 'flex-start',
  },
});
