// =============================================================================
//  The tones of the sound board and the rules for combining them.
//
//  Nothing in this file talks to React or to Bluetooth - it is only data and
//  small helper functions, so it is easy to read and easy to test.
//
//      two new text commands (see the firmware: SoundBoard.h):
//      MIX:262,330,392   -> play these 2 to 4 tones (in Hz) at the same time
//      MIXSTOP           -> stop the mix, back to the normal ball sound
// =============================================================================

export type Tone = {
  /** Unique id, also used as React key (e.g. 'c4'). */
  id: string;
  /** Note letter shown big on the pad (e.g. 'C'). */
  note: string;
  /** Octave number shown small next to the letter (e.g. 4). */
  octave: number;
  /** Pitch in Hz that is sent to the ball (whole number). */
  frequency: number;
};

// One octave of simple tones: C4 (middle C) up to C5.
// These are all inside the range the ball's speaker already uses for its
// normal sounds (about 200-1200 Hz), so they are clearly audible.
export const TONES: readonly Tone[] = [
  { id: 'c4', note: 'C', octave: 4, frequency: 262 },
  { id: 'd4', note: 'D', octave: 4, frequency: 294 },
  { id: 'e4', note: 'E', octave: 4, frequency: 330 },
  { id: 'f4', note: 'F', octave: 4, frequency: 349 },
  { id: 'g4', note: 'G', octave: 4, frequency: 392 },
  { id: 'a4', note: 'A', octave: 4, frequency: 440 },
  { id: 'b4', note: 'B', octave: 4, frequency: 494 },
  { id: 'c5', note: 'C', octave: 5, frequency: 523 },
];

// Keep these two the same as SOUNDBOARD_MIN_TONES / SOUNDBOARD_MAX_TONES in the
// firmware (SoundBoard.h). The ball refuses a mix outside these limits.
export const MIN_TONES_IN_MIX = 2;
export const MAX_TONES_IN_MIX = 4;

/** Command that stops the tone mix on the ball. */
export const STOP_MIX_COMMAND = 'MIXSTOP';

/** Finds a tone by its id. */
export function getTone(toneId: string): Tone | undefined {
  return TONES.find((tone) => tone.id === toneId);
}

/** Short name for a tone, e.g. "C4". */
export function toneName(tone: Tone): string {
  return `${tone.note}${tone.octave}`;
}

/** True when the selection is a valid mix (2 to 4 tones). */
export function canPlayMix(selectedToneIds: readonly string[]): boolean {
  return selectedToneIds.length >= MIN_TONES_IN_MIX && selectedToneIds.length <= MAX_TONES_IN_MIX;
}

/**
 * What happens to the selection when the user taps a tone pad:
 *  - tone already selected  -> it is removed
 *  - tone not selected      -> it is added at the end
 *  - already 4 selected     -> nothing changes (the mix is full)
 *  - unknown tone id        -> nothing changes
 * Always returns a NEW array (the old one is never changed).
 */
export function toggleToneInSelection(selectedToneIds: readonly string[], toneId: string): string[] {
  if (selectedToneIds.includes(toneId)) {
    return selectedToneIds.filter((id) => id !== toneId);
  }

  if (!getTone(toneId) || selectedToneIds.length >= MAX_TONES_IN_MIX) {
    return [...selectedToneIds];
  }

  return [...selectedToneIds, toneId];
}

/**
 * Builds the text command for the ball, e.g. ['c4','e4','g4'] -> "MIX:262,330,392".
 * Returns null when the selection is not a valid mix (fewer than 2, more than 4,
 * or an unknown tone id) - in that case nothing should be sent.
 */
export function buildMixCommand(selectedToneIds: readonly string[]): string | null {
  if (!canPlayMix(selectedToneIds)) {
    return null;
  }

  const frequencies: number[] = [];
  for (const toneId of selectedToneIds) {
    const tone = getTone(toneId);
    if (!tone) {
      return null;
    }
    frequencies.push(tone.frequency);
  }

  return `MIX:${frequencies.join(',')}`;
}

// =============================================================================
//  Tracks made in the app (see the firmware: SoundBoard.h)
//
//      SEQ:262/400,0/200,392/400  -> the ball plays these tones one after the
//                                    other (<hz>/<ms>, hz 0 = a rest) and repeats them
//
//  A track is written as notes, e.g. [['C4', 400], ['-', 200], ['G4', 400]].
// =============================================================================

/** One step of a track: a note ('C4', 'F#4', 'Bb3') or '-' for a rest, and how long it lasts in ms. */
export type TrackStep = readonly [note: string, ms: number];

/** The notes on the track maker (Board tab): two octaves, C4 (middle C) up to C6. */
export const TRACK_NOTES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'B5', 'C6'] as const;

/** A rest (silence) in a track. */
export const REST = '-';

// Keep these the same as the firmware (SoundBoard.h). The ball refuses a track outside them.
export const MAX_TRACK_STEPS = 48;
const MIN_STEP_MS = 20;
const MAX_STEP_MS = 10000;
const MIN_HZ = 100;
const MAX_HZ = 2000;

// Semitones from A in the same octave.
const NOTE_OFFSETS: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };

/** Pitch of a note in Hz, e.g. 'A4' -> 440, 'C4' -> 262, 'F#4' -> 370. Throws on a note it can not read. */
export function noteToHz(note: string): number {
  const match = /^([A-G])([#b]?)([0-8])$/.exec(note);
  if (!match) {
    throw new Error(`Unknown note "${note}". Use a letter, an optional # or b, and an octave, e.g. C4, F#4, Bb3.`);
  }
  const [, letter, sign, octave] = match;
  const semitones = NOTE_OFFSETS[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0) + (Number(octave) - 4) * 12;
  return Math.round(440 * 2 ** (semitones / 12));
}

/**
 * Builds the text command for a track, e.g. [['C4', 400], ['-', 200]] -> "SEQ:262/400,0/200".
 * Throws when the ball would refuse the track, so a mistake in a track shows up as soon as the app starts.
 */
export function buildTrackCommand(steps: readonly TrackStep[]): string {
  if (steps.length < 1 || steps.length > MAX_TRACK_STEPS) {
    throw new Error(`A track needs 1 to ${MAX_TRACK_STEPS} steps, this one has ${steps.length}.`);
  }
  const parts = steps.map(([note, ms]) => {
    const hz = note === REST ? 0 : noteToHz(note);
    if (hz !== 0 && (hz < MIN_HZ || hz > MAX_HZ)) {
      throw new Error(`Note ${note} (${hz} Hz) is too low or too high for the ball (${MIN_HZ}-${MAX_HZ} Hz).`);
    }
    if (!Number.isInteger(ms) || ms < MIN_STEP_MS || ms > MAX_STEP_MS) {
      throw new Error(`A step must last ${MIN_STEP_MS}-${MAX_STEP_MS} ms (a whole number), not ${ms}.`);
    }
    return `${hz}/${ms}`;
  });
  return `SEQ:${parts.join(',')}`;
}

/** Length of one round of a track as shown in the app, e.g. "0:07". */
export function trackDuration(steps: readonly TrackStep[]): string {
  const seconds = Math.round(steps.reduce((total, [, ms]) => total + ms, 0) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
