import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import {
  isNativeModuleAvailable,
  setNativeVolumeHoldConfig,
  stopNativePowerButtonListener,
  subscribeNativeTriplePowerPress,
  subscribeNativeVolumeHoldSos,
} from './nativeBridge';
import { sosShortcutStorage } from './storage';
import {
  SOS_SHORTCUT_DEEP_LINK,
  SosTriggerResult,
  triggerSosFromShortcut,
} from './triggerSosFromShortcut';
import {
  DEFAULT_SOS_SHORTCUT_SETTINGS,
  ShortcutTriggerSource,
  SosShortcutSettings,
} from './types';

const COOLDOWN_MS = 10000;

export const SosPowerShortcutListener: React.FC = () => {
  const [settings, setSettings] = useState<SosShortcutSettings>(
    DEFAULT_SOS_SHORTCUT_SETTINGS
  );
  const [modalVisible, setModalVisible] = useState(false);
  const [phase, setPhase] = useState<'countdown' | 'sending' | 'sent' | 'error'>(
    'countdown'
  );
  const [secondsLeft, setSecondsLeft] = useState(3);
  const [triggerSource, setTriggerSource] = useState<ShortcutTriggerSource>(
    'power_button_native'
  );
  const [result, setResult] = useState<SosTriggerResult | null>(null);

  const lastTriggerAtRef = useRef<number>(0);
  const toggleTimestampsRef = useRef<number[]>([]);
  const prevAppStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus) || 'active'
  );
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearCountdownTimer = () => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  };

  const dispatchSos = useCallback(async (source: ShortcutTriggerSource) => {
    clearCountdownTimer();
    setPhase('sending');
    const res = await triggerSosFromShortcut(source);
    setResult(res);
    setPhase(res.success ? 'sent' : 'error');
  }, []);

  const initiateShortcutTrigger = useCallback(
    (source: ShortcutTriggerSource) => {
      const now = Date.now();
      if (now - lastTriggerAtRef.current < COOLDOWN_MS) {
        return;
      }
      lastTriggerAtRef.current = now;

      if (settings.vibrateOnTrigger) {
        try {
          Vibration.vibrate(
            Platform.OS === 'android' ? [0, 300, 150, 300] : [0, 400]
          );
        } catch {
          // Ignore vibration errors
        }
      }

      setTriggerSource(source);
      setResult(null);
      setModalVisible(true);

      if (settings.countdownSeconds <= 0) {
        dispatchSos(source);
        return;
      }

      setPhase('countdown');
      setSecondsLeft(settings.countdownSeconds);
      clearCountdownTimer();

      let remaining = settings.countdownSeconds;
      countdownTimerRef.current = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          clearCountdownTimer();
          dispatchSos(source);
        } else {
          setSecondsLeft(remaining);
        }
      }, 1000);
    },
    [dispatchSos, settings.countdownSeconds, settings.vibrateOnTrigger]
  );

  // Load persisted settings and subscribe to live updates
  useEffect(() => {
    let mounted = true;
    sosShortcutStorage.getSettings().then((loaded) => {
      if (mounted) {
        setSettings(loaded);
      }
    });
    const unsubscribe = sosShortcutStorage.subscribe((updated) => {
      setSettings(updated);
    });
    return () => {
      mounted = false;
      unsubscribe();
      clearCountdownTimer();
    };
  }, []);

  // Native Android 3-second Volume button hold config + event listener
  useEffect(() => {
    // Stop legacy screen-toggle foreground service if it was running
    stopNativePowerButtonListener();

    if (!isNativeModuleAvailable()) {
      return;
    }

    setNativeVolumeHoldConfig(settings.enabled, settings.holdDurationMs || 3000);

    if (!settings.enabled) {
      return;
    }

    const unsubVolumeHold = subscribeNativeVolumeHoldSos(() => {
      initiateShortcutTrigger('volume_hold_native');
    });
    const unsubLegacyPower = subscribeNativeTriplePowerPress(() => {
      initiateShortcutTrigger('power_button_native');
    });

    return () => {
      unsubVolumeHold();
      unsubLegacyPower();
    };
  }, [settings.enabled, settings.holdDurationMs, initiateShortcutTrigger]);

  // iOS / Expo-Go AppState rapid screen-toggle fallback (skipped when native Android Volume-hold module is active)
  useEffect(() => {
    if (!settings.enabled || (Platform.OS === 'android' && isNativeModuleAvailable())) {
      toggleTimestampsRef.current = [];
      return;
    }

    const sub = AppState.addEventListener('change', (nextState) => {
      const prev = prevAppStateRef.current;
      prevAppStateRef.current = nextState;

      // Count transitions into inactive/background (screen lock / power press)
      const isLockTransition =
        prev === 'active' &&
        (nextState === 'inactive' || nextState === 'background');

      if (!isLockTransition) return;

      const now = Date.now();
      const windowStart = now - settings.windowMs;
      const recent = toggleTimestampsRef.current.filter((t) => t >= windowStart);
      recent.push(now);
      toggleTimestampsRef.current = recent;

      if (recent.length >= settings.pressCountThreshold) {
        toggleTimestampsRef.current = [];
        initiateShortcutTrigger('screen_toggle_fallback');
      }
    });

    return () => {
      sub.remove();
    };
  }, [
    settings.enabled,
    settings.pressCountThreshold,
    settings.windowMs,
    initiateShortcutTrigger,
  ]);

  // Deep-link listener for iPhone Back Tap / Action Button / Apple Shortcuts & Android intents
  useEffect(() => {
    if (!settings.enabled) return;

    const handleUrl = (url: string | null | undefined) => {
      if (!url) return;
      if (url.startsWith(SOS_SHORTCUT_DEEP_LINK)) {
        initiateShortcutTrigger('deep_link');
      }
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => {
      handleUrl(event.url);
    });

    return () => {
      sub.remove();
    };
  }, [settings.enabled, initiateShortcutTrigger]);

  const handleCancel = () => {
    clearCountdownTimer();
    setModalVisible(false);
  };

  if (!modalVisible) return null;

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="fade"
      onRequestClose={phase === 'countdown' ? handleCancel : undefined}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <MaterialCommunityIcons
              name={
                phase === 'sent'
                  ? 'check-circle-outline'
                  : phase === 'error'
                  ? 'alert-circle-outline'
                  : 'alarm-light'
              }
              size={40}
              color={theme.colors.textOnPrimary}
            />
          </View>

          {phase === 'countdown' && (
            <>
              <Text style={styles.title}>SOS SHORTCUT TRIGGERED</Text>
              <Text style={styles.subtitle}>
                Sending emergency alert to Control Room in {secondsLeft}s...
              </Text>
              <View style={styles.countdownBadge}>
                <Text style={styles.countdownText}>{secondsLeft}</Text>
              </View>
              <View style={styles.buttonColumn}>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => dispatchSos(triggerSource)}
                >
                  <Text style={styles.primaryBtnText}>SEND SOS NOW</Text>
                </Pressable>
                <Pressable style={styles.cancelBtn} onPress={handleCancel}>
                  <Text style={styles.cancelBtnText}>CANCEL FALSE ALARM</Text>
                </Pressable>
              </View>
            </>
          )}

          {phase === 'sending' && (
            <>
              <Text style={styles.title}>SENDING SOS ALERT</Text>
              <Text style={styles.subtitle}>
                Capturing GPS coordinates and alerting Control Room...
              </Text>
              <ActivityIndicator
                size="large"
                color={theme.colors.primary}
                style={styles.loader}
              />
            </>
          )}

          {phase === 'sent' && (
            <>
              <Text style={styles.title}>SOS ALERT SENT</Text>
              <Text style={styles.subtitle}>
                Control Room has been notified with your location.
              </Text>
              {result?.requestId ? (
                <Text style={styles.metaText}>Ref: {result.requestId.slice(0, 8)}</Text>
              ) : null}
              <Pressable
                style={styles.primaryBtn}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.primaryBtnText}>CLOSE</Text>
              </Pressable>
            </>
          )}

          {phase === 'error' && (
            <>
              <Text style={styles.title}>SOS DELIVERY FAILED</Text>
              <Text style={styles.subtitle}>
                {result?.errorMessage || 'Could not reach server.'}
              </Text>
              <View style={styles.buttonColumn}>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => dispatchSos(triggerSource)}
                >
                  <Text style={styles.primaryBtnText}>RETRY SOS</Text>
                </Pressable>
                <Pressable
                  style={styles.cancelBtn}
                  onPress={() => setModalVisible(false)}
                >
                  <Text style={styles.cancelBtnText}>DISMISS</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlayHeavy,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: theme.colors.primary,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    color: theme.colors.text,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 14,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  countdownBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 2,
    borderColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 18,
  },
  countdownText: {
    fontSize: 28,
    fontWeight: '900',
    color: theme.colors.primary,
  },
  loader: {
    marginVertical: 24,
  },
  metaText: {
    fontSize: 12,
    color: theme.colors.textDim,
    marginTop: 8,
    marginBottom: 16,
  },
  buttonColumn: {
    width: '100%',
    gap: 10,
    marginTop: 12,
  },
  primaryBtn: {
    width: '100%',
    backgroundColor: theme.colors.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: theme.colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  cancelBtn: {
    width: '100%',
    backgroundColor: theme.colors.ink,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: theme.colors.textOnInk,
    fontSize: 14,
    fontWeight: '700',
  },
});
