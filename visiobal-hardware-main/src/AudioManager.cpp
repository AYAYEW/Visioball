#include "AudioManager.h"
#include "MozziConfigValues.h"
#define MOZZI_AUDIO_MODE      MOZZI_OUTPUT_I2S_DAC
#define MOZZI_AUDIO_CHANNELS  MOZZI_MONO
#define MOZZI_AUDIO_RATE      32768
#define MOZZI_AUDIO_BITS      16
#define MOZZI_CONTROL_RATE    1024
#define MOZZI_ANALOG_READ     MOZZI_ANALOG_READ_NONE
#define MOZZI_I2S_PIN_BCK     7
#define MOZZI_I2S_PIN_WS      8
#define MOZZI_I2S_PIN_DATA    9
#define MOZZI_I2S_FORMAT      MOZZI_I2S_FORMAT_LSBJ

#include <Mozzi.h>
#include <Oscil.h>
#include <tables/sin2048_int8.h>
#include <tables/saw2048_int8.h>
#include <tables/square_no_alias_2048_int8.h>
#include <tables/triangle2048_int8.h>

// ===== NEW SECTION (sound board) START =====
#include "SoundBoard.h"
#if SOUNDBOARD_ENABLED
static_assert(MOZZI_AUDIO_RATE == SOUNDBOARD_SAMPLE_RATE,
              "SOUNDBOARD_SAMPLE_RATE in SoundBoard.h must be the same as MOZZI_AUDIO_RATE");
#endif
// ===== NEW SECTION (sound board) END =====

Oscil<SIN2048_NUM_CELLS,             MOZZI_AUDIO_RATE> oscSine(SIN2048_DATA);
Oscil<SAW2048_NUM_CELLS,             MOZZI_AUDIO_RATE> oscSaw(SAW2048_DATA);
Oscil<SQUARE_NO_ALIAS_2048_NUM_CELLS,MOZZI_AUDIO_RATE> oscSquare(SQUARE_NO_ALIAS_2048_DATA);
Oscil<TRIANGLE2048_NUM_CELLS,        MOZZI_AUDIO_RATE> oscTri(TRIANGLE2048_DATA);

portMUX_TYPE paramMux = portMUX_INITIALIZER_UNLOCKED;

enum EnvState { ATTACK, DECAY, SUSTAIN, RELEASE };
EnvState envState = SUSTAIN;

float env = 1.0f;
float lfoPhase = 0.0f;

// Shared parameters (protected by mutex)
volatile float _attack  = 0.0f;
volatile float _decay   = 0.0f;
volatile float _sustain = 0.7f;
volatile float _release = 0.0f;
volatile float _knobLFO = 0.3f;
volatile float _knobDepth = 0.2f;
volatile int _wave = 0;
volatile float _baseFreq = 440.0f;
volatile float finalFreq = 440.0f;
volatile uint32_t _cycleTime = 1000;   // ms: attack→release duration
volatile uint32_t _pauseTime = 500;    // ms: silence between cycles
volatile bool _adsrEnabled = false;
volatile bool _gate = false;

uint32_t lastTriggerTime = 0;
bool inPause = false;

float _var = 0.0f;
int _song = 0;
float _volume = 0.15;

bool _isSleeping = false;
bool _enteringSleep = false;
bool _isPlaying = false;
bool _mozziStopped = false;
uint32_t _sleepStartTime = 0;


#define READ_PARAM(dst, src) \
  taskENTER_CRITICAL(&paramMux); dst = src; taskEXIT_CRITICAL(&paramMux)

#define WRITE_PARAM(dst, src) \
  taskENTER_CRITICAL(&paramMux); dst = src; taskEXIT_CRITICAL(&paramMux)

void IsSleepingAM(bool isSleeping)
{
  _isSleeping = isSleeping;
}

void IsPlayingAM(bool isPlaying)
{
  _isPlaying = isPlaying;
}

void ChangeVolume(float volume) // max volume to be changed
{
  volume = constrain(volume, 0.0f, 100.0f);
  _volume = (volume * 0.5f) / 100.0f;
}

