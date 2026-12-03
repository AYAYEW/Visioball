// =============================================================================
//  The tracks the user made on the Board, saved on the phone (AsyncStorage).
//
//  A small store outside React (same idea as bluetoothService.ts). Screens get
//  the list through PlayerContext (usePlayerState().myTracks).
//
//  Only { id, title, steps } is saved. The command for the ball and the length
//  are worked out again when the app starts, and a saved track the ball would
//  refuse (broken or edited storage) is skipped.
// =============================================================================
import AsyncStorage from '@react-native-async-storage/async-storage';

import { STORAGE_KEYS } from '../utils/storage';
import { buildTrackCommand, trackDuration, type TrackStep } from './tones';

export type MyTrack = {
  id: string;
  title: string;
  steps: readonly TrackStep[];
  /** SEQ:... command for the ball. */
  command: string;
  /** Length of one round, e.g. "0:07". */
  duration: string;
};

let myTracks: readonly MyTrack[] = [];
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setMyTracks(next: readonly MyTrack[]) {
  myTracks = next;
  listeners.forEach((listener) => listener());
}

export function getMyTracks(): readonly MyTrack[] {
  return myTracks;
}

export function subscribeToMyTracks(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Makes a track from saved data. Returns null when the data is broken or the ball would refuse it. */
function toMyTrack(value: unknown): MyTrack | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, title, steps } = value as Record<string, unknown>;
  if (typeof id !== 'string' || typeof title !== 'string' || !Array.isArray(steps)) return null;

  const cleanSteps: TrackStep[] = [];
  for (const step of steps) {
    if (!Array.isArray(step) || typeof step[0] !== 'string' || typeof step[1] !== 'number') return null;
    cleanSteps.push([step[0], step[1]]);
  }

  try {
    return { command: buildTrackCommand(cleanSteps), duration: trackDuration(cleanSteps), id, steps: cleanSteps, title };
  } catch {
    return null;
  }
}

/** Reads the saved tracks (only the first time it is called, unless that failed). */
export function loadMyTracks(): Promise<void> {
  loading ??= (async () => {
    let raw: string | null;
    try {
      raw = await AsyncStorage.getItem(STORAGE_KEYS.MY_TRACKS);
    } catch {
      loading = null; // try again later; until then nothing is saved over the old tracks
      return;
    }

    let list: unknown = [];
    try {
      list = raw ? JSON.parse(raw) : [];
    } catch {
      // unreadable data: start with no tracks
    }
    const tracks = Array.isArray(list) ? list.map(toMyTrack) : [];
    setMyTracks(tracks.filter((track): track is MyTrack => track !== null));
    loaded = true;
  })();
  return loading;
}

/** Writes the list to the phone first, so the screens only show what is really saved. */
async function saveList(next: readonly MyTrack[]): Promise<void> {
  const data = next.map(({ id, steps, title }) => ({ id, steps, title }));
  await AsyncStorage.setItem(STORAGE_KEYS.MY_TRACKS, JSON.stringify(data));
  setMyTracks(next);
}

async function whenLoaded(): Promise<void> {
  await loadMyTracks();
  if (!loaded) throw new Error('Could not read the saved tracks. Please try again.');
}

/** Saves a new track at the end of the list. */
export async function addMyTrack(title: string, steps: readonly TrackStep[]): Promise<void> {
  await whenLoaded();
  const track = toMyTrack({ id: `my-${Date.now()}`, steps, title });
  if (!track) throw new Error('The ball can not play this track.');
  await saveList([...myTracks, track]);
}

export async function removeMyTrack(id: string): Promise<void> {
  await whenLoaded();
  await saveList(myTracks.filter((track) => track.id !== id));
}
