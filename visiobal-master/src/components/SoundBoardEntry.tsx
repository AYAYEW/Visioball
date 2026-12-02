// =============================================================================
//  The row on the Sound library screen that opens the sound board.
//  Looks like one of the track rows so it fits the existing design.
//  While a tone mix is playing on the ball, the small text turns green and
//  says so - that way the user can see it from the Sound library as well.
// =============================================================================
import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../context/I18nContext';
import { ThemeColors, useTheme } from '../context/ThemeContext';
import { useSoundBoard } from '../hooks/useSoundBoard';

type SoundBoardEntryProps = {
  /** Called when the row is tapped (the screen decides where to navigate). */
  onPress: () => void;
};

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card,
      borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11,
      marginHorizontal: 16, marginBottom: 16,
      borderWidth: 1, borderColor: 'rgba(168,85,247,0.28)', gap: 12,
    },
    iconBox: {
      width: 30, height: 30, borderRadius: 9, backgroundColor: 'rgba(168,85,247,0.15)',
      alignItems: 'center', justifyContent: 'center',
    },
    texts: { flex: 1, gap: 2 },
    title: { color: theme.text, fontSize: 14, fontWeight: '700' },
    sub: { color: theme.textSubtle, fontSize: 11, fontWeight: '600' },
    subPlaying: { color: '#22C55E' },
    pressed: { opacity: 0.75, transform: [{ scale: 0.97 }] },
  });
}

export function SoundBoardEntry({ onPress }: SoundBoardEntryProps) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { isPlaying } = useSoundBoard();

  const subText = isPlaying ? t('soundBoardPlaying') : t('soundBoardEntrySub');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('soundBoardEntry')}. ${subText}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.iconBox}>
        <Ionicons name="grid" size={16} color="#A855F7" />
      </View>
      <View style={styles.texts}>
        <Text style={styles.title} numberOfLines={1}>{t('soundBoardEntry')}</Text>
        <Text style={[styles.sub, isPlaying && styles.subPlaying]} numberOfLines={1}>{subText}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color="#A855F7" />
    </Pressable>
  );
}