void LoadNewSong(int song)
  {
    float attack, decay, sustain, release, knobLFO, knobDepth;
    int wave;
    bool adsrEnabled, gate;
    uint32_t cycleTime, pauseTime;
    WRITE_PARAM(_song, song);

    switch (song)
    {
    case 0:
    //simple wave
    //freq 250-600
        attack = 0;
        decay = 0;
        sustain = 0.8f;
        release = 0;
        knobLFO = 0;
        knobDepth = 0;
        wave = 3;
        adsrEnabled = false;
        gate = false;
        break;
    case 1:
    //weird lfo thing
    //freq 400?
        attack = 0;
        decay = 0;
        sustain = 0.8f;
        release = 0;
        knobLFO = 0.1f;
        knobDepth = 2.0f;
        wave = 3;
        adsrEnabled = false;
        gate = false;
        break;
    case 2:
    //crazy mode
    //freq 600-1200
        attack = 0;
        decay = 0.03f;
        sustain = 0.7f;
        release = 0.1f;
        knobLFO = 1.0f;
        knobDepth = 0.5f;
        wave = 1;
        adsrEnabled = true;
        gate = true;
        break;
    case 3:
    //fancy wave
    //freq 200-500
        attack = 0;
        decay = 0;
        sustain = 1.0f;
        release = 0;
        knobLFO = 0.2f;
        knobDepth = 0.1f;
        wave = 2;
        adsrEnabled = false;
        gate = false;
        break;
    case 4:
    //digital thingymajic
    //freq 250-400
        attack = 0.01f;
        decay = 0.05f;
        sustain = 0.3f;
        release = 0;
        knobLFO = 0;
        knobDepth = 0;
        wave = 3;
        cycleTime = 10;
        adsrEnabled = true;
        gate = true;
        break;
    
    default:

        break;
    }

    WRITE_PARAM(_attack, attack);
    WRITE_PARAM(_decay, decay);
    WRITE_PARAM(_sustain, sustain);
    WRITE_PARAM(_release, release);
    WRITE_PARAM(_knobLFO, knobLFO);
    WRITE_PARAM(_knobDepth, knobDepth);
    WRITE_PARAM(_wave, wave);
    WRITE_PARAM(_adsrEnabled, adsrEnabled);
    WRITE_PARAM(_gate, gate);
    WRITE_PARAM(_cycleTime, cycleTime);
    WRITE_PARAM(_pauseTime, pauseTime);

  }

void updateADSR(float attack, float decay, float sustain, float release)
{
  float stepA = 1.0f / (attack * MOZZI_CONTROL_RATE + 1);
  float stepD = 1.0f / (decay  * MOZZI_CONTROL_RATE + 1);
  float stepR = 1.0f / (release * MOZZI_CONTROL_RATE + 1);

  switch(envState)
  {
    case ATTACK:
      env += stepA;
      if (env >= 1.0f) { env = 1.0f; envState = DECAY; }
      break;

    case DECAY:
      env -= stepD * (1.0f - _sustain);
      if (env <= _sustain) { env = _sustain; envState = RELEASE; }
      break;

    case RELEASE:
      env -= stepR;
      if (env <= 0.0f) env = 0.0f;
      break;

    case SUSTAIN:
      env = _sustain;
      break;
  }
}

float getWave(int waveSelect)
{
  switch (waveSelect)
    {
        case 0: return oscSine.next();
        case 1: return oscSaw.next();
        case 2: return oscSquare.next();
        case 3: return oscTri.next();
        default: return oscSine.next();
    }
}

void sendIMUData(float var)
{
    _var = var;
}

void InitMozzi()
{
  startMozzi(MOZZI_CONTROL_RATE);
}

