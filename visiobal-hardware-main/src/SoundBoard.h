// =====================================================================
// ===== NEW SECTION (sound board)======================================
//
// Sound board for the Visiobal.
// The app sends a list of tones, the ball plays them together (a chord).
//
// BLE commands (same command characteristic as PLAY / PAUSE / SONG1...):
//
//   MIX:<hz>,<hz>,...   play 1 to 4 tones together, each 100 - 2000 Hz
//                       example: MIX:262,330,392
//   MIXSTOP             stop the mix, the ball goes back to its normal sound
//
// Rules:
//   - PLAY, PAUSE, NEXT, PREV, SONG1-5 and SLEEP also stop the mix.
//   - The mix also stops when the phone disconnects.
//   - The mix plays even when the normal sound is paused.
//   - The mix uses the normal volume (VOL:) and does not react to rolling.
//   - A sleeping ball ignores MIX.
//   - A wrong MIX command is ignored.
//
// This module is isolated from the rest of the firmware:
//   - It does not use Mozzi, the BLE library or the gyro.
//   - The old code only touches it in 3 places, all marked with
//     "NEW SECTION (sound board)":
//       BLEManager.cpp   -> soundBoardHandleCommand()  (when a command arrives)
//       BLEManager.cpp   -> soundBoardStop()           (when the phone disconnects)
//       AudioManager.cpp -> soundBoardIsPlaying() + soundBoardNextSample()
//   - While no mix is playing, the old code runs exactly as before.
//
// =====================================================================
#pragma once

#include <stdint.h>

// ---------------------------------------------------------------------
// ON / OFF SWITCH
// Set this to 0 to remove the sound board from the firmware completely.
// With 0 the functions below do nothing and the ball behaves exactly like
// the firmware without sound board (MIX is then an unknown command again).
// You can also switch it off without changing code, in platformio.ini:
//   build_flags = -DSOUNDBOARD_ENABLED=0
// ---------------------------------------------------------------------
#ifndef SOUNDBOARD_ENABLED
#define SOUNDBOARD_ENABLED 1
#endif

// Must be the same number as MOZZI_AUDIO_RATE in AudioManager.cpp.
// (AudioManager.cpp checks this when compiling.)
#define SOUNDBOARD_SAMPLE_RATE 32768

#define SOUNDBOARD_MAX_TONES 4     // most tones in one mix
#define SOUNDBOARD_MIN_HZ    100   // lowest allowed tone
#define SOUNDBOARD_MAX_HZ    2000  // highest allowed tone
#define SOUNDBOARD_FADE_MS   15    // fade in / fade out, so there are no clicks

#if SOUNDBOARD_ENABLED

// Call for every command that arrives over BLE, before the old command list.
// Returns true  -> it was a sound board command (MIX:... or MIXSTOP),
//                  it is fully handled, the old code must skip it.
// Returns false -> not a sound board command, the old code handles it as before.
bool soundBoardHandleCommand(const char* command, bool ballIsSleeping);

// Stop the mix (with a short fade out). Safe to call when nothing is playing.
void soundBoardStop();

// Call ONLY from the audio code (updateAudio).
// true -> a mix is playing, use soundBoardNextSample() instead of the normal sound.
bool soundBoardIsPlaying();

// Call ONLY from the audio code (updateAudio), once per audio sample.
// volume: 0.0 - 1.0 (the same value AudioManager uses for the normal sound).
// Returns one 16 bit audio sample.
int16_t soundBoardNextSample(float volume);

#else // SOUNDBOARD_ENABLED == 0 : sound board switched off, everything does nothing

static inline bool    soundBoardHandleCommand(const char*, bool) { return false; }
static inline void    soundBoardStop() {}
static inline bool    soundBoardIsPlaying() { return false; }
static inline int16_t soundBoardNextSample(float) { return 0; }

#endif // SOUNDBOARD_ENABLED

// ===== NEW SECTION (sound board) END OF FILE ==========================
