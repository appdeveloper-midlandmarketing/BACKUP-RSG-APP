/**
 * Region Security Guarding - Face Authentication Plugin Configuration
 * Standalone, pluggable module for biometric face registration and face login.
 * To disable or unplug, simply remove the import from LoginScreen and MoreScreen.
 */

export const FACE_AUTH_CONFIG = {
  // Feature toggle to easily disable the plugin globally if needed
  enabled: true,

  // Storage keys in SecureStore
  storageKeys: {
    enrolledUser: 'rsg_face_auth_enrolled_user',
    isEnabled: 'rsg_face_auth_is_enabled',
  },

  // Face scanner timing (ms)
  scanDurationMs: 1500,

  // UI labels
  labels: {
    registerTitle: 'Face Authentication Setup',
    registerSubtitle: 'Centre your face in the oval to enable one-touch sign-in',
    loginTitle: 'Face Authentication',
    loginSubtitle: 'Position your face inside the frame to sign in',
    registerButton: 'Scan & Register Face',
    loginButton: 'Scan Face to Login',
    cancel: 'Cancel',
    successRegister: 'Face Registered Successfully!',
    successLogin: 'Identity Verified! Signing in...',
  },
} as const;