float lastVolume;
void updateControl()
{

  if (_isSleeping) {

    // first frame of sleep
    if (!_enteringSleep && !_mozziStopped) {
      _enteringSleep = true;
      _sleepStartTime = millis();
    }

    // kill all sound sources immediately
    WRITE_PARAM(finalFreq, 0);
    //lastVolume = _volume;
    //_volume = 0;

    return;
  }

  if (_isPlaying == false) {
    return;
  }

  float attack, decay, sustain, release, knobLFO, knobDepth, baseFreq;
  int wave;
  bool gate;
  int song;
  float var;
  uint32_t cycleTime, pauseTime;


  uint32_t now = millis();

  READ_PARAM(attack, _attack);
  READ_PARAM(decay, _decay);
  READ_PARAM(sustain, _sustain);
  READ_PARAM(release, _release);
  READ_PARAM(knobLFO, _knobLFO);
  READ_PARAM(knobDepth, _knobDepth);
  READ_PARAM(wave, _wave);
  READ_PARAM(gate, _gate);
  READ_PARAM(baseFreq, _baseFreq);
  READ_PARAM(song, _song);
  READ_PARAM(var, _var);
  READ_PARAM(cycleTime, _cycleTime);
  READ_PARAM(pauseTime, _pauseTime);

  switch(song)
  {
    case 0:
    baseFreq = 250.0f + (var * (600.0f - 250.0f) / 4095.0f);
    break;
    case 1:
    knobLFO = 0.1f + (var * (2.0f / 4095.0));
    break;
    case 2:
    baseFreq = 600.0f + (var * (1200.0f - 600.0f) / 4095.0f);
    decay = 0.03f + (var * (0.01f - 0.03f) / 4095.0f);
    knobLFO = 1.0f + (var * (3.0f - 1.0f) / 4095.0f);
    knobDepth = 0.5f + (var * (2.0f - 0.5f) / 4095.0f);
    cycleTime = 200.0f + (var * (50.0f - 200.0f) / 4095.0f);
    pauseTime = 300.0f + (var * (20.0f - 300.0f) / 4095.0f);
    break;
    case 3:
    baseFreq = 200.0f + (var * (500.0f - 200.0f) / 4095.0f);
    knobLFO = 0.2f + (var * (2.0f - 0.2f) / 4095.0f);
    knobDepth = 0.1f + (var * (1.5f - 0.1f) / 4095.0f);
    break;
    case 4:
    baseFreq = 200.0f + (var * (500.0f - 200.0f) / 4095.0f);
    pauseTime = 300.0f + (var * (70.0f - 300.0f) / 4095.0f);
    break;
  }


  if (!inPause)
  {
    if (now - lastTriggerTime >= cycleTime)
    {
      envState = ATTACK;
      env = 0.0f;
      lastTriggerTime = now;
      inPause = true; // immediately go into cycle tracking
    }
  }
  else
  {
    if (now - lastTriggerTime >= cycleTime + pauseTime)
    {
      inPause = false; // ready for next cycle
    }
  }

  _adsrEnabled = (attack > 0.0f || decay > 0.0f || release > 0.0f);

  updateADSR(attack, decay, sustain, release);

  float lfo = sinf(lfoPhase);
  lfoPhase += TWO_PI * (0.5f + knobLFO * 6.0f) / MOZZI_CONTROL_RATE;
  if(lfoPhase > TWO_PI) lfoPhase -= TWO_PI;

  

  
  float freq = baseFreq * (1.0f + lfo * knobDepth * 0.05f);
  WRITE_PARAM(finalFreq, freq);

  switch (wave)
  {
    case 0:
      oscSine.setFreq(finalFreq);
    break;
    case 1:
      oscSaw.setFreq(finalFreq);
    break;
    case 2:
      oscSquare.setFreq(finalFreq);
    break;
    case 3:
      oscTri.setFreq(finalFreq);
    break; 
    default:
        oscSine.setFreq(finalFreq);
      break;
  }


}

float lastwave = 0;
AudioOutput_t updateAudio()
{

  if (_isSleeping || _enteringSleep) {
    return MonoOutput::from16Bit(0);
  }

  // ===== NEW SECTION (sound board) START =====
  // While a mix is playing, the sound board makes the sound instead of the normal song.
  // This is AFTER the sleep check above (a sleeping ball stays silent) and BEFORE the
  // pause check below (a mix also plays when the normal sound is paused).
  if (soundBoardIsPlaying()) {
    return MonoOutput::from16Bit(soundBoardNextSample(_volume));
  }
  // ===== NEW SECTION (sound board) END =====

  if (!_isPlaying) {
    return MonoOutput::from16Bit(0);
  }

  float volume = _volume;
  int wave = _wave;
  
  int16_t sample = (int16_t)getWave(wave) * 256;

  //float out;
  if (_adsrEnabled)
  {
    sample = (int16_t)(sample * env);
  } 
  sample = (int16_t)(sample * volume);  // volume trim
    //return MonoOutput::from16Bit((int16_t)out << 8);
  return MonoOutput::from16Bit(sample);
}

void MozziLoop()
{
  audioHook();

  if (_enteringSleep && !_mozziStopped) 
  {
    // let Mozzi output silence for a short drain period
    if (millis() - _sleepStartTime < 30) 
    {
      delay(1);
      return;
    }
    

    Serial.println("[SLEEP] Stopping Mozzi safely");
    stopMozzi();
    _mozziStopped = true;
    _enteringSleep = false;

    delay(10);
    return;
  }

  // ---- WAKE HANDLING ----
  if (!_isSleeping && _mozziStopped) {
    Serial.println("[WAKE] Restarting Mozzi");
    InitMozzi();
    //_volume = lastVolume;
    _mozziStopped = false;

  }
}