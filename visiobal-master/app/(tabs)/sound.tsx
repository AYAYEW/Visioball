import type { Href } from 'expo-router';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { Track, TRACKS } from '@/src/context/PlayerContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { useTrackPlayer } from '@/src/hooks/useTrackPlayer';
import { C, Chip, font, Press, RoundIcon, ScreenTitle } from '@/src/ui/kit';

// One colour per track, in list order (the colours repeat after the 5th).
const TILE_COLORS = [C.green, C.blue, C.pink, C.orange, C.purple];

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg },
    content: { paddingBottom: 24, paddingHorizontal: 20 },
    notice: { alignItems: 'flex-start', marginBottom: 18 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
    tile: { flexBasis: '45%', flexGrow: 1, justifyContent: 'space-between', minHeight: 150, padding: 16 },
    tileTitle: { ...font.bold, color: C.ink, fontSize: 19, lineHeight: 23 },
    badge: {
      backgroundColor: C.ink, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4,
      position: 'absolute', right: -12, top: 16, transform: [{ rotate: '-8deg' }],
    },
    badgeText: { ...font.bold, color: C.white, fontSize: 14 },
    hint: { ...font.semi, color: theme.text, fontSize: 16, marginTop: 24, textAlign: 'center' },
    sectionLabel: { ...font.bold, color: theme.textMuted, fontSize: 15, letterSpacing: 1, marginBottom: 12, textTransform: 'uppercase' },
    sectionGap: { marginTop: 28 },
    emptyTile: { alignItems: 'center', flexDirection: 'row', gap: 14, padding: 16 },
    emptyText: { ...font.semi, color: theme.text, flex: 1, fontSize: 17 },
  });
}

export default function SoundsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { isConnected } = useBluetoothSession();
  const { displayIsPlaying, stop, toggleTrack, trackIndex, tracks } = useTrackPlayer();

  // index = place in the full track list (the app's tracks first, then the ones made on the Board).
  const renderTile = (track: Track, index: number) => {
    const active = index === trackIndex;
    const playing = active && displayIsPlaying;
    return (
      <Press
        key={track.id}
        accessibilityLabel={playing ? `${track.title}, ${t('playing')}` : track.title}
        accessibilityHint={playing ? t('pause') : t('play')}
        accessibilityState={{ selected: active }}
        color={TILE_COLORS[index % TILE_COLORS.length]}
        onPress={() => toggleTrack(index)}
        style={styles.tile}
      >
        <RoundIcon icon={playing ? 'pause' : 'play'} size={50} />
        <Text style={styles.tileTitle}>{track.title}</Text>
        {playing && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{t('playingBadge')}</Text>
          </View>
        )}
      </Press>
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar backgroundColor={theme.bg} barStyle={theme.statusBarStyle} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ScreenTitle subtitle={t('tapToPlay')} title={t('tabSounds')} />

        {!isConnected && (
          <View style={styles.notice}>
            <Chip
              accessibilityLabel={`${t('notConnected')}. ${t('tapToConnect')}`}
              color={C.white}
              icon="bluetooth"
              label={t('notConnected')}
              onPress={() => router.replace('/scan' as Href)}
            />
          </View>
        )}

        <Text accessibilityRole="header" style={styles.sectionLabel}>{t('ballTracks')}</Text>
        <View style={styles.grid}>
          {tracks.slice(0, TRACKS.length).map((track, index) => renderTile(track, index))}

          <Press accessibilityLabel={t('stop')} color={C.red} onPress={stop} style={styles.tile}>
            <RoundIcon icon="stop" size={50} />
            <Text style={styles.tileTitle}>{t('stop')}</Text>
          </Press>
        </View>

        {/* ---- tracks made on the Board ---- */}
        <Text accessibilityRole="header" style={[styles.sectionLabel, styles.sectionGap]}>{t('myTracks')}</Text>
        {tracks.length > TRACKS.length ? (
          <View style={styles.grid}>
            {tracks.slice(TRACKS.length).map((track, position) => renderTile(track, TRACKS.length + position))}
          </View>
        ) : (
          <Press
            accessibilityLabel={t('myTracksEmpty')}
            color={theme.card}
            onPress={() => router.navigate('/soundboard' as Href)}
            style={styles.emptyTile}
          >
            <RoundIcon icon="add" size={44} />
            <Text style={styles.emptyText}>{t('myTracksEmpty')}</Text>
          </Press>
        )}

        <Text style={styles.hint}>{t('rollToChange')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
