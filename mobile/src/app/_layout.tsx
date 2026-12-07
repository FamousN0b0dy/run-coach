import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { useHydrated } from '@/components/ui';
import '@/lib/tracker'; // registers the background location task at startup

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme(), hydrated = useHydrated();
  useEffect(() => { if (hydrated) SplashScreen.hideAsync(); }, [hydrated]);
  if (!hydrated) return null;
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="live" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="session/[key]" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true }} />
        <Stack.Screen name="checkin" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.85, 1], sheetGrabberVisible: true }} />
        <Stack.Screen name="pause" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true }} />
        <Stack.Screen name="log" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.8, 1], sheetGrabberVisible: true }} />
        <Stack.Screen name="activity/[id]" options={{ presentation: 'modal' }} />
        <Stack.Screen name="strength/[id]" options={{ presentation: 'modal' }} />
      </Stack>
    </ThemeProvider>
  );
}
