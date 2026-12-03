import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { scanForVisioballs, stopScanning } from '@/src/services/bluetoothService';
import { BallDevice } from '@/src/types/bluetooth';
import { Ball, Box, C, font, Press } from '@/src/ui/kit';

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg, paddingHorizontal: 20 },
    titleBlock: { alignItems: 'center', gap: 22, paddingBottom: 26, paddingTop: 20 },
    title: { ...font.bold, color: theme.text, fontSize: 30, lineHeight: 36, textAlign: 'center' },
    panel: { flex: 1, marginBottom: 16, padding: 16 },
    panelHeader: { alignItems: 'center', flexDirection: 'row', gap: 10, marginBottom: 14 },
    panelLabel: { ...font.semi, color: theme.text, fontSize: 17 },
    devicesArea: { flex: 1, minHeight: 150 },
    deviceRow: { alignItems: 'center', flexDirection: 'row', gap: 12, padding: 12 },
    deviceTextBlock: { flex: 1 },
    deviceName: { ...font.bold, color: theme.text, fontSize: 17 },
    deviceNameOn: { color: C.ink },
    deviceMeta: { ...font.medium, color: theme.textMuted, fontSize: 13, marginTop: 2 },
    deviceMetaOn: { color: C.ink },
    listSeparator: { height: 12 },
    connectBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 104, paddingHorizontal: 12 },
    connectBtnText: { ...font.semi, color: C.ink, fontSize: 15 },
    stateCard: { alignItems: 'center', flex: 1, gap: 12, justifyContent: 'center', paddingVertical: 20 },
    stateTitle: { ...font.bold, color: theme.text, fontSize: 18, textAlign: 'center' },
    stateText: { ...font.medium, color: theme.textMuted, fontSize: 15, lineHeight: 21, textAlign: 'center' },
    inlineBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20 },
    inlineBtnText: { ...font.semi, color: C.ink, fontSize: 16 },
    continueBtn: { alignItems: 'center', flexDirection: 'row', gap: 10, justifyContent: 'center', minHeight: 60 },
    continueBtnText: { ...font.bold, color: C.ink, fontSize: 19 },
    skipBtn: { alignItems: 'center', justifyContent: 'center', marginBottom: 8, marginTop: 10, minHeight: 48 },
    skipBtnText: { ...font.semi, color: theme.text, fontSize: 16, textDecorationLine: 'underline' },
  });
}

