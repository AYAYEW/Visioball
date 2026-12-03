// =====================================================================
// ===== NEW SECTION (sound board) - THIS WHOLE FILE IS NEW ============
// =====================================================================
//
// See SoundBoard.h for what the sound board does and how to switch it off.
//
// How it works:
//   1. A command arrives over BLE (BLE task). soundBoardHandleCommand() reads
//      it and puts a small "request" in a mailbox (start these tones / stop).
//   2. The audio code (other task) looks in the mailbox for every audio
//      sample and then makes the sound: sine waves added together.
//   The two tasks only share the mailbox, protected by a lock.
//
// =====================================================================
#include "SoundBoard.h"

#if SOUNDBOARD_ENABLED

#include <math.h>
#include <string.h>

#ifdef ARDUINO
  #include <Arduino.h>
  static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
  #define SB_LOCK()    taskENTER_CRITICAL(&s_lock)
  #define SB_UNLOCK()  taskEXIT_CRITICAL(&s_lock)
  #define SB_LOG(...)  Serial.printf(__VA_ARGS__)
#else
  // Not on the ball (PC test, see host_test/): no lock and no serial needed.
  #define SB_LOCK()
  #define SB_UNLOCK()
  #define SB_LOG(...)  ((void)0)
#endif

// ---------------------------------------------------------------------
// Sine table (filled the first time a mix is asked for)
// ---------------------------------------------------------------------
#define SB_TABLE_BITS  10
#define SB_TABLE_SIZE  (1 << SB_TABLE_BITS)        // 1024 values
#define SB_PHASE_SHIFT (32 - SB_TABLE_BITS)

static int16_t s_sine[SB_TABLE_SIZE + 1];          // +1: the last value is the first one again
static bool    s_sineReady = false;

static void makeSineTable()
{
  if (s_sineReady) return;
  for (int i = 0; i <= SB_TABLE_SIZE; i++) {
    s_sine[i] = (int16_t)lroundf(sinf(2.0f * (float)M_PI * (float)i / (float)SB_TABLE_SIZE) * 32767.0f);
  }
  s_sineReady = true;
}

// One sine value (-32767 ... 32767) for a phase (0 ... 2^32 = one full wave).
// Takes the two nearest table values and goes in between them, for a clean tone.
static inline int32_t sineAt(uint32_t phase)
{
  uint32_t index = phase >> SB_PHASE_SHIFT;
  int32_t  part  = (int32_t)((phase >> (SB_PHASE_SHIFT - 16)) & 0xFFFF);   // 0 ... 65535
  int32_t  a     = s_sine[index];
  int32_t  b     = s_sine[index + 1];
  return a + ((b - a) * part) / 65536;
}

// ---------------------------------------------------------------------
// Mailbox: written by the BLE task, read by the audio task
// ---------------------------------------------------------------------
// A track from the app (SEQ:). hz 0 = a rest (silence).
struct SbTrack {
  uint8_t  len;                         // number of steps, 0 = no track
  uint16_t hz[SOUNDBOARD_MAX_STEPS];
  uint16_t ms[SOUNDBOARD_MAX_STEPS];
};

struct SbRequest {
  uint8_t  count;                       // 0 = stop, 1-4 = play these tones
  uint16_t hz[SOUNDBOARD_MAX_TONES];
  bool     stopNow;                     // true = silence at once, no fade (used for SLEEP)
  SbTrack  track;                       // len > 0 = play this track (count is then 0)
};

static SbRequest         s_request      = {0, {0, 0, 0, 0}, false, {0, {0}, {0}}};
static volatile uint32_t s_requestCount = 0;   // goes up by 1 for every new request

static void postStart(const uint16_t* hz, uint8_t count)
{
  SB_LOCK();
  s_request.count = count;
  for (uint8_t i = 0; i < count; i++) s_request.hz[i] = hz[i];
  s_request.track.len = 0;
  // stopNow is not touched: if a SLEEP came before, it still counts.
  s_requestCount = s_requestCount + 1;
  SB_UNLOCK();
}

static void postStop(bool stopNow)
{
  SB_LOCK();
  s_request.count = 0;
  s_request.track.len = 0;
  if (stopNow) s_request.stopNow = true;
  s_requestCount = s_requestCount + 1;
  SB_UNLOCK();
}

