import { createContext, Dispatch, ReactNode, SetStateAction, useContext, useEffect, useState, useSyncExternalStore } from 'react';

import {
  addMyTrack,
  getMyTracks,
  loadMyTracks,
  type MyTrack,
  removeMyTrack,
  subscribeToMyTracks,
} from '../soundboard/myTracks';
import { buildTrackCommand, trackDuration, type TrackStep } from '../soundboard/tones';
import { useI18n } from './I18nContext';

// ---- Tracks made in the app ------------------------------------------------
// The ball plays the notes in this order and then starts again.
// Each step is [note, milliseconds]; '-' is a rest. Max 48 steps per track.
// To add a track: write its steps here and add a line to TRACKS below.

const TWINKLE_STAR: TrackStep[] = [
  ['C4', 400], ['C4', 400], ['G4', 400], ['G4', 400], ['A4', 400], ['A4', 400], ['G4', 800],
  ['F4', 400], ['F4', 400], ['E4', 400], ['E4', 400], ['D4', 400], ['D4', 400], ['C4', 800],
  ['-', 400],
];

// Brother John (Frere Jacques): every line is sung twice.
const JOHN_1: TrackStep[] = [['C4', 400], ['D4', 400], ['E4', 400], ['C4', 400]];
const JOHN_2: TrackStep[] = [['E4', 400], ['F4', 400], ['G4', 800]];
const JOHN_3: TrackStep[] = [['G4', 200], ['A4', 200], ['G4', 200], ['F4', 200], ['E4', 400], ['C4', 400]];
const JOHN_4: TrackStep[] = [['C4', 400], ['G3', 400], ['C4', 800]];
const BROTHER_JOHN: TrackStep[] = [
  ...JOHN_1, ...JOHN_1, ...JOHN_2, ...JOHN_2, ...JOHN_3, ...JOHN_3, ...JOHN_4, ...JOHN_4, ['-', 400],
];

const DING_DONG: TrackStep[] = [['E5', 600], ['C5', 900], ['-', 1000]];
// ---------------------------------------------------------------------------

export type Track = {
  id: string;
  title: string;
  /** Length of one round, e.g. "0:07". */
  duration: string;
  genre: string;
  /** Command that picks this track on the ball: SONG1-5, or SEQ:... for a track made in the app. */
  command: string;
};

/** The tracks that come with the app. The tracks made on the Board come after these (see `tracks`). */
export const TRACKS: readonly Track[] = [
  { id: '1', title: 'Alien Signal',    duration: '0:03', genre: 'Sci-Fi',      command: 'SONG1' },
  { id: '2', title: 'UFO Encounter',   duration: '0:02', genre: 'Sci-Fi',      command: 'SONG2' },
  { id: '3', title: 'Zombie Invasion', duration: '0:05', genre: 'Horror',      command: 'SONG3' },
  { id: '4', title: 'Police Sirens',   duration: '0:04', genre: 'Emergency',   command: 'SONG4' },
  { id: '5', title: 'Vibrant Pulse',   duration: '0:03', genre: 'Electronic',  command: 'SONG5' },
  // Made in the app: sent to the ball as one SEQ command.
  { id: '6', title: 'Twinkle Star', duration: trackDuration(TWINKLE_STAR), genre: 'Nursery Rhyme', command: buildTrackCommand(TWINKLE_STAR) },
  { id: '7', title: 'Brother John', duration: trackDuration(BROTHER_JOHN), genre: 'Nursery Rhyme', command: buildTrackCommand(BROTHER_JOHN) },
  { id: '8', title: 'Ding Dong',    duration: trackDuration(DING_DONG),    genre: 'Doorbell',      command: buildTrackCommand(DING_DONG) },
];

type PlayerStateType = {
  isPlaying: boolean;
  /** Points into `tracks`. */
  trackIndex: number;
  volume: number;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setTrackIndex: Dispatch<SetStateAction<number>>;
  setVolume: Dispatch<SetStateAction<number>>;
  /** TRACKS, followed by the tracks made on the Board. */
  tracks: readonly Track[];
  /** The tracks made on the Board (saved on the phone). */
  myTracks: readonly MyTrack[];
  saveMyTrack: (title: string, steps: readonly TrackStep[]) => Promise<void>;
  deleteMyTrack: (id: string) => Promise<void>;
};

const PlayerStateContext = createContext<PlayerStateType>({
  isPlaying: false,
  trackIndex: 0,
  volume: 5,
  setIsPlaying: () => {},
  setTrackIndex: () => {},
  setVolume: () => {},
  tracks: TRACKS,
  myTracks: [],
  saveMyTrack: async () => {},
  deleteMyTrack: async () => {},
});

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [isPlaying, setIsPlaying] = useState(false);
  const [trackIndex, setTrackIndex] = useState(0);
  const [volume, setVolume] = useState(5);
  const myTracks = useSyncExternalStore(subscribeToMyTracks, getMyTracks, getMyTracks);

  useEffect(() => {
    void loadMyTracks();
  }, []);

  const tracks: readonly Track[] = [
    ...TRACKS,
    ...myTracks.map(({ command, duration, id, title }) => ({ command, duration, genre: t('myTrackGenre'), id, title })),
  ];

  // The list gets one shorter: trackIndex must keep pointing at the same track
  // (or go back to the first track when the selected one is deleted).
  const deleteMyTrack = async (id: string) => {
    const position = myTracks.findIndex((track) => track.id === id);
    if (position < 0) return;
    const listIndex = TRACKS.length + position;

    await removeMyTrack(id);
    if (trackIndex === listIndex) setIsPlaying(false);
    setTrackIndex((current) => (current > listIndex ? current - 1 : current === listIndex ? 0 : current));
  };

  return (
    <PlayerStateContext.Provider
      value={{
        isPlaying, trackIndex, volume, setIsPlaying, setTrackIndex, setVolume,
        tracks, myTracks, saveMyTrack: addMyTrack, deleteMyTrack,
      }}
    >
      {children}
    </PlayerStateContext.Provider>
  );
}

export const usePlayerState = () => useContext(PlayerStateContext);
