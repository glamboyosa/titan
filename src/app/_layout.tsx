import { useFonts } from 'expo-font';
import { SQLiteProvider } from 'expo-sqlite';
import Stack from 'expo-router/stack';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { SplashHandoff } from '@/components/brand/splash-handoff';
import { DevImport } from '@/components/dev-import';
import { databaseName, initializeDatabase } from '@/data/db';
import { useSiteSync } from '@/hooks/use-site-sync';
import { useNotificationScheduler } from '@/notifications/use-notification-scheduler';
import { fontAssets } from '@/theme/fonts';
import { ThemeProvider, useTheme } from '@/theme/theme-provider';

SplashScreen.preventAutoHideAsync();

// A deep link that cold-starts the app (the Shortcut's import-plan) still has the tabs underneath,
// so the sheet it opens can close.
export const unstable_settings = { anchor: '(tabs)' };

const RootStack = () => {
  const { colors, scheme } = useTheme();
  useNotificationScheduler();
  useSiteSync();
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
        <Stack.Screen name="(tabs)" />
        {/* A normal pushed screen, so an edge swipe or Android back leaves a session mid-way;
            logged sets are already saved, and Start on Today picks the session back up. */}
        <Stack.Screen name="session/[date]" options={{ gestureEnabled: true }} />
        <Stack.Screen name="summary/[date]" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="recap" />
        <Stack.Screen name="wrapped" />
        <Stack.Screen name="check-in" options={{ gestureEnabled: true }} />
        <Stack.Screen name="new-block" options={{ presentation: 'formSheet', sheetGrabberVisible: true }} />
        <Stack.Screen name="import-plan" options={{ presentation: 'transparentModal', animation: 'none' }} />
      </Stack>
    </>
  );
};

const RootLayout = () => {
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <ThemeProvider>
      <SQLiteProvider databaseName={databaseName} onInit={initializeDatabase} options={{ enableChangeListener: true }}>
        <DevImport />
        <RootStack />
      </SQLiteProvider>
      <SplashHandoff />
    </ThemeProvider>
  );
};

export default RootLayout;
