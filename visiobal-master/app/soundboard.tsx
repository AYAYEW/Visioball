// =============================================================================
//  Sound board screen (opened from the Sound library screen).
//
//  The user taps 2 to 4 tone pads to build a mix and presses play. The app then
//  sends one command to the ball ("MIX:262,330,392") and the ball plays those
//  tones together. Stop sends "MIXSTOP" and the ball returns to its normal sound.
//
//  This file is only the screen (what you see and tap):
//    - the tones and the rules      -> src/soundboard/tones.ts
//    - selection + sending commands -> src/soundboard/soundBoardStore.ts
//    - the React hook used here     -> src/hooks/useSoundBoard.ts
//
//  The look (header, card, purple play button, list label) is copied from
//  app/sound.tsx on purpose so the screen fits the rest of the app.
// =============================================================================
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useRef } from 'react';
import {
  Alert,
  Animated,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { useSoundBoard } from '@/src/hooks/useSoundBoard';
import type { SoundBoardResult } from '@/src/soundboard/soundBoardStore';
import {
  canPlayMix,
  getTone,
  MAX_TONES_IN_MIX,
  Tone,
  toneName,
  TONES,
} from '@/src/soundboard/tones';

const PURPLE = '#A855F7';
const GREEN = '#22C55E';
const AMBER = '#F59E0B';
const PADS_PER_ROW = 4;

// The pads are shown in rows of 4: [C4 D4 E4 F4] and [G4 A4 B4 C5].
const TONE_ROWS: Tone[][] = [];
for (let index = 0; index < TONES.length; index += PADS_PER_ROW) {
  TONE_ROWS.push(TONES.slice(index, index + PADS_PER_ROW));
}

// One entry per place in the mix (4 places), used to draw the slots.
const SLOT_INDEXES = Array.from({ length: MAX_TONES_IN_MIX }, (_, index) => index);

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg },
    scrollContent: { paddingBottom: 24 },

    // ---- header (same as the Sound library screen) ----
    header: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12,
    },
    backBtn: {
      width: 34, height: 34, alignItems: 'center', justifyContent: 'center',
      shadowColor: PURPLE, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.6, shadowRadius: 8,
    },
    headerTitle: { color: theme.text, fontSize: 13, fontWeight: '800', letterSpacing: 3 },
    headerSpacer: { width: 34 },

    // ---- "your mix" card ----
    mixCard: {
      backgroundColor: theme.card, marginHorizontal: 16, borderRadius: 22,
      padding: 16, borderWidth: 1, borderColor: theme.borderAccent, marginBottom: 16,
    },
    topRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
    artWrap: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
    artInner: {
      width: 56, height: 56, borderRadius: 14, backgroundColor: theme.bgDeep,
      borderWidth: 1, borderColor: 'rgba(168,85,247,0.28)',
      alignItems: 'center', justifyContent: 'center', zIndex: 2,
    },
    artGlow: { position: 'absolute', width: 68, height: 68, borderRadius: 34, backgroundColor: 'rgba(168,85,247,0.09)' },
    mixTexts: { flex: 1 },
    mixTitle: { color: theme.text, fontSize: 16, fontWeight: '900', marginBottom: 3 },
    mixHint: { color: theme.textMuted, fontSize: 12, fontWeight: '600' },
    mixHintPlaying: { color: GREEN },
    counter: { color: PURPLE, fontSize: 14, fontWeight: '900' },

    // the 4 places of the mix
    slotsRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
    slot: {
      flex: 1, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderStyle: 'dashed', borderColor: theme.borderStrong,
    },
    slotFilled: {
      borderStyle: 'solid', borderColor: 'rgba(168,85,247,0.45)', backgroundColor: 'rgba(168,85,247,0.15)',
    },
    slotNote: { color: theme.text, fontSize: 15, fontWeight: '900' },
    slotHz: { color: theme.textMuted, fontSize: 10, fontWeight: '700' },

    // clear / play / (empty) - the play button is the same as on the other screens
    controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
    controlsSide: { width: 84, alignItems: 'flex-start' },
    clearBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36,
      paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: theme.borderStrong,
    },
    clearText: { color: theme.textMuted, fontSize: 12, fontWeight: '700' },
    playBtn: {
      width: 58, height: 58, borderRadius: 18, backgroundColor: PURPLE,
      alignItems: 'center', justifyContent: 'center',
      shadowColor: PURPLE, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.5, shadowRadius: 16, elevation: 10,
    },
    playBtnOff: { backgroundColor: theme.bgDeep, shadowOpacity: 0, elevation: 0 },
    playIconNudge: { marginLeft: 3 },

    // connection line at the bottom of the card
    connectionRow: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.separator,
    },
    connectionDot: { width: 6, height: 6, borderRadius: 3 },
    connectionText: { fontSize: 11, fontWeight: '700' },

    // ---- tone pads ----
    listLabel: { color: theme.textSubtle, fontSize: 10, fontWeight: '800', letterSpacing: 2, paddingHorizontal: 20, marginBottom: 8 },
    padGrid: { paddingHorizontal: 16, gap: 10 },
    padRow: { flexDirection: 'row', gap: 10 },
    pad: {
      flex: 1, aspectRatio: 1, borderRadius: 16, backgroundColor: theme.card,
      borderWidth: 1, borderColor: theme.border, alignItems: 'center', justifyContent: 'center', gap: 2,
    },
    padSelected: { borderColor: PURPLE, backgroundColor: 'rgba(168,85,247,0.15)' },
    padDisabled: { opacity: 0.4 },
    padNoteRow: { flexDirection: 'row', alignItems: 'flex-end' },
    padNote: { color: theme.textMuted, fontSize: 24, fontWeight: '900' },
    padNoteSelected: { color: theme.text },
    padOctave: { color: theme.textSubtle, fontSize: 12, fontWeight: '800', marginBottom: 3, marginLeft: 1 },
    padHz: { color: theme.textSubtle, fontSize: 11, fontWeight: '700' },
    padBadge: {
      position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9,
      backgroundColor: PURPLE, alignItems: 'center', justifyContent: 'center',
    },
    padBadgeText: { color: '#F9FAFB', fontSize: 10, fontWeight: '900' },

    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.75, transform: [{ scale: 0.97 }] },
  });
}

