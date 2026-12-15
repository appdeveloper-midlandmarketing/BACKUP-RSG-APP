import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { gpsSecurityService } from './gpsSecurityService';

const FOREGROUND_POLL_MS = 3000;

export const GpsMockBlockOverlay: React.FC = () => {
  const insets = useSafeAreaInsets();
  const [isBlocked, setIsBlocked] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);

  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus) || 'active'
  );
  const isBlockedRef = useRef(false);
  const unsubWatchRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(true);

  const updateBlocked = useCallback((blocked: boolean) => {
    isBlockedRef.current = blocked;
    setIsBlocked(blocked);
  }, []);

  const stopWatcher = useCallback(() => {
    if (unsubWatchRef.current) {
      unsubWatchRef.current();
      unsubWatchRef.current = null;
    }
  }, []);

  const ensureWatcher = useCallback(async () => {
    if (unsubWatchRef.current) return;
    const unsub = await gpsSecurityService.subscribeMockLocation((blocked) => {
      if (!isMountedRef.current) return;
      if (blocked) {
        updateBlocked(true);
      }
      // Do not auto-unblock from a single watcher tick;
      // unblocking happens on explicit re-check or AppState resume verification.
    });
    if (!isMountedRef.current) {
      unsub?.();
      return;
    }
    unsubWatchRef.current = unsub;
  }, [updateBlocked]);

  const runSecurityCheck = useCallback(
    async (isManualRetry = false) => {
      if (isManualRetry) {
        setIsChecking(true);
        setRetryFeedback(null);
      }

      const wasBlocked = isBlockedRef.current;
      if (isManualRetry || wasBlocked) {
        gpsSecurityService.resetBaseline();
      }

      const result = await gpsSecurityService.checkMockLocation({
        ignoreTeleport: isManualRetry || wasBlocked,
      });
      if (!isMountedRef.current) return;

      if (result.isMocked) {
        updateBlocked(true);
        if (isManualRetry) {
          setRetryFeedback(
            'Mock GPS / GPS emulator is still active. Please turn it off in settings and try again.'
          );
        }
      } else if (result.checked) {
        updateBlocked(false);
        setRetryFeedback(null);
      }

      if (isManualRetry) {
        setIsChecking(false);
      }

      if (result.reason !== 'permission_denied' && result.reason !== 'services_disabled') {
        await ensureWatcher();
      }
    },
    [ensureWatcher, updateBlocked]
  );

  useEffect(() => {
    isMountedRef.current = true;
    runSecurityCheck(false);

    // Fast foreground poll: attaches watcher once permission is granted and catches
    // any mocked/teleported coordinate written to Android's location cache.
    const pollTimer = setInterval(async () => {
      if (appStateRef.current !== 'active' || !isMountedRef.current) return;
      if (!unsubWatchRef.current) {
        const granted = await gpsSecurityService.hasLocationPermission();
        if (granted && isMountedRef.current) {
          runSecurityCheck(false);
        }
        return;
      }
      if (!isBlockedRef.current) {
        const fast = await gpsSecurityService.checkLastKnownMockLocation();
        if (fast.isMocked && isMountedRef.current) {
          updateBlocked(true);
        }
      }
    }, FOREGROUND_POLL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const wasBackground = appStateRef.current.match(/inactive|background/);
      appStateRef.current = nextState;

      if (wasBackground && nextState === 'active') {
        stopWatcher();
        runSecurityCheck(false);
      } else if (nextState !== 'active') {
        stopWatcher();
      }
    });

    return () => {
      isMountedRef.current = false;
      clearInterval(pollTimer);
      appStateSub.remove();
      stopWatcher();
    };
  }, [runSecurityCheck, stopWatcher, updateBlocked]);

  if (!isBlocked) {
    return null;
  }

  return (
    <Modal
      visible={isBlocked}
      animationType="fade"
      transparent={false}
      statusBarTranslucent
      onRequestClose={() => {
        // Non-dismissible security gate while mock GPS is active
      }}
    >
      <View
        style={[
          styles.container,
          {
            paddingTop: Math.max(insets.top, theme.spacing.xl),
            paddingBottom: Math.max(insets.bottom, theme.spacing.xl),
          },
        ]}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.iconBadge}>
            <MaterialCommunityIcons
              name="map-marker-alert-outline"
              size={48}
              color={theme.colors.primary}
            />
          </View>

          <Text style={styles.title}>GPS Emulator / Mock Location Detected</Text>

          <Text style={styles.subtitle}>
            RSG Guard Terminal cannot open while a GPS emulator or mock location app is turned on.
            Please disable mock locations to protect shift attendance and patrol integrity.
          </Text>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>How to turn it off</Text>
            {Platform.OS === 'android' ? (
              <View style={styles.stepsList}>
                <Text style={styles.stepItem}>
                  1. Tap <Text style={styles.stepBold}>Open Developer Settings</Text> below.
                </Text>
                <Text style={styles.stepItem}>
                  2. Find <Text style={styles.stepBold}>Select mock location app</Text> and set it to{' '}
                  <Text style={styles.stepBold}>None</Text>.
                </Text>
                <Text style={styles.stepItem}>
                  3. Turn off or close any Fake GPS / GPS Emulator apps running on your device.
                </Text>
                <Text style={styles.stepItem}>
                  4. Return to this app and tap <Text style={styles.stepBold}>Re-check GPS</Text>.
                </Text>
              </View>
            ) : (
              <View style={styles.stepsList}>
                <Text style={styles.stepItem}>
                  1. Disconnect from Xcode location simulation or disable any GPS spoofing tool.
                </Text>
                <Text style={styles.stepItem}>
                  2. Tap <Text style={styles.stepBold}>Open Settings</Text> below and verify
                  Location Services.
                </Text>
                <Text style={styles.stepItem}>
                  3. Return to this app and tap <Text style={styles.stepBold}>Re-check GPS</Text>.
                </Text>
              </View>
            )}
          </View>

          {retryFeedback && (
            <View style={styles.feedbackBanner}>
              <MaterialCommunityIcons
                name="alert-circle-outline"
                size={18}
                color={theme.colors.danger}
              />
              <Text style={styles.feedbackText}>{retryFeedback}</Text>
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
              onPress={() => gpsSecurityService.openMockLocationSettings()}
              accessibilityRole="button"
              accessibilityLabel={
                Platform.OS === 'android' ? 'Open Developer Settings' : 'Open Settings'
              }
            >
              <MaterialCommunityIcons
                name="cog-outline"
                size={20}
                color={theme.colors.textOnPrimary}
              />
              <Text style={styles.primaryButtonText}>
                {Platform.OS === 'android' ? 'Open Developer Settings' : 'Open Settings'}
              </Text>
            </Pressable>

            {Platform.OS === 'android' && (
              <Pressable
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.secondaryButtonPressed,
                ]}
                onPress={() => gpsSecurityService.openLocationSettings()}
                accessibilityRole="button"
                accessibilityLabel="Open Location Settings"
              >
                <MaterialCommunityIcons
                  name="crosshairs-gps"
                  size={20}
                  color={theme.colors.text}
                />
                <Text style={styles.secondaryButtonText}>Open Location Settings</Text>
              </Pressable>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.retryButton,
                pressed && styles.retryButtonPressed,
                isChecking && styles.retryButtonDisabled,
              ]}
              onPress={() => runSecurityCheck(true)}
              disabled={isChecking}
              accessibilityRole="button"
              accessibilityLabel="I have turned it off, re-check GPS"
            >
              {isChecking ? (
                <ActivityIndicator size="small" color={theme.colors.textOnInk} />
              ) : (
                <MaterialCommunityIcons
                  name="refresh"
                  size={20}
                  color={theme.colors.textOnInk}
                />
              )}
              <Text style={styles.retryButtonText}>
                {isChecking ? 'Checking GPS...' : "I've Turned It Off — Re-check GPS"}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.lg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  iconBadge: {
    width: 88,
    height: 88,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1.5,
    borderColor: theme.colors.dangerBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.text,
    textAlign: 'center',
    marginBottom: theme.spacing.sm,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginBottom: theme.spacing.xl,
  },
  card: {
    width: '100%',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.base,
    marginBottom: theme.spacing.lg,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: theme.spacing.sm,
  },
  stepsList: {
    gap: theme.spacing.sm,
  },
  stepItem: {
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.textMuted,
  },
  stepBold: {
    fontWeight: '700',
    color: theme.colors.text,
  },
  feedbackBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  actions: {
    width: '100%',
    gap: theme.spacing.md,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.md,
    minHeight: 52,
    paddingHorizontal: theme.spacing.lg,
  },
  primaryButtonPressed: {
    backgroundColor: theme.colors.primaryHover,
  },
  primaryButtonText: {
    color: theme.colors.textOnPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderLight,
    borderRadius: theme.borderRadius.md,
    minHeight: 50,
    paddingHorizontal: theme.spacing.lg,
  },
  secondaryButtonPressed: {
    backgroundColor: theme.colors.surfaceHover,
  },
  secondaryButtonText: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.ink,
    borderRadius: theme.borderRadius.md,
    minHeight: 52,
    paddingHorizontal: theme.spacing.lg,
  },
  retryButtonPressed: {
    backgroundColor: theme.colors.inkHover,
  },
  retryButtonDisabled: {
    opacity: 0.7,
  },
  retryButtonText: {
    color: theme.colors.textOnInk,
    fontSize: 15,
    fontWeight: '700',
  },
});
