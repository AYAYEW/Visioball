#include "BLEManager.h"
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

// ===== NEW SECTION (sound board) START =====
#include "SoundBoard.h"
// ===== NEW SECTION (sound board) END =====

#define SERVICE_UUID        "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define CHARACTERISTIC_UUID "beb5483e-36e1-4688-b7f5-ea07361b26a8"
#define BAT_UUID "a1b2c3d4-1111-2222-3333-abcdefabcdef"

// ─────────────────────────────────────────────

static BLEServer* bleServer = nullptr;
static BLECharacteristic* mainChar = nullptr;
static BLECharacteristic* batChar = nullptr;

static const char* deviceName = nullptr;


// ─────────────────────────────────────────────
static int song = 0;
static int songAmount = 5;

bool isPlayingBLE = false;
bool isSleepingBLE = false;
int receivedVolume = 5;

int GetCurrentSong()
{
    return song;
}

bool IsPlayingBLE()
{
    return isPlayingBLE;
}

float GetReceivedVolume()
{
    return receivedVolume;
}

bool IsSleepingBLE()
{
    return isSleepingBLE;
}

void sendBattery(uint8_t percent)
{
    if (!batChar) return;

    char buffer[20];
    snprintf(buffer, sizeof(buffer), "BAT%%:%u", percent);

    batChar->setValue((uint8_t*)buffer, strlen(buffer));
    batChar->notify();
}

void SendCharging(bool charging)
{
    if (!batChar) return;

    char buffer[25];
    snprintf(buffer, sizeof(buffer),
             "CHARGING:%s",
             charging ? "TRUE" : "FALSE");

    batChar->setValue((uint8_t*)buffer, strlen(buffer));
    batChar->notify();
}

// ─────────────────────────────────────────────
// BLE Callbacks
// ─────────────────────────────────────────────

class ServerCallbacks : public BLEServerCallbacks {

    void onConnect(BLEServer* bleServer) override {
        Serial.println("[BLE] Client connected");
    }

    void onDisconnect(BLEServer* bleServer) override {
        Serial.println("[BLE] Client disconnected");

        // ===== NEW SECTION (sound board) START =====
        // The phone is gone: stop the mix, so the ball does not keep playing it forever.
        // (An app track keeps playing, like the old songs do.)
        soundBoardStop();
        // ===== NEW SECTION (sound board) END =====

        delay(200);
        bleServer->getAdvertising()->start();

        Serial.println("[BLE] Advertising restarted");
    }
};

// ─────────────────────────────────────────────

class CharCallbacks : public BLECharacteristicCallbacks {

    void onWrite(BLECharacteristic* characteristic) override {

        String val = characteristic->getValue();

        // ===== NEW SECTION (sound board) START =====
        // The sound board looks at every command first.
        // true  = it was MIX:..., SEQ:... or MIXSTOP and it is already handled -> skip the old command list.
        // false = not a sound board command -> the old code below runs like before.
        if (soundBoardHandleCommand(val.c_str(), isSleepingBLE)) {
            return;
        }
        // ===== NEW SECTION (sound board) END =====

        if ((val.startsWith("VOL:"))) {  // starts with "VOL:"
            receivedVolume = val.substring(4).toInt(); // characters after "VOL:"
    
            Serial.print("receivedVolume: ");
            Serial.println(receivedVolume);
        }
        else if (val == "SLEEP") {
            if (isSleepingBLE) {
                Serial.println("[CMD] SLEEP ignored (already sleeping)");
                return;
            }

            isSleepingBLE = true;

            Serial.println("[CMD] SLEEP -> entering sleep mode");
        }
        else if (val == "WAKE") {
            if (!isSleepingBLE) {
                Serial.println("[CMD] WAKE ignored (already awake)");
                return;
            }

            isSleepingBLE = false;

            Serial.println("[CMD] WAKE -> waking up");
        }
        else if (val == "PAUSE") {

            if (!isPlayingBLE) {
                Serial.println("[CMD] PAUSE ignored (already paused)");
                return;
            }

            isPlayingBLE = false;

            Serial.println("[CMD] PAUSE -> entering paused mode");
        }
        else if (val == "PLAY") {
            if (isPlayingBLE) {
                Serial.println("[CMD] PLAY ignored (already playing)");
                return;
            }

            isPlayingBLE = true;

            Serial.println("[CMD] PLAY -> resuming");
        }
        else if (val == "NEXT") {
            song = (song + 1) % songAmount;
            Serial.println("[CMD] NEXT -> song " + String(song));
        }
        else if (val == "PREV") {
            song = (song - 1 + songAmount) % songAmount;
            Serial.println("[CMD] PREV -> song " + String(song));
        }
        else if (val == "SONG1") {
            song = 0;
            Serial.println("[CMD] SONG1");
        }
        else if (val == "SONG2") {
            song = 1;
            Serial.println("[CMD] SONG2");
        }
        else if (val == "SONG3") {
            song = 2;
            Serial.println("[CMD] SONG3");
        }
        else if (val == "SONG4") {
            song = 3;
            Serial.println("[CMD] SONG4");
        }
        else if (val == "SONG5") {
            song = 4;
            Serial.println("[CMD] SONG5");
        }
        else {
            Serial.printf("[CMD] Unknown: %s\n", val.c_str());
        }
    }
};

void bleManagerInit(const char* name)
{
    deviceName = name;

    // ── BLE INIT ─────────────────────────────
    BLEDevice::init(deviceName);

    // ===== NEW SECTION (sound board) START =====
    // Let a long command (a SEQ track is often 100+ characters) arrive in one write. The app asks for 512.
    BLEDevice::setMTU(517);
    // ===== NEW SECTION (sound board) END =====

    BLEDevice::setPower(ESP_PWR_LVL_P9);

    bleServer = BLEDevice::createServer();
    bleServer->setCallbacks(new ServerCallbacks());

    BLEService* service = bleServer->createService(SERVICE_UUID);

    mainChar = service->createCharacteristic(
        CHARACTERISTIC_UUID,
        BLECharacteristic::PROPERTY_WRITE
    );

    batChar = service->createCharacteristic(
        BAT_UUID,
        BLECharacteristic::PROPERTY_READ |
        BLECharacteristic::PROPERTY_NOTIFY
        );
        

    batChar->addDescriptor(new BLE2902());


    mainChar->setCallbacks(new CharCallbacks());
    mainChar->setValue("ACTIVE");

    mainChar->addDescriptor(new BLE2902());

    service->start();

    // ── ADVERTISING ─────────────────────────
    BLEAdvertising* adv = bleServer->getAdvertising();

    adv->addServiceUUID(SERVICE_UUID);
    adv->setScanResponse(true);
    adv->setMinPreferred(0x06);
    adv->setMinPreferred(0x12);

    adv->start();

    Serial.println("[BLE] Bluedroid ready");
}