export default function SoundBoardPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { isConnected, canSendCommands } = useBluetoothSession();
  const { clearTones, isPlaying, playMix, selectedToneIds, stopMix, toggleTone } = useSoundBoard();

  const playScale = useRef(new Animated.Value(1)).current;

  const ballReady = isConnected && canSendCommands;
  const toneCount = selectedToneIds.length;
  const mixIsFull = toneCount >= MAX_TONES_IN_MIX;
  const mixIsValid = canPlayMix(selectedToneIds);
  const showStop = ballReady && isPlaying;

  // The small text under "Your mix" tells the user what to do next.
  let hint = t('soundBoardReady');
  if (showStop) hint = t('soundBoardPlaying');
  else if (toneCount === 0) hint = t('soundBoardPickHint');
  else if (toneCount === 1) hint = t('soundBoardOneMore');

  // Same press animation as the play buttons on the other screens.
  const pressIn = useCallback((scale: Animated.Value) =>
    Animated.spring(scale, { toValue: 1.22, useNativeDriver: true, tension: 300, friction: 8 }).start(), []);
  const pressOut = useCallback((scale: Animated.Value) =>
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 200, friction: 10 }).start(), []);

  // Shows a message when an action could not be done.
  const showProblem = (result: SoundBoardResult) => {
    if (result.ok) return;

    if (result.reason === 'tooFewTones') {
      Alert.alert(t('soundBoardTooFewTitle'), t('soundBoardTooFewMessage'));
    } else if (result.reason === 'notConnected') {
      Alert.alert(t('notConnected'), t('connectFirst'));
    } else if (result.reason === 'ballSleeping') {
      Alert.alert(t('sleepMode'), t('soundBoardSleeping'));
    } else {
      Alert.alert(t('cmdFailed'), result.message);
    }
  };

  const handlePlayPress = () => {
    void (showStop ? stopMix() : playMix()).then(showProblem);
  };

  const handleTonePress = (toneId: string) => {
    void toggleTone(toneId).then(showProblem);
  };

  const handleClearPress = () => {
    void clearTones().then(showProblem);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle={theme.statusBarStyle} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* ---- header ---- */}
        <View style={styles.header}>
          <Pressable
            accessibilityLabel="Go back"
            accessibilityRole="button"
            style={styles.backBtn}
            onPress={() => router.back()}
          >
            <Ionicons name="chevron-back" size={26} color={PURPLE} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.headerTitle}>{t('soundBoard')}</Text>
          <View style={styles.headerSpacer} />
        </View>

        {/* ---- "your mix" card: what is selected + play / stop ---- */}
        <View style={styles.mixCard}>
          <View style={styles.topRow}>
            <View style={styles.artWrap}>
              <View style={styles.artInner}>
                <Ionicons name="grid" size={26} color={PURPLE} />
              </View>
              <View style={styles.artGlow} />
            </View>
            <View style={styles.mixTexts}>
              <Text style={styles.mixTitle} numberOfLines={1}>{t('soundBoardYourMix')}</Text>
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.mixHint, showStop && styles.mixHintPlaying]}
              >
                {hint}
              </Text>
            </View>
            <Text
              accessibilityLabel={`${toneCount} / ${MAX_TONES_IN_MIX} ${t('soundBoardTones')}`}
              style={styles.counter}
            >
              {toneCount}/{MAX_TONES_IN_MIX}
            </Text>
          </View>

          {/* the 4 places of the mix, filled in the order the tones were picked */}
          <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.slotsRow}>
            {SLOT_INDEXES.map((slotIndex) => {
              const tone = getTone(selectedToneIds[slotIndex] ?? '');
              return (
                <View key={slotIndex} style={[styles.slot, tone && styles.slotFilled]}>
                  {tone ? (
                    <>
                      <Text style={styles.slotNote}>{toneName(tone)}</Text>
                      <Text style={styles.slotHz}>{tone.frequency} Hz</Text>
                    </>
                  ) : (
                    <Ionicons name="add" size={18} color={theme.textSubtle} />
                  )}
                </View>
              );
            })}
          </View>

          <View style={styles.controls}>
            <View style={styles.controlsSide}>
              <Pressable
                accessibilityLabel={t('soundBoardClear')}
                accessibilityRole="button"
                accessibilityState={{ disabled: toneCount === 0 }}
                disabled={toneCount === 0}
                onPress={handleClearPress}
                style={({ pressed }) => [styles.clearBtn, toneCount === 0 && styles.disabled, pressed && styles.pressed]}
              >
                <Ionicons name="close" size={14} color={theme.textMuted} />
                <Text style={styles.clearText}>{t('soundBoardClear')}</Text>
              </Pressable>
            </View>

            <Animated.View style={{ transform: [{ scale: playScale }] }}>
              <Pressable
                accessibilityLabel={showStop ? t('soundBoardStop') : t('soundBoardPlay')}
                accessibilityRole="button"
                onPress={handlePlayPress}
                onPressIn={() => pressIn(playScale)}
                onPressOut={() => pressOut(playScale)}
                style={[styles.playBtn, !mixIsValid && !showStop && styles.playBtnOff]}
              >
                <Ionicons
                  name={showStop ? 'stop' : 'play'}
                  size={28}
                  color={mixIsValid || showStop ? '#F9FAFB' : theme.textSubtle}
                  style={!showStop && styles.playIconNudge}
                />
              </Pressable>
            </Animated.View>

            {/* empty box with the same width as the Clear side, keeps play centred */}
            <View style={styles.controlsSide} />
          </View>

          <View style={styles.connectionRow}>
            <View style={[styles.connectionDot, { backgroundColor: ballReady ? GREEN : AMBER }]} />
            <Text style={[styles.connectionText, { color: ballReady ? GREEN : AMBER }]}>
              {ballReady ? t('connectedReady') : t('disconnected')}
            </Text>
          </View>
        </View>

        {/* ---- tone pads ---- */}
        <Text style={styles.listLabel}>{t('soundBoardTones')}</Text>
        <View style={styles.padGrid}>
          {TONE_ROWS.map((row) => (
            <View key={row[0].id} style={styles.padRow}>
              {row.map((tone) => {
                const position = selectedToneIds.indexOf(tone.id); // -1 = not in the mix
                const selected = position >= 0;
                const disabled = !selected && mixIsFull; // mix is full: only removing is possible

                return (
                  <Pressable
                    key={tone.id}
                    accessibilityHint={disabled ? t('soundBoardFull') : undefined}
                    accessibilityLabel={`${t('soundBoardTone')} ${toneName(tone)}, ${tone.frequency} Hz${selected ? `, ${t('soundBoardSelected')}` : ''}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled, selected }}
                    disabled={disabled}
                    onPress={() => handleTonePress(tone.id)}
                    style={({ pressed }) => [
                      styles.pad,
                      selected && styles.padSelected,
                      disabled && styles.padDisabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.padNoteRow}>
                      <Text style={[styles.padNote, selected && styles.padNoteSelected]}>{tone.note}</Text>
                      <Text style={styles.padOctave}>{tone.octave}</Text>
                    </View>
                    <Text style={styles.padHz}>{tone.frequency} Hz</Text>
                    {selected && (
                      <View style={styles.padBadge}>
                        <Text style={styles.padBadgeText}>{position + 1}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}