export default function ScanScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { theme } = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { connectToBall, disconnectFromBall, connectedDevice, isConnected } = useBluetoothSession();

  const [devices, setDevices] = useState<BallDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [connectedDeviceId, setConnectedDeviceId] = useState<string | null>(
    isConnected ? connectedDevice?.id ?? null : null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    setDevices([]);
    try {
      const foundDevices = await scanForVisioballs();
      setDevices(foundDevices);
    } catch (error) {
      const message = error instanceof Error ? error.message : t('bluetoothFailed');
      setErrorMessage(message);
      Alert.alert(t('bluetoothFailed'), message);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadDevices();
    return () => { void stopScanning(); };
  }, [loadDevices]);

  useEffect(() => {
    if (isConnected && connectedDevice) {
      setConnectedDeviceId(connectedDevice.id);
      return;
    }
    setConnectedDeviceId(null);
  }, [connectedDevice, isConnected]);

  const handleConnect = async (device: BallDevice) => {
    try {
      setConnectingId(device.id);
      const success = await connectToBall(device);
      if (success) { setConnectedDeviceId(device.id); return; }
      Alert.alert(t('failed'), t('couldNotConnect'));
    } catch (error) {
      Alert.alert(t('failed'), error instanceof Error ? error.message : t('couldNotConnect'));
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async (device: BallDevice) => {
    try {
      setDisconnectingId(device.id);
      await disconnectFromBall();
      setConnectedDeviceId(null);
    } catch (error) {
      Alert.alert(t('failed'), error instanceof Error ? error.message : t('couldNotConnect'));
    } finally {
      setDisconnectingId(null);
    }
  };

  const handleContinue = () => {
    if (!connectedDeviceId) return;
    router.replace('/control');
  };

  const renderDevice = ({ item }: { item: BallDevice }) => {
    const isRowConnected = connectedDeviceId === item.id;
    const isConnecting = connectingId === item.id;
    const isDisconnecting = disconnectingId === item.id;
    const isBusy = connectingId !== null || disconnectingId !== null;
    const isDisabled = isBusy && !isConnecting && !isDisconnecting;
    const deviceName = item.name?.trim() || 'VisioBall Device';

    const buttonLabel = isDisconnecting
      ? t('disconnecting')
      : isRowConnected
        ? t('disconnect')
        : isConnecting
          ? t('connecting')
          : t('connect');

    return (
      <Box color={isRowConnected ? C.green : theme.card} radius={20} shadow={4} style={styles.deviceRow}>
        <Ionicons
          color={isRowConnected ? C.ink : theme.text}
          name={isRowConnected ? 'checkmark-circle' : 'radio-button-off'}
          size={26}
        />
        <View accessible style={styles.deviceTextBlock}>
          <Text numberOfLines={1} style={[styles.deviceName, isRowConnected && styles.deviceNameOn]}>{deviceName}</Text>
          <Text numberOfLines={1} style={[styles.deviceMeta, isRowConnected && styles.deviceMetaOn]}>
            {isRowConnected ? t('connected') : item.rssi != null ? `${item.id} · ${item.rssi} dBm` : item.id}
          </Text>
        </View>
        <Press
          accessibilityLabel={`${buttonLabel} ${deviceName}`}
          color={isRowConnected ? C.white : C.yellow}
          disabled={isDisabled || isConnecting || isDisconnecting}
          onPress={() => {
            if (isRowConnected) { void handleDisconnect(item); return; }
            void handleConnect(item);
          }}
          radius={16}
          shadow={3}
          style={styles.connectBtn}
        >
          {(isConnecting || isDisconnecting)
            ? <ActivityIndicator color={C.ink} size="small" />
            : <Text style={styles.connectBtnText}>{buttonLabel}</Text>}
        </Press>
      </Box>
    );
  };

  const renderDeviceArea = () => {
    if (loading) {
      return (
        <View style={styles.stateCard}>
          <ActivityIndicator color={theme.text} size="large" />
          <Text style={styles.stateText}>{t('scanningDevices')}</Text>
        </View>
      );
    }
    if (errorMessage || devices.length === 0) {
      return (
        <View style={styles.stateCard}>
          <Ionicons color={theme.text} name={errorMessage ? 'warning-outline' : 'bluetooth-outline'} size={34} />
          <Text style={styles.stateTitle}>{errorMessage ?? t('noDeviceTitle')}</Text>
          {!errorMessage && <Text style={styles.stateText}>{t('noDeviceMessage')}</Text>}
          <Press color={C.yellow} onPress={() => void loadDevices()} radius={18} shadow={4} style={styles.inlineBtn}>
            <Text style={styles.inlineBtnText}>{t('scanAgain')}</Text>
          </Press>
        </View>
      );
    }
    return (
      <FlatList
        data={devices}
        keyExtractor={(item) => item.id}
        renderItem={renderDevice}
        scrollEnabled={devices.length > 3}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 6, paddingRight: 6 }}
        ItemSeparatorComponent={() => <View style={styles.listSeparator} />}
      />
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar backgroundColor={theme.bg} barStyle={theme.statusBarStyle} />

      <View style={styles.titleBlock}>
        <Text accessibilityRole="header" style={styles.title}>{t('connectTitle')}</Text>
        <Ball playing={loading} size={96} />
      </View>

      <Box style={styles.panel}>
        <View style={styles.panelHeader}>
          <Ionicons color={theme.text} name="bluetooth" size={20} />
          <Text accessibilityLiveRegion="polite" style={styles.panelLabel}>
            {loading ? t('searchingDevices') : t('nearbyDevices')}
          </Text>
        </View>
        <View style={styles.devicesArea}>
          {renderDeviceArea()}
        </View>
      </Box>

      <Press
        color={connectedDeviceId ? C.yellow : theme.tickInactive}
        disabled={!connectedDeviceId}
        onPress={handleContinue}
        style={styles.continueBtn}
      >
        <Text style={styles.continueBtnText}>{t('continueBtn')}</Text>
        <Ionicons color={C.ink} name="arrow-forward" size={22} />
      </Press>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace('/control')}
        style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.6 }]}
      >
        <Text style={styles.skipBtnText}>{t('skipConnection')}</Text>
      </Pressable>
    </SafeAreaView>
  );
}
