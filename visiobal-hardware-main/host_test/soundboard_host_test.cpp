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
  soundBoardHandleCommand("SONG1", false);   // forgets an app track (SEQ)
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

  // ===================================================================
  // SEQ: tracks from the app
  // ===================================================================
  const int STEP500 = 16384;               // 500 ms in samples
  const int STEP250 = 8192;                // 250 ms in samples
  const double ONE_TONE = 32767.0 * VOL;   // loudness of a single tone

  printf("15. wrong SEQ commands are ignored (but still taken away from the old code)\n");
  {
    std::string tooMany = "SEQ:";
    for (int i = 0; i < SOUNDBOARD_MAX_STEPS + 1; i++) tooMany += (i ? ",262/100" : "262/100");
    std::string justRight = tooMany.substr(0, tooMany.rfind(','));   // 48 steps
    const char* wrongSeq[] = {
      "SEQ:", "SEQ:262", "SEQ:262/", "SEQ:/300", "SEQ:262/300,", "SEQ:,262/300", "SEQ:262/300,,330/300",
      "SEQ:262/19", "SEQ:262/10001", "SEQ:99/300", "SEQ:2001/300", "SEQ:262/300;330/300",
      "SEQ:262 /300", "SEQ:262/ 300", "SEQ:262/300/5", "SEQ:-262/300", "SEQ:262/-300", "SEQ:262/300x",
      "SEQ:262/300\n", "SEQ:262.5/300", "SEQ:999999/300", "SEQ:262/999999", tooMany.c_str()
    };
    for (const char* c : wrongSeq) {
      reset();
      CHECK(soundBoardHandleCommand(c, false) == true, c);
      CHECK(!soundBoardIsPlaying(), c);
      CHECK(soundBoardHandleCommand("PLAY", false) == false, c);
      CHECK(!soundBoardIsPlaying(), "a wrong SEQ is not remembered for PLAY");
    }
    reset();
    CHECK(soundBoardHandleCommand(justRight.c_str(), false) == true, "48 steps accepted");
    CHECK(soundBoardIsPlaying(), "48 steps play");
    CHECK(soundBoardHandleCommand("SEQ", false) == false, "SEQ without : is not ours");
    CHECK(soundBoardHandleCommand("seq:262/300", false) == false, "small letters are not ours");
  }

  printf("16. a track plays its steps in order, with exact timing, and repeats\n");
  reset();
  CHECK(soundBoardHandleCommand("SEQ:262/500,0/250,392/500", false) == true, "SEQ accepted");
  {
    const int LOOP = STEP500 + STEP250 + STEP500;
    std::vector<int16_t> s = render(10 * LOOP, VOL);
    CHECK(s.size() == (size_t)(10 * LOOP), "keeps playing, also during the rest");
    CHECK(s[0] == 0, "starts from silence");
    CHECK(biggestJump(s) <= allowedJump({392}, VOL), "no clicks anywhere");
    CHECK(peakOf(s) <= (int)ONE_TONE, "no clipping");
    for (int loop = 0; loop < 10; loop += 9) {   // first and tenth time round: no drift
      int t0 = loop * LOOP;
      std::vector<int16_t> a(s.begin() + t0 + 1000, s.begin() + t0 + STEP500 - 1000);
      CHECK(fabs(amplitudeAt(a, 262) - ONE_TONE) < ONE_TONE * 0.02, "step 1 is 262 Hz");
      CHECK(amplitudeAt(a, 392) < ONE_TONE * 0.02, "step 1 is not 392 Hz");
      int restStart = t0 + STEP500;
      CHECK(peakOf(std::vector<int16_t>(s.begin() + restStart - 100, s.begin() + restStart)) > (int)(ONE_TONE * 0.9),
            "step 1 is loud until its last sample");
      std::vector<int16_t> rest(s.begin() + restStart + FADE_SAMPLES, s.begin() + restStart + STEP250);
      CHECK(peakOf(rest) == 0, "the rest is silent after the fade out");
      int t2 = restStart + STEP250;
      CHECK(s[t2 - 1] == 0, "still silent on the last sample of the rest");
      CHECK(peakOf(std::vector<int16_t>(s.begin() + t2, s.begin() + t2 + 50)) > 0, "step 3 starts right after the rest");
      std::vector<int16_t> c(s.begin() + t2 + 1000, s.begin() + t2 + STEP500 - 1000);
      CHECK(fabs(amplitudeAt(c, 392) - ONE_TONE) < ONE_TONE * 0.02, "step 3 is 392 Hz");
      CHECK(amplitudeAt(c, 262) < ONE_TONE * 0.02, "step 3 is not 262 Hz");
    }
  }

  printf("17. the same note twice is heard twice (short dip between them)\n");
  reset();
  soundBoardHandleCommand("SEQ:262/200,262/200", false);
  {
    const int STEP200 = (200 * SOUNDBOARD_SAMPLE_RATE) / 1000;
    std::vector<int16_t> s = render(2 * STEP200, VOL);
    CHECK(peakOf(std::vector<int16_t>(s.begin() + STEP200 - 100, s.begin() + STEP200)) > (int)(ONE_TONE * 0.9),
          "first note is loud until its end");
    std::vector<int16_t> dip(s.begin() + STEP200 + FADE_SAMPLES - 20, s.begin() + STEP200 + FADE_SAMPLES + 20);
    CHECK(peakOf(dip) < (int)(ONE_TONE * 0.1), "the sound dips between the two notes");
  }

  printf("18. PAUSE stops the track, PLAY starts it again from the beginning\n");
  reset();
  soundBoardHandleCommand("SEQ:262/500,392/500", false);
  {
    std::vector<int16_t> a = render(3000, VOL);
    soundBoardHandleCommand("PLAY", false);      // the app sends PLAY right after SEQ
    std::vector<int16_t> b = render(2000, VOL);
    CHECK(peakOf(b) > (int)(ONE_TONE * 0.9), "PLAY while the track plays does not restart it");
    CHECK(biggestJump(b, a.back()) <= allowedJump({262}, VOL), "no click from PLAY");
    CHECK(soundBoardHandleCommand("PAUSE", false) == false, "PAUSE goes on to the old code");
    CHECK(render(100000, VOL).size() == (size_t)FADE_SAMPLES, "PAUSE fades the track out");
    CHECK(!soundBoardIsPlaying(), "silent after PAUSE");
    CHECK(soundBoardHandleCommand("PLAY", false) == false, "PLAY goes on to the old code");
    std::vector<int16_t> c = render(STEP500, VOL);
    CHECK(c.size() == (size_t)STEP500 && c[0] == 0, "PLAY starts the track again");
    std::vector<int16_t> w(c.begin() + 1000, c.end() - 1000);
    CHECK(fabs(amplitudeAt(w, 262) - ONE_TONE) < ONE_TONE * 0.02, "from the first step");
  }

  printf("19. picking an old song forgets the track\n");
  const char* oldSongs[] = {"SONG1", "SONG3", "SONG5", "NEXT", "PREV"};
  for (const char* c : oldSongs) {
    reset();
    soundBoardHandleCommand("SEQ:262/500", false);
    render(3000, VOL);
    CHECK(soundBoardHandleCommand(c, false) == false, c);
    CHECK(render(100000, VOL).size() == (size_t)FADE_SAMPLES, c);
    soundBoardHandleCommand("PLAY", false);
    CHECK(!soundBoardIsPlaying(), "PLAY now plays the old song, not the track");
  }

  printf("20. a MIX plays over the track, MIXSTOP and a disconnect bring the track back\n");
  reset();
  soundBoardHandleCommand("SEQ:262/500", false);
  render(3000, VOL);
  soundBoardHandleCommand("MIX:330,392", false);
  {
    render(2 * FADE_SAMPLES, VOL);
    std::vector<int16_t> m = render(16384, VOL);
    CHECK(fabs(amplitudeAt(m, 330) - ONE_TONE / 2) < ONE_TONE / 2 * 0.02, "the mix plays");
    CHECK(amplitudeAt(m, 262) < ONE_TONE * 0.02, "the track is not heard under the mix");
    CHECK(soundBoardHandleCommand("MIXSTOP", false) == true, "MIXSTOP taken");
    render(2 * FADE_SAMPLES, VOL);
    std::vector<int16_t> t = render(8000, VOL);
    CHECK(t.size() == 8000, "the track plays again after MIXSTOP");
    CHECK(fabs(amplitudeAt(t, 262) - ONE_TONE) < ONE_TONE * 0.02, "and it is the track");
  }
  soundBoardHandleCommand("MIX:330,392", false);
  render(3000, VOL);
  soundBoardStop();
  render(2 * FADE_SAMPLES, VOL);
  {
    std::vector<int16_t> t = render(8000, VOL);
    CHECK(fabs(amplitudeAt(t, 262) - ONE_TONE) < ONE_TONE * 0.02, "disconnect during a mix: back to the track");
  }
  soundBoardStop();
  {
    std::vector<int16_t> t = render(3000, VOL);
    CHECK(t.size() == 3000 && peakOf(t) > (int)(ONE_TONE * 0.9), "a disconnect does not stop or restart the track");
  }

  printf("21. SLEEP silences the track, WAKE starts it again\n");
  reset();
  soundBoardHandleCommand("SEQ:262/500", false);
  render(3000, VOL);
  soundBoardHandleCommand("SLEEP", false);
  CHECK(!soundBoardIsPlaying(), "silent directly after SLEEP");
  soundBoardHandleCommand("WAKE", true);           // true: the ball was sleeping until now
  {
    std::vector<int16_t> s = render(STEP500, VOL);
    CHECK(s.size() == (size_t)STEP500 && s[0] == 0, "WAKE starts the track from the beginning");
    CHECK(peakOf(s) > (int)(ONE_TONE * 0.9), "loud enough after WAKE");
  }
  reset();                                         // a track (and PLAY) sent while sleeping waits for WAKE
  soundBoardHandleCommand("SEQ:262/500", true);
  soundBoardHandleCommand("PLAY", true);
  soundBoardHandleCommand("WAKE", true);
  {
    std::vector<int16_t> s = render(STEP500, VOL);
    CHECK(s.size() == (size_t)STEP500 && s[0] == 0, "a track sent while sleeping plays after WAKE");
    std::vector<int16_t> w(s.begin() + 1000, s.end() - 1000);
    CHECK(fabs(amplitudeAt(w, 262) - ONE_TONE) < ONE_TONE * 0.02, "and it is the track");
  }
  reset();                                         // WAKE on a ball that is awake changes nothing
  soundBoardHandleCommand("SEQ:262/500", false);
  soundBoardHandleCommand("MIX:330,392", false);
  render(3000, VOL);
  soundBoardHandleCommand("WAKE", false);
  {
    std::vector<int16_t> m = render(16384, VOL);
    CHECK(fabs(amplitudeAt(m, 330) - ONE_TONE / 2) < ONE_TONE / 2 * 0.02, "WAKE while awake keeps the mix");
  }

  printf("22. a new track replaces the old one, a wrong one changes nothing\n");
  reset();
  soundBoardHandleCommand("SEQ:262/500", false);
  render(3000, VOL);
  soundBoardHandleCommand("SEQ:440/500", false);
  render(2 * FADE_SAMPLES, VOL);
  {
    std::vector<int16_t> s = render(12000, VOL);
    CHECK(fabs(amplitudeAt(s, 440) - ONE_TONE) < ONE_TONE * 0.02, "new track plays");
    CHECK(amplitudeAt(s, 262) < ONE_TONE * 0.02, "old track is gone");
  }
  soundBoardHandleCommand("SEQ:bad", false);
  {
    std::vector<int16_t> s = render(3000, VOL);
    CHECK(s.size() == 3000 && peakOf(s) > (int)(ONE_TONE * 0.9), "a wrong SEQ keeps the track playing");
  }

  printf("23. many random commands with tracks never break anything\n");
  reset();
  srand(777);
  {
    const char* pool[] = {
      "SEQ:262/20,0/20,523/30", "SEQ:440/100", "SEQ:0/50", "SEQ:2000/20,100/20", "SEQ:bad",
      "MIX:262,330", "MIXSTOP", "PLAY", "PAUSE", "SLEEP", "WAKE", "SONG2", "NEXT", "VOL:10"
    };
    int worst = 0;
    for (int round = 0; round < 20000; round++) {
      const char* c = pool[rand() % (sizeof(pool) / sizeof(pool[0]))];
      soundBoardHandleCommand(c, (rand() % 5) == 0);
      if (rand() % 3 == 0) soundBoardStop();
      worst = std::max(worst, peakOf(render(rand() % 3000, VOL)));
    }
    CHECK(worst <= (int)ONE_TONE, "never louder than the limit");
    reset();
    CHECK(!soundBoardIsPlaying(), "ends idle");
  }

  printf("\n%d checks, %d failed\n", g_checks, g_failed);
  printf(g_failed == 0 ? "ALL PASSED\n" : "SOME CHECKS FAILED\n");
  return g_failed == 0 ? 0 : 1;
}

// ===== NEW SECTION (sound board) END OF FILE ==========================
