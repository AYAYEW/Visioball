import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { tryAutoReconnect } from '@/src/services/bluetoothService';
import { STORAGE_KEYS } from '@/src/utils/storage';
import { Ball, C, font, hardShadow, OUTLINE } from '@/src/ui/kit';

const LOADER_WIDTH = 180;

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg },
    container: { alignItems: 'center', flex: 1, gap: 36, justifyContent: 'center', paddingBottom: 40 },
    title: { ...font.bold, color: theme.text, fontSize: 40 },
    loaderSection: { alignItems: 'center', gap: 12 },
    loaderTrack: {
      backgroundColor: theme.card, borderColor: theme.ink, borderRadius: 999, borderWidth: OUTLINE,
      height: 22, overflow: 'hidden', width: LOADER_WIDTH,
    },
    loaderFill: { backgroundColor: C.yellow, bottom: 0, left: 0, position: 'absolute', top: 0 },
    loaderLabel: { ...font.semi, color: theme.textMuted, fontSize: 16 },
  });
}

export default function IndexScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(theme), [theme]);

  const progress = useRef(new Animated.Value(0)).current;
  const redirectedRef = useRef(false);
  const reconnectedRef = useRef(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);


  useEffect(() => {
    // Check for a saved device and attempt reconnect in parallel with animation.
    const reconnectPromise = AsyncStorage.getItem(STORAGE_KEYS.LAST_DEVICE_ID)
      .then(savedId => {
        if (!savedId) return false;
        setStatusLabel(t('reconnecting'));
        return Promise.race<boolean>([
          tryAutoReconnect(),
          new Promise<false>(res => setTimeout(() => res(false), 5000)),
        ]);
      })
      .then(result => {
        reconnectedRef.current = Boolean(result);
      })
      .catch(() => {});

    const duration = 2000 + Math.floor(Math.random() * 2001);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    });

    animation.start(({ finished }) => {
      if (!finished || redirectedRef.current) return;
      redirectedRef.current = true;
      reconnectPromise.then(() => {
        router.replace(reconnectedRef.current ? '/control' : '/scan');
      });
    });

    return () => { progress.stopAnimation(); };
  }, [progress, router, t]);

  const fillWidth = progress.interpolate({ inputRange: [0, 1], outputRange: [0, LOADER_WIDTH] });


  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle={theme.statusBarStyle} backgroundColor={theme.bg} />
      <View style={styles.container}>
        <Ball playing size={140} />
        <Text accessibilityRole="header" style={styles.title}>VisioBall</Text>
        <View style={styles.loaderSection}>
          <View style={[styles.loaderTrack, hardShadow(theme.ink, 4)]}>
            <Animated.View style={[styles.loaderFill, { width: fillWidth }]} />
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.loaderLabel}>{statusLabel ?? t('loading')}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}
