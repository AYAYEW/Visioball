import { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppSettings } from '@/src/context/AppSettingsContext';
import { useI18n } from '@/src/context/I18nContext';
import { usePlayerState } from '@/src/context/PlayerContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { LOCALES, Locale } from '@/src/i18n/translations';
import { clearRememberedBallDevice } from '@/src/services/bluetoothService';
import { Box, C, font, Press, ScreenTitle, Toggle } from '@/src/ui/kit';

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg },
    content: { paddingBottom: 24, paddingHorizontal: 20 },
    section: { marginBottom: 24 },
    sectionTitle: { ...font.bold, color: theme.textMuted, fontSize: 15, letterSpacing: 1, marginBottom: 10, textTransform: 'uppercase' },
    row: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
    rowText: { flex: 1 },
    rowLabel: { ...font.semi, color: theme.text, fontSize: 17 },
    rowSubtitle: { ...font.medium, color: theme.textMuted, fontSize: 14, marginTop: 2 },
    separator: { backgroundColor: theme.separator, height: 2, marginHorizontal: 16 },
    dangerText: { color: '#C81E1E' },
    pressed: { opacity: 0.6 },
    ballRow: { alignItems: 'center', flexDirection: 'row', gap: 12, padding: 16 },
    ballDot: { borderColor: C.ink, borderRadius: 10, borderWidth: 3, height: 20, width: 20 },
    smallBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 110, paddingHorizontal: 14 },
    smallBtnText: { ...font.semi, color: C.ink, fontSize: 15 },
    langRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 16 },
    langPill: { alignItems: 'center', flexDirection: 'row', gap: 6, minHeight: 44, paddingHorizontal: 14 },
    langPillText: { ...font.semi, color: theme.text, fontSize: 15 },
    langPillTextActive: { color: C.ink },
  });
}

type Styles = ReturnType<typeof makeStyles>;

function Section({ children, styles, title }: { children: ReactNode; styles: Styles; title: string }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      <Box>{children}</Box>
    </View>
  );
}

function Separator({ styles }: { styles: Styles }) {
  return <View style={styles.separator} />;
}

type ToggleRowProps = {
  label: string;
  onValueChange: (value: boolean) => void;
  styles: Styles;
  subtitle: string;
  value: boolean;
};
function ToggleRow({ label, onValueChange, styles, subtitle, value }: ToggleRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Toggle accessibilityLabel={label} onValueChange={onValueChange} value={value} />
    </View>
  );
}

