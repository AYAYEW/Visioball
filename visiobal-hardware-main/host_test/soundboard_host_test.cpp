// =====================================================================
// ===== NEW SECTION (sound board) - THIS WHOLE FILE IS NEW ============
// =====================================================================
//
// PC test for src/SoundBoard.cpp. It is NOT part of the firmware
// (PlatformIO only builds the src/ folder), it runs on a normal computer.
//
// How to run (from the project folder, needs g++):
//   g++ -std=c++17 -Wall -Wextra -I src host_test/soundboard_host_test.cpp src/SoundBoard.cpp -o sb_test
//   ./sb_test
//
// =====================================================================
#include "SoundBoard.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

static int g_checks = 0;
static int g_failed = 0;

#define CHECK(cond, text)                                                        \
  do {                                                                           \
    g_checks++;                                                                  \
    if (!(cond)) { g_failed++; printf("  FAIL line %d: %s\n", __LINE__, text); } \
  } while (0)

static const double RATE = SOUNDBOARD_SAMPLE_RATE;
static const int FADE_SAMPLES = (SOUNDBOARD_SAMPLE_RATE * SOUNDBOARD_FADE_MS) / 1000;

// Does what updateAudio() does: ask "is a mix playing?", then take samples.
// Stops early when the mix ends.
static std::vector<int16_t> render(int samples, float volume)
{
  std::vector<int16_t> out;
  for (int i = 0; i < samples; i++) {
    if (!soundBoardIsPlaying()) break;
    out.push_back(soundBoardNextSample(volume));
  }
  return out;
}

// How strong is the frequency hz in the samples (result = amplitude of that sine).
static double amplitudeAt(const std::vector<int16_t>& s, double hz)
{
  double re = 0, im = 0;
  for (size_t i = 0; i < s.size(); i++) {
    double a = 2.0 * M_PI * hz * (double)i / RATE;
    re += s[i] * cos(a);
    im += s[i] * sin(a);
  }
  return 2.0 * sqrt(re * re + im * im) / (double)s.size();
}

static int peakOf(const std::vector<int16_t>& s)
{
  int p = 0;
  for (int16_t v : s) p = std::max(p, std::abs((int)v));
  return p;
}

// Biggest jump between two samples next to each other (a click is a big jump).
static int biggestJump(const std::vector<int16_t>& s, int16_t before = 0)
{
  int j = 0, last = before;
  for (int16_t v : s) { j = std::max(j, std::abs((int)v - last)); last = v; }
  return j;
}

// The biggest jump a clean mix of these tones may have (+ a little for the fade and rounding).
static int allowedJump(const std::vector<int>& hz, float volume)
{
  double slope = 0;
  for (int f : hz) slope += (32767.0 * volume / (double)hz.size()) * 2.0 * M_PI * f / RATE;
  return (int)(slope + 32767.0 * volume / FADE_SAMPLES + 4);
}

// Put the sound board back to "nothing playing" between tests.
static void reset()
{
  soundBoardHandleCommand("SLEEP", false);
  soundBoardIsPlaying();
}

static const int ALL_PADS[] = {262, 294, 330, 349, 392, 440, 494, 523};

