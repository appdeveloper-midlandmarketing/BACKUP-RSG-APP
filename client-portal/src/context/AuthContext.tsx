import React, { createContext, useContext, useEffect, useState } from 'react';
import { ClientUser } from '../types';
import {
  clientApi,
  getAccessToken,
  getStoredClientUser,
  setClientAuthSession,
  clearClientAuthSession,
} from '../api/client';

export interface AuthContextType {
  client: ClientUser | null;
  user: ClientUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [client, setClient] = useState<ClientUser | null>(getStoredClientUser());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const initAuth = async () => {
      const token = getAccessToken();
      const stored = getStoredClientUser();

      if (!token) {
        setClient(null);
        setIsLoading(false);
        return;
      }

      // Preserve existing valid user from localStorage
      if (stored) {
        setClient(stored);
      }

      try {
        const profile = await clientApi.getMe();
        if (profile) {
          setClient(profile);
          setClientAuthSession({ client: profile, user: profile });
        }
      } catch (err: any) {
        // ONLY clear session on true 401 expired/invalid token
        if (
          err?.status === 401 ||
          err?.code === 'SESSION_EXPIRED' ||
          err?.code === 'UNAUTHORIZED'
        ) {
          clearClientAuthSession();
          setClient(null);
        }
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();

    const handleUnauthorized = () => {
      setClient(null);
    };

    window.addEventListener('rsg:client-unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('rsg:client-unauthorized', handleUnauthorized);
    };
  }, []);

  const login = async (email: string, password: string) => {
    const res = await clientApi.login(email, password);
    setClientAuthSession({
      accessToken: res.accessToken,
      token: res.token,
      refreshToken: res.refreshToken,
      client: res.client,
      user: res.user,
    });
    setClient(res.client || res.user);
  };

  const logout = async () => {
    try {
      await clientApi.logout();
    } finally {
      clearClientAuthSession();
      setClient(null);
    }
  };

  const refreshProfile = async () => {
    try {
      const profile = await clientApi.getMe();
      if (profile) {
        setClient(profile);
        setClientAuthSession({ client: profile, user: profile });
      }
    } catch (err) {
      console.error('Failed to refresh client profile', err);
    }
  };

  const hasValidAuth = Boolean(client || getAccessToken());

  return (
    <AuthContext.Provider
      value={{
        client,
        user: client,
        isAuthenticated: hasValidAuth,
        isLoading,
        loading: isLoading,
        login,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
