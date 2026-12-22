import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { User } from '../types/auth';
import { API_URL } from '../config';

const ACCESS_TOKEN_KEY = 'rsg_mobile_access_token';
const REFRESH_TOKEN_KEY = 'rsg_mobile_refresh_token';
const USER_KEY = 'rsg_mobile_user';
const BIOMETRICS_KEY = 'rsg_mobile_biometrics_enabled';
const BIOMETRIC_SESSION_KEY = 'rsg_mobile_biometric_session';
const APP_PIN_KEY = 'rsg_mobile_app_pin';
const SERVER_URL_KEY = 'rsg_mobile_server_url';
const DUTY_START_KEY = 'rsg_mobile_duty_start_ms';
const BREAK_STATE_KEY = 'rsg_mobile_break_state';

export interface StoredBreakState {
  date: string;
  accumulatedSeconds: number;
  startMs: number | null;
}

export interface BiometricSession {
  accessToken: string;
  refreshToken: string;
  user: User;
}

// Default backend host. Driven by EXPO_PUBLIC_API_URL via config (with a
// platform-aware fallback), so the env var stays the single source of truth.
// An in-app override (Login/More screens) can still replace this per request.
export const DEFAULT_SERVER_URL = API_URL;

// In-memory fallback for environments without SecureStore support
const memoryFallback = new Map<string, string>();
let cachedServerUrl: string | null = null;

async function setItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memoryFallback.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryFallback.set(key, value);
  }
}

async function getItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memoryFallback.get(key) || null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryFallback.get(key) || null;
  }
}

async function deleteItem(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
      memoryFallback.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    memoryFallback.delete(key);
  }
}

export const authStorage = {
  getAccessToken: () => getItem(ACCESS_TOKEN_KEY),
  setAccessToken: (token: string) => setItem(ACCESS_TOKEN_KEY, token),

  getRefreshToken: () => getItem(REFRESH_TOKEN_KEY),
  setRefreshToken: (token: string) => setItem(REFRESH_TOKEN_KEY, token),

  getUser: async (): Promise<User | null> => {
    const raw = await getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  setUser: (user: User) => setItem(USER_KEY, JSON.stringify(user)),

  clearAuth: async () => {
    await deleteItem(ACCESS_TOKEN_KEY);
    await deleteItem(REFRESH_TOKEN_KEY);
    await deleteItem(USER_KEY);
    await deleteItem(DUTY_START_KEY);
    await deleteItem(BREAK_STATE_KEY);
  },

  getDutyStartTime: async (): Promise<number | null> => {
    const raw = await getItem(DUTY_START_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return isNaN(n) ? null : n;
  },
  setDutyStartTime: (ms: number) => setItem(DUTY_START_KEY, String(ms)),
  clearDutyStartTime: () => deleteItem(DUTY_START_KEY),

  getBreakState: async (): Promise<StoredBreakState | null> => {
    const raw = await getItem(BREAK_STATE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredBreakState;
      if (
        typeof parsed?.date === 'string' &&
        typeof parsed?.accumulatedSeconds === 'number'
      ) {
        return {
          date: parsed.date,
          accumulatedSeconds: parsed.accumulatedSeconds,
          startMs: typeof parsed.startMs === 'number' ? parsed.startMs : null,
        };
      }
      return null;
    } catch {
      return null;
    }
  },
  setBreakState: (state: StoredBreakState) =>
    setItem(BREAK_STATE_KEY, JSON.stringify(state)),
  clearBreakState: () => deleteItem(BREAK_STATE_KEY),

  isBiometricsEnabled: async (): Promise<boolean> => {
    const val = await getItem(BIOMETRICS_KEY);
    return val === 'true';
  },
  setBiometricsEnabled: (enabled: boolean) =>
    setItem(BIOMETRICS_KEY, enabled ? 'true' : 'false'),

  getBiometricSession: async (): Promise<BiometricSession | null> => {
    const raw = await getItem(BIOMETRIC_SESSION_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as BiometricSession;
      if (parsed?.refreshToken && parsed?.accessToken && parsed?.user?.id) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  },
  setBiometricSession: (session: BiometricSession) =>
    setItem(BIOMETRIC_SESSION_KEY, JSON.stringify(session)),
  clearBiometricSession: () => deleteItem(BIOMETRIC_SESSION_KEY),

  getAppPin: async (userId: string): Promise<string | null> => {
    const raw = await getItem(APP_PIN_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { userId?: string; pin?: string };
      if (parsed?.userId === userId && typeof parsed?.pin === 'string' && parsed.pin.length >= 4) {
        return parsed.pin;
      }
      return null;
    } catch {
      return null;
    }
  },
  setAppPin: (userId: string, pin: string) =>
    setItem(APP_PIN_KEY, JSON.stringify({ userId, pin })),
  clearAppPin: () => deleteItem(APP_PIN_KEY),

  getCachedServerUrl: (): string | null => cachedServerUrl,
  getServerUrl: async (): Promise<string> => {
    const custom = await getItem(SERVER_URL_KEY);
    if (custom && custom.includes('192.168.1.40')) {
      await deleteItem(SERVER_URL_KEY);
      cachedServerUrl = DEFAULT_SERVER_URL;
      return DEFAULT_SERVER_URL;
    }
    const resolved = custom || DEFAULT_SERVER_URL;
    cachedServerUrl = resolved;
    return resolved;
  },
  setServerUrl: (url: string) => {
    const trimmed = url.trim();
    cachedServerUrl = trimmed;
    return setItem(SERVER_URL_KEY, trimmed);
  },
  clearServerUrl: () => {
    cachedServerUrl = DEFAULT_SERVER_URL;
    return deleteItem(SERVER_URL_KEY);
  },
};
