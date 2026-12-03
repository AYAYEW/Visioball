import { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { usePlayerState } from '@/src/context/PlayerContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { Ball, Box, C, Chip, font, Press, RoundButton } from '@/src/ui/kit';

const VOLUME_STEP = 10;

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg },
    content: { gap: 18, paddingBottom: 24, paddingHorizontal: 20 },
    title: { ...font.bold, color: theme.text, fontSize: 32, lineHeight: 38, marginTop: 12 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    ballStage: { alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
    nowCard: { alignItems: 'center', flexDirection: 'row', gap: 12, padding: 18 },
    nowTexts: { flex: 1, gap: 2 },
    nowLabel: { ...font.medium, color: theme.textMuted, fontSize: 15 },
    nowTitle: { ...font.bold, color: theme.text, fontSize: 26, lineHeight: 32 },
    nowSub: { ...font.medium, color: theme.textMuted, fontSize: 15 },
    volumeCard: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', padding: 10 },
    volumeText: { ...font.bold, color: C.ink, fontSize: 20 },
    actions: { flexDirection: 'row', gap: 14 },
    action: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 10, minHeight: 72, paddingHorizontal: 18 },
    actionText: { ...font.bold, color: C.ink, flexShrink: 1, fontSize: 18 },
  });
}

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { batteryIsCharging, batteryLevel, canSendCommands, connectedDevice, isConnected, sendCommandToBall } = useBluetoothSession();
  const { isPlaying, trackIndex, tracks, volume, setIsPlaying, setVolume } = usePlayerState();

  const [sleepSending, setSleepSending] = useState(false);
  const [sleepMode, setSleepMode] = useState(false);

  const deviceReady = isConnected && Boolean(connectedDevice);
  const ballReady = deviceReady && canSendCommands;
  const displayIsPlaying = deviceReady && isPlaying;
  const track = tracks[trackIndex] ?? tracks[0];
  const battery = batteryLevel ?? 0;
  const charging = deviceReady && batteryIsCharging === true;
  const suffix = connectedDevice?.id ? connectedDevice.id.slice(-2).toUpperCase() : '';
  const ballName = deviceReady ? `VisioBall-${suffix}` : 'VisioBall';

  const goToScan = () => router.replace('/scan' as Href);

  // The battery chip gently pulses while the ball is charging.
  const chargePulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!charging) {
      chargePulse.stopAnimation();
      chargePulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(chargePulse, { duration: 700, easing: Easing.inOut(Easing.quad), toValue: 1, useNativeDriver: true }),
        Animated.timing(chargePulse, { duration: 700, easing: Easing.inOut(Easing.quad), toValue: 0, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [charging, chargePulse]);
  const chargeScale = chargePulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] });

  const handlePlay = () => {
    if (!ballReady) {
      goToScan();
      return;
    }
    const nextIsPlaying = !isPlaying;
    void sendCommandToBall(nextIsPlaying ? 'PLAY' : 'PAUSE').catch(() => {});
    setIsPlaying(nextIsPlaying);
  };

  const changeVolume = (direction: 1 | -1) => {
    // Snap to the 10-grid first, so 35 goes to 40 (up) or 30 (down).
    const snapped = direction > 0
      ? Math.floor(volume / VOLUME_STEP) * VOLUME_STEP + VOLUME_STEP
      : Math.ceil(volume / VOLUME_STEP) * VOLUME_STEP - VOLUME_STEP;
    const nextVolume = Math.min(100, Math.max(0, snapped));
    if (nextVolume === volume) return;
    setVolume(nextVolume);
    if (ballReady) void sendCommandToBall(`VOL:${nextVolume}`).catch(() => {});
  };

  const handleSleepToggle = async () => {
    if (!deviceReady) { goToScan(); return; }
    if (!canSendCommands) { Alert.alert(t('sleepUnavailable'), 'The BLE command channel is not ready yet.'); return; }
    const nextSleepMode = !sleepMode;
    try {
      setSleepSending(true);
      await sendCommandToBall(nextSleepMode ? 'SLEEP' : 'WAKE');
      setSleepMode(nextSleepMode);
    } catch (e) {
      Alert.alert(t('sleepCmdFailed'), e instanceof Error ? e.message : 'Could not change the device sleep mode.');
    } finally {
      setSleepSending(false);
    }
  };

  const nowLabel = !deviceReady ? t('notConnected') : displayIsPlaying ? t('nowPlaying') : t('readyToPlay');
  const nowTitle = deviceReady ? track.title : t('noBallTitle');
  const nowSub = deviceReady ? track.genre : t('tapToConnect');

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar backgroundColor={theme.bg} barStyle={theme.statusBarStyle} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={styles.title}>{ballName}</Text>

        <View style={styles.chips}>
          {deviceReady ? (
            <>
              <Chip color={C.green} label={t('connected')} />
              <Animated.View style={{ transform: [{ scale: chargeScale }] }}>
                <Chip
                  accessibilityLabel={`${t('battery')} ${battery}%${charging ? `, ${t('charging')}` : ''}`}
                  color={charging ? C.green : battery < 20 ? C.red : C.yellow}
                  icon={charging ? 'flash' : undefined}
                  label={charging ? `${battery}% · ${t('charging')}` : `${battery}% ${t('battery')}`}
                />
              </Animated.View>
            </>
          ) : (
            <Chip
              accessibilityLabel={`${t('notConnected')}. ${t('tapToConnect')}`}
              color={C.white}
              icon="bluetooth"
              label={t('notConnected')}
              onPress={goToScan}
            />
          )}
        </View>

        <View style={styles.ballStage}>
          <Ball playing={displayIsPlaying} size={150} />
        </View>

        <Box style={styles.nowCard}>
          <View accessible style={styles.nowTexts}>
            <Text style={styles.nowLabel}>{nowLabel}</Text>
            <Text numberOfLines={1} style={styles.nowTitle}>{nowTitle}</Text>
            <Text numberOfLines={1} style={styles.nowSub}>{nowSub}</Text>
          </View>
          <RoundButton
            accessibilityLabel={!ballReady ? t('connectBall') : displayIsPlaying ? t('pause') : t('play')}
            color={C.pink}
            icon={!ballReady ? 'bluetooth' : displayIsPlaying ? 'pause' : 'play'}
            onPress={handlePlay}
            shadow={5}
            size={84}
          />
        </Box>

        <Box color={C.blue} style={styles.volumeCard}>
          <RoundButton accessibilityLabel={t('volumeDown')} disabled={volume <= 0} icon="remove" onPress={() => changeVolume(-1)} />
          <Text accessibilityLiveRegion="polite" style={styles.volumeText}>{t('volumeLabel')} {volume}%</Text>
          <RoundButton accessibilityLabel={t('volumeUp')} disabled={volume >= 100} icon="add" onPress={() => changeVolume(1)} />
        </Box>

        <View style={styles.actions}>
          <Press color={C.green} onPress={() => router.push('/radar' as Href)} style={styles.action}>
            <Ionicons color={C.ink} name="radio-outline" size={26} />
            <Text style={styles.actionText}>{t('findBall')}</Text>
          </Press>
          <Press
            accessibilityState={{ checked: sleepMode }}
            color={C.purple}
            disabled={sleepSending}
            onPress={() => void handleSleepToggle()}
            style={styles.action}
          >
            <Ionicons color={C.ink} name={sleepMode ? 'sunny-outline' : 'moon-outline'} size={26} />
            <Text style={styles.actionText}>{sleepSending ? t('updating') : sleepMode ? t('wake') : t('sleep')}</Text>
          </Press>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
