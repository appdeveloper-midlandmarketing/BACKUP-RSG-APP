import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  useWindowDimensions,
  TextInputProps,
  Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { theme, loginColors } from '../theme';
import { authStorage, DEFAULT_SERVER_URL } from '../services/storage';
import { API_URL } from '../config';
import { getPluginScreens } from '../plugins';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface LoginFieldProps extends TextInputProps {
  label: string;
  labelIcon: IconName;
  leftIcon: IconName;
  rightElement?: React.ReactNode;
}

const LoginField: React.FC<LoginFieldProps> = ({
  label,
  labelIcon,
  leftIcon,
  rightElement,
  ...inputProps
}) => {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.fieldGroup}>
      <View style={styles.fieldLabelRow}>
        <MaterialCommunityIcons
          name={labelIcon}
          size={16}
          color={loginColors.labelIcon}
        />
        <Text style={styles.fieldLabel}>{label}</Text>
      </View>

      <View style={[styles.inputBox, focused && styles.inputBoxFocused]}>
        <MaterialCommunityIcons
          name={leftIcon}
          size={19}
          color={loginColors.inputIcon}
          style={styles.inputLeftIcon}
        />
        <TextInput
          style={styles.textInput}
          placeholderTextColor={loginColors.inputPlaceholder}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...inputProps}
        />
        {rightElement}
      </View>
    </View>
  );
};

