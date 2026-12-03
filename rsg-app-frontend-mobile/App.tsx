import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider } from './src/context/AuthContext';
import { OfflineProvider } from './src/context/OfflineContext';
import { AppNavigator } from './src/navigation/AppNavigator';
import { UpdatePrompt } from './src/components/common/UpdatePrompt';

// Keep the native launch splash visible until the custom animated splash is laid out and ready
SplashScreen.preventAutoHideAsync().catch(() => {
  /* reloading or running in unsupported environment */
});

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <OfflineProvider>
          <AppNavigator />
          <UpdatePrompt />
          <StatusBar style="dark" />
        </OfflineProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
