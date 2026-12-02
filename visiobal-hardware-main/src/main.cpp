#include <Arduino.h>

#define LED_PIN 21
#define BATTERY_PERCENTAGE_PIN 4
#define IS_CHARGING_PIN 3

#include "AudioManager.h"
#include "BLEManager.h"
#include "RollingDetector.h"

float lastVolumeM;
float volumeM = 50;
volatile int currentsongM = 0;
bool isSleepingM = false;
bool lastisSleepingM = false;
bool isPlayingM = true;
bool lastisPlayingM = true;

float motion_gain = 180;
float stationary_threshold = 0.4;

volatile int batteryPercent = 0;
volatile bool charging = false;
volatile uint32_t lastBatUpdate = 0;

volatile float audioGyroInput = 0;

const int averageAmount = 10;
float voltageReadings[averageAmount];
int indexVoltage = 0;
float getSmoothedVoltage(float newVoltage)
{
  voltageReadings[indexVoltage] = newVoltage;
  indexVoltage = (indexVoltage + 1) % averageAmount;

  float sum = 0;
  for (int i = 0; i < averageAmount; i++)
  {
    sum += voltageReadings[i];
  }

  return sum / averageAmount;
}

void coreTwo(void *pvParameters)
{
  bleManagerInit("VisioBal");
  initGyro(motion_gain, stationary_threshold);
  SerialEnabled(false);
  analogReadResolution(12); // 0-4095
  pinMode(LED_PIN, OUTPUT);
  pinMode(IS_CHARGING_PIN, INPUT_PULLUP);

  while (true)
  {

    if (!isSleepingM)
    {
      GyroLoop();
      float gyro = GetSmoothedGyro();

      float norm = gyro / 15.0f;
      norm = constrain(norm, 0.0f, 1.0f);
      audioGyroInput = norm * 4096.0f;
    }

    int rawVoltage = analogRead(BATTERY_PERCENTAGE_PIN);
    charging = !digitalRead(IS_CHARGING_PIN); // invert so 1 = charging, 0 = not charging

    float adcVoltage = (rawVoltage / 4095.0) * 3.3;
    float batteryVoltage = adcVoltage * 2.0;
    float percent = (batteryVoltage - 3.0) / (4.2 - 3.0) * 100.0;
    if (percent > 100)
      percent = 100;
    if (percent < 0)
      percent = 0;
    batteryPercent = (int)percent;

    if (millis() - lastBatUpdate > 3000)
    { // every 2000ms

      SendCharging(charging);
      sendBattery(batteryPercent);

      Serial.print("sleeping: ");
      Serial.println(isSleepingM);
      Serial.print("playing: ");
      Serial.println(isPlayingM);

      Serial.printf("Stack free: %u\n", uxTaskGetStackHighWaterMark(NULL));
      lastBatUpdate = millis();
    }

    currentsongM = GetCurrentSong();
    isSleepingM = IsSleepingBLE();
    isPlayingM = IsPlayingBLE();
    volumeM = GetReceivedVolume();

    vTaskDelay(pdMS_TO_TICKS(1)); // read every 1ms, yields between reads
  }
}

int lastSong;
void setup()
{
  Serial.begin(115200);

  // Pin pot reading to core 0, Mozzi runs on core 1
  xTaskCreatePinnedToCore(
      coreTwo,      // function
      "secondCore", // name
      8192,         // stack size
      NULL,         // parameters
      1,            // priority
      NULL,         // handle
      0             // core 0
  );

  lastSong = currentsongM;

  InitMozzi();

  LoadNewSong(currentsongM);
}

void loop()
{

  sendIMUData(audioGyroInput);

  MozziLoop();

  if (currentsongM != lastSong)
  {
    LoadNewSong(currentsongM);
    lastSong = currentsongM;
  }

  if (volumeM != lastVolumeM)
  {
    ChangeVolume(volumeM);
    lastVolumeM = volumeM;
  }

  if (isSleepingM != lastisSleepingM)
  {
    IsSleepingAM(isSleepingM);
    lastisSleepingM = isSleepingM;
  }

  if (isPlayingM != lastisPlayingM)
  {
    IsPlayingAM(isPlayingM);
    lastisPlayingM = isPlayingM;
  }
}