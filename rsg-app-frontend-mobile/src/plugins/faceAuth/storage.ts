import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { User } from '../../types/auth';
import { FACE_AUTH_CONFIG } from './config';

export interface EnrolledFaceData {
  userId: string;
  name: string;
  email: string;
  role: string;
  faceKey?: string | null;
  features?: number[] | null;
  livePhotoBase64?: string | null;
  token?: string | null;
  refreshToken?: string | null;
  user: User;
  facePhotoUri?: string | null;
  registeredAt: string;
}

const memoryStore = new Map<string, string>();

async function getStored(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memoryStore.get(key) || null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryStore.get(key) || null;
  }
}

async function setStored(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memoryStore.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryStore.set(key, value);
  }
}

async function removeStored(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
      memoryStore.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    memoryStore.delete(key);
  }
}

export const faceAuthStorage = {
  /** Check if face authentication is currently enabled and enrolled */
  isFaceAuthEnrolled: async (): Promise<boolean> => {
    if (!FACE_AUTH_CONFIG.enabled) return false;
    const enabledFlag = await getStored(FACE_AUTH_CONFIG.storageKeys.isEnabled);
    if (enabledFlag !== 'true') return false;
    const userJson = await getStored(FACE_AUTH_CONFIG.storageKeys.enrolledUser);
    return !!userJson;
  },

  /** Get enrolled face user credentials */
  getEnrolledFaceUser: async (): Promise<EnrolledFaceData | null> => {
    const raw = await getStored(FACE_AUTH_CONFIG.storageKeys.enrolledUser);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as EnrolledFaceData;
    } catch {
      return null;
    }
  },

  /** Save registered face user credentials */
  saveEnrolledFaceUser: async (data: EnrolledFaceData): Promise<void> => {
    await setStored(
      FACE_AUTH_CONFIG.storageKeys.enrolledUser,
      JSON.stringify(data)
    );
    await setStored(FACE_AUTH_CONFIG.storageKeys.isEnabled, 'true');
  },

  /** Disable face authentication and clear enrolled biometric data */
  clearEnrolledFace: async (): Promise<void> => {
    await removeStored(FACE_AUTH_CONFIG.storageKeys.enrolledUser);
    await setStored(FACE_AUTH_CONFIG.storageKeys.isEnabled, 'false');
  },
};