export const LoginScreen: React.FC = () => {
  const {
    login,
    loginWithBiometrics,
    biometricStatus,
    biometricsEnabled,
  } = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState('');
  const [showContact, setShowContact] = useState(false);
  const [hasBiometricSession, setHasBiometricSession] = useState(false);
  const [showServerModal, setShowServerModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [customServerInput, setCustomServerInput] = useState('');
  const [testStatus, setTestStatus] = useState<{ loading: boolean; ok?: boolean; message?: string } | null>(null);

  const HelpSupportComponent = getPluginScreens().find(
    (s) => s.name === 'HelpSupport'
  )?.component;

  useFocusEffect(
    useCallback(() => {
      authStorage.getServerUrl().then((url) => {
        setServerUrl(url);
        setCustomServerInput(url);
      });
      // Check if device biometrics login is enabled and a session is stored
      authStorage.getBiometricSession().then((session) => {
        setHasBiometricSession(!!session);
      });
    }, [])
  );

  const handleTestConnection = async (targetUrl: string) => {
    const url = targetUrl.trim();
    if (!url) return;
    setTestStatus({ loading: true });
    try {
      const cleanUrl = url.endsWith('/') ? url.slice(0, -1) : url;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`${cleanUrl}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        setTestStatus({ loading: false, ok: true, message: 'Server reached successfully!' });
      } else {
        setTestStatus({ loading: false, ok: false, message: `Server responded with HTTP ${res.status}` });
      }
    } catch {
      setTestStatus({ loading: false, ok: false, message: 'Cannot reach server at this address.' });
    }
  };

  const handleSaveServerUrl = async () => {
    const trimmed = customServerInput.trim();
    if (!trimmed) return;
    const cleanUrl = trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
    await authStorage.setServerUrl(cleanUrl);
    setServerUrl(cleanUrl);
    setShowServerModal(false);
    setErrorMessage(null);
  };

  const handleResetServerUrl = async () => {
    await authStorage.clearServerUrl();
    const defaultUrl = DEFAULT_SERVER_URL;
    setServerUrl(defaultUrl);
    setCustomServerInput(defaultUrl);
    setTestStatus(null);
    setShowServerModal(false);
    setErrorMessage(null);
  };

  // Biometric unlock is OPTIONAL and manual-only: it is never auto-triggered
  // on mount, so it can never block normal email/password login.
  const handleBiometricUnlock = async () => {
    setErrorMessage(null);
    setIsLoading(true);
    try {
      const ok = await loginWithBiometrics();
      if (!ok) {
        setHasBiometricSession(false);
      }
    } catch (err: any) {
      setHasBiometricSession(false);
      setErrorMessage(
        err?.message || 'Biometric session expired. Please sign in with your password.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async () => {
    const cleanEmail = (email || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!cleanEmail || !password) {
      setErrorMessage('Please enter both email and password.');
      return;
    }

    setErrorMessage(null);
    setIsLoading(true);

    try {
      await login({ email: cleanEmail, password });
    } catch (err: any) {
      const status: number | undefined = err?.status;
      const code: string | undefined = err?.code;

      if (
        err?.isTimeout ||
        err?.isNetworkError ||
        status === 0 ||
        code === 'NETWORK_ERROR' ||
        code === 'TIMEOUT'
      ) {
        setErrorMessage(
          `Cannot reach server at ${serverUrl || API_URL}. Check Wi-Fi and API URL.`
        );
      } else if (status === 401) {
        setErrorMessage('Invalid email or password.');
      } else if (status === 403) {
        setErrorMessage(
          err?.message ||
            'This account has been suspended. Please contact operations management.'
        );
      } else if (
        status === 429 ||
        status === 423 ||
        code === 'TOO_MANY_ATTEMPTS' ||
        code === 'ACCOUNT_LOCKED'
      ) {
        setErrorMessage(
          err?.message || 'Too many failed login attempts. Please try again later.'
        );
      } else {
        setErrorMessage(
          `Error ${status ?? 'unknown'}: ${err?.message || 'Login failed. Please try again.'}`
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Curve geometry for the black header + thick red bottom border
  const curveWidth = Math.max(width * 1.65, 620);
  const curveRadius = curveWidth * 0.75;
  const headerBorderThickness = 8;
  const headerHeight = insets.top + 178;

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={['bottom']}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardView}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            {/* Black Curved Header Banner with Thick Red Bottom Border */}
            <View
              style={[
                styles.headerWrapper,
                { minHeight: headerHeight + headerBorderThickness },
              ]}
            >
              <View
                pointerEvents="none"
                style={[
                  styles.headerCurveClip,
                  { height: headerHeight + headerBorderThickness },
                ]}
              >
                <View
                  style={[
                    styles.headerAccentArc,
                    {
                      width: curveWidth,
                      height: headerHeight + headerBorderThickness,
                      borderBottomLeftRadius: curveRadius,
                      borderBottomRightRadius: curveRadius,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.headerMainArc,
                    {
                      width: curveWidth,
                      height: headerHeight,
                      borderBottomLeftRadius: curveRadius,
                      borderBottomRightRadius: curveRadius,
                    },
                  ]}
                >
                  <View style={styles.headerRedGlow} />
                </View>
              </View>

              <View
                style={[
                  styles.headerContent,
                  { paddingTop: insets.top + theme.spacing.lg },
                ]}
              >
                <View style={styles.logoBadge}>
                  <Image
                    source={require('../../assets/rsg-logo.png')}
                    style={styles.logoImage}
                    resizeMode="contain"
                  />
                </View>

                <Text style={styles.appName}>REGION SECURITY GUARDING</Text>

                <View style={styles.taglineRow}>
                  <View style={styles.taglineLine} />
                  <Text style={styles.appTagline}>
                    Guard Patrol &amp; Attendance Terminal
                  </Text>
                  <View style={styles.taglineLine} />
                </View>
              </View>

              {/* Header Help & Support Button */}
              {HelpSupportComponent && (
                <TouchableOpacity
                  style={[styles.headerHelpBtn, { top: insets.top + 10 }]}
                  onPress={() => setShowHelpModal(true)}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  accessibilityLabel="Help and Support"
                >
                  <MaterialCommunityIcons
                    name="lifebuoy"
                    size={17}
                    color="rgba(255, 255, 255, 0.92)"
                  />
                  <Text style={styles.headerHelpBtnText}>Help &amp; Support</Text>
                </TouchableOpacity>
              )}

              {/* Header Settings Button (Configure Server URL) */}
              <TouchableOpacity
                style={[styles.headerSettingsBtn, { top: insets.top + 10 }]}
                onPress={() => {
                  setCustomServerInput(serverUrl || API_URL);
                  setTestStatus(null);
                  setShowServerModal(true);
                }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityLabel="Server Settings"
              >
                <MaterialCommunityIcons
                  name="cog-outline"
                  size={22}
                  color="rgba(255, 255, 255, 0.85)"
                />
              </TouchableOpacity>
            </View>

            {/* Centered Elevated White Card */}
            <View style={styles.bodyContainer}>
              <View style={styles.card}>
                <View style={styles.shieldBadge}>
                  <MaterialCommunityIcons
                    name="shield-check-outline"
                    size={24}
                    color={loginColors.shieldBadgeIcon}
                  />
                </View>

                <Text style={styles.cardTitle}>Login</Text>
                <Text style={styles.cardSubtitle}>
                  Sign in to access the Guard App
                </Text>

                {errorMessage && (
                  <View style={styles.errorBox}>
                    <MaterialCommunityIcons
                      name="alert-circle"
                      size={18}
                      color={loginColors.errorText}
                    />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={styles.errorText}>{errorMessage}</Text>
                      {errorMessage.includes('Cannot reach server') && (
                        <TouchableOpacity
                          onPress={() => {
                            setCustomServerInput(serverUrl || API_URL);
                            setTestStatus(null);
                            setShowServerModal(true);
                          }}
                          style={styles.changeServerLink}
                        >
                          <MaterialCommunityIcons
                            name="server"
                            size={14}
                            color={theme.colors.primary}
                          />
                          <Text style={styles.changeServerLinkText}>
                            Configure Server URL
                          </Text>
                        </TouchableOpacity>
                      )}
                      {HelpSupportComponent &&
                        errorMessage.toLowerCase().includes('locked') && (
                          <TouchableOpacity
                            onPress={() => setShowHelpModal(true)}
                            style={styles.changeServerLink}
                          >
                            <MaterialCommunityIcons
                              name="lifebuoy"
                              size={14}
                              color={theme.colors.primary}
                            />
                            <Text style={styles.changeServerLinkText}>
                              Request Account Unlock (Help &amp; Support)
                            </Text>
                          </TouchableOpacity>
                        )}
                    </View>
                  </View>
                )}

                <LoginField
                  label="Employee Email"
                  labelIcon="email-outline"
                  leftIcon="email-outline"
                  placeholder="guard1@region.com"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <LoginField
                  label="Password"
                  labelIcon="lock-outline"
                  leftIcon="lock-outline"
                  placeholder="••••••••••••"
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  secureTextEntry={!showPassword}
                  rightElement={
                    <TouchableOpacity
                      onPress={() => setShowPassword((prev) => !prev)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityLabel={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                    >
                      <MaterialCommunityIcons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={loginColors.inputIcon}
                      />
                    </TouchableOpacity>
                  }
                />

                {/* Primary Sign In CTA */}
                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    isLoading && styles.buttonDisabled,
                  ]}
                  onPress={handleLogin}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  {isLoading ? (
                    <ActivityIndicator
                      color={loginColors.primaryButtonText}
                      size="small"
                    />
                  ) : (
                    <View style={styles.buttonContentRow}>
                      <MaterialCommunityIcons
                        name="login"
                        size={20}
                        color={loginColors.primaryButtonText}
                      />
                      <Text style={styles.primaryButtonText}>
                        Sign In 
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>

                {/* Native Device Biometric Login Button (Face ID / Fingerprint) */}
                {biometricsEnabled && biometricStatus.isAvailable && hasBiometricSession && (
                  <TouchableOpacity
                    style={styles.faceAuthButton}
                    onPress={handleBiometricUnlock}
                    activeOpacity={0.85}
                    disabled={isLoading}
                  >
                    <View style={styles.buttonContentRow}>
                      <MaterialCommunityIcons
                        name={
                          biometricStatus.biometryType === 'FaceID'
                            ? 'face-recognition'
                            : 'fingerprint'
                        }
                        size={21}
                        color={theme.colors.primary}
                      />
                      <Text style={styles.faceAuthButtonText}>
                        {biometricStatus.biometryType === 'FaceID'
                          ? 'Sign in with Face ID'
                          : biometricStatus.biometryType === 'TouchID'
                            ? 'Sign in with Fingerprint'
                            : 'Biometric Login'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}
              </View>

              {/* Bottom Contact Us Section */}
              <View style={styles.contactSection}>
                <Text style={styles.contactHelperText}>
                  Having trouble accessing your account?
                </Text>

                <TouchableOpacity
                  style={styles.contactCardButton}
                  onPress={() => setShowContact((prev) => !prev)}
                  activeOpacity={0.8}
                >
                  <View style={styles.contactIconBadge}>
                    <MaterialCommunityIcons
                      name="headset"
                      size={18}
                      color={loginColors.shieldBadgeIcon}
                    />
                  </View>

                  <View style={styles.contactTextBlock}>
                    <Text style={styles.contactTitle}>Contact Us</Text>
                    <Text style={styles.contactSubtitle}>
                      Operations &amp; Guard Support
                    </Text>
                  </View>

                  <MaterialCommunityIcons
                    name={showContact ? 'chevron-up' : 'chevron-right'}
                    size={20}
                    color={loginColors.inputIcon}
                  />
                </TouchableOpacity>

                {showContact && (
                  <View style={styles.contactDetailsCard}>
                    <Text style={styles.contactDetailsText}>
                      For login credentials, password resets, or shift access
                      issues, please reach out to your Branch Supervisor or the
                      RSG Operations Control Room.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* ─── Help & Support Modal (Pre-Auth Login Unlock) ─── */}
      {HelpSupportComponent && (
        <Modal
          visible={showHelpModal}
          animationType="slide"
          onRequestClose={() => setShowHelpModal(false)}
        >
          <HelpSupportComponent
            mode="pre_auth"
            initialEmail={email}
            onClose={() => setShowHelpModal(false)}
          />
        </Modal>
      )}

      {/* ─── Server Configuration Modal ─── */}
      <Modal
        visible={showServerModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowServerModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleRow}>
                <MaterialCommunityIcons
                  name="server-network"
                  size={20}
                  color={theme.colors.primary}
                />
                <Text style={styles.modalTitle}>Server Configuration</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowServerModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <MaterialCommunityIcons
                  name="close"
                  size={20}
                  color={theme.colors.textMuted}
                />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              Specify your backend server URL (e.g. your PC's Wi-Fi IP on port 4000).
            </Text>

            <View style={styles.serverInputWrapper}>
              <TextInput
                style={styles.serverInput}
                value={customServerInput}
                onChangeText={(val) => {
                  setCustomServerInput(val);
                  setTestStatus(null);
                }}
                placeholder="http://192.168.1.8:4000"
                placeholderTextColor={theme.colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            {testStatus && (
              <View
                style={[
                  styles.testStatusBox,
                  testStatus.ok ? styles.testSuccessBox : styles.testFailBox,
                ]}
              >
                <MaterialCommunityIcons
                  name={testStatus.ok ? 'check-circle' : 'alert-circle'}
                  size={16}
                  color={testStatus.ok ? theme.colors.success : theme.colors.danger}
                />
                <Text
                  style={[
                    styles.testStatusText,
                    testStatus.ok ? styles.testSuccessText : styles.testFailText,
                  ]}
                >
                  {testStatus.message}
                </Text>
              </View>
            )}

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={styles.testBtn}
                onPress={() => handleTestConnection(customServerInput)}
                disabled={testStatus?.loading}
              >
                {testStatus?.loading ? (
                  <ActivityIndicator size="small" color={theme.colors.ink} />
                ) : (
                  <Text style={styles.testBtnText}>Test</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.resetBtn}
                onPress={handleResetServerUrl}
              >
                <Text style={styles.resetBtnText}>Reset</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveServerUrl}
              >
                <Text style={styles.saveBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: loginColors.pageBackground,
  },
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },

  // Curved Black Header
  headerWrapper: {
    position: 'relative',
    width: '100%',
    justifyContent: 'center',
  },
  headerCurveClip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    alignItems: 'center',
  },
  headerAccentArc: {
    position: 'absolute',
    top: 0,
    backgroundColor: loginColors.headerAccent,
  },
  headerMainArc: {
    position: 'absolute',
    top: 0,
    backgroundColor: loginColors.headerBackground,
    overflow: 'hidden',
    alignItems: 'center',
  },
  headerRedGlow: {
    position: 'absolute',
    bottom: -115,
    width: 340,
    height: 220,
    borderRadius: 170,
    backgroundColor: loginColors.headerGlow,
  },
  headerContent: {
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.lg + 2,
  },
  logoBadge: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: loginColors.logoBadgeBackground,
    borderWidth: 1,
    borderColor: loginColors.logoBadgeBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  logoImage: {
    width: 36,
    height: 36,
  },
  appName: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '900',
    color: loginColors.headerTitle,
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  taglineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.xs + 2,
    gap: theme.spacing.sm,
  },
  taglineLine: {
    width: 24,
    height: 1.5,
    backgroundColor: loginColors.headerAccent,
  },
  appTagline: {
    fontSize: theme.typography.fontSizes.xs + 1,
    color: loginColors.headerSubtitle,
    letterSpacing: 0.2,
  },

  // Card & Footer Alignment (both sit neatly beneath the header without bottom-pinning Contact Us)
  bodyContainer: {
    flex: 1,
    paddingHorizontal: theme.spacing.base + 2,
    paddingTop: theme.spacing.base,
    paddingBottom: theme.spacing.xl,
  },

  // Elevated White Card (low, subtle shadow)
  card: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: loginColors.cardBackground,
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    borderColor: loginColors.cardBorder,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.xl,
    paddingBottom: theme.spacing.xl,
    shadowColor: loginColors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  shieldBadge: {
    alignSelf: 'center',
    width: 44,
    height: 44,
    borderRadius: theme.borderRadius.md + 2,
    backgroundColor: loginColors.shieldBadgeBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  cardTitle: {
    fontSize: theme.typography.fontSizes.xl,
    fontWeight: '800',
    color: loginColors.cardTitle,
    textAlign: 'center',
  },
  cardSubtitle: {
    fontSize: theme.typography.fontSizes.sm,
    color: loginColors.cardSubtitle,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: theme.spacing.lg,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: loginColors.errorBg,
    borderColor: loginColors.errorBorder,
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.sm + 2,
    marginBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  errorText: {
    flex: 1,
    color: loginColors.errorText,
    fontSize: theme.typography.fontSizes.xs + 1,
    lineHeight: 16,
  },

  // Inputs
  fieldGroup: {
    marginBottom: theme.spacing.base,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  fieldLabel: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
    color: loginColors.labelText,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: loginColors.inputBackground,
    borderWidth: 1,
    borderColor: loginColors.inputBorder,
    borderRadius: theme.borderRadius.md + 2,
    minHeight: theme.touchTargets.minHeight + 2,
    paddingHorizontal: theme.spacing.md,
  },
  inputBoxFocused: {
    borderColor: loginColors.inputBorderFocused,
  },
  inputLeftIcon: {
    marginRight: theme.spacing.sm + 2,
  },
  textInput: {
    flex: 1,
    fontSize: theme.typography.fontSizes.base,
    color: loginColors.inputText,
    paddingVertical: theme.spacing.sm,
  },

  // Action Buttons
  buttonContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  primaryButton: {
    backgroundColor: loginColors.primaryButtonBg,
    borderRadius: theme.borderRadius.md + 4,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.xs,
    shadowColor: loginColors.primaryButtonShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 5,
    elevation: 2,
  },
  primaryButtonText: {
    color: loginColors.primaryButtonText,
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: loginColors.secondaryButtonBg,
    borderColor: loginColors.secondaryButtonBorder,
    borderWidth: 1,
    borderRadius: theme.borderRadius.md + 4,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.md,
  },
  secondaryButtonText: {
    color: loginColors.secondaryButtonText,
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '700',
  },
  faceAuthButton: {
    backgroundColor: '#ffffff',
    borderColor: '#eb0505',
    borderWidth: 1.5,
    borderRadius: theme.borderRadius.md + 4,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.md,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  faceAuthButtonText: {
    color: '#eb0505',
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.65,
  },

  // Bottom Contact Us
  contactSection: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    marginTop: theme.spacing.xl,
  },
  contactHelperText: {
    fontSize: theme.typography.fontSizes.xs + 1,
    color: loginColors.cardSubtitle,
    textAlign: 'center',
    marginBottom: theme.spacing.sm,
  },
  contactCardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: loginColors.cardBackground,
    borderWidth: 1,
    borderColor: loginColors.cardBorder,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.base,
    gap: theme.spacing.md,
    shadowColor: loginColors.cardShadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  contactIconBadge: {
    width: 36,
    height: 36,
    borderRadius: theme.borderRadius.md,
    backgroundColor: loginColors.shieldBadgeBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactTextBlock: {
    flex: 1,
  },
  contactTitle: {
    fontSize: theme.typography.fontSizes.sm + 1,
    fontWeight: '700',
    color: loginColors.cardTitle,
  },
  contactSubtitle: {
    fontSize: theme.typography.fontSizes.xs + 1,
    color: loginColors.cardSubtitle,
    marginTop: 1,
  },
  contactDetailsCard: {
    marginTop: theme.spacing.sm,
    backgroundColor: loginColors.cardBackground,
    borderWidth: 1,
    borderColor: loginColors.cardBorder,
    borderRadius: theme.borderRadius.md + 2,
    padding: theme.spacing.md,
  },
  contactDetailsText: {
    fontSize: theme.typography.fontSizes.xs + 1,
    color: loginColors.cardSubtitle,
    lineHeight: 18,
    textAlign: 'center',
  },
  headerSettingsBtn: {
    position: 'absolute',
    right: theme.spacing.lg,
    zIndex: 20,
    padding: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  headerHelpBtn: {
    position: 'absolute',
    left: theme.spacing.lg,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  headerHelpBtnText: {
    color: 'rgba(255, 255, 255, 0.95)',
    fontSize: 12,
    fontWeight: '700',
  },
  changeServerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  changeServerLinkText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.primary,
    textDecorationLine: 'underline',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.base,
  },
  modalContent: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.xs,
  },
  modalHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  modalTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.text,
  },
  modalSubtitle: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    lineHeight: 18,
    marginBottom: theme.spacing.md,
  },
  serverInputWrapper: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.backgroundDarker,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: Platform.OS === 'ios' ? theme.spacing.sm : 2,
    marginBottom: theme.spacing.md,
  },
  serverInput: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.text,
    height: 40,
  },
  testStatusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: theme.borderRadius.sm,
    marginBottom: theme.spacing.md,
  },
  testSuccessBox: {
    backgroundColor: theme.colors.successBg,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
  },
  testFailBox: {
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
  },
  testStatusText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
  },
  testSuccessText: {
    color: theme.colors.success,
  },
  testFailText: {
    color: theme.colors.danger,
  },
  modalActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  testBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.backgroundDarker,
  },
  testBtnText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.text,
  },
  resetBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: 'transparent',
  },
  resetBtnText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  saveBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primary,
  },
  saveBtnText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
});
