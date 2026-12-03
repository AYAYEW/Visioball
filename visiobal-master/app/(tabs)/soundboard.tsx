// =============================================================================
//  Track maker (the "Board" tab).
//
//  The user builds a track from notes and pauses, plays it on the ball and
//  saves it. Saved tracks are listed here under "My tracks" and on the Sounds tab.
//
//  This file is only the screen (what you see and tap):
//    - notes and the SEQ command for the ball -> src/soundboard/tones.ts
//    - saving the tracks on the phone         -> src/soundboard/myTracks.ts
//    - playing a saved track                  -> src/hooks/useTrackPlayer.ts
// =============================================================================
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Alert, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/src/context/I18nContext';
import { TRACKS, usePlayerState } from '@/src/context/PlayerContext';
import { ThemeColors, useTheme } from '@/src/context/ThemeContext';
import { useBluetoothSession } from '@/src/hooks/useBluetoothSession';
import { useTrackPlayer } from '@/src/hooks/useTrackPlayer';
import { subscribeToSentCommands } from '@/src/services/bluetoothService';
import type { MyTrack } from '@/src/soundboard/myTracks';
import { buildTrackCommand, MAX_TRACK_STEPS, noteToHz, REST, TRACK_NOTES, type TrackStep } from '@/src/soundboard/tones';
import { Box, C, Chip, font, OUTLINE, Press, RoundButton, RoundIcon, ScreenTitle } from '@/src/ui/kit';

// The three lengths a note or pause can have. `chip` is how wide a step is drawn, so the rhythm is visible.
const LENGTHS = [
  { chip: 44, label: 'makerShort', ms: 200 },
  { chip: 62, label: 'makerNormal', ms: 400 },
  { chip: 96, label: 'makerLong', ms: 800 },
] as const;

function lengthOf(ms: number) {
  return LENGTHS.find((length) => length.ms === ms) ?? LENGTHS[1];
}

// Same colour for the same note in both octaves (all Cs are yellow, ...).
const NOTE_COLORS: Record<string, string> = {
  A: C.purple, B: C.red, C: C.yellow, D: C.green, E: C.blue, F: C.pink, G: C.orange,
};

// 15 notes + the pause pad, in rows of 4.
const PADS: string[] = [...TRACK_NOTES, REST];
const PAD_ROWS: string[][] = [];
for (let index = 0; index < PADS.length; index += 4) {
  PAD_ROWS.push(PADS.slice(index, index + 4));
}

