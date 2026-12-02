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
