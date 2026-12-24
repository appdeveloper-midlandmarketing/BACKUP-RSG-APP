import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider } from './src/context/AuthContext';
import { OfflineProvider } from './src/context/OfflineContext';
import { AppNavigator } from './src/navigation/AppNavigator';
import { UpdatePrompt } from './src/components/common/UpdatePrompt';
import { AppAlertHost } from './src/components/common/AppAlertModal';
import {
  getActiveLocationTimeZone,
  initMobileGpsLocationTimeZone,
  subscribeLocationTimeZone,
} from './src/utils/timezone';

// Keep the native launch splash visible until the custom animated splash is laid out and ready
SplashScreen.preventAutoHideAsync().catch(() => {
  /* reloading or running in unsupported environment */
});

export default function App() {
  const [activeTz, setActiveTz] = useState<string>(() => getActiveLocationTimeZone());

  useEffect(() => {
    initMobileGpsLocationTimeZone().catch(() => {});
    return subscribeLocationTimeZone((nextTz) => {
      setActiveTz(nextTz);
    });
  }, []);

  return (
    <SafeAreaProvider key={activeTz}>
      <AuthProvider>
        <OfflineProvider>
          <AppNavigator />
          <UpdatePrompt />
          <AppAlertHost />
          <StatusBar style="dark" />
        </OfflineProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
