// =============================================================================
//  The "brain" of the sound board: remembers which tones are selected and
//  whether the mix is playing on the ball, and sends the commands.
//
//  It is a small store outside React (same idea as bluetoothService.ts), so the
//  selection and the playing state survive when the user leaves the sound board
//  screen and comes back. Screens read it with the useSoundBoard() hook.
//
//  Rules:
//   - A mix needs 2 to 4 tones.
//   - Play sends "MIX:<hz>,<hz>..." and Stop sends "MIXSTOP".
//   - Changing the selection while the mix plays updates the ball right away.
//   - The mix also ends when a normal player command is sent from any other
//     screen (play / pause / pick a song / sleep) or when the ball disconnects,
//     because the ball then stops the mix by itself.
//   - While the ball is in sleep mode it cannot play a mix (the ball ignores it).
// =============================================================================

import {
  getBluetoothSessionSnapshot,
  sendCommandToBall,
  subscribeToBluetoothSession,
  subscribeToSentCommands,
} from '../services/bluetoothService';
import {
  buildMixCommand,
  canPlayMix,
  STOP_MIX_COMMAND,
  toggleToneInSelection,
} from './tones';

export type SoundBoardSnapshot = {
  /** Ids of the selected tones, in the order the user picked them. */
  selectedToneIds: readonly string[];
  /** True while the ball is (as far as the app knows) playing the mix. */
  isPlaying: boolean;
};

/** What an action reports back, so the screen can show a message if needed. */
export type SoundBoardResult =
  | { ok: true }
  | { ok: false; reason: 'notConnected' }
  | { ok: false; reason: 'tooFewTones' }
  | { ok: false; reason: 'ballSleeping' }
  | { ok: false; reason: 'sendFailed'; message: string };

const OK: SoundBoardResult = { ok: true };

// Normal player commands that make the ball stop a running mix (same list as in
// the firmware, BLEManager.cpp).
const COMMANDS_THAT_END_THE_MIX = new Set(['PLAY', 'PAUSE', 'NEXT', 'PREV', 'SLEEP']);

function commandEndsTheMix(command: string): boolean {
  // SEQ: is a track from the app, it replaces the mix on the ball just like SONGn.
  return COMMANDS_THAT_END_THE_MIX.has(command) || command.startsWith('SONG') || command.startsWith('SEQ:');
}

// ---- state + subscriptions ---------------------------------------------------

let snapshot: SoundBoardSnapshot = { selectedToneIds: [], isPlaying: false };
const listeners = new Set<() => void>();

function setSnapshot(next: Partial<SoundBoardSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

export function getSoundBoardSnapshot(): SoundBoardSnapshot {
  return snapshot;
}

export function subscribeToSoundBoard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ---- keeping the ball in step with the app -----------------------------------

function ballIsConnected(): boolean {
  const session = getBluetoothSessionSnapshot();
  return session.isConnected && session.canSendCommands;
}

/** The one command that describes what the ball should be doing right now. */
function wantedCommand(): string {
  const mixCommand = snapshot.isPlaying ? buildMixCommand(snapshot.selectedToneIds) : null;
  return mixCommand ?? STOP_MIX_COMMAND;
}

let syncInProgress: Promise<void> | null = null;
let syncAgain = false;

/**
 * Sends the wanted command to the ball.
 * If the user taps quickly while a command is still on its way, we do not queue
 * up every step: we wait, and then send only the latest state once.
 */
function syncBall(): Promise<void> {
  if (syncInProgress) {
    syncAgain = true;
    return syncInProgress;
  }

  syncInProgress = (async () => {
    try {
      do {
        syncAgain = false;
        await sendCommandToBall(wantedCommand());
      } while (syncAgain);
    } finally {
      syncInProgress = null;
      syncAgain = false;
    }
  })();

  return syncInProgress;
}

/** Runs syncBall() and turns a Bluetooth error into a result for the screen. */
async function syncBallSafely(): Promise<SoundBoardResult> {
  try {
    await syncBall();
    return OK;
  } catch (error) {
    // The command did not arrive, so the mix is not playing.
    setSnapshot({ isPlaying: false });
    return {
      ok: false,
      reason: 'sendFailed',
      message: error instanceof Error ? error.message : 'Could not send the tones to the ball.',
    };
  }
}

// True after the app sent SLEEP (and no WAKE yet). A sleeping ball ignores
// "MIX:...", so play must not pretend that it works.
let ballIsSleeping = false;

/** Listens for things that happen outside this store and change the mix. */
function startWatchingTheBall() {
  // A normal player command went out from another screen -> the ball ended the mix.
  subscribeToSentCommands((command) => {
    if (command === 'SLEEP') ballIsSleeping = true;
    if (command === 'WAKE') ballIsSleeping = false;

    if (snapshot.isPlaying && commandEndsTheMix(command)) {
      setSnapshot({ isPlaying: false });
    }
  });

  // The ball disconnected -> we cannot control the mix any more.
  subscribeToBluetoothSession(() => {
    if (getBluetoothSessionSnapshot().isConnected) return;

    ballIsSleeping = false; // same as the Sleep switch on the control screen: it resets too
    if (snapshot.isPlaying) {
      setSnapshot({ isPlaying: false });
    }
  });
}

// Start listening as soon as the app loads this file (not only when the sound
// board screen is open), so a SLEEP sent from the control screen is never missed.
startWatchingTheBall();

// ---- actions used by the screen ----------------------------------------------

/** Tap on a tone pad: add or remove the tone. Updates the ball if the mix is playing. */
export function toggleTone(toneId: string): Promise<SoundBoardResult> {
  const nextSelection = toggleToneInSelection(snapshot.selectedToneIds, toneId);
  const selectionChanged = nextSelection.length !== snapshot.selectedToneIds.length;

  if (!selectionChanged) {
    return Promise.resolve(OK); // e.g. a 5th tone: nothing happens
  }

  if (!snapshot.isPlaying) {
    setSnapshot({ selectedToneIds: nextSelection });
    return Promise.resolve(OK); // nothing to tell the ball yet
  }

  // The mix is playing: the ball must follow. With fewer than 2 tones left
  // there is no mix any more, so playing stops.
  setSnapshot({ selectedToneIds: nextSelection, isPlaying: canPlayMix(nextSelection) });
  return ballIsConnected() ? syncBallSafely() : Promise.resolve(OK);
}

/** Removes all tones (and stops the mix if it was playing). */
export function clearTones(): Promise<SoundBoardResult> {
  const wasPlaying = snapshot.isPlaying;
  setSnapshot({ selectedToneIds: [], isPlaying: false });
  return wasPlaying && ballIsConnected() ? syncBallSafely() : Promise.resolve(OK);
}

/** Play button: sends the selected tones to the ball. */
export function playMix(): Promise<SoundBoardResult> {
  if (!canPlayMix(snapshot.selectedToneIds)) {
    return Promise.resolve({ ok: false, reason: 'tooFewTones' });
  }

  if (!ballIsConnected()) {
    return Promise.resolve({ ok: false, reason: 'notConnected' });
  }

  if (ballIsSleeping) {
    return Promise.resolve({ ok: false, reason: 'ballSleeping' });
  }

  setSnapshot({ isPlaying: true });
  return syncBallSafely();
}

/** Stop button: the ball goes back to its normal sound. */
export function stopMix(): Promise<SoundBoardResult> {
  if (!snapshot.isPlaying) {
    return Promise.resolve(OK);
  }

  setSnapshot({ isPlaying: false });
  return ballIsConnected() ? syncBallSafely() : Promise.resolve(OK);
}
