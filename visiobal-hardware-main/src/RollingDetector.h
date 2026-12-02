#include <Arduino.h>

void initGyro(float motion_gain, float stationary_threshold);
void GyroLoop();
float GetSmoothedGyro();
void SerialEnabled(bool enabled);