static void postTrack(const SbTrack* track)
{
  SB_LOCK();
  s_request.count = 0;
  s_request.track = *track;
  // stopNow is not touched: if a SLEEP came before, it still counts.
  s_requestCount = s_requestCount + 1;
  SB_UNLOCK();
}

// ---------------------------------------------------------------------
// Reading the MIX command
// ---------------------------------------------------------------------

// Reads the text after "MIX:", for example "262,330,392".
// Only digits and single commas are allowed. Returns false when it is wrong.
static bool readTones(const char* text, uint16_t* hz, uint8_t* count)
{
  uint8_t n = 0;

  while (true) {
    if (n >= SOUNDBOARD_MAX_TONES) return false;            // too many tones

    uint32_t value  = 0;
    uint8_t  digits = 0;
    while (*text >= '0' && *text <= '9') {
      if (digits >= 4) return false;                        // number too long
      value = value * 10 + (uint32_t)(*text - '0');
      digits++;
      text++;
    }
    if (digits == 0) return false;                          // no number here
    if (value < SOUNDBOARD_MIN_HZ || value > SOUNDBOARD_MAX_HZ) return false;

    hz[n] = (uint16_t)value;
    n++;

    if (*text == '\0') break;                               // end of the command
    if (*text != ',') return false;                         // something that is not allowed
    text++;                                                 // skip the comma
  }

  *count = n;
  return true;
}

// ---------------------------------------------------------------------
// Reading the SEQ command
// ---------------------------------------------------------------------

// Reads a number of up to 5 digits and moves text past it. False when there is no number.
static bool readNumber(const char** text, uint32_t* value)
{
  uint32_t v      = 0;
  uint8_t  digits = 0;
  while (**text >= '0' && **text <= '9') {
    if (digits >= 5) return false;                          // number too long
    v = v * 10 + (uint32_t)(**text - '0');
    digits++;
    (*text)++;
  }
  *value = v;
  return digits > 0;
}

// Reads the text after "SEQ:", for example "262/400,0/200,392/400".
// Every step is <hz>/<ms>, hz 0 is a rest. Returns false when it is wrong.
static bool readTrack(const char* text, SbTrack* track)
{
  uint8_t n = 0;

  while (true) {
    if (n >= SOUNDBOARD_MAX_STEPS) return false;            // too many steps

    uint32_t hz, ms;
    if (!readNumber(&text, &hz) || *text != '/') return false;
    text++;                                                 // skip the '/'
    if (!readNumber(&text, &ms)) return false;
    if (hz != 0 && (hz < SOUNDBOARD_MIN_HZ || hz > SOUNDBOARD_MAX_HZ)) return false;
    if (ms < SOUNDBOARD_MIN_STEP_MS || ms > SOUNDBOARD_MAX_STEP_MS) return false;

    track->hz[n] = (uint16_t)hz;
    track->ms[n] = (uint16_t)ms;
    n++;

    if (*text == '\0') break;                               // end of the command
    if (*text != ',') return false;                         // something that is not allowed
    text++;                                                 // skip the comma
  }

  track->len = n;
  return true;
}

