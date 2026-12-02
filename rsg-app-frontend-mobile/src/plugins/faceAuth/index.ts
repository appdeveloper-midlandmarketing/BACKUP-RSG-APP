/**
 * RSG Guard App - Face Authentication Plugin
 *
 * To plug in:
 *   - Use <FaceAuthModal /> in LoginScreen and MoreScreen.
 *   - Check `faceAuthStorage.isFaceAuthEnrolled()`.
 *
 * To unplug:
 *   - Simply remove the import and JSX from LoginScreen and MoreScreen.
 */

export { FACE_AUTH_CONFIG } from './config';
export { faceAuthStorage, EnrolledFaceData } from './storage';
export { FaceAuthModal, FaceAuthModalProps } from './FaceAuthModal';