// Commands from other screens that change what the ball plays (they end our preview).
function endsPreview(command: string): boolean {
  return ['PLAY', 'PAUSE', 'NEXT', 'PREV', 'SLEEP'].includes(command) || command.startsWith('SONG') || command.startsWith('SEQ:');
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function makeStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: theme.bg },
    content: { paddingBottom: 24, paddingHorizontal: 20 },

    // ---- "your track" card ----
    card: { gap: 16, marginBottom: 24, padding: 18 },
    cardTop: { alignItems: 'center', flexDirection: 'row', gap: 12 },
    cardTexts: { flex: 1, gap: 2 },
    cardTitle: { ...font.bold, color: theme.text, fontSize: 22 },
    hint: { ...font.medium, color: theme.textMuted, fontSize: 15 },
    counter: { ...font.bold, color: C.ink, fontSize: 17 },
    counterBox: { paddingHorizontal: 12, paddingVertical: 4 },

    strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    emptyStrip: {
      alignItems: 'center', borderColor: theme.ink, borderRadius: 16, borderStyle: 'dashed',
      borderWidth: OUTLINE, height: 52, justifyContent: 'center', width: '100%',
    },
    step: { alignItems: 'center', height: 48, justifyContent: 'center' },
    stepText: { ...font.bold, color: C.ink, fontSize: 15 },

    nameInput: {
      ...font.medium, backgroundColor: theme.bg, borderColor: theme.ink, borderRadius: 16, borderWidth: OUTLINE,
      color: theme.text, fontSize: 17, minHeight: 52, paddingHorizontal: 14,
    },

    controls: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
    buttons: { flexDirection: 'row', flexShrink: 1, gap: 10 },
    iconBtn: { alignItems: 'center', height: 52, justifyContent: 'center', width: 52 },
    saveBtn: { alignItems: 'center', flexDirection: 'row', gap: 6, minHeight: 52, paddingHorizontal: 16 },
    saveText: { ...font.semi, color: C.ink, fontSize: 16 },
    status: { alignItems: 'flex-start' },

    // ---- length + notes ----
    sectionLabel: { ...font.bold, color: theme.textMuted, fontSize: 15, letterSpacing: 1, marginBottom: 12, textTransform: 'uppercase' },
    sectionGap: { marginTop: 28 },
    lengthRow: { flexDirection: 'row', gap: 12, marginBottom: 24 },
    lengthBtn: { alignItems: 'center', flex: 1, gap: 8, justifyContent: 'center', minHeight: 64, paddingVertical: 10 },
    lengthBar: { borderRadius: 4, height: 8 },
    lengthText: { ...font.semi, color: theme.text, fontSize: 16 },
    onColor: { color: C.ink },

    padGrid: { gap: 12 },
    padRow: { flexDirection: 'row', gap: 10 },
    pad: { alignItems: 'center', aspectRatio: 1, flex: 1, justifyContent: 'center' },
    padNote: { ...font.bold, color: C.ink, fontSize: 22, lineHeight: 26 },
    padHz: { ...font.medium, color: C.ink, fontSize: 11 },
    restText: { ...font.semi, color: theme.text, fontSize: 13 },

    // ---- my tracks ----
    emptyText: { ...font.medium, color: theme.textMuted, fontSize: 16 },
    list: { gap: 12 },
    row: { alignItems: 'center', flexDirection: 'row', gap: 12 },
    rowMain: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 12, minHeight: 64, padding: 10 },
    rowTexts: { flex: 1 },
    rowTitle: { ...font.bold, color: theme.text, fontSize: 18 },
    rowSub: { ...font.medium, color: theme.textMuted, fontSize: 14 },
  });
}

