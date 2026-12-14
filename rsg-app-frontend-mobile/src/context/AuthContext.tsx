import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { User, LoginCredentials } from '../types/auth';
import { api } from '../services/api';
import { authStorage } from '../services/storage';
import { biometricsService, BiometricStatus } from '../services/biometrics';
import { offlineQueue } from '../services/offlineQueue';
import { setSessionExpiredHandler } from '../api/client';
import { SESSION_RESTORE_TIMEOUT_MS } from '../config';
import { EnrolledFaceData, faceAuthStorage } from '../plugins/faceAuth';

interface AuthContextType {
  user: User | null;
  /** Access token; drives conditional navigation (token => App tabs). */
  token: string | null;
  /** True only during the one-time startup restore. Never toggled by login. */
  isLoading: boolean;
  isAuthenticated: boolean;
  biometricStatus: BiometricStatus;
  biometricsEnabled: boolean;
  login: (credentials: LoginCredentials) => Promise<void>;
  loginWithBiometrics: () => Promise<boolean>;
  loginWithFaceAuth: (enrolled: EnrolledFaceData) => Promise<boolean>;
  logout: () => Promise<void>;
  toggleBiometrics: (enabled: boolean) => Promise<boolean>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** A promise that rejects after `ms`, used to bound the startup restore. */
const restoreTimeout = (ms: number) =>
  new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('SESSION_RESTORE_TIMEOUT')), ms),
  );

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [biometricsEnabled, setBiometricsEnabled] = useState<boolean>(false);
  const [biometricStatus, setBiometricStatus] = useState<BiometricStatus>({
    isAvailable: false,
    hasHardware: false,
    isEnrolled: false,
    biometryType: 'None',
  });

  useEffect(() => {
    let cancelled = false;

    const restoreSession = async (): Promise<void> => {
      const [storedToken, storedUser, bioEnabled, bioSession] = await Promise.all([
        authStorage.getAccessToken(),
        authStorage.getUser(),
        authStorage.isBiometricsEnabled(),
        authStorage.getBiometricSession(),
      ]);

      if (cancelled) return;

      setBiometricsEnabled(bioEnabled && !!bioSession);

      if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(storedUser);
        offlineQueue.startPeriodicSync(30000);
        // Refresh user profile in background so newly updated fields (e.g. break_minutes) are synced
        api
          .getCurrentUser()
          .then((fresh) => {
            if (!cancelled) {
              setUser(fresh);
              authStorage.setUser(fresh);
            }
          })
          .catch(() => {});
      } else {
        // Partial / corrupt session – never trust a token without a user.
        await authStorage.clearAuth();
      }
    };

    const run = async () => {
      try {
        // Restore must complete within SESSION_RESTORE_TIMEOUT_MS. If it fails
        // or hangs we clear the token and fall through to the Login screen.
        await Promise.race([
          restoreSession(),
          restoreTimeout(SESSION_RESTORE_TIMEOUT_MS),
        ]);
      } catch {
        if (!cancelled) {
          await authStorage.clearAuth();
          setToken(null);
          setUser(null);
        }
      } finally {
        // Biometric availability is checked in the background and must NEVER
        // block startup or password login – it simply enables an optional
        // unlock button once resolved.
        biometricsService
          .checkStatus()
          .then((status) => {
            if (!cancelled) setBiometricStatus(status);
          })
          .catch(() => {});
        if (!cancelled) setIsLoading(false);
      }
    };

    run();

    // The axios client calls this when a token refresh fails, so we can clear
    // the in-memory session and flip back to Login without a hard reload.
    setSessionExpiredHandler(() => {
      setUser(null);
      setToken(null);
      offlineQueue.stopPeriodicSync();
    });

    return () => {
      cancelled = true;
      offlineQueue.stopPeriodicSync();
      setSessionExpiredHandler(null);
    };
  }, []);

  /**
   * Login does NOT toggle the global `isLoading`. The LoginScreen owns its own
   * button-spinner state (cleared in a `finally`), so the screen stays mounted
   * and the full-screen startup spinner is never shown mid-login.
   */
  const login = async (credentials: LoginCredentials) => {
    const auth = await api.login(credentials);
    setToken(auth.accessToken);
    setUser(auth.user);
    offlineQueue.startPeriodicSync(30000);

    // Keep the biometric vault in sync for the same user, or clear it if another user signs in.
    const bioEnabled = await authStorage.isBiometricsEnabled();
    if (bioEnabled) {
      const existingBio = await authStorage.getBiometricSession();
      if (existingBio && existingBio.user.id === auth.user.id) {
        await authStorage.setBiometricSession({
          accessToken: auth.accessToken,
          refreshToken: auth.refreshToken,
          user: auth.user,
        });
      } else {
        await authStorage.setBiometricsEnabled(false);
        await authStorage.clearBiometricSession();
        setBiometricsEnabled(false);
      }
    }
  };

  const loginWithBiometrics = async (): Promise<boolean> => {
    if (!biometricStatus.isAvailable || !biometricsEnabled) return false;

    const bioSession = await authStorage.getBiometricSession();
    if (!bioSession) return false;

    const promptLabel =
      biometricStatus.biometryType === 'FaceID'
        ? 'Sign in with Face ID'
        : biometricStatus.biometryType === 'TouchID'
          ? 'Sign in with Fingerprint'
          : 'Sign in with Device Biometrics';

    const success = await biometricsService.authenticate(promptLabel);
    if (!success) return false;

    let accessToken = bioSession.accessToken;
    let refreshToken = bioSession.refreshToken;
    let sessionUser = bioSession.user;

    try {
      const refreshed = await api.refreshSession(bioSession.refreshToken);
      accessToken = refreshed.accessToken;
      if (refreshed.refreshToken) {
        refreshToken = refreshed.refreshToken;
      }
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        // Refresh token expired/revoked or user suspended — clear biometric vault and require password.
        await authStorage.setBiometricsEnabled(false);
        await authStorage.clearBiometricSession();
        setBiometricsEnabled(false);
        throw err;
      }
      // Network/offline error: fall back to cached biometric session.
    }

    await authStorage.setAccessToken(accessToken);
    await authStorage.setRefreshToken(refreshToken);
    await authStorage.setUser(sessionUser);
    await authStorage.setBiometricSession({
      accessToken,
      refreshToken,
      user: sessionUser,
    });

    setToken(accessToken);
    setUser(sessionUser);
    offlineQueue.startPeriodicSync(30000);

    // Refresh user profile in background
    api
      .getCurrentUser()
      .then((fresh) => {
        setUser(fresh);
        authStorage.setUser(fresh);
      })
      .catch(() => {});

    return true;
  };

  const loginWithFaceAuth = async (enrolled: EnrolledFaceData): Promise<boolean> => {
    try {
      // 1. Authenticate with backend using enrolled face credentials & live photo for biometric verification
      if (enrolled.faceKey && enrolled.email) {
        try {
          const authRes = await api.faceLogin(
            enrolled.email,
            enrolled.faceKey,
            enrolled.livePhotoBase64 || undefined
          );
          setToken(authRes.accessToken);
          setUser(authRes.user);
          offlineQueue.startPeriodicSync(30000);
          return true;
        } catch (apiErr: any) {
          if (apiErr?.status === 401 || apiErr?.status === 403 || apiErr?.status === 400) {
            throw apiErr;
          }
        }
      }

      // 2. Fallback to cached tokens (e.g. offline mode)
      if (enrolled.token && enrolled.user) {
        await authStorage.setAccessToken(enrolled.token);
        if (enrolled.refreshToken) {
          await authStorage.setRefreshToken(enrolled.refreshToken);
        }
        await authStorage.setUser(enrolled.user);
        setToken(enrolled.token);
        setUser(enrolled.user);
        offlineQueue.startPeriodicSync(30000);
        return true;
      }
      return false;
    } catch (err) {
      throw err;
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      offlineQueue.stopPeriodicSync();
      setUser(null);
      setToken(null);
    }
  };

  const toggleBiometrics = async (enabled: boolean): Promise<boolean> => {
    if (enabled) {
      if (!biometricStatus.isAvailable) {
        return false;
      }
      const promptLabel =
        biometricStatus.biometryType === 'FaceID'
          ? 'Verify Face ID to enable quick login'
          : biometricStatus.biometryType === 'TouchID'
            ? 'Verify Fingerprint to enable quick login'
            : 'Verify biometrics to enable quick login';

      const verified = await biometricsService.authenticate(promptLabel);
      if (!verified) {
        return false;
      }

      const [accessToken, refreshToken, currentUser] = await Promise.all([
        authStorage.getAccessToken(),
        authStorage.getRefreshToken(),
        authStorage.getUser(),
      ]);

      const resolvedToken = accessToken || token;
      const resolvedUser = currentUser || user;
      if (!resolvedToken || !refreshToken || !resolvedUser) {
        return false;
      }

      await authStorage.setBiometricSession({
        accessToken: resolvedToken,
        refreshToken,
        user: resolvedUser,
      });
      await authStorage.setBiometricsEnabled(true);
      setBiometricsEnabled(true);
      return true;
    } else {
      await authStorage.setBiometricsEnabled(false);
      await authStorage.clearBiometricSession();
      await faceAuthStorage.clearEnrolledFace();
      setBiometricsEnabled(false);
      return true;
    }
  };

  const refreshUserInFlightRef = useRef<Promise<void> | null>(null);

  const refreshUser = useCallback(async () => {
    if (refreshUserInFlightRef.current) {
      return refreshUserInFlightRef.current;
    }

    const promise = (async () => {
      try {
        const fresh = await api.getCurrentUser();
        setUser((prev) => {
          if (prev && JSON.stringify(prev) === JSON.stringify(fresh)) {
            return prev;
          }
          return fresh;
        });
        await authStorage.setUser(fresh);
      } catch {
        // Keep cached user if offline or rate-limited
      } finally {
        refreshUserInFlightRef.current = null;
      }
    })();

    refreshUserInFlightRef.current = promise;
    return promise;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAuthenticated: !!token,
        biometricStatus,
        biometricsEnabled,
        login,
        loginWithBiometrics,
        loginWithFaceAuth,
        logout,
        toggleBiometrics,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
