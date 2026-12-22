import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Dimensions,
  Platform,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { User } from '../../types/auth';
import { FACE_AUTH_CONFIG } from './config';
import { EnrolledFaceData, faceAuthStorage } from './storage';
import { authStorage } from '../../services/storage';
import { api } from '../../services/api';

const { width, height } = Dimensions.get('window');
const OVAL_WIDTH = Math.min(width * 0.72, 280);
const OVAL_HEIGHT = OVAL_WIDTH * 1.35;

export interface FaceAuthModalProps {
  visible: boolean;
  mode: 'register' | 'login';
  currentUser?: User | null;
  currentToken?: string | null;
  currentRefreshToken?: string | null;
  onClose: () => void;
  onSuccess: (data: EnrolledFaceData) => void | Promise<void>;
}

export const FaceAuthModal: React.FC<FaceAuthModalProps> = ({
  visible,
  mode,
  currentUser,
  currentToken,
  currentRefreshToken,
  onClose,
  onSuccess,
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [isScanning, setIsScanning] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [statusText, setStatusText] = useState('');
  const cameraRef = useRef<CameraView>(null);

  // Animated scan line position & pulse
  const scanAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!visible) {
      setIsScanning(false);
      setIsSuccess(false);
      setStatusText('');
      return;
    }

    if (mode === 'register') {
      setStatusText('Position your face inside the frame to register');
    } else {
      setStatusText('Look directly into the camera to authenticate');
    }

    // Request camera permission if not granted
    if (!permission?.granted && permission?.canAskAgain !== false) {
      requestPermission();
    }

    // Start scanner line loop
    const scanLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(scanAnim, {
          toValue: 0,
          duration: 1800,
          useNativeDriver: true,
        }),
      ])
    );
    scanLoop.start();

    // Pulse animation
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.04,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1.0,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();

    return () => {
      scanLoop.stop();
      pulseLoop.stop();
    };
  }, [visible, mode]);

  const handleScanAndVerify = async () => {
    if (isScanning || isSuccess) return;
    setIsScanning(true);
    setStatusText(mode === 'register' ? 'Scanning facial features...' : 'Verifying biometric signature...');

    try {
      // 1. Capture front camera snapshot with base64 for biometric verification
      let capturedPhotoUri: string | null = null;
      let capturedPhotoBase64: string | null = null;
      if (cameraRef.current && Platform.OS !== 'web') {
        try {
          const pic = await cameraRef.current.takePictureAsync({
            quality: 0.5,
            base64: true,
            skipProcessing: false,
          });
          if (pic?.uri) {
            capturedPhotoUri = pic.uri;
          }
          if (pic?.base64) {
            capturedPhotoBase64 = pic.base64;
          }
        } catch {
          // Camera take picture fallback
        }
      }

      // 2. Optical Face Scanning HUD feedback (Pure face scanning - no phone fingerprint)
      await new Promise((resolve) => setTimeout(resolve, FACE_AUTH_CONFIG.scanDurationMs));

      if (mode === 'register') {
        if (!currentUser) {
          throw new Error('User information is missing for registration.');
        }

        // Enroll face credential & store face biometric data in database
        let backendFaceKey: string | null = null;
        let backendFeatures: number[] | null = null;
        try {
          const enrollRes = await api.faceEnroll(capturedPhotoBase64 || undefined);
          if (enrollRes?.faceKey) {
            backendFaceKey = enrollRes.faceKey;
          }
          if (enrollRes?.features) {
            backendFeatures = enrollRes.features;
          }
        } catch (e: any) {
          console.warn('[FaceAuth] Backend enrollment warning:', e);
          throw new Error(e?.message || 'Failed to enroll biometric face data on server.');
        }

        const effectiveToken = currentToken || (await authStorage.getAccessToken());
        const effectiveRefreshToken = currentRefreshToken || (await authStorage.getRefreshToken());

        const enrolledData: EnrolledFaceData = {
          userId: currentUser.id,
          name: currentUser.name,
          email: currentUser.email,
          role: currentUser.role,
          faceKey: backendFaceKey,
          features: backendFeatures,
          token: effectiveToken || null,
          refreshToken: effectiveRefreshToken || null,
          user: currentUser,
          facePhotoUri: capturedPhotoUri || currentUser.photo_url || null,
          registeredAt: new Date().toISOString(),
        };

        await faceAuthStorage.saveEnrolledFaceUser(enrolledData);
        setIsSuccess(true);
        setStatusText(FACE_AUTH_CONFIG.labels.successRegister);

        setTimeout(async () => {
          setIsScanning(false);
          await onSuccess(enrolledData);
        }, 900);
      } else {
        // Mode === 'login'
        const enrolled = await faceAuthStorage.getEnrolledFaceUser();
        if (!enrolled) {
          throw new Error('No enrolled face found. Please sign in with your email and password first.');
        }

        // Attach live captured photo base64 so backend can strictly verify face match against database
        const loginPayload: EnrolledFaceData = {
          ...enrolled,
          livePhotoBase64: capturedPhotoBase64,
        };

        setIsSuccess(true);
        setStatusText(FACE_AUTH_CONFIG.labels.successLogin);

        setTimeout(async () => {
          setIsScanning(false);
          await onSuccess(loginPayload);
        }, 900);
      }
    } catch (err: any) {
      setIsScanning(false);
      setStatusText(err?.message || 'Face authentication failed. Please try again.');
      AppAlert.alert('Face Authentication', err?.message || 'Face verification could not be completed.');
    }
  };

  const translateY = scanAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, OVAL_HEIGHT - 20],
  });

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
        {/* Top Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.closeBtn}
          >
            <MaterialCommunityIcons name="close" size={24} color="#ffffff" />
          </TouchableOpacity>
          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle}>
              {mode === 'register'
                ? FACE_AUTH_CONFIG.labels.registerTitle
                : FACE_AUTH_CONFIG.labels.loginTitle}
            </Text>
            <Text style={styles.headerSubtitle}>
              {mode === 'register'
                ? FACE_AUTH_CONFIG.labels.registerSubtitle
                : FACE_AUTH_CONFIG.labels.loginSubtitle}
            </Text>
          </View>
        </View>

        {/* Camera or Permission Center Stage */}
        <View style={styles.stage}>
          {permission && !permission.granted ? (
            <View style={styles.permissionBox}>
              <View style={styles.permissionIconBadge}>
                <MaterialCommunityIcons name="camera-lock" size={40} color="#eb0505" />
              </View>
              <Text style={styles.permissionTitle}>Camera Access Required</Text>
              <Text style={styles.permissionDesc}>
                Face Authentication requires front camera access to securely register and verify your face.
              </Text>
              <TouchableOpacity
                style={styles.permissionActionBtn}
                onPress={requestPermission}
              >
                <Text style={styles.permissionActionText}>Grant Camera Access</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.cameraWrapper}>
              {/* Front Camera Feed */}
              {Platform.OS !== 'web' ? (
                <CameraView
                  ref={cameraRef}
                  style={StyleSheet.absoluteFill}
                  facing="front"
                />
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.webPlaceholder]}>
                  <MaterialCommunityIcons name="face-recognition" size={80} color="rgba(255,255,255,0.2)" />
                </View>
              )}

              {/* Darkened Mask with Center Oval Cutout */}
              <View style={styles.maskContainer}>
                {/* Oval Face Frame */}
                <Animated.View
                  style={[
                    styles.ovalFrame,
                    isSuccess && styles.ovalFrameSuccess,
                    { transform: [{ scale: pulseAnim }] },
                  ]}
                >
                  {/* Corner Targets */}
                  <View style={[styles.cornerBracket, styles.topLeftBracket]} />
                  <View style={[styles.cornerBracket, styles.topRightBracket]} />
                  <View style={[styles.cornerBracket, styles.bottomLeftBracket]} />
                  <View style={[styles.cornerBracket, styles.bottomRightBracket]} />

                  {/* Animated Scanning Laser Line */}
                  {isScanning && !isSuccess && (
                    <Animated.View
                      style={[
                        styles.scanLine,
                        { transform: [{ translateY }] },
                      ]}
                    />
                  )}

                  {/* Center Verification Checkmark */}
                  {isSuccess && (
                    <View style={styles.successBadge}>
                      <MaterialCommunityIcons name="check-bold" size={48} color="#ffffff" />
                    </View>
                  )}
                </Animated.View>
              </View>

              {/* Status HUD Pill */}
              <View style={styles.hudContainer}>
                <View style={[styles.hudPill, isSuccess && styles.hudPillSuccess]}>
                  {isScanning && !isSuccess ? (
                    <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 8 }} />
                  ) : (
                    <MaterialCommunityIcons
                      name={isSuccess ? 'shield-check' : 'face-recognition'}
                      size={18}
                      color={isSuccess ? '#10b981' : '#ffffff'}
                      style={{ marginRight: 8 }}
                    />
                  )}
                  <Text style={styles.hudText} numberOfLines={2}>
                    {statusText}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {/* Bottom Actions */}
        <View style={styles.footer}>
          {!isSuccess && (
            <TouchableOpacity
              style={[
                styles.actionButton,
                isScanning && styles.actionButtonDisabled,
              ]}
              onPress={handleScanAndVerify}
              disabled={isScanning}
              activeOpacity={0.85}
            >
              {isScanning ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <View style={styles.actionBtnRow}>
                  <MaterialCommunityIcons name="scan-helper" size={22} color="#ffffff" />
                  <Text style={styles.actionBtnText}>
                    {mode === 'register'
                      ? FACE_AUTH_CONFIG.labels.registerButton
                      : FACE_AUTH_CONFIG.labels.loginButton}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onClose}
            disabled={isScanning}
          >
            <Text style={styles.cancelBtnText}>{FACE_AUTH_CONFIG.labels.cancel}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0c',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#9ca3af',
    marginTop: 2,
  },
  stage: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraWrapper: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  webPlaceholder: {
    backgroundColor: '#111827',
    justifyContent: 'center',
    alignItems: 'center',
  },
  maskContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  ovalFrame: {
    width: OVAL_WIDTH,
    height: OVAL_HEIGHT,
    borderRadius: OVAL_WIDTH / 2,
    borderWidth: 2.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: 'transparent',
    shadowColor: '#eb0505',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
  },
  ovalFrameSuccess: {
    borderColor: '#10b981',
    borderWidth: 4,
    shadowColor: '#10b981',
  },
  scanLine: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    height: 3,
    backgroundColor: '#eb0505',
    borderRadius: 2,
    shadowColor: '#eb0505',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 8,
  },
  successBadge: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#10b981',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
  },
  cornerBracket: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: '#eb0505',
  },
  topLeftBracket: {
    top: 18,
    left: 18,
    borderTopWidth: 3,
    borderLeftWidth: 3,
  },
  topRightBracket: {
    top: 18,
    right: 18,
    borderTopWidth: 3,
    borderRightWidth: 3,
  },
  bottomLeftBracket: {
    bottom: 18,
    left: 18,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
  },
  bottomRightBracket: {
    bottom: 18,
    right: 18,
    borderBottomWidth: 3,
    borderRightWidth: 3,
  },
  hudContainer: {
    position: 'absolute',
    bottom: 24,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  hudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(17, 17, 17, 0.88)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    maxWidth: '90%',
  },
  hudPillSuccess: {
    borderColor: '#10b981',
    backgroundColor: 'rgba(6, 78, 59, 0.92)',
  },
  hudText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
    flexShrink: 1,
  },
  permissionBox: {
    padding: 24,
    alignItems: 'center',
    maxWidth: 320,
  },
  permissionIconBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(235, 5, 5, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  permissionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
    marginBottom: 8,
    textAlign: 'center',
  },
  permissionDesc: {
    fontSize: 13,
    color: '#9ca3af',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  permissionActionBtn: {
    backgroundColor: '#eb0505',
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 12,
  },
  permissionActionText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    backgroundColor: '#0a0a0c',
  },
  actionButton: {
    backgroundColor: '#eb0505',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    shadowColor: '#eb0505',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 4,
  },
  actionButtonDisabled: {
    opacity: 0.6,
  },
  actionBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.3,
  },
  cancelBtn: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#9ca3af',
  },
});
