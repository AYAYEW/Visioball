#include "RollingDetector.h"
#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

Adafruit_MPU6050 mpu;

bool serialEnabled = false;

bool gyroAvailable;

// Sensitivity tuning (adjust this)
float MOTION_GAIN = 180.0;

// Stationary threshold (tune after testing)
float STATIONARY_THRESHOLD = 0.4;

// Smoothing factor (0.0–1.0)
const float ALPHA = 0.3;

// Gyro bias (calibrated at startup)
float biasX = 0, biasY = 0, biasZ = 0;

// Smoothed value
float smoothGyro = 0;   // max is about 15
float GetSmoothedGyro() // call this to get the current rolling intensity (0.0 = stationary, higher = more intense rolling)
{
    return smoothGyro;
}

void SerialEnabled(bool enabled)
{
    serialEnabled = enabled;
}

void initGyro(float motion_gain, float stationary_threshold) // call during setup()
{
    MOTION_GAIN = motion_gain;
    STATIONARY_THRESHOLD = stationary_threshold;

    if (!mpu.begin())
    {
        Serial.println("MPU6050 not found!");
        gyroAvailable = false;
        return;
    }

    gyroAvailable = true;

    Serial.println("MPU6050 found!");

    mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
    mpu.setGyroRange(MPU6050_RANGE_500_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);

    Serial.println("Calibrating gyro... keep device still");

    const int samples = 200;
    float sumX = 0, sumY = 0, sumZ = 0;

    sensors_event_t a, g, temp;

    for (int i = 0; i < samples; i++)
    {
        mpu.getEvent(&a, &g, &temp);
        sumX += g.gyro.x;
        sumY += g.gyro.y;
        sumZ += g.gyro.z;
        delay(5);
    }

    biasX = sumX / samples;
    biasY = sumY / samples;
    biasZ = sumZ / samples;

    Serial.println("Calibration done.");
}

float highestRollingIntensity = 0;
void GyroLoop() // call at the beginning of main loop
{
    if (!gyroAvailable)
    {
       return;
    }
    
    sensors_event_t a, g, temp;
    mpu.getEvent(&a, &g, &temp);

    // Remove bias
    float gx = g.gyro.x - biasX;
    float gy = g.gyro.y - biasY;
    float gz = g.gyro.z - biasZ;

    // Gyro magnitude (angular velocity)
    float gyroMag = sqrt(gx * gx + gy * gy + gz * gz);

    // Smooth it
    smoothGyro = (1.0 - ALPHA) * smoothGyro + ALPHA * gyroMag;

    // Update highest rolling intensity
    if (smoothGyro > highestRollingIntensity)
    {
        highestRollingIntensity = smoothGyro;
    }

    if (serialEnabled)
    {
        Serial.print("Rolling intensity: ");
        Serial.println(smoothGyro);
        Serial.print("Highest intensity: ");
        Serial.println(highestRollingIntensity);
    }
}