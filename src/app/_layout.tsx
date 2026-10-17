import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { CrashCountdown } from '@/components/CrashCountdown';
import { DisguiseCalculator } from '@/components/DisguiseCalculator';
import { ResQProvider, useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';

SplashScreen.preventAutoHideAsync();

/**
 * Disguise mode: until the safety PIN is typed into the calculator, the real
 * app isn't rendered at all. Locks again whenever RESQ leaves the screen.
 * Nothing is shown until settings have loaded, so the real app never flashes
 * up before the calculator.
 */
function DisguiseGate({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const { ready, settings } = useResQ();
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') setUnlocked(false);
    });
    return () => sub.remove();
  }, []);

  // The normal path hides the splash from AnimatedSplashOverlay, which isn't
  // rendered behind the calculator — hide it here instead, and fast, since the
  // splash shows the RESQ logo.
  const disguised = ready && !!settings.disguise && !unlocked;
  useEffect(() => {
    if (disguised) void SplashScreen.hideAsync().catch(() => {});
  }, [disguised]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: theme.background }} />;
  if (settings.disguise && !unlocked) {
    return <DisguiseCalculator pin={settings.safetyPin} onUnlock={() => setUnlocked(true)} />;
  }
  return <>{children}</>;
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ResQProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <DisguiseGate>
            <AnimatedSplashOverlay />
            <AppTabs />
          </DisguiseGate>
          <CrashCountdown />
        </ThemeProvider>
      </ResQProvider>
    </GestureHandlerRootView>
  );
}
