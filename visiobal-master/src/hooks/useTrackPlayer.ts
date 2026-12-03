// =============================================================================
//  Play / pause one track from the track list: the tracks that come with the
//  app and the ones made on the Board. Used by the Sounds tab and the Board.
// =============================================================================
import { usePlayerState } from '../context/PlayerContext';
import { useBluetoothSession } from './useBluetoothSession';

export function useTrackPlayer() {
  const { canSendCommands, isConnected, sendCommandToBall } = useBluetoothSession();
  const { isPlaying, setIsPlaying, setTrackIndex, trackIndex, tracks } = usePlayerState();

  const ballReady = isConnected && canSendCommands;
  const displayIsPlaying = isConnected && isPlaying;

  const stop = () => {
    if (ballReady) void sendCommandToBall('PAUSE').catch(() => {});
    setIsPlaying(false);
  };

  /** Tapping the track that is playing pauses it, any other track starts playing. */
  const toggleTrack = (index: number) => {
    if (index === trackIndex && displayIsPlaying) {
      stop();
      return;
    }

    setTrackIndex(index);
    setIsPlaying(ballReady);
    if (!ballReady) return;

    const track = tracks[index] ?? tracks[0];
    void (async () => {
      await sendCommandToBall(track.command);
      await sendCommandToBall('PLAY');
    })().catch(() => {});
  };

  return { ballReady, displayIsPlaying, stop, toggleTrack, trackIndex, tracks };
}