// Old commands that pick one of the ball's own songs (PLAY, PAUSE and SLEEP are handled apart).
static bool picksOldSong(const char* command)
{
  static const char* const list[] = {
    "NEXT", "PREV", "SONG1", "SONG2", "SONG3", "SONG4", "SONG5"
  };
  for (unsigned i = 0; i < sizeof(list) / sizeof(list[0]); i++) {
    if (strcmp(command, list[i]) == 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------------
// The app track as the BLE task sees it (only used by the BLE task)
// ---------------------------------------------------------------------
static SbTrack s_track         = {0, {0}, {0}};    // the last SEQ track, len 0 = an old song is picked
static bool    s_trackOn       = false;            // the track is picked and not paused
static bool    s_trackSounding = false;            // the audio task was told to play the track

// "Back to the normal sound": the app track when it is on (a track that already
// plays is not started again), else silence so the old song can play.
static void backToNormalSound()
{
  if (s_trackOn) {
    if (!s_trackSounding) {
      makeSineTable();
      postTrack(&s_track);
      s_trackSounding = true;
    }
    return;
  }
  postStop(false);
  s_trackSounding = false;
}

bool soundBoardHandleCommand(const char* command, bool ballIsSleeping)
{
  if (command == nullptr) return false;

  // --- MIX:<hz>,<hz>,... ---
  if (strncmp(command, "MIX:", 4) == 0) {
    uint16_t hz[SOUNDBOARD_MAX_TONES];
    uint8_t  count = 0;

    if (!readTones(command + 4, hz, &count)) {
      SB_LOG("[SOUNDBOARD] wrong MIX command ignored: %s\n", command);
      return true;
    }
    if (ballIsSleeping) {
      SB_LOG("[SOUNDBOARD] MIX ignored (ball is sleeping)\n");
      return true;
    }

    makeSineTable();
    postStart(hz, count);
    s_trackSounding = false;                      // the mix plays over the track
    SB_LOG("[SOUNDBOARD] MIX -> playing %u tone(s)\n", (unsigned)count);
    return true;
  }

  // --- SEQ:<hz>/<ms>,... (a track from the app, works like a 6th song) ---
  if (strncmp(command, "SEQ:", 4) == 0) {
    SbTrack track;
    if (!readTrack(command + 4, &track)) {
      SB_LOG("[SOUNDBOARD] wrong SEQ command ignored: %s\n", command);
      return true;
    }
    s_track         = track;
    s_trackOn       = true;
    s_trackSounding = false;                      // a new track always starts from the beginning
    backToNormalSound();                          // while sleeping the audio is stopped: it starts after WAKE
    SB_LOG("[SOUNDBOARD] SEQ -> track with %u step(s)\n", (unsigned)track.len);
    return true;
  }

  // --- MIXSTOP ---
  if (strcmp(command, "MIXSTOP") == 0) {
    backToNormalSound();
    SB_LOG("[SOUNDBOARD] MIXSTOP\n");
    return true;
  }

  // --- old commands: update the sound board, then let the old code do its normal job ---
  if (strcmp(command, "SLEEP") == 0) {
    postStop(true);
    s_trackSounding = false;                      // WAKE starts the track again
  } else if (strcmp(command, "WAKE") == 0) {
    if (ballIsSleeping && s_trackOn) backToNormalSound();
  } else if (strcmp(command, "PLAY") == 0) {
    if (s_track.len > 0) s_trackOn = true;        // the app track was picked last: PLAY starts it again
    backToNormalSound();
  } else if (strcmp(command, "PAUSE") == 0) {
    s_trackOn = false;
    backToNormalSound();
  } else if (picksOldSong(command)) {
    s_track.len = 0;                              // the app track is forgotten, PLAY does not bring it back
    s_trackOn   = false;
    backToNormalSound();
  }
  return false;
}

void soundBoardStop()
{
  backToNormalSound();                            // ends the mix, an app track that is on keeps playing
}

// ---------------------------------------------------------------------
// Making the sound (everything below is only used by the audio task)
// ---------------------------------------------------------------------
#define SB_FADE_STEPS ((int32_t)((SOUNDBOARD_SAMPLE_RATE * SOUNDBOARD_FADE_MS) / 1000))

enum SbState { SB_IDLE, SB_FADE_IN, SB_ON, SB_FADE_OUT };

static SbState  s_state = SB_IDLE;
static uint8_t  s_count = 0;                          // tones playing now
static uint16_t s_hz[SOUNDBOARD_MAX_TONES];
static uint32_t s_phase[SOUNDBOARD_MAX_TONES];
static uint32_t s_step[SOUNDBOARD_MAX_TONES];
static int32_t  s_gain = 0;                           // 0 ... SB_FADE_STEPS

static bool     s_hasNext = false;                    // tones waiting for the fade out
static uint8_t  s_nextCount = 0;
static uint16_t s_nextHz[SOUNDBOARD_MAX_TONES];

static uint32_t s_seenRequestCount = 0;

static SbTrack  s_trackNow  = {0, {0}, {0}};       // the track that plays now, len 0 = none
static uint8_t  s_trackStep = 0;                   // the step that plays now
static uint32_t s_stepLeft  = 0;                   // samples left in this step

static void startTones(const uint16_t* hz, uint8_t count)
{
  s_count = count;
  for (uint8_t i = 0; i < count; i++) {
    s_hz[i]    = hz[i];
    s_phase[i] = 0;
    s_step[i]  = (uint32_t)(((uint64_t)hz[i] << 32) / SOUNDBOARD_SAMPLE_RATE);
  }
  s_gain  = 0;
  s_state = SB_FADE_IN;
}

static bool sameAsPlaying(const uint16_t* hz, uint8_t count)
{
  if (count != s_count) return false;
  for (uint8_t i = 0; i < count; i++) {
    if (hz[i] != s_hz[i]) return false;
  }
  return true;
}

// Play these tones: at once when nothing plays, else after a short fade out of the old ones.
static void fadeTo(const uint16_t* hz, uint8_t count)
{
  if (s_state == SB_IDLE) {
    startTones(hz, count);
    return;
  }
  s_nextCount = count;
  for (uint8_t i = 0; i < count; i++) s_nextHz[i] = hz[i];
  s_hasNext = true;
  s_state   = SB_FADE_OUT;
}

// Starts step i of the track. A repeated note also fades out and in, so you hear it twice.
static void startStep(uint8_t i)
{
  s_trackStep = i;
  s_stepLeft  = ((uint32_t)s_trackNow.ms[i] * SOUNDBOARD_SAMPLE_RATE) / 1000;
  uint16_t hz = s_trackNow.hz[i];
  if (hz == 0) {                      // a rest: fade out, the track keeps counting
    s_hasNext = false;
    if (s_state != SB_IDLE) s_state = SB_FADE_OUT;
  } else {
    fadeTo(&hz, 1);
  }
}

static void takeRequest()
{
  SbRequest request;

  SB_LOCK();
  request            = s_request;
  s_request.stopNow  = false;
  s_seenRequestCount = s_requestCount;
  SB_UNLOCK();

  if (request.stopNow) {              // SLEEP: silence at once
    s_state   = SB_IDLE;
    s_gain    = 0;
    s_hasNext = false;
  }

  s_trackNow.len = 0;                 // every new request ends the track (a SEQ starts it again here)
  if (request.track.len > 0) {
    s_trackNow = request.track;
    startStep(0);
    return;
  }

  if (request.count == 0) {           // stop
    s_hasNext = false;
    if (s_state != SB_IDLE) s_state = SB_FADE_OUT;
    return;
  }

  if (request.count > SOUNDBOARD_MAX_TONES) return;   // can not happen, just to be safe

  // Already playing exactly these tones: nothing to do.
  if ((s_state == SB_ON || s_state == SB_FADE_IN) && sameAsPlaying(request.hz, request.count)) {
    s_hasNext = false;
    return;
  }

  // Start these tones (other tones that play now fade out first).
  fadeTo(request.hz, request.count);
}

bool soundBoardIsPlaying()
{
  if (s_requestCount != s_seenRequestCount) takeRequest();
  return s_state != SB_IDLE || s_trackNow.len > 0;    // in a rest the track is silent, not the old song
}

int16_t soundBoardNextSample(float volume)
{
  // Track: when a step is over the next one starts. After the last step it starts again.
  if (s_trackNow.len > 0) {
    if (s_stepLeft == 0) startStep((uint8_t)((s_trackStep + 1) % s_trackNow.len));
    s_stepLeft--;
  }

  if (s_state == SB_IDLE || s_count == 0) return 0;

  // Add the tones together. Every tone gets the same share, so the sum can never clip.
  int32_t sum = 0;
  for (uint8_t i = 0; i < s_count; i++) {
    sum += sineAt(s_phase[i]);
    s_phase[i] += s_step[i];
  }
  int32_t sample = ((sum / (int32_t)s_count) * s_gain) / SB_FADE_STEPS;

  // Fade in / fade out
  if (s_state == SB_FADE_IN) {
    s_gain++;
    if (s_gain >= SB_FADE_STEPS) { s_gain = SB_FADE_STEPS; s_state = SB_ON; }
  } else if (s_state == SB_FADE_OUT) {
    s_gain--;
    if (s_gain <= 0) {
      s_gain = 0;
      if (s_hasNext) {
        s_hasNext = false;
        startTones(s_nextHz, s_nextCount);
      } else {
        s_state = SB_IDLE;
      }
    }
  }

  // Volume
  if (!(volume > 0.0f)) return 0;       // also catches a broken (NaN) volume
  if (volume > 1.0f) volume = 1.0f;
  return (int16_t)((float)sample * volume);
}

#endif // SOUNDBOARD_ENABLED

// ===== NEW SECTION (sound board) END OF FILE ==========================
