import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ConnectionAlertListener } from '@/src/components/ConnectionAlertListener';
import { HardwareVolumeListener } from '@/src/components/HardwareVolumeListener';
import { AppSettingsProvider } from '@/src/context/AppSettingsContext';
import { I18nProvider } from '@/src/context/I18nContext';
import { PlayerProvider } from '@/src/context/PlayerContext';
import { ThemeProvider } from '@/src/context/ThemeContext';

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Fredoka_500Medium: require('../assets/fonts/Fredoka_500Medium.ttf'),
    Fredoka_600SemiBold: require('../assets/fonts/Fredoka_600SemiBold.ttf'),
    Fredoka_700Bold: require('../assets/fonts/Fredoka_700Bold.ttf'),
  });

  // The fonts are bundled with the app, so this only takes a moment.
  if (!fontsLoaded) return null;

  return (
    <ThemeProvider>
      <I18nProvider>
        <AppSettingsProvider>
          <PlayerProvider>
            <SafeAreaProvider>
              <ConnectionAlertListener />
              <HardwareVolumeListener />
              <Stack>
                <Stack.Screen name="index" options={{ headerShown: false }} />
                <Stack.Screen name="scan" options={{ headerShown: false }} />
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="landing" options={{ headerShown: false }} />
                <Stack.Screen name="radar" options={{ headerShown: false }} />
                <Stack.Screen name="privacy" options={{ headerShown: false }} />
                <Stack.Screen name="terms" options={{ headerShown: false }} />
                <Stack.Screen name="firmware-history" options={{ headerShown: false }} />
              </Stack>
            </SafeAreaProvider>
          </PlayerProvider>
        </AppSettingsProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
