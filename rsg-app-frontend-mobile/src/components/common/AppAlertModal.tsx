import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';

export type AppAlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AppAlertButton {
  text?: string;
  onPress?: (value?: string) => void;
  style?: 'default' | 'cancel' | 'destructive';
  isPreferred?: boolean;
}

export interface AppAlertOptions {
  cancelable?: boolean;
  onDismiss?: () => void;
  userInterfaceStyle?: 'light' | 'dark';
  variant?: AppAlertVariant;
}

interface AlertPayload {
  id: number;
  title: string;
  message?: string;
  buttons: AppAlertButton[];
  options?: AppAlertOptions;
  variant: AppAlertVariant;
}

type Listener = (payload: AlertPayload) => void;

let nextAlertId = 1;
let activeListener: Listener | null = null;
const pendingBeforeMount: AlertPayload[] = [];

function inferVariant(
  title: string,
  buttons: AppAlertButton[],
  explicit?: AppAlertVariant,
): AppAlertVariant {
  if (explicit) return explicit;
  if (buttons.some((b) => b.style === 'destructive')) return 'danger';

  const t = title.trim();
  if (
    /^(error|failed|failure)|error$|failed$|violation|denied|invalid|unavailable|unable|cannot|blocked|rejected|expired|sos|emergency/i.test(
      t,
    )
  ) {
    return 'danger';
  }
  if (
    /warning|permission|turn on|turned off|weak gps|limit|too large|required|unsaved|offline|confirm|are you sure|discard|\?$/i.test(
      t,
    )
  ) {
    return 'warning';
  }
  if (
    /started|acknowledged|verified|complete|completed|synced|saved|updated|submitted|success|up to date|recorded|approved|created|sent|logged|ready/i.test(
      t,
    )
  ) {
    return 'success';
  }
  return 'info';
}

export const AppAlert = {
  alert(
    title: string,
    message?: string,
    buttons?: AppAlertButton[],
    options?: AppAlertOptions,
  ): void {
    const normalizedButtons: AppAlertButton[] =
      buttons && buttons.length > 0 ? buttons : [{ text: 'OK', style: 'default' }];

    const payload: AlertPayload = {
      id: nextAlertId++,
      title,
      message,
      buttons: normalizedButtons,
      options,
      variant: inferVariant(title, normalizedButtons, options?.variant),
    };

    if (activeListener) {
      activeListener(payload);
    } else {
      pendingBeforeMount.push(payload);
      // Fallback if host is not mounted within a short tick
      setTimeout(() => {
        const idx = pendingBeforeMount.findIndex((p) => p.id === payload.id);
        if (idx !== -1 && !activeListener) {
          pendingBeforeMount.splice(idx, 1);
          Alert.alert(title, message, buttons as any, options);
        }
      }, 250);
    }
  },
};

const VARIANT_CONFIG: Record<
  AppAlertVariant,
  {
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
    badge: string;
    accentColor: string;
    iconBg: string;
    iconBorder: string;
    iconColor: string;
    pillBg: string;
    pillText: string;
  }
> = {
  success: {
    icon: 'check-circle-outline',
    badge: 'CONFIRMED',
    accentColor: theme.colors.success,
    iconBg: theme.colors.successBg,
    iconBorder: theme.colors.successBorder,
    iconColor: theme.colors.success,
    pillBg: theme.colors.successBg,
    pillText: theme.colors.success,
  },
  warning: {
    icon: 'alert-outline',
    badge: 'NOTICE',
    accentColor: theme.colors.warning,
    iconBg: theme.colors.warningBg,
    iconBorder: theme.colors.warningBorder,
    iconColor: theme.colors.warning,
    pillBg: theme.colors.warningBg,
    pillText: theme.colors.warning,
  },
  danger: {
    icon: 'alert-octagon-outline',
    badge: 'ALERT',
    accentColor: theme.colors.danger,
    iconBg: theme.colors.dangerBg,
    iconBorder: theme.colors.dangerBorder,
    iconColor: theme.colors.danger,
    pillBg: theme.colors.dangerBg,
    pillText: theme.colors.danger,
  },
  info: {
    icon: 'shield-check-outline',
    badge: 'RSG SYSTEM',
    accentColor: theme.colors.primary,
    iconBg: theme.colors.inkMuted,
    iconBorder: theme.colors.inkBorder,
    iconColor: theme.colors.ink,
    pillBg: theme.colors.primaryMuted,
    pillText: theme.colors.primary,
  },
};