int main()
{
  const float VOL = 0.5f;   // loudest volume AudioManager can give (VOL:100)

  printf("1. nothing playing at start\n");
  CHECK(!soundBoardIsPlaying(), "idle at start");
  CHECK(soundBoardNextSample(VOL) == 0, "idle sample is 0");

  printf("2. wrong MIX commands are ignored (but still taken away from the old code)\n");
  const char* wrong[] = {
    "MIX:", "MIX:,", "MIX:262,", "MIX:,262", "MIX:262,,330", "MIX:99", "MIX:2001", "MIX:262,99",
    "MIX:262,330,392,440,494", "MIX:abc", "MIX:262;330", "MIX:262, 330", "MIX: 262", "MIX:262.5",
    "MIX:-262", "MIX:+262", "MIX:26200", "MIX:262,330x", "MIX:262\n", "MIX:1e3", "MIX:99999999999"
  };
  for (const char* c : wrong) {
    CHECK(soundBoardHandleCommand(c, false) == true, c);
    CHECK(!soundBoardIsPlaying(), c);
  }

  printf("3. things that are not sound board commands are left to the old code\n");
  const char* notOurs[] = {
    "", "MIX", "mix:262,330", "MIXSTOP ", "mixstop", "MIXSTOPX", "VOL:50", "WAKE", "PLAY", "PAUSE", "SLEEP",
    "NEXT", "PREV", "SONG1", "SONG5", "FREQ:300", "PING", "hello"
  };
  for (const char* c : notOurs) CHECK(soundBoardHandleCommand(c, false) == false, c);
  CHECK(soundBoardHandleCommand(nullptr, false) == false, "nullptr");
  CHECK(!soundBoardIsPlaying(), "still idle");

  printf("4. MIX:262,330,392 plays exactly these 3 tones\n");
  reset();
  CHECK(soundBoardHandleCommand("MIX:262,330,392", false) == true, "MIX accepted");
  CHECK(soundBoardIsPlaying(), "playing after MIX");
  {
    std::vector<int16_t> fadeIn = render(FADE_SAMPLES, VOL);
    CHECK(fadeIn.size() == (size_t)FADE_SAMPLES, "fade in length");
    CHECK(fadeIn[0] == 0, "starts from silence");
    CHECK(biggestJump(fadeIn) <= allowedJump({262, 330, 392}, VOL), "no click in fade in");

    std::vector<int16_t> s = render(32768, VOL);   // 1 second
    CHECK(s.size() == 32768, "keeps playing");
    double expected = 32767.0 * VOL / 3.0;
    for (int f : ALL_PADS) {
      double a = amplitudeAt(s, f);
      bool asked = (f == 262 || f == 330 || f == 392);
      if (asked) CHECK(fabs(a - expected) < expected * 0.01, "asked tone has the right loudness");
      else       CHECK(a < expected * 0.01, "tone that was not asked is silent");
    }
    CHECK(peakOf(s) <= (int)(32767 * VOL), "no clipping");
    CHECK(peakOf(s) > (int)(32767 * VOL * 0.6), "loud enough");
    CHECK(biggestJump(s, fadeIn.back()) <= allowedJump({262, 330, 392}, VOL), "no click while playing");

    printf("5. MIXSTOP fades out and ends\n");
    int16_t last = s.back();
    CHECK(soundBoardHandleCommand("MIXSTOP", false) == true, "MIXSTOP accepted");
    std::vector<int16_t> fadeOut = render(100000, VOL);
    CHECK(fadeOut.size() == (size_t)FADE_SAMPLES, "fade out length is 15 ms");
    CHECK(std::abs((int)fadeOut.back()) <= 40, "ends near silence");
    CHECK(biggestJump(fadeOut, last) <= allowedJump({262, 330, 392}, VOL), "no click in fade out");
    CHECK(!soundBoardIsPlaying(), "not playing after MIXSTOP");
    CHECK(soundBoardNextSample(VOL) == 0, "silent after MIXSTOP");
  }

  printf("6. 1, 2 and 4 tones\n");
  {
    struct Case { const char* cmd; std::vector<int> hz; };
    Case cases[] = {
      {"MIX:440", {440}}, {"MIX:262,523", {262, 523}}, {"MIX:262,330,392,523", {262, 330, 392, 523}},
      {"MIX:100,2000", {100, 2000}}
    };
    for (const Case& c : cases) {
      reset();
      CHECK(soundBoardHandleCommand(c.cmd, false), c.cmd);
      std::vector<int16_t> s = render(FADE_SAMPLES + 32768, VOL);
      CHECK(s.size() == (size_t)(FADE_SAMPLES + 32768), c.cmd);
      CHECK(peakOf(s) <= (int)(32767 * VOL), "no clipping");
      CHECK(biggestJump(s) <= allowedJump(c.hz, VOL), "no click");
      std::vector<int16_t> steady(s.begin() + FADE_SAMPLES, s.end());
      double expected = 32767.0 * VOL / (double)c.hz.size();
      for (int f : c.hz) CHECK(fabs(amplitudeAt(steady, f) - expected) < expected * 0.01, "tone loudness");
    }
  }

  printf("7. changing the tones while playing\n");
  reset();
  soundBoardHandleCommand("MIX:262,330", false);
  {
    std::vector<int16_t> a = render(5000, VOL);
    soundBoardHandleCommand("MIX:392,494", false);
    std::vector<int16_t> change = render(2 * FADE_SAMPLES, VOL);   // old fades out, new fades in
    CHECK(change.size() == (size_t)(2 * FADE_SAMPLES), "keeps playing during the change");
    CHECK(biggestJump(change, a.back()) <= allowedJump({392, 494}, VOL), "no click during the change");
    std::vector<int16_t> b = render(32768, VOL);
    double expected = 32767.0 * VOL / 2.0;
    CHECK(fabs(amplitudeAt(b, 392) - expected) < expected * 0.01, "new tone 392");
    CHECK(fabs(amplitudeAt(b, 494) - expected) < expected * 0.01, "new tone 494");
    CHECK(amplitudeAt(b, 262) < expected * 0.01, "old tone 262 gone");
    CHECK(amplitudeAt(b, 330) < expected * 0.01, "old tone 330 gone");

    // sending the same tones again must not restart the sound
    int16_t before = b.back();
    soundBoardHandleCommand("MIX:392,494", false);
    std::vector<int16_t> c = render(2000, VOL);
    CHECK(c.size() == 2000, "still playing");
    CHECK(peakOf(c) > (int)(32767 * VOL * 0.5), "no new fade when the same tones are sent again");
    CHECK(biggestJump(c, before) <= allowedJump({392, 494}, VOL), "no click when the same tones are sent again");

    // two changes quickly after each other: the last one wins
    soundBoardHandleCommand("MIX:262,294", false);
    soundBoardHandleCommand("MIX:440,523", false);
    render(2 * FADE_SAMPLES, VOL);
    std::vector<int16_t> d = render(32768, VOL);
    CHECK(fabs(amplitudeAt(d, 440) - expected) < expected * 0.01, "last change wins (440)");
    CHECK(amplitudeAt(d, 262) < expected * 0.01, "skipped change is not heard");
  }

  printf("8. old commands also stop the mix, and are still given to the old code\n");
  const char* enders[] = {"PLAY", "PAUSE", "NEXT", "PREV", "SONG1", "SONG2", "SONG3", "SONG4", "SONG5"};
  for (const char* c : enders) {
    reset();
    soundBoardHandleCommand("MIX:262,330", false);
    render(3000, VOL);
    CHECK(soundBoardHandleCommand(c, false) == false, c);
    std::vector<int16_t> out = render(100000, VOL);
    CHECK(out.size() == (size_t)FADE_SAMPLES, c);
    CHECK(!soundBoardIsPlaying(), c);
  }

  printf("9. commands that must NOT stop the mix\n");
  const char* keepers[] = {"VOL:30", "WAKE", "FREQ:300", "MIX:999999", "MIX:", "whatever"};
  for (const char* c : keepers) {
    reset();
    soundBoardHandleCommand("MIX:262,330", false);
    render(3000, VOL);
    soundBoardHandleCommand(c, false);
    CHECK(render(5000, VOL).size() == 5000, c);
  }

  printf("10. SLEEP silences at once, a sleeping ball ignores MIX\n");
  reset();
  soundBoardHandleCommand("MIX:262,330", false);
  render(3000, VOL);
  CHECK(soundBoardHandleCommand("SLEEP", false) == false, "SLEEP goes on to the old code");
  CHECK(!soundBoardIsPlaying(), "silent directly after SLEEP");
  CHECK(soundBoardHandleCommand("MIX:262,330", true) == true, "MIX while sleeping is taken");
  CHECK(!soundBoardIsPlaying(), "MIX while sleeping does not play");
  CHECK(soundBoardHandleCommand("MIXSTOP", true) == true, "MIXSTOP while sleeping is taken");
  CHECK(!soundBoardIsPlaying(), "still silent");

  printf("11. SLEEP while the audio is already stopped, then WAKE + new MIX\n");
  reset();
  soundBoardHandleCommand("MIX:262,330", false);
  render(3000, VOL);
  soundBoardHandleCommand("SLEEP", false);            // audio does not run any more (not asked)
  soundBoardHandleCommand("WAKE", false);
  soundBoardHandleCommand("MIX:440,523", false);
  {
    std::vector<int16_t> s = render(FADE_SAMPLES + 32768, VOL);
    CHECK(s.size() == (size_t)(FADE_SAMPLES + 32768), "new mix plays after wake");
    CHECK(s[0] == 0, "new mix starts from silence (nothing left of the old mix)");
    std::vector<int16_t> steady(s.begin() + FADE_SAMPLES, s.end());
    CHECK(amplitudeAt(steady, 262) < 100, "old tone gone after wake");
    CHECK(amplitudeAt(steady, 440) > 7000, "new tone plays after wake");
  }
  reset();
  soundBoardHandleCommand("MIX:262,330", false);
  render(3000, VOL);
  soundBoardHandleCommand("SLEEP", false);
  soundBoardHandleCommand("WAKE", false);
  CHECK(!soundBoardIsPlaying(), "after sleep + wake the old mix does not come back");

  printf("12. disconnect (soundBoardStop) ends the mix, and is safe when nothing plays\n");
  reset();
  soundBoardStop();
  CHECK(!soundBoardIsPlaying(), "stop while idle");
  soundBoardHandleCommand("MIX:262,330", false);
  render(3000, VOL);
  soundBoardStop();
  CHECK(render(100000, VOL).size() == (size_t)FADE_SAMPLES, "fades out after disconnect");
  CHECK(!soundBoardIsPlaying(), "ended after disconnect");
  soundBoardHandleCommand("MIX:262,330", false);
  CHECK(soundBoardIsPlaying(), "can start again after a stop");

  printf("13. volume\n");
  reset();
  soundBoardHandleCommand("MIX:262,330", false);
  render(FADE_SAMPLES, VOL);
  CHECK(peakOf(render(2000, 0.0f)) == 0, "volume 0 is silent");
  CHECK(peakOf(render(2000, -1.0f)) == 0, "negative volume is silent");
  CHECK(peakOf(render(2000, NAN)) == 0, "broken volume is silent");
  CHECK(peakOf(render(4000, 5.0f)) <= 32767, "too high volume can not overflow");
  {
    int quiet = peakOf(render(4000, 0.05f));
    int loud  = peakOf(render(4000, 0.5f));
    CHECK(quiet > 0 && loud > quiet * 8 && loud < quiet * 12, "volume scales the sound");
  }

  printf("14. many random commands never break anything\n");
  reset();
  srand(12345);
  {
    const char* pool[] = {
      "MIX:262,330", "MIX:440", "MIX:262,330,392,523", "MIXSTOP", "PLAY", "PAUSE", "SLEEP", "WAKE",
      "SONG3", "MIX:bad", "VOL:10", "NEXT", "MIX:100,2000", "MIX:2000,2000,2000,2000"
    };
    int worst = 0;
    for (int round = 0; round < 20000; round++) {
      const char* c = pool[rand() % (sizeof(pool) / sizeof(pool[0]))];
      soundBoardHandleCommand(c, (rand() % 5) == 0);
      if (rand() % 3 == 0) soundBoardStop();
      worst = std::max(worst, peakOf(render(rand() % 1500, VOL)));
    }
    CHECK(worst <= (int)(32767 * VOL), "never louder than the limit");
    reset();
    CHECK(!soundBoardIsPlaying(), "ends idle");
  }

  printf("\n%d checks, %d failed\n", g_checks, g_failed);
  printf(g_failed == 0 ? "ALL PASSED\n" : "SOME CHECKS FAILED\n");
  return g_failed == 0 ? 0 : 1;
}

// ===== NEW SECTION (sound board) END OF FILE ==========================
