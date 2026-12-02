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
struct SbRequest {
  uint8_t  count;                       // 0 = stop, 1-4 = play these tones
  uint16_t hz[SOUNDBOARD_MAX_TONES];
  bool     stopNow;                     // true = silence at once, no fade (used for SLEEP)
};

static SbRequest         s_request      = {0, {0, 0, 0, 0}, false};
static volatile uint32_t s_requestCount = 0;   // goes up by 1 for every new request

static void postStart(const uint16_t* hz, uint8_t count)
{
  SB_LOCK();
  s_request.count = count;
  for (uint8_t i = 0; i < count; i++) s_request.hz[i] = hz[i];
  // stopNow is not touched: if a SLEEP came before, it still counts.
  s_requestCount = s_requestCount + 1;
  SB_UNLOCK();
}

static void postStop(bool stopNow)
{
  SB_LOCK();
  s_request.count = 0;
  if (stopNow) s_request.stopNow = true;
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

// Old commands that also stop the mix (SLEEP is handled apart).
static bool isMixEndingCommand(const char* command)
{
  static const char* const list[] = {
    "PLAY", "PAUSE", "NEXT", "PREV", "SONG1", "SONG2", "SONG3", "SONG4", "SONG5"
  };
  for (unsigned i = 0; i < sizeof(list) / sizeof(list[0]); i++) {
    if (strcmp(command, list[i]) == 0) return true;
  }
  return false;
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
    SB_LOG("[SOUNDBOARD] MIX -> playing %u tone(s)\n", (unsigned)count);
    return true;
  }

  // --- MIXSTOP ---
  if (strcmp(command, "MIXSTOP") == 0) {
    postStop(false);
    SB_LOG("[SOUNDBOARD] MIXSTOP\n");
    return true;
  }

  // --- old commands: stop the mix, then let the old code do its normal job ---
  if (strcmp(command, "SLEEP") == 0) {
    postStop(true);
  } else if (isMixEndingCommand(command)) {
    postStop(false);
  }
  return false;
}

void soundBoardStop()
{
  postStop(false);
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

  if (request.count == 0) {           // stop
    s_hasNext = false;
    if (s_state != SB_IDLE) s_state = SB_FADE_OUT;
    return;
  }

  if (request.count > SOUNDBOARD_MAX_TONES) return;   // can not happen, just to be safe

  if (s_state == SB_IDLE) {           // nothing playing: start
    startTones(request.hz, request.count);
    return;
  }

  // Already playing exactly these tones: nothing to do.
  if ((s_state == SB_ON || s_state == SB_FADE_IN) && sameAsPlaying(request.hz, request.count)) {
    s_hasNext = false;
    return;
  }

  // Playing other tones: fade the old ones out first, then start the new ones.
  s_nextCount = request.count;
  for (uint8_t i = 0; i < request.count; i++) s_nextHz[i] = request.hz[i];
  s_hasNext = true;
  s_state   = SB_FADE_OUT;
}

bool soundBoardIsPlaying()
{
  if (s_requestCount != s_seenRequestCount) takeRequest();
  return s_state != SB_IDLE;
}

int16_t soundBoardNextSample(float volume)
{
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
