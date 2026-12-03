import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { Ball, Box, C, font, Press, ScreenTitle } from '@/src/ui/kit';

const { width } = Dimensions.get('window');
const PING_INTERVAL_MS = 2500;
const PING_STOP_WAIT_MS = 800;

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg, paddingHorizontal: 20 },
    headerTitleRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
    searchingDots: { alignItems: 'center', flexDirection: 'row', gap: 4 },
    dot: { backgroundColor: theme.text, borderRadius: 4, height: 8, width: 8 },
    dotMid: { opacity: 0.6 },
    dotLow: { opacity: 0.3 },
    stage: { alignItems: 'center', flex: 1, justifyContent: 'center', minHeight: 280 },
    guideRing: { borderColor: theme.ink, borderStyle: 'dashed', borderWidth: 2, opacity: 0.35, position: 'absolute' },
    pulseRing: {
      backgroundColor: C.yellow, borderColor: theme.ink, borderRadius: 90, borderWidth: 3,
      height: 180, position: 'absolute', width: 180,
    },
    bottom: { gap: 16, paddingBottom: 12 },
    infoCard: { gap: 12, padding: 16 },
    infoRow: { alignItems: 'center', flexDirection: 'row', gap: 10 },
    infoText: { ...font.medium, color: theme.text, flex: 1, fontSize: 16 },
    infoDivider: { backgroundColor: theme.separator, height: 2 },
    cancelBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 60 },
    cancelText: { ...font.bold, color: C.ink, fontSize: 19 },
  });
}

export default function RadarPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const { t } = useI18n();
  const { canSendCommands, isConnected, sendCommandToBall } = useBluetoothSession();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [lastPingFailed, setLastPingFailed] = useState(false);

  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const ring3 = useRef(new Animated.Value(0)).current;
  const dotBounce = useRef(new Animated.Value(0)).current;
  const pingInFlightRef = useRef(false);
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pageActiveRef = useRef(false);
  const stopPingSentRef = useRef(false);
  const canPingBall = isConnected && canSendCommands;

  const stopPinging = useCallback(() => {
    pageActiveRef.current = false;
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
  }, []);

  const sendPing = useCallback(async () => {
    if (!pageActiveRef.current || !canPingBall || pingInFlightRef.current) return;

    pingInFlightRef.current = true;
    try {
      await sendCommandToBall('PING');
      if (pageActiveRef.current) {
        setLastPingFailed(false);
      }
    } catch {
      if (pageActiveRef.current) {
        setLastPingFailed(true);
      }
    } finally {
      pingInFlightRef.current = false;
    }
  }, [canPingBall, sendCommandToBall]);

  const sendStopPing = useCallback(async () => {
    if (!canPingBall || stopPingSentRef.current) return;

    stopPingSentRef.current = true;
    const deadline = Date.now() + PING_STOP_WAIT_MS;
    while (pingInFlightRef.current && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    try {
      await sendCommandToBall('PING_STOP');
    } catch {
      // The user is already leaving the screen, so failed stop writes are ignored here.
    }
  }, [canPingBall, sendCommandToBall]);

  const handleExit = useCallback(() => {
    stopPinging();
    void sendStopPing();
    router.back();
  }, [router, sendStopPing, stopPinging]);

  const makePulse = (anim: Animated.Value, delay: number) =>
    Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration: 2400, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );

  const makeDotBounce = (anim: Animated.Value) =>
    Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ])
    );

  useEffect(() => {
    const a1 = makePulse(ring1, 0);
    const a2 = makePulse(ring2, 700);
    const a3 = makePulse(ring3, 1400);
    const dots = makeDotBounce(dotBounce);
    a1.start(); a2.start(); a3.start(); dots.start();
    return () => { a1.stop(); a2.stop(); a3.stop(); dots.stop(); };
  }, [dotBounce, ring1, ring2, ring3]);

  useFocusEffect(useCallback(() => {
    setLastPingFailed(false);
    stopPinging();

    if (!canPingBall) return stopPinging;

    stopPingSentRef.current = false;
    pageActiveRef.current = true;
    void sendPing();
    pingIntervalRef.current = setInterval(() => {
      void sendPing();
    }, PING_INTERVAL_MS);

    return () => {
      stopPinging();
      void sendStopPing();
    };
  }, [canPingBall, sendPing, sendStopPing, stopPinging]));

  const ringStyle = (anim: Animated.Value) => ({
    transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 2.2] }) }],
    opacity: anim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.6, 0.2, 0] }),
  });

  const dotStyle = (start: number) => ({
    transform: [{
      translateY: dotBounce.interpolate({
        inputRange: [0, start, start + 0.14, start + 0.28, 1],
        outputRange: [0, 0, -6, 0, 0],
      }),
    }],
  });

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar backgroundColor={theme.bg} barStyle={theme.statusBarStyle} />

      <ScreenTitle onBack={handleExit} subtitle={t('radarSubtitle')} title={t('findBall')} />

      <View style={styles.stage}>
        <View style={[styles.guideRing, { width: width * 0.85, height: width * 0.85, borderRadius: width * 0.425 }]} />
        <View style={[styles.guideRing, { width: width * 0.58, height: width * 0.58, borderRadius: width * 0.29 }]} />
        <Animated.View style={[styles.pulseRing, ringStyle(ring1)]} />
        <Animated.View style={[styles.pulseRing, ringStyle(ring2)]} />
        <Animated.View style={[styles.pulseRing, ringStyle(ring3)]} />
        <Ball playing={canPingBall} size={120} waves={false} />
      </View>

      <View style={styles.bottom}>
        <Box style={styles.infoCard}>
          <View accessible style={styles.headerTitleRow}>
            <Text accessibilityLiveRegion="polite" style={[styles.infoText, { flex: 0 }]}>{t('radarSearching')}</Text>
            <View style={styles.searchingDots}>
              <Animated.View style={[styles.dot, dotStyle(0.08)]} />
              <Animated.View style={[styles.dot, styles.dotMid, dotStyle(0.24)]} />
              <Animated.View style={[styles.dot, styles.dotLow, dotStyle(0.40)]} />
            </View>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRow}>
            <Ionicons color={theme.text} name="bluetooth" size={20} />
            <Text style={styles.infoText}>{t('radarBtScan')}</Text>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRow}>
            <Ionicons color={theme.text} name="musical-notes" size={20} />
            <Text accessibilityLiveRegion="polite" style={styles.infoText}>
              {canPingBall
                ? lastPingFailed
                  ? t('cmdFailed')
                  : t('radarAudioPing')
                : t('connectFirst')}
            </Text>
          </View>
        </Box>
        <Press color={C.pink} onPress={handleExit} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>{t('stop')}</Text>
        </Press>
      </View>
    </SafeAreaView>
  );
}
