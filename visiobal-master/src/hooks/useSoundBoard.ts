// =============================================================================
//  React hook for the sound board. Gives a screen the current selection and
//  playing state (re-renders when they change) plus the actions.
//  Works the same way as useBluetoothSession.ts.
// =============================================================================
import { useSyncExternalStore } from 'react';

import {
  clearTones,
  getSoundBoardSnapshot,
  playMix,
  stopMix,
  subscribeToSoundBoard,
  toggleTone,
} from '../soundboard/soundBoardStore';

export function useSoundBoard() {
  const soundBoard = useSyncExternalStore(
    subscribeToSoundBoard,
    getSoundBoardSnapshot,
    getSoundBoardSnapshot
  );

  return {
    ...soundBoard,
    clearTones,
    playMix,
    stopMix,
    toggleTone,
  };
}
