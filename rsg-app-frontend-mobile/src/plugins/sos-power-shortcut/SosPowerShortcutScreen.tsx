import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import {
  getPermissionSummary,
  openDeviceSettings,
  requestRequiredPermissions,
} from './permissions';
import { sosShortcutStorage } from './storage';
import { SOS_SHORTCUT_DEEP_LINK } from './triggerSosFromShortcut';
import {
  DEFAULT_SOS_SHORTCUT_SETTINGS,
  PermissionState,
  PermissionStatusSummary,
  SosShortcutSettings,
} from './types';

function renderBadgeText(status: PermissionState | 'not_applicable'): string {
  if (status === 'granted') return 'Granted';
  if (status === 'denied') return 'Denied';
  if (status === 'not_applicable') return 'N/A';
  return 'Not Set';
}

export const SosPowerShortcutScreen: React.FC<{ navigation: any }> = ({
  navigation,
}) => {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<SosShortcutSettings>(
    DEFAULT_SOS_SHORTCUT_SETTINGS
  );
  const [permissions, setPermissions] = useState<PermissionStatusSummary | null>(
    null
  );

  const refreshState = useCallback(async () => {
    const [loadedSettings, permSummary] = await Promise.all([
      sosShortcutStorage.getSettings(),
      getPermissionSummary(),
    ]);
    setSettings(loadedSettings);
    setPermissions(permSummary);
    setLoading(false);
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const handleToggleEnabled = async (nextEnabled: boolean) => {
    if (nextEnabled) {
      const { summary, minimumGranted } = await requestRequiredPermissions();
      setPermissions(summary);
      if (!minimumGranted) {
        Alert.alert(
          'Location Permission Required',
          'Foreground Location permission is required so SOS alerts triggered from the shortcut include your GPS position.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: openDeviceSettings },
          ]
        );
        return;
      }
      const updated = await sosShortcutStorage.updateSettings({ enabled: true });
      setSettings(updated);
      return;
    }

    const updated = await sosShortcutStorage.updateSettings({ enabled: false });
    setSettings(updated);
  };

  const handleRequestPermissions = async () => {
    const { summary } = await requestRequiredPermissions();
    setPermissions(summary);
  };

  const handleToggleCountdown = async (useCountdown: boolean) => {
    const updated = await sosShortcutStorage.updateSettings({
      countdownSeconds: useCountdown ? 3 : 0,
    });
    setSettings(updated);
  };

  const handleToggleVibrate = async (vibrate: boolean) => {
    const updated = await sosShortcutStorage.updateSettings({
      vibrateOnTrigger: vibrate,
    });
    setSettings(updated);
  };

  const handleTestShortcut = async () => {
    if (!settings.enabled) {
      Alert.alert(
        'Shortcut Disabled',
        'Enable the SOS Power Shortcut toggle above before testing.'
      );
      return;
    }
    try {
      await Linking.openURL(SOS_SHORTCUT_DEEP_LINK);
    } catch {
      Alert.alert('Test Unavailable', 'Could not invoke deep link test.');
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          accessibilityLabel="Go back"
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={24}
            color={theme.colors.text}
          />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>3x Power SOS Shortcut</Text>
          <Text style={styles.headerSubtitle}>
            Device-level emergency trigger settings
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Master Enable/Disable Card */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={styles.rowLeft}>
              <View style={styles.iconBox}>
                <MaterialCommunityIcons
                  name="power-standby"
                  size={24}
                  color={theme.colors.primary}
                />
              </View>
              <View style={styles.flexText}>
                <Text style={styles.cardTitle}>Enable SOS Shortcut</Text>
                <Text style={styles.cardDesc}>
                  Press power button 3 times rapidly to trigger SOS on this
                  device.
                </Text>
              </View>
            </View>
            <Switch
              value={settings.enabled}
              onValueChange={handleToggleEnabled}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>
        </View>

        {/* Permissions Card (iOS & Android) */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>
            DEVICE PERMISSIONS ({Platform.OS === 'ios' ? 'IPHONE / IOS' : 'ANDROID'})
          </Text>

          <View style={styles.permRow}>
            <Text style={styles.permName}>Foreground Location (GPS)</Text>
            <Text
              style={[
                styles.permBadge,
                permissions?.locationForeground === 'granted'
                  ? styles.permGranted
                  : styles.permPending,
              ]}
            >
              {renderBadgeText(permissions?.locationForeground || 'undetermined')}
            </Text>
          </View>

          <View style={styles.permRow}>
            <Text style={styles.permName}>
              Background Location ({Platform.OS === 'ios' ? 'Always' : 'All the time'})
            </Text>
            <Text
              style={[
                styles.permBadge,
                permissions?.locationBackground === 'granted'
                  ? styles.permGranted
                  : styles.permPending,
              ]}
            >
              {renderBadgeText(permissions?.locationBackground || 'undetermined')}
            </Text>
          </View>

          {Platform.OS === 'android' && (
            <View style={styles.permRow}>
              <Text style={styles.permName}>Background Service Notification</Text>
              <Text
                style={[
                  styles.permBadge,
                  permissions?.androidNotifications === 'granted'
                    ? styles.permGranted
                    : styles.permPending,
                ]}
              >
                {renderBadgeText(
                  permissions?.androidNotifications || 'undetermined'
                )}
              </Text>
            </View>
          )}

          <View style={styles.permActions}>
            <Pressable
              style={styles.secondaryBtn}
              onPress={handleRequestPermissions}
            >
              <Text style={styles.secondaryBtnText}>Request Permissions</Text>
            </Pressable>
            <Pressable style={styles.outlineBtn} onPress={openDeviceSettings}>
              <Text style={styles.outlineBtnText}>OS Settings</Text>
            </Pressable>
          </View>
        </View>

        {/* Safety Options */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>TRIGGER OPTIONS</Text>

          <View style={[styles.rowBetween, styles.optionRow]}>
            <View style={styles.flexText}>
              <Text style={styles.optionTitle}>3-Second Safety Countdown</Text>
              <Text style={styles.cardDesc}>
                Allows cancelling accidental pocket presses before alerting
                Control Room.
              </Text>
            </View>
            <Switch
              value={settings.countdownSeconds > 0}
              onValueChange={handleToggleCountdown}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>

          <View style={[styles.rowBetween, styles.optionRowLast]}>
            <View style={styles.flexText}>
              <Text style={styles.optionTitle}>Vibrate on Trigger</Text>
              <Text style={styles.cardDesc}>
                Tactile confirmation when the 3x shortcut fires.
              </Text>
            </View>
            <Switch
              value={settings.vibrateOnTrigger}
              onValueChange={handleToggleVibrate}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>
        </View>

        {/* Platform Guide */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>HOW IT WORKS ON THIS DEVICE</Text>
          {Platform.OS === 'android' ? (
            <Text style={styles.guideText}>
              {permissions?.nativeModuleAvailable
                ? 'Native Android Power-Button Listener is active. Pressing the Power button 3 times within 2.5 seconds triggers SOS even with the screen off.'
                : 'Running in Expo Go / JS mode: rapid 3x screen lock/unlock toggles while the app is open will trigger SOS. Build with EAS / Expo Prebuild to enable background screen-off detection.'}
            </Text>
          ) : (
            <Text style={styles.guideText}>
              Apple iOS reserves the physical Side button for Apple Pay and
              built-in Emergency SOS. On iPhone, rapid lock/unlock toggles while
              the app is open trigger SOS, AND you can bind iPhone Back Tap
              (Triple Tap) or the Action Button via Apple Shortcuts to open:{'\n'}
              {SOS_SHORTCUT_DEEP_LINK}
            </Text>
          )}
        </View>

        {/* Test Button */}
        <Pressable style={styles.testBtn} onPress={handleTestShortcut}>
          <MaterialCommunityIcons
            name="alarm-light-outline"
            size={20}
            color={theme.colors.textOnPrimary}
          />
          <Text style={styles.testBtnText}>Test SOS Shortcut (3s Countdown)</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  backBtn: {
    padding: 6,
    marginRight: 10,
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flexText: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  cardDesc: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
    lineHeight: 17,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.textDim,
    letterSpacing: 0.7,
    marginBottom: 12,
  },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  permName: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    flex: 1,
  },
  permBadge: {
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  permGranted: {
    backgroundColor: theme.colors.successBg,
    color: theme.colors.success,
  },
  permPending: {
    backgroundColor: theme.colors.warningBg,
    color: theme.colors.warning,
  },
  permActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: theme.colors.ink,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: theme.colors.textOnInk,
    fontSize: 13,
    fontWeight: '700',
  },
  outlineBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
  },
  outlineBtnText: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  optionRow: {
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  optionRowLast: {
    paddingTop: 12,
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  guideText: {
    fontSize: 13,
    color: theme.colors.textMuted,
    lineHeight: 20,
  },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.colors.primary,
    paddingVertical: 15,
    borderRadius: 14,
  },
  testBtnText: {
    color: theme.colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
});