export const AppAlertHost: React.FC = () => {
  const [queue, setQueue] = useState<AlertPayload[]>([]);
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.94)).current;

  const current = queue[0] ?? null;

  useEffect(() => {
    const listener: Listener = (payload) => {
      setQueue((prev) => [...prev, payload]);
    };
    activeListener = listener;

    if (pendingBeforeMount.length > 0) {
      const flushed = pendingBeforeMount.splice(0, pendingBeforeMount.length);
      setQueue((prev) => [...prev, ...flushed]);
    }

    return () => {
      if (activeListener === listener) {
        activeListener = null;
      }
    };
  }, []);

  useEffect(() => {
    if (current) {
      opacity.setValue(0);
      scale.setValue(0.94);
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 170,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 8,
          tension: 90,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [current?.id, opacity, scale]);

  const dismissCurrent = (callback?: () => void) => {
    setQueue((prev) => prev.slice(1));
    if (callback) {
      // Run callback after state pop so chained alerts queue cleanly
      setTimeout(callback, 0);
    }
  };

  const handleBackdropOrBack = () => {
    if (!current) return;
    if (current.options?.cancelable === false) return;
    const cancelBtn = current.buttons.find((b) => b.style === 'cancel');
    dismissCurrent(() => {
      if (cancelBtn?.onPress) {
        cancelBtn.onPress();
      } else {
        current.options?.onDismiss?.();
      }
    });
  };

  const handleButtonPress = (btn: AppAlertButton) => {
    dismissCurrent(() => {
      btn.onPress?.();
    });
  };

  if (!current) return null;

  const cfg = VARIANT_CONFIG[current.variant];
  const isStacked = current.buttons.length > 2;
  const hasMultiple = current.buttons.length > 1;

  // Order buttons: for 2-button row, put cancel on the left and primary on the right
  const orderedButtons =
    current.buttons.length === 2 && current.buttons[1]?.style === 'cancel'
      ? [current.buttons[1], current.buttons[0]]
      : current.buttons;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleBackdropOrBack}
    >
      <Animated.View style={[styles.overlay, { opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropOrBack} />

        <Animated.View style={[styles.card, { transform: [{ scale }] }]}>
          {/* RSG Branded Top Strip */}
          <View style={[styles.brandBar, { borderBottomColor: cfg.accentColor }]}>
            <View style={styles.brandLeft}>
              <View style={styles.logoFrame}>
                <Image
                  source={require('../../../assets/rsg-logo.png')}
                  style={styles.logoImage}
                  resizeMode="contain"
                />
              </View>
              <Text style={styles.brandText}>REGION SECURITY</Text>
            </View>
            <View style={[styles.statusPill, { backgroundColor: cfg.pillBg }]}>
              <View style={[styles.statusDot, { backgroundColor: cfg.accentColor }]} />
              <Text style={[styles.statusPillText, { color: cfg.pillText }]}>{cfg.badge}</Text>
            </View>
          </View>

          {/* Content Body */}
          <View style={styles.body}>
            <View style={styles.titleRow}>
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: cfg.iconBg, borderColor: cfg.iconBorder },
                ]}
              >
                <MaterialCommunityIcons name={cfg.icon} size={22} color={cfg.iconColor} />
              </View>
              <Text style={styles.title}>{current.title}</Text>
            </View>

            {current.message ? <Text style={styles.message}>{current.message}</Text> : null}
          </View>

          {/* Action Buttons */}
          <View style={[styles.footer, isStacked && styles.footerStacked]}>
            {orderedButtons.map((btn, index) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';
              const isPrimaryAction =
                !isCancel &&
                (isDestructive ||
                  hasMultiple ||
                  current.variant === 'danger' ||
                  btn.isPreferred);

              return (
                <Pressable
                  key={`${btn.text || 'btn'}-${index}`}
                  onPress={() => handleButtonPress(btn)}
                  style={({ pressed }) => [
                    styles.btnBase,
                    !isStacked && hasMultiple && styles.btnFlex,
                    isCancel
                      ? styles.btnCancel
                      : isPrimaryAction
                        ? styles.btnPrimary
                        : styles.btnInk,
                    pressed &&
                      (isCancel
                        ? styles.btnCancelPressed
                        : isPrimaryAction
                          ? styles.btnPrimaryPressed
                          : styles.btnInkPressed),
                  ]}
                >
                  <Text
                    style={[
                      styles.btnText,
                      isCancel ? styles.btnCancelText : styles.btnSolidText,
                    ]}
                    numberOfLines={1}
                  >
                    {btn.text || 'OK'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlayDark,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 16,
  },
  brandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.homeHeaderBackground,
    paddingHorizontal: theme.spacing.base,
    paddingVertical: 11,
    borderBottomWidth: 3,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoFrame: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: theme.colors.homeHeaderLogoBg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 2,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  brandText: {
    color: theme.colors.homeHeaderTitle,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.borderRadius.full,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  body: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.base,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: theme.spacing.sm,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    flex: 1,
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.text,
    lineHeight: 22,
  },
  message: {
    fontSize: theme.typography.fontSizes.base,
    lineHeight: 21,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.xs,
    paddingBottom: theme.spacing.lg,
  },
  footerStacked: {
    flexDirection: 'column',
  },
  btnBase: {
    minHeight: theme.touchTargets.minHeight,
    borderRadius: theme.borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.base,
  },
  btnFlex: {
    flex: 1,
  },
  btnPrimary: {
    backgroundColor: theme.colors.primary,
  },
  btnPrimaryPressed: {
    backgroundColor: theme.colors.primaryActive,
  },
  btnInk: {
    backgroundColor: theme.colors.ink,
  },
  btnInkPressed: {
    backgroundColor: theme.colors.inkHover,
  },
  btnCancel: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  btnCancelPressed: {
    backgroundColor: theme.colors.surfaceHover,
  },
  btnText: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '700',
  },
  btnSolidText: {
    color: theme.colors.textOnPrimary,
  },
  btnCancelText: {
    color: theme.colors.text,
  },
});
