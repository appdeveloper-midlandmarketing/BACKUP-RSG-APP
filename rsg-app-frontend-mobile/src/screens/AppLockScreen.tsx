import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  Animated,
  ActivityIndicator,
} from 'react-native';
import { AppAlert } from '../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { theme, loginColors } from '../theme';

const PIN_LENGTH = 4;

interface AppLockScreenProps {
  mode: 'setup' | 'unlock' | 'change';
  onComplete?: () => void;
  onCancel?: () => void;
}

export const AppLockScreen: React.FC<AppLockScreenProps> = ({
  mode,
  onComplete,
  onCancel,
}) => {
  const {
    user,
    biometricStatus,
    setupAppPin,
    unlockWithPin,
    unlockWithBiometrics,
    logout,
  } = useAuth();

  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const autoPromptedRef = useRef(false);

  const triggerShake = useCallback(() => {
    shakeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 8, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  }, [shakeAnim]);

  const handleBiometricPress = useCallback(async () => {
    if (mode !== 'unlock' || !biometricStatus.isAvailable || isBusy) return;
    setError(null);
    setIsBusy(true);
    try {
      const ok = await unlockWithBiometrics();
      if (ok) {
        onComplete?.();
      }
    } finally {
      setIsBusy(false);
    }
  }, [mode, biometricStatus.isAvailable, isBusy, unlockWithBiometrics, onComplete]);

  // Auto-prompt Fingerprint / Face ID once when the lock screen opens
  useEffect(() => {
    if (mode === 'unlock' && biometricStatus.isAvailable && !autoPromptedRef.current) {
      autoPromptedRef.current = true;
      const timer = setTimeout(() => {
        handleBiometricPress();
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [mode, biometricStatus.isAvailable, handleBiometricPress]);

  const handlePinComplete = useCallback(
    async (enteredPin: string) => {
      if (isBusy) return;

      if (mode === 'setup' || mode === 'change') {
        if (firstPin === null) {
          setFirstPin(enteredPin);
          setPin('');
          setError(null);
          return;
        }

        if (enteredPin !== firstPin) {
          triggerShake();
          setError('PINs do not match. Please try again.');
          setFirstPin(null);
          setPin('');
          return;
        }

        setIsBusy(true);
        try {
          await setupAppPin(enteredPin);
          onComplete?.();
        } catch (err: any) {
          triggerShake();
          setError(err?.message || 'Failed to save PIN. Please try again.');
          setFirstPin(null);
          setPin('');
        } finally {
          setIsBusy(false);
        }
        return;
      }

      // mode === 'unlock'
      setIsBusy(true);
      try {
        const ok = await unlockWithPin(enteredPin);
        if (ok) {
          onComplete?.();
        } else {
          const nextAttempts = failedAttempts + 1;
          setFailedAttempts(nextAttempts);
          triggerShake();
          setPin('');
          setError(
            nextAttempts >= 5
              ? 'Too many incorrect attempts. Use Fingerprint/Face ID or sign in with password.'
              : 'Incorrect App PIN. Please try again.'
          );
        }
      } finally {
        setIsBusy(false);
      }
    },
    [
      isBusy,
      mode,
      firstPin,
      triggerShake,
      setupAppPin,
      onComplete,
      unlockWithPin,
      failedAttempts,
    ]
  );

  const handleDigitPress = (digit: string) => {
    if (isBusy || pin.length >= PIN_LENGTH) return;
    setError(null);
    const next = pin + digit;
    setPin(next);
    if (next.length === PIN_LENGTH) {
      handlePinComplete(next);
    }
  };

  const handleBackspace = () => {
    if (isBusy || pin.length === 0) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSwitchAccount = () => {
    AppAlert.alert(
      'Sign In With Email & Password',
      'This will sign you out of the current session so you can log in with your email and password.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: () => {
            logout();
          },
        },
      ]
    );
  };

  const isSetupConfirm = (mode === 'setup' || mode === 'change') && firstPin !== null;

  const title =
    mode === 'unlock'
      ? 'RSG Guard'
      : mode === 'change'
        ? isSetupConfirm
          ? 'Confirm New App PIN'
          : 'Reset App PIN'
        : isSetupConfirm
          ? 'Confirm Your App PIN'
          : 'Create Unique App PIN';

  const subtitle =
    mode === 'unlock'
      ? 'Enter your PIN to login'
      : isSetupConfirm
        ? `Re-enter your ${PIN_LENGTH}-digit App PIN to confirm`
        : `Set a unique ${PIN_LENGTH}-digit PIN to unlock the app after closing`;

  const keypadRows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['empty', '0', 'back'],
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.container}>
        {/* Top Header */}
        <View style={styles.headerSection}>
          {mode === 'change' && onCancel && (
            <TouchableOpacity
              onPress={onCancel}
              style={styles.cancelTopButton}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <MaterialCommunityIcons name="close" size={24} color={theme.colors.ink} />
            </TouchableOpacity>
          )}

          <View style={styles.logoBadge}>
            <Image
              source={require('../../assets/rsg-logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
          </View>

          {user?.name && (
            <View style={styles.userPill}>
              <MaterialCommunityIcons
                name="shield-account"
                size={15}
                color={theme.colors.primary}
              />
              <Text style={styles.userPillText} numberOfLines={1}>
                {user.name}
              </Text>
            </View>
          )}

          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>

        {/* PIN Dots */}
        <View style={styles.dotsSection}>
          <Animated.View
            style={[styles.dotsRow, { transform: [{ translateX: shakeAnim }] }]}
          >
            {Array.from({ length: PIN_LENGTH }).map((_, index) => {
              const filled = index < pin.length;
              return (
                <View
                  key={index}
                  style={[
                    styles.dot,
                    filled && styles.dotFilled,
                    !!error && styles.dotError,
                  ]}
                />
              );
            })}
          </Animated.View>

          <View style={styles.errorContainer}>
            {isBusy ? (
              <ActivityIndicator size="small" color={theme.colors.primary} />
            ) : error ? (
              <Text style={styles.errorText}>{error}</Text>
            ) : mode === 'setup' && biometricStatus.isAvailable && !isSetupConfirm ? (
              <Text style={styles.hintText}>
                {biometricStatus.biometryType === 'FaceID'
                  ? 'Face ID will also be enabled automatically'
                  : 'Fingerprint will also be enabled automatically'}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Numeric Keypad */}
        <View style={styles.keypad}>
          {keypadRows.map((row, rowIdx) => (
            <View key={rowIdx} style={styles.keypadRow}>
              {row.map((key) => {
                if (key === 'empty') {
                  return <View key="empty" style={styles.keySpacer} />;
                }

                if (key === 'back') {
                  return (
                    <TouchableOpacity
                      key="back"
                      style={[styles.keyButton, styles.keyButtonAction]}
                      onPress={handleBackspace}
                      activeOpacity={0.7}
                      disabled={pin.length === 0 || isBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Backspace"
                    >
                      <MaterialCommunityIcons
                        name="backspace-outline"
                        size={24}
                        color={
                          pin.length === 0 ? theme.colors.textDim : theme.colors.ink
                        }
                      />
                    </TouchableOpacity>
                  );
                }

                return (
                  <TouchableOpacity
                    key={key}
                    style={styles.keyButton}
                    onPress={() => handleDigitPress(key)}
                    activeOpacity={0.7}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel={`Digit ${key}`}
                  >
                    <Text style={styles.keyText}>{key}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>

        {/* Footer Actions */}
        <View style={styles.footer}>
          {mode === 'unlock' && (
            <TouchableOpacity
              onPress={handleSwitchAccount}
              style={styles.switchAccountBtn}
              hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
            >
              <Text style={styles.switchAccountText}>
                Forgot PIN? Sign in with Email & Password
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.lg,
  },
  headerSection: {
    alignItems: 'center',
    marginTop: theme.spacing.md,
    position: 'relative',
  },
  cancelTopButton: {
    position: 'absolute',
    right: 0,
    top: 0,
    padding: theme.spacing.xs,
  },
  logoBadge: {
    width: 68,
    height: 68,
    borderRadius: 20,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  logoImage: {
    width: 48,
    height: 48,
  },
  userPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    marginBottom: theme.spacing.md,
    maxWidth: '85%',
  },
  userPillText: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  title: {
    fontSize: theme.typography.fontSizes.xl,
    fontWeight: '800',
    color: theme.colors.text,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: theme.spacing.xs,
    lineHeight: 19,
    maxWidth: 300,
  },
  dotsSection: {
    alignItems: 'center',
    marginVertical: theme.spacing.md,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: theme.colors.borderLight,
    backgroundColor: 'transparent',
  },
  dotFilled: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primary,
  },
  dotError: {
    borderColor: theme.colors.danger,
  },
  errorContainer: {
    minHeight: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
  },
  errorText: {
    fontSize: theme.typography.fontSizes.sm,
    color: loginColors.errorText,
    fontWeight: '600',
    textAlign: 'center',
  },
  hintText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    textAlign: 'center',
  },
  keypad: {
    alignItems: 'center',
    gap: 14,
  },
  keypadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  keyButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyButtonBio: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primaryBorder,
  },
  keyButtonAction: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  keySpacer: {
    width: 72,
    height: 72,
  },
  keyText: {
    fontSize: 26,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  footer: {
    alignItems: 'center',
    gap: 12,
    minHeight: 68,
    justifyContent: 'center',
  },
  biometricPillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: theme.borderRadius.full,
  },
  biometricPillText: {
    color: theme.colors.textOnPrimary,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
  },
  switchAccountBtn: {
    paddingVertical: 6,
  },
  switchAccountText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