type MenuRowProps = {
  danger?: boolean;
  hideChevron?: boolean;
  label: string;
  onPress?: () => void;
  styles: Styles;
  subtitle?: string;
};
function MenuRow({ danger = false, hideChevron = false, label, onPress, styles, subtitle }: MenuRowProps) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, danger && styles.dangerText]}>{label}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {!hideChevron && <Ionicons color={theme.text} name="chevron-forward" size={22} />}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { isDark, resetTheme, theme, toggleTheme } = useTheme();
  const { locale, resetLocale, setLocale, t } = useI18n();
  const { connectedDevice, disconnectFromBall, isConnected } = useBluetoothSession();
  const { setIsPlaying } = usePlayerState();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [disconnecting, setDisconnecting] = useState(false);
  const appVersion = '1.4.0';
  const {
    batteryWarnings,
    connectionAlerts,
    pushNotifications,
    resetNotificationSettings,
    setBatteryWarnings,
    setConnectionAlerts,
    setPushNotifications,
  } = useAppSettings();

  const deviceReady = isConnected && Boolean(connectedDevice);
  const suffix = connectedDevice?.id ? connectedDevice.id.slice(-2).toUpperCase() : '';

  const handleDisconnect = async () => {
    try {
      setDisconnecting(true);
      await disconnectFromBall();
      setIsPlaying(false);
      router.replace('/scan' as Href);
    } catch (e) {
      Alert.alert(t('disconnectFailed'), e instanceof Error ? e.message : 'Could not disconnect from the device.');
    } finally {
      setDisconnecting(false);
    }
  };

  const resetToDefaults = async () => {
    try {
      resetNotificationSettings();
      resetTheme();
      resetLocale();

      if (isConnected) {
        await disconnectFromBall();
      }
      await clearRememberedBallDevice();

      await Promise.all([
        Notifications.cancelAllScheduledNotificationsAsync().catch(() => {}),
        Notifications.dismissAllNotificationsAsync().catch(() => {}),
        Notifications.setBadgeCountAsync(0).catch(() => {}),
        Platform.OS === 'android'
          ? Notifications.deleteNotificationChannelAsync('connection-alerts').catch(() => {})
          : Promise.resolve(),
      ]);

      Alert.alert(t('factoryResetDoneTitle'), t('factoryResetDoneMessage'));
    } catch (e) {
      Alert.alert(t('factoryResetTitle'), e instanceof Error ? e.message : 'Could not reset app settings.');
    }
  };

  const confirmFactoryReset = () => {
    Alert.alert(
      t('factoryResetTitle'),
      t('factoryResetMessage'),
      [
        { style: 'cancel', text: t('cancel') },
        { onPress: () => void resetToDefaults(), style: 'destructive', text: t('reset') },
      ]
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar backgroundColor={theme.bg} barStyle={theme.statusBarStyle} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ScreenTitle title={t('tabSettings')} />

        <Section styles={styles} title={t('ballSection')}>
          <View style={styles.ballRow}>
            <View style={[styles.ballDot, { backgroundColor: deviceReady ? C.green : theme.tickInactive }]} />
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>{deviceReady ? `VisioBall-${suffix}` : t('noBallTitle')}</Text>
              <Text style={styles.rowSubtitle}>{deviceReady ? t('connected') : t('notConnected')}</Text>
            </View>
            {deviceReady ? (
              <Press
                accessibilityLabel={t('disconnect')}
                color={C.white}
                disabled={disconnecting}
                onPress={() => void handleDisconnect()}
                radius={16}
                shadow={4}
                style={styles.smallBtn}
              >
                {disconnecting
                  ? <ActivityIndicator color={C.ink} />
                  : <Text style={styles.smallBtnText}>{t('disconnect')}</Text>}
              </Press>
            ) : (
              <Press
                color={C.yellow}
                onPress={() => router.replace('/scan' as Href)}
                radius={16}
                shadow={4}
                style={styles.smallBtn}
              >
                <Text style={styles.smallBtnText}>{t('connect')}</Text>
              </Press>
            )}
          </View>
        </Section>

        <Section styles={styles} title={t('appearance')}>
          <ToggleRow
            label={t('darkMode')}
            onValueChange={toggleTheme}
            styles={styles}
            subtitle={t('darkModeDesc')}
            value={isDark}
          />
        </Section>

        <Section styles={styles} title={t('language')}>
          <View style={styles.langRow}>
            {LOCALES.map((loc) => {
              const active = locale === loc.code;
              return (
                <Press
                  key={loc.code}
                  accessibilityLabel={loc.label}
                  accessibilityState={{ selected: active }}
                  color={active ? C.yellow : theme.card}
                  onPress={() => setLocale(loc.code as Locale)}
                  radius={22}
                  shadow={active ? 3 : 0}
                  style={styles.langPill}
                >
                  <Text style={{ fontSize: 16 }}>{loc.flag}</Text>
                  <Text style={[styles.langPillText, active && styles.langPillTextActive]}>{loc.label}</Text>
                </Press>
              );
            })}
          </View>
        </Section>

        <Section styles={styles} title={t('notifications')}>
          <ToggleRow
            label={t('pushNotifications')}
            onValueChange={setPushNotifications}
            styles={styles}
            subtitle={t('pushNotificationsDesc')}
            value={pushNotifications}
          />
          <Separator styles={styles} />
          <ToggleRow
            label={t('connectionAlerts')}
            onValueChange={setConnectionAlerts}
            styles={styles}
            subtitle={t('connectionAlertsDesc')}
            value={connectionAlerts}
          />
          <Separator styles={styles} />
          <ToggleRow
            label={t('batteryWarnings')}
            onValueChange={setBatteryWarnings}
            styles={styles}
            subtitle={t('batteryWarningsDesc')}
            value={batteryWarnings}
          />
        </Section>

        <Section styles={styles} title={t('device')}>
          <MenuRow
            label={t('firmware')}
            onPress={() => router.push('/firmware-history' as Href)}
            styles={styles}
            subtitle={t('firmwareUpToDate')}
          />
          <Separator styles={styles} />
          <MenuRow
            danger
            label={t('factoryReset')}
            onPress={confirmFactoryReset}
            styles={styles}
            subtitle={t('factoryResetDesc')}
          />
        </Section>

        <Section styles={styles} title={t('about')}>
          <MenuRow label={t('privacyPolicy')} onPress={() => router.push('/privacy' as Href)} styles={styles} />
          <Separator styles={styles} />
          <MenuRow label={t('termsOfService')} onPress={() => router.push('/terms' as Href)} styles={styles} />
          <Separator styles={styles} />
          <MenuRow hideChevron label={t('appVersion')} styles={styles} subtitle={appVersion} />
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}
