#pragma once
#include <Arduino.h>

// Call once in setup()
void bleManagerInit(const char* deviceName);

void sendBattery(uint8_t percent);
void SendCharging(bool charging);

int GetCurrentSong();
bool IsPlayingBLE();

bool IsSleepingBLE();
float GetReceivedVolume();