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
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { API_URL } from '../../config';
import { authStorage } from '../../services/storage';
import { theme } from '../../theme';

interface VersionManifest {
  latestVersion?: string;
  latestVersionCode?: number;
  downloadUrl?: string;
  message?: string;
}

type UpdateMode = 'ota' | 'apk' | null;

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export const UpdatePrompt: React.FC = () => {
  const [updateMode, setUpdateMode] = useState<UpdateMode>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [updateMessage, setUpdateMessage] = useState<string>(
    'A new version of RSG Guard Terminal is available. Please update to continue.',
  );
  const [isUpdating, setIsUpdating] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const isUpdatingRef = useRef(false);

  const checkForUpdates = useCallback(async () => {
    if (isUpdatingRef.current) return;
    try {
      const overrideUrl = await authStorage.getServerUrl();
      const baseUrl = (overrideUrl && overrideUrl.trim() ? overrideUrl.trim() : API_URL).replace(/\/+$/, '');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);

      try {
        const res = await fetch(`${baseUrl}/uploads/app-version.json?t=${Date.now()}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const manifest = (await res.json()) as VersionManifest;
          const currentVersion = Constants.expoConfig?.version ?? '1.0.0';
          const currentVersionCode = Constants.expoConfig?.android?.versionCode ?? 1;

          const hasNewerCode =
            Platform.OS === 'android' &&
            typeof manifest.latestVersionCode === 'number' &&
            manifest.latestVersionCode > currentVersionCode;
          const hasNewerSemver =
            typeof manifest.latestVersion === 'string' &&
            compareSemver(manifest.latestVersion, currentVersion) > 0;

          if ((hasNewerCode || hasNewerSemver) && manifest.downloadUrl) {
            const resolvedUrl = manifest.downloadUrl.startsWith('/')
              ? `${baseUrl}${manifest.downloadUrl}`
              : manifest.downloadUrl;
            setDownloadUrl(resolvedUrl);
            if (manifest.message) setUpdateMessage(manifest.message);
            setUpdateMode('apk');
            return;
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Offline or manifest not present; continue silently.
    }

    if (!__DEV__ && Updates.isEnabled) {
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable) {
          setErrorText(null);
          setUpdateMessage('A new app update is ready. Tap Update Now to download and apply it.');
          setUpdateMode('ota');
        }
      } catch {
        // Ignore OTA check errors when offline or unconfigured.
      }
    }
  }, []);

  useEffect(() => {
    void checkForUpdates();
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void checkForUpdates();
      }
    });
    return () => sub.remove();
  }, [checkForUpdates]);

  const handleUpdatePress = async () => {
    setErrorText(null);
    if (updateMode === 'apk' && downloadUrl) {
      try {
        await Linking.openURL(downloadUrl);
      } catch {
        setErrorText('Could not open download link. Check your network connection.');
      }
      return;
    }

    if (updateMode === 'ota') {
      isUpdatingRef.current = true;
      setIsUpdating(true);
      try {
        await Updates.fetchUpdateAsync();
        await Updates.reloadAsync();
      } catch {
        setErrorText('Failed to download update. Please try again.');
        isUpdatingRef.current = false;
        setIsUpdating(false);
      }
    }
  };

  if (!updateMode) return null;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.badge}>UPDATE REQUIRED</Text>
          <Text style={styles.title}>New Version Available</Text>
          <Text style={styles.message}>{updateMessage}</Text>
          {errorText ? <Text style={styles.error}>{errorText}</Text> : null}
          <Pressable
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            onPress={handleUpdatePress}
            disabled={isUpdating}
          >
            {isUpdating ? (
              <ActivityIndicator color={theme.colors.textOnPrimary} />
            ) : (
              <Text style={styles.buttonText}>Update Now</Text>
            )}
          </Pressable>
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
    padding: theme.spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.primaryMuted,
    color: theme.colors.primary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.sm,
    marginBottom: theme.spacing.sm,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: theme.spacing.xs,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.textMuted,
    marginBottom: theme.spacing.md,
  },
  error: {
    fontSize: 13,
    color: theme.colors.danger,
    marginBottom: theme.spacing.sm,
  },
  button: {
    minHeight: 48,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonPressed: {
    backgroundColor: theme.colors.primaryActive,
  },
  buttonText: {
    color: theme.colors.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
});