export default function TrackMakerPage() {
  const { theme } = useTheme();
  const { t } = useI18n();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { sendCommandToBall } = useBluetoothSession();
  const { deleteMyTrack, myTracks, saveMyTrack, setIsPlaying } = usePlayerState();
  const { ballReady, displayIsPlaying, stop, toggleTrack, trackIndex } = useTrackPlayer();

  const [steps, setSteps] = useState<TrackStep[]>([]);
  const [lengthMs, setLengthMs] = useState<number>(400);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [previewing, setPreviewing] = useState(false); // the ball plays the track that is being made

  useEffect(() => subscribeToSentCommands((command) => {
    if (endsPreview(command)) setPreviewing(false);
  }), []);

  const empty = steps.length === 0;
  const full = steps.length >= MAX_TRACK_STEPS;
  const showStop = ballReady && previewing;
  const defaultName = `${t('myTrackGenre')} ${myTracks.length + 1}`;

  const stepName = ([note, ms]: TrackStep) => `${note === REST ? t('makerRest') : note}, ${t(lengthOf(ms).label)}`;

  // The small text under "Your track" tells the user what to do next.
  let hint = t('makerReadyHint');
  if (showStop) hint = t('makerPlayingHint');
  else if (empty) hint = justSaved ? t('makerSaved') : t('makerEmptyHint');
  else if (full) hint = t('makerFullHint');

  const addStep = (note: string) => {
    if (full) return;
    const step: TrackStep = [note, lengthMs];
    setSteps([...steps, step]);
    setJustSaved(false);
    AccessibilityInfo.announceForAccessibility(`${stepName(step)}. ${steps.length + 1} ${t('makerSteps')}`);
  };

  const removeStep = (index: number) => {
    setSteps(steps.filter((_, stepIndex) => stepIndex !== index));
  };

  const clearSteps = () => {
    Alert.alert(t('makerClearTitle'), t('makerClearMessage'), [
      { style: 'cancel', text: t('cancel') },
      { onPress: () => setSteps([]), style: 'destructive', text: t('makerClear') },
    ]);
  };

  const handlePlay = async () => {
    if (showStop) {
      setPreviewing(false);
      await sendCommandToBall('PAUSE').catch(() => {});
      return;
    }
    if (!ballReady) {
      Alert.alert(t('notConnected'), t('connectFirst'));
      return;
    }
    try {
      await sendCommandToBall(buildTrackCommand(steps));
      setPreviewing(true);
      setIsPlaying(false); // the ball plays this new track now, not one from the list
    } catch (error) {
      Alert.alert(t('cmdFailed'), errorText(error));
    }
  };

  const handleSave = async () => {
    if (empty || saving) return;
    setSaving(true);
    try {
      await saveMyTrack(name.trim() || defaultName, steps);
      setSteps([]);
      setName('');
      setJustSaved(true);
      AccessibilityInfo.announceForAccessibility(t('makerSaved'));
    } catch (error) {
      Alert.alert(t('makerSaveFailed'), errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (track: MyTrack, index: number) => {
    Alert.alert(t('makerDeleteTitle'), track.title, [
      { style: 'cancel', text: t('cancel') },
      {
        onPress: () => {
          if (index === trackIndex && displayIsPlaying) stop();
          void deleteMyTrack(track.id).catch((error) => Alert.alert(t('failed'), errorText(error)));
        },
        style: 'destructive',
        text: t('makerDelete'),
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar backgroundColor={theme.bg} barStyle={theme.statusBarStyle} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenTitle subtitle={t('boardSubtitle')} title={t('tabBoard')} />

        {/* ---- "your track" card: the steps, the name, and play / save ---- */}
        <Box style={styles.card}>
          <View style={styles.cardTop}>
            <View style={styles.cardTexts}>
              <Text style={styles.cardTitle}>{t('makerYourTrack')}</Text>
              <Text accessibilityLiveRegion="polite" style={styles.hint}>{hint}</Text>
            </View>
            <Box color={C.yellow} radius={14} shadow={3} style={styles.counterBox}>
              <Text
                accessibilityLabel={`${steps.length} / ${MAX_TRACK_STEPS} ${t('makerSteps')}`}
                style={styles.counter}
              >
                {steps.length}/{MAX_TRACK_STEPS}
              </Text>
            </Box>
          </View>

          {/* the steps in order; tap one to remove it */}
          <View style={styles.strip}>
            {empty ? (
              <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.emptyStrip}>
                <Ionicons color={theme.textSubtle} name="musical-notes-outline" size={22} />
              </View>
            ) : (
              steps.map((step, index) => (
                <Press
                  key={index}
                  accessibilityHint={t('makerRemoveHint')}
                  accessibilityLabel={`${t('makerStep')} ${index + 1}: ${stepName(step)}`}
                  color={step[0] === REST ? theme.card : NOTE_COLORS[step[0][0]]}
                  onPress={() => removeStep(index)}
                  radius={14}
                  shadow={3}
                  style={[styles.step, { width: lengthOf(step[1]).chip }]}
                >
                  {step[0] === REST
                    ? <Ionicons color={theme.text} name="pause" size={18} />
                    : <Text style={styles.stepText}>{step[0]}</Text>}
                </Press>
              ))
            )}
          </View>

          <TextInput
            accessibilityLabel={t('makerName')}
            maxLength={30}
            onChangeText={setName}
            placeholder={defaultName}
            placeholderTextColor={theme.textSubtle}
            returnKeyType="done"
            style={styles.nameInput}
            value={name}
          />

          <View style={styles.controls}>
            <View style={styles.buttons}>
              <Press accessibilityLabel={t('makerUndo')} color={C.white} disabled={empty} onPress={() => removeStep(steps.length - 1)} radius={18} shadow={4} style={styles.iconBtn}>
                <Ionicons color={C.ink} name="arrow-undo" size={22} />
              </Press>
              <Press accessibilityLabel={t('makerClear')} color={C.white} disabled={empty} onPress={clearSteps} radius={18} shadow={4} style={styles.iconBtn}>
                <Ionicons color={C.ink} name="trash-outline" size={22} />
              </Press>
              <Press accessibilityLabel={t('makerSave')} color={C.green} disabled={empty || saving} onPress={() => void handleSave()} radius={18} shadow={4} style={styles.saveBtn}>
                <Ionicons color={C.ink} name="save-outline" size={20} />
                <Text style={styles.saveText}>{t('makerSave')}</Text>
              </Press>
            </View>

            <RoundButton
              accessibilityLabel={showStop ? t('stop') : t('makerPlay')}
              color={showStop ? C.red : C.pink}
              disabled={empty && !showStop}
              icon={showStop ? 'stop' : 'play'}
              onPress={() => void handlePlay()}
              shadow={5}
              size={76}
            />
          </View>

          <View style={styles.status}>
            <Chip color={ballReady ? C.green : C.white} label={ballReady ? t('connected') : t('notConnected')} />
          </View>
        </Box>

        {/* ---- length of the next note or pause ---- */}
        <Text accessibilityRole="header" style={styles.sectionLabel}>{t('makerLength')}</Text>
        <View style={styles.lengthRow}>
          {LENGTHS.map((length) => {
            const selected = length.ms === lengthMs;
            return (
              <Press
                key={length.ms}
                accessibilityLabel={t(length.label)}
                accessibilityState={{ selected }}
                color={selected ? C.yellow : theme.card}
                onPress={() => setLengthMs(length.ms)}
                radius={18}
                shadow={4}
                style={styles.lengthBtn}
              >
                <View style={[styles.lengthBar, { backgroundColor: selected ? C.ink : theme.text, width: length.chip / 2 }]} />
                <Text style={[styles.lengthText, selected && styles.onColor]}>{t(length.label)}</Text>
              </Press>
            );
          })}
        </View>

        {/* ---- note pads + pause ---- */}
        <Text accessibilityRole="header" style={styles.sectionLabel}>{t('makerNotes')}</Text>
        <View style={styles.padGrid}>
          {PAD_ROWS.map((row) => (
            <View key={row[0]} style={styles.padRow}>
              {row.map((pad) => (pad === REST ? (
                <Press
                  key={pad}
                  accessibilityHint={full ? t('makerFullHint') : t('makerAddHint')}
                  accessibilityLabel={t('makerRest')}
                  color={theme.card}
                  disabled={full}
                  onPress={() => addStep(REST)}
                  radius={20}
                  shadow={4}
                  style={styles.pad}
                >
                  <Ionicons color={theme.text} name="pause" size={26} />
                  <Text style={styles.restText}>{t('makerRest')}</Text>
                </Press>
              ) : (
                <Press
                  key={pad}
                  accessibilityHint={full ? t('makerFullHint') : t('makerAddHint')}
                  accessibilityLabel={pad}
                  color={NOTE_COLORS[pad[0]]}
                  disabled={full}
                  onPress={() => addStep(pad)}
                  radius={20}
                  shadow={4}
                  style={styles.pad}
                >
                  <Text style={styles.padNote}>{pad}</Text>
                  <Text style={styles.padHz}>{noteToHz(pad)} Hz</Text>
                </Press>
              )))}
            </View>
          ))}
        </View>

        {/* ---- saved tracks ---- */}
        <Text accessibilityRole="header" style={[styles.sectionLabel, styles.sectionGap]}>{t('myTracks')}</Text>
        {myTracks.length === 0 ? (
          <Text style={styles.emptyText}>{t('myTracksEmptyBoard')}</Text>
        ) : (
          <View style={styles.list}>
            {myTracks.map((track, position) => {
              const index = TRACKS.length + position; // place in the full track list
              const playing = index === trackIndex && displayIsPlaying;
              return (
                <View key={track.id} style={styles.row}>
                  <Press
                    accessibilityHint={playing ? t('pause') : t('play')}
                    accessibilityLabel={playing ? `${track.title}, ${t('playing')}` : track.title}
                    color={playing ? C.green : theme.card}
                    onPress={() => toggleTrack(index)}
                    radius={20}
                    shadow={4}
                    style={styles.rowMain}
                  >
                    <RoundIcon icon={playing ? 'pause' : 'play'} size={40} />
                    <View style={styles.rowTexts}>
                      <Text numberOfLines={1} style={[styles.rowTitle, playing && styles.onColor]}>{track.title}</Text>
                      <Text style={[styles.rowSub, playing && styles.onColor]}>
                        {track.steps.length} {t('makerSteps')} · {track.duration}
                      </Text>
                    </View>
                  </Press>
                  <RoundButton
                    accessibilityLabel={`${t('makerDelete')} ${track.title}`}
                    icon="trash-outline"
                    onPress={() => confirmDelete(track, index)}
                  />
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
