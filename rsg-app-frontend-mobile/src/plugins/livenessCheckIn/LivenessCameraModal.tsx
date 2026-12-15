import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';
import { useCameraPermissions } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { buildLivenessDetectorHtml } from './livenessHtml';

type DetectorPhase =
  | 'loading'
  | 'no_face'
  | 'face_ready'
  | 'blink_wait'
  | 'reopen_wait'
  | 'verified'
  | 'error';

export interface LivenessCameraModalProps {
  visible: boolean;
  shiftName?: string;
  branchName?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  isSubmitting?: boolean;
  onCancel: () => void;
  onVerified: (photoUri: string) => void | Promise<void>;
}

/**
 * Isolated Expo Go-compatible live front-camera face & eye-blink verification modal.
 * Uses MediaPipe FaceLandmarker inside WebView to require:
 *   1) active single face detection in frame, and
 *   2) a real eye-blink transition (eyes open -> eyes closed -> eyes reopened)
 * before capturing and uploading the check-in photo.
 */
export const LivenessCameraModal: React.FC<LivenessCameraModalProps> = ({
  visible,
  shiftName,
  branchName,
  latitude,
  longitude,
  accuracyMeters,
  isSubmitting = false,
  onCancel,
  onVerified,
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<DetectorPhase>('loading');
  const [statusMessage, setStatusMessage] = useState<string>(
    'Initializing face & blink detector...'
  );
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [detectorKey, setDetectorKey] = useState<number>(0);

  const htmlSource = useMemo(
    () =>
      buildLivenessDetectorHtml({
        latitude,
        longitude,
        accuracyMeters,
        branchName,
      }),
    [latitude, longitude, accuracyMeters, branchName]
  );

  const resetFlow = () => {
    setPhase('loading');
    setStatusMessage('Initializing face & blink detector...');
    setCapturedUri(null);
    setErrorMessage(null);
    setDetectorKey((k) => k + 1);
  };

  useEffect(() => {
    if (!visible) {
      setCapturedUri(null);
      setErrorMessage(null);
      setPhase('loading');
      return;
    }
    if (!permission?.granted && permission?.canAskAgain !== false) {
      requestPermission();
    }
  }, [visible]);

  const handleWebViewMessage = async (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);

      if (msg.type === 'status') {
        if (msg.blinkState === 'LOADING') {
          setPhase('loading');
        } else if (!msg.faceDetected || msg.blinkState === 'NO_FACE') {
          setPhase('no_face');
        } else if (msg.blinkState === 'WAIT_OPEN') {
          setPhase('face_ready');
        } else if (msg.blinkState === 'WAIT_BLINK') {
          setPhase('blink_wait');
        } else if (msg.blinkState === 'WAIT_REOPEN') {
          setPhase('reopen_wait');
        }
        if (msg.message) {
          setStatusMessage(msg.message);
        }
        return;
      }

      if (msg.type === 'verified' && typeof msg.dataUrl === 'string') {
        setPhase('verified');
        setStatusMessage('Blink verified! Saving & checking in...');

        const base64 = msg.dataUrl.replace(/^data:image\/\w+;base64,/, '');
        const targetFile = new File(
          Paths.cache,
          `liveness-checkin-${Date.now()}.jpg`
        );
        targetFile.create({ intermediates: true, overwrite: true });
        await targetFile.write(base64, { encoding: 'base64' });

        setCapturedUri(targetFile.uri);
        await onVerified(targetFile.uri);
        return;
      }

      if (msg.type === 'error') {
        setPhase('error');
        setErrorMessage(
          msg.message || 'Face & blink verification could not start.'
        );
      }
    } catch (err: any) {
      setPhase('error');
      setErrorMessage(
        err?.message || 'Unexpected error during blink verification.'
      );
    }
  };

  const ovalStyle =
    phase === 'verified'
      ? styles.faceOvalVerified
      : phase === 'blink_wait' || phase === 'reopen_wait'
        ? styles.faceOvalActive
        : phase === 'no_face' || phase === 'error'
          ? styles.faceOvalError
          : styles.faceOval;

  const statusIcon =
    phase === 'verified'
      ? 'check-circle'
      : phase === 'blink_wait'
        ? 'eye-outline'
        : phase === 'reopen_wait'
          ? 'eye-off-outline'
          : phase === 'no_face' || phase === 'error'
            ? 'alert-circle-outline'
            : 'face-recognition';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onCancel}
    >
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          {/* Top Bar */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Live Face & Blink Check</Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                {shiftName || 'Assigned Shift'}
                {branchName ? ` • ${branchName}` : ''}
              </Text>
            </View>
            <Pressable
              onPress={onCancel}
              disabled={isSubmitting || phase === 'verified'}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.closeButtonPressed,
              ]}
            >
              <MaterialCommunityIcons
                name="close"
                size={22}
                color={theme.colors.textOnInk}
              />
            </Pressable>
          </View>

          {!permission ? (
            <View style={styles.centeredBox}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
              <Text style={styles.permissionText}>
                Checking camera permissions...
              </Text>
            </View>
          ) : !permission.granted ? (
            <View style={styles.centeredBox}>
              <View style={styles.permissionIcon}>
                <MaterialCommunityIcons
                  name="camera-lock-outline"
                  size={36}
                  color={theme.colors.primary}
                />
              </View>
              <Text style={styles.permissionTitle}>Camera Access Required</Text>
              <Text style={styles.permissionText}>
                Live face and eye-blink verification requires front-camera
                access to attach your check-in photo.
              </Text>
              <Pressable style={styles.primaryButton} onPress={requestPermission}>
                <Text style={styles.primaryButtonText}>Allow Camera</Text>
              </Pressable>
              <Pressable style={styles.secondaryButton} onPress={onCancel}>
                <Text style={styles.secondaryButtonText}>Cancel Check-In</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.cameraStage}>
              <View style={styles.cameraFrame}>
                {capturedUri ? (
                  <Image
                    source={{ uri: capturedUri }}
                    style={styles.cameraView}
                  />
                ) : (
                  <WebView
                    key={detectorKey}
                    source={{ html: htmlSource, baseUrl: 'https://localhost' }}
                    style={styles.cameraView}
                    originWhitelist={['*']}
                    javaScriptEnabled
                    domStorageEnabled
                    mediaPlaybackRequiresUserAction={false}
                    allowsInlineMediaPlayback
                    mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
                    onMessage={handleWebViewMessage}
                    onError={() => {
                      setPhase('error');
                      setErrorMessage(
                        'Unable to load face & blink detector. Check internet connection and retry.'
                      );
                    }}
                  />
                )}

                {/* Oval Face Guide Overlay */}
                <View pointerEvents="none" style={styles.overlayContainer}>
                  <View style={ovalStyle} />
                </View>

                {/* Live Face / Blink Status Pill */}
                <View style={styles.statusPill}>
                  {phase === 'loading' ? (
                    <ActivityIndicator
                      size="small"
                      color={theme.colors.textOnInk}
                    />
                  ) : (
                    <MaterialCommunityIcons
                      name={statusIcon}
                      size={18}
                      color={
                        phase === 'verified'
                          ? theme.colors.success
                          : phase === 'no_face' || phase === 'error'
                            ? theme.colors.primary
                            : theme.colors.textOnInk
                      }
                    />
                  )}
                  <Text style={styles.statusPillText}>{statusMessage}</Text>
                </View>
              </View>

              {/* Footer Instructions */}
              <View style={styles.footerCard}>
                <Text style={styles.instructionTitle}>
                  {phase === 'verified'
                    ? 'Face & Blink Verified'
                    : phase === 'error'
                      ? 'Verification Error'
                      : 'Blink Both Eyes After Face Detection'}
                </Text>
                <Text style={styles.instructionSub}>
                  {phase === 'verified'
                    ? isSubmitting
                      ? 'Uploading live verification photo & clocking in...'
                      : 'Check-in photo captured successfully.'
                    : phase === 'error'
                      ? errorMessage
                      : 'Photo captures automatically ONLY when your face is detected inside the oval and you blink both eyes.'}
                </Text>

                {phase === 'error' && (
                  <Pressable style={styles.primaryButton} onPress={resetFlow}>
                    <MaterialCommunityIcons
                      name="refresh"
                      size={18}
                      color={theme.colors.textOnPrimary}
                    />
                    <Text style={styles.primaryButtonText}>
                      Retry Verification
                    </Text>
                  </Pressable>
                )}

                {phase === 'verified' && isSubmitting && (
                  <View style={styles.loadingBanner}>
                    <ActivityIndicator
                      size="small"
                      color={theme.colors.primary}
                    />
                    <Text style={styles.loadingText}>
                      Uploading photo & checking in...
                    </Text>
                  </View>
                )}
              </View>
            </View>
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.black,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.base,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.inkHover,
    gap: theme.spacing.sm,
  },
  headerTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.textOnInk,
  },
  headerSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.borderLight,
    marginTop: 2,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.inkHover,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButtonPressed: {
    backgroundColor: theme.colors.primary,
  },
  centeredBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.xl,
    gap: theme.spacing.md,
  },
  permissionIcon: {
    width: 72,
    height: 72,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.primaryMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  permissionTitle: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '800',
    color: theme.colors.textOnInk,
    textAlign: 'center',
  },
  permissionText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.borderLight,
    textAlign: 'center',
    lineHeight: 20,
  },
  cameraStage: {
    flex: 1,
    padding: theme.spacing.base,
    justifyContent: 'space-between',
    gap: theme.spacing.base,
  },
  cameraFrame: {
    flex: 1,
    borderRadius: theme.borderRadius.xl,
    overflow: 'hidden',
    backgroundColor: theme.colors.inkHover,
    borderWidth: 2,
    borderColor: theme.colors.inkHover,
    position: 'relative',
  },
  cameraView: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: theme.colors.black,
  },
  overlayContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  faceOval: {
    width: 220,
    height: 290,
    borderRadius: 140,
    borderWidth: 3,
    borderColor: theme.colors.textOnInk,
    borderStyle: 'dashed',
  },
  faceOvalActive: {
    width: 220,
    height: 290,
    borderRadius: 140,
    borderWidth: 3,
    borderColor: theme.colors.primary,
    borderStyle: 'solid',
  },
  faceOvalVerified: {
    width: 220,
    height: 290,
    borderRadius: 140,
    borderWidth: 3,
    borderColor: theme.colors.success,
    borderStyle: 'solid',
  },
  faceOvalError: {
    width: 220,
    height: 290,
    borderRadius: 140,
    borderWidth: 3,
    borderColor: theme.colors.danger,
    borderStyle: 'solid',
  },
  statusPill: {
    position: 'absolute',
    bottom: theme.spacing.base,
    left: theme.spacing.base,
    right: theme.spacing.base,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.overlayPill,
    paddingHorizontal: theme.spacing.base,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.borderRadius.full,
  },
  statusPillText: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.textOnInk,
    textAlign: 'center',
    flexShrink: 1,
  },
  footerCard: {
    backgroundColor: theme.colors.inkHover,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.base,
    gap: theme.spacing.sm,
  },
  instructionTitle: {
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
    color: theme.colors.textOnInk,
  },
  instructionSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.borderLight,
    lineHeight: 18,
  },
  primaryButton: {
    height: theme.touchTargets.minHeight,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    marginTop: theme.spacing.xs,
  },
  primaryButtonText: {
    color: theme.colors.textOnPrimary,
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '800',
  },
  secondaryButton: {
    height: theme.touchTargets.minHeight,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderLight,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
  },
  secondaryButtonText: {
    color: theme.colors.textOnInk,
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '700',
  },
  loadingBanner: {
    height: theme.touchTargets.minHeight,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.ink,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  loadingText: {
    color: theme.colors.textOnInk,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
  },
});
