#include <Arduino.h>
#include <driver/gpio.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <SPI.h>
#include <MFRC522.h>
#include <Wire.h>
#include <vector>

#include "lcd1602.h"
#include "pinout.h"
#include "config.h"
#include "mqtt_topics.h"

#ifndef SENSOR_TEST
#define SENSOR_TEST 0
#endif

#if !SENSOR_TEST
#include <HTTPClient.h>
#endif

// ==========================================
// ĐỐI TƯỢNG PHẦN CỨNG
// ==========================================
Lcd1602 lcd;
unsigned long lastLcdSync = 0;
static_assert(PIN_RFID_ENTRY_SS != PIN_RFID_EXIT_SS, "RFID SS pins must be different");

// Dùng chính chân SS mà thư viện kéo xuống khi giao tiếp SPI.
struct GateReader : MFRC522 {
    explicit GateReader(byte ss) : MFRC522(ss, MFRC522::UNUSED_PIN) {}
    byte ss() const { return _chipSelectPin; }
    bool isEntry() const { return ss() == PIN_RFID_ENTRY_SS; }
    const char* gate() const { return isEntry() ? "entry" : "exit"; }
    static bool responds(byte v) { return v != 0x00 && v != 0xFF; }
    bool connected = false;
    bool reinitialized = false;
    String lastUid;
    unsigned long lastReadMs = 0;
    uint8_t failedReads = 0;

    void initReader() {
        PCD_Init();
        // Tắt anten ngay sau khi cấu hình để hai đầu đọc không phát sóng chồng nhau.
        PCD_AntennaOff();
        delay(5);
        connected = responds(PCD_ReadRegister(VersionReg));
    }
    byte checkConnection() {
        reinitialized = false;
        byte version = PCD_ReadRegister(VersionReg);
        if (!responds(version)) {
            connected = false;
            return version;
        }
        // Kiểm tra cả thanh ghi cấu hình để tự khôi phục nếu đầu đọc bị sụt áp/reset ngầm
        // (khi đó VersionReg vẫn hợp lệ nhưng TxASKReg/ModeReg và anten về mặc định).
        const bool cfgOk = PCD_ReadRegister(TxASKReg) == 0x40 &&
                           PCD_ReadRegister(ModeReg) == 0x3D;
        if (!connected || !cfgOk) {
            initReader();
            version = PCD_ReadRegister(VersionReg);
            reinitialized = true;
        }
        connected = responds(version);
        return version;
    }
    void begin() {
        initReader();
    }

    void recoverAfterReadFailure() {
        if (++failedReads < 3) return;
        failedReads = 0;
        Serial.printf("[RFID] GPIO%u repeated UID failures, reinitializing reader\n", ss());
        initReader();
    }
};
GateReader rfidEntry(PIN_RFID_ENTRY_SS);
GateReader rfidExit(PIN_RFID_EXIT_SS);

// Dùng hai kênh LEDC cố định để tránh lỗi cấp timer MCPWM của ESP32Servo
// trên S3. Giữ nguyên 50 Hz, độ phân giải 10 bit và dải xung 544..2400 us.
class BarrierServo {
    static constexpr uint8_t bits = 10;
    const uint8_t channel;
    bool ready = false;
public:
    explicit BarrierServo(uint8_t ch) : channel(ch) {}
    void attach(uint8_t pin) {
        if (!ledcSetup(channel, 50, bits)) {
            Serial.printf("[SERVO] LEDC setup failed GPIO%u\n", pin);
            return;
        }
        ledcAttachPin(pin, channel);
        ready = true;
    }
    void write(int angle) {
        if (!ready) return;
        const uint32_t pulseUs = map(constrain(angle, 0, 180), 0, 180, 544, 2400);
        ledcWrite(channel, (pulseUs << bits) / 20000);
    }
};
BarrierServo servoEntry(0);
BarrierServo servoExit(1);

WiFiClient espClient;
PubSubClient mqttClient(espClient);

struct Slot {
    uint8_t pin;
    bool isOccupied;
    uint8_t changedSamples;
};

Slot slots[] = {
    {PIN_IR_SLOT_1, false, 0},
    {PIN_IR_SLOT_2, false, 0},
    {PIN_IR_SLOT_3, false, 0},
    {PIN_IR_SLOT_4, false, 0}
};
static_assert(sizeof(slots) / sizeof(slots[0]) == TOTAL_SLOTS, "Check IR pin count");

int availableSlots = TOTAL_SLOTS;
unsigned long lastSensorCheck = 0;
unsigned long lastMqttReport = 0;
unsigned long lastTelemetry = 0;
bool statusPending = true;
bool telemetryPending = true;
uint32_t eventSeq = 0;
std::vector<String> allowedCards; // Thẻ được phép (sync/cards), dùng khi mất MQTT

struct OverrideButton {
    uint8_t pin;
    bool isEntry;
    bool lastRaw;
    bool stable;
    unsigned long lastChangeMs;
};

OverrideButton buttons[] = {
    {PIN_BTN_ENTRY, true, false, false, 0},
    {PIN_BTN_EXIT, false, false, false, 0}
};

String makeEventId(const char* gate) {
    ++eventSeq;
    return String(gate) + "-" + String(millis()) + "-" + String(eventSeq);
}

// Có MQTT thì backend ra lệnh chụp. Hàm này chỉ dùng khi mất MQTT mà Wi-Fi còn: gọi thẳng camera trong LAN.
void captureOverLan(const char* gate, const char* source, const String& uid) {
#if SENSOR_TEST
    (void)gate; (void)source; (void)uid;
#else
    const char* camUrl = (strcmp(gate, "entry") == 0) ? CAM_ENTRY_URL : CAM_EXIT_URL;
    if (camUrl[0] == '\0' || WiFi.status() != WL_CONNECTED) return;

    JsonDocument doc;
    doc["gate"] = gate;
    doc["requestId"] = makeEventId(gate);
    doc["source"] = source;
    if (uid.length() > 0) doc["uid"] = uid;
    String payload;
    serializeJson(doc, payload);

    HTTPClient http;
    http.setConnectTimeout(CAM_HTTP_TIMEOUT_MS);
    http.setTimeout(CAM_HTTP_TIMEOUT_MS);
    if (!http.begin(camUrl)) return;
    http.addHeader("Content-Type", "application/json");
    if (CAM_API_KEY[0] != '\0') http.addHeader("X-Camera-Key", CAM_API_KEY);
    const int code = http.POST(payload);
    Serial.printf("[CAM] HTTP LAN capture %s (%s) -> %d\n", gate, camUrl, code);
    http.end();
#endif
}

void publishBarrierEvent(const char* gate, const String& eventId, const char* source, bool online) {
    if (!online) return;
    JsonDocument doc;
    doc["gate"] = gate;
    doc["action"] = "OPEN";
    doc["source"] = source;
    doc["eventId"] = eventId;
    doc["timestamp"] = millis();
    String payload;
    serializeJson(doc, payload);
    const bool sent = mqttClient.publish(TOPIC_BARRIER_EVENT, payload.c_str());
    Serial.printf("[MQTT] %s barrier event (%s) %s\n",
                  gate, source, sent ? "sent" : "publish failed");
}

// ==========================================
// CẬP NHẬT MÀN HÌNH LCD
// ==========================================
void updateLCD() {
    if (!lcd.connected()) return;
    char line[17];
    snprintf(line, sizeof(line), "Slots: %d/%d%s", availableSlots, TOTAL_SLOTS,
             availableSlots ? "      " : "[FULL]");
    char freeSlots[17] = "Free:           ";
    int column = 6;
    for (int i = 0; i < TOTAL_SLOTS; ++i) {
        if (!slots[i].isOccupied) {
            freeSlots[column] = '1' + i;
            column += 2;
        }
    }
    if (!availableSlots) freeSlots[6] = '-';
    if (!lcd.writeRow(0, line) || !lcd.writeRow(1, freeSlots)) return;
    Serial.printf("[LCD] %s | %s\n", line, freeSlots);
}

// Chỉ xác nhận thay đổi sau nhiều mẫu liên tiếp để lọc nhiễu ở ngưỡng IR.
void scanSlots(bool initial = false) {
    bool changed = false;
    int available = TOTAL_SLOTS;
    for (int i = 0; i < TOTAL_SLOTS; ++i) {
        Slot& slot = slots[i];
        const int level = digitalRead(slot.pin);
        const bool occupied = level == IR_OCCUPIED_LEVEL;
        if (occupied == slot.isOccupied) slot.changedSamples = 0;
        else ++slot.changedSamples;

        if (initial || slot.changedSamples >= IR_STABLE_SAMPLES) {
            slot.isOccupied = occupied;
            slot.changedSamples = 0;
            changed = true;
            Serial.printf("[IR] Slot %d GPIO %d OUT=%s %s\n", i + 1, slot.pin,
                          level == LOW ? "LOW" : "HIGH", occupied ? "occupied" : "free");
        }
        if (slot.isOccupied) --available;
    }
    if (changed) {
        availableSlots = available;
        updateLCD();
        statusPending = true;
    }
}

void publishStatus() {
    JsonDocument doc;
    doc["available"] = availableSlots;
    doc["total"] = TOTAL_SLOTS;
    JsonArray arr = doc["slots"].to<JsonArray>();
    for (int i = 0; i < TOTAL_SLOTS; ++i) {
        JsonObject obj = arr.add<JsonObject>();
        obj["id"] = i + 1;
        obj["isOccupied"] = slots[i].isOccupied;
    }
    String output;
    serializeJson(doc, output);
    if (mqttClient.publish(TOPIC_PARKING_STATUS, output.c_str())) {
        lastMqttReport = millis();
        statusPending = false;
    }
}

// ĐIỀU KHIỂN THANH CHẮN
struct BarrierState {
    BarrierServo* servo;
    const char* gate;
    uint8_t pin;
    bool open;
    unsigned long closeAt;
};

BarrierState entryBarrier = {&servoEntry, "entry", PIN_SERVO_ENTRY, false, 0};
BarrierState exitBarrier = {&servoExit, "exit", PIN_SERVO_EXIT, false, 0};

// Mở barrier theo kiểu không chặn để RFID, nút bấm và hai đầu đọc vẫn được quét
// trong thời gian barrier đang mở.
void requestBarrierOpen(BarrierState& barrier) {
    barrier.servo->write(BARRIER_OPEN_ANGLE);
    barrier.open = true;
    barrier.closeAt = millis() + BARRIER_HOLD_TIME;
    telemetryPending = true;
    Serial.printf("[BARRIER] OPEN %s (GPIO%u)\n", barrier.gate, barrier.pin);
}

void openEntryBarrier() {
    requestBarrierOpen(entryBarrier);
}

void openExitBarrier() {
    requestBarrierOpen(exitBarrier);
}

void serviceBarriers() {
    const unsigned long now = millis();
    BarrierState* barriers[] = {&entryBarrier, &exitBarrier};
    for (BarrierState* barrier : barriers) {
        if (!barrier->open || static_cast<long>(now - barrier->closeAt) < 0) continue;
        barrier->servo->write(BARRIER_CLOSE_ANGLE);
        barrier->open = false;
        telemetryPending = true;
        Serial.printf("[BARRIER] CLOSE %s (GPIO%u)\n", barrier->gate, barrier->pin);
    }
}

// Tình trạng thiết bị cho trang "Trạng thái thiết bị" trên web
void publishTelemetry() {
    JsonDocument doc;
    doc["ipAddress"] = WiFi.localIP().toString();
    doc["wifiRssi"] = WiFi.RSSI();
    doc["uptime"] = millis() / 1000;
    doc["rfidEntryStatus"] = rfidEntry.connected ? "OK" : "ERROR";
    doc["rfidExitStatus"] = rfidExit.connected ? "OK" : "ERROR";
    doc["lcdStatus"] = lcd.connected() ? "OK" : "ERROR";
    doc["entryBarrier"] = entryBarrier.open ? "OPEN" : "CLOSED";
    doc["exitBarrier"] = exitBarrier.open ? "OPEN" : "CLOSED";
    String output;
    serializeJson(doc, output);
    if (mqttClient.publish(TOPIC_TELEMETRY, output.c_str())) {
        lastTelemetry = millis();
        telemetryPending = false;
    }
}

bool isCardAllowed(const String& uid) {
    for (const String& card : allowedCards) {
        if (card == uid) return true;
    }
    return false;
}

// ==========================================
// MQTT CALLBACK & RECONNECT
// ==========================================
void mqttCallback(char* topic, byte* payload, unsigned int length) {
    String message;
    for (unsigned int i = 0; i < length; i++) {
        message += (char)payload[i];
    }
    Serial.printf("[MQTT RX] Topic: %s | Payload: %s\n", topic, message.c_str());

    JsonDocument doc;
    if (deserializeJson(doc, message) != DeserializationError::Ok) return;

    // Backend đã kiểm tra thẻ (và biển số), hoặc nhân viên mở trên web. requestBarrierOpen không chặn
    // nên gọi thẳng được trong callback.
    if (String(topic) == TOPIC_BARRIER_CMD) {
        const String gate = doc["gate"] | "";
        const String action = doc["action"] | "";
        if (gate != "entry" && gate != "exit") return;
        BarrierState& barrier = gate == "entry" ? entryBarrier : exitBarrier;
        if (action == "OPEN") requestBarrierOpen(barrier);
        else if (action == "CLOSE" && barrier.open) barrier.closeAt = millis();
    } else if (String(topic) == TOPIC_CARDS_SYNC) {
        allowedCards.clear();
        for (JsonVariant uid : doc["uids"].as<JsonArray>()) allowedCards.push_back(uid.as<String>());
        Serial.printf("[CARDS] Synced %u allowed cards\n", unsigned(allowedCards.size()));
    }
}

void reconnectMQTT() {
    static unsigned long lastAttempt = 0;
    if (lastAttempt && millis() - lastAttempt < 3000) return;
    lastAttempt = millis();
    if (mqttClient.connect(MQTT_CLIENT_ID, MQTT_USER, MQTT_PASSWORD)) {
        mqttClient.subscribe(TOPIC_BARRIER_CMD);
        mqttClient.subscribe(TOPIC_CARDS_SYNC);
        statusPending = true;
        telemetryPending = true;
        Serial.println("[MQTT] Connected");
    } else {
        Serial.printf("[MQTT] Connection failed, rc=%d\n", mqttClient.state());
    }
}

// Nhả bus sau khi ESP32 reset giữa một lần truyền. Không chủ động cấp HIGH.
bool prepareLCDPins(int sda, int scl) {
    pinMode(sda, OUTPUT_OPEN_DRAIN | PULLUP);
    pinMode(scl, OUTPUT_OPEN_DRAIN | PULLUP);
    digitalWrite(sda, HIGH);
    digitalWrite(scl, HIGH);
    delay(2);
    for (int i = 0; i < 9 && !digitalRead(sda); ++i) {
        digitalWrite(scl, LOW);
        delayMicroseconds(15);
        digitalWrite(scl, HIGH);
        delayMicroseconds(15);
    }
    digitalWrite(scl, LOW);
    delayMicroseconds(250);
    const int clockLow = digitalRead(sda) * 10 + digitalRead(scl);
    digitalWrite(sda, LOW);
    delayMicroseconds(15);
    digitalWrite(scl, HIGH);
    delayMicroseconds(250);
    const int dataLow = digitalRead(sda) * 10 + digitalRead(scl);
    digitalWrite(sda, HIGH); // STOP
    delayMicroseconds(250);
    const int idle = digitalRead(sda) * 10 + digitalRead(scl);
    if (clockLow == 10 && dataLow == 1 && idle == 11) return true;
    Serial.printf("[LCD] SDA=%d SCL=%d expected 10/01/11, read %02d/%02d/%02d\n",
                  sda, scl, clockLow, dataLow, idle);
    return false;
}

// Chỉ khởi tạo LCD tại địa chỉ cấu hình hoặc dải của PCF8574/PCF8574A.
void detectLCD(int sda, int scl, bool scanAll) {
    if (!prepareLCDPins(sda, scl) || !Wire.begin(sda, scl, 10000)) return;
    Wire.setTimeOut(20);
    delay(2);
    uint8_t found = 0;
    unsigned probes = 0;
    for (uint8_t index = 7; index < 0x78; ++index) {
        if (index == LCD_I2C_ADDR) continue;
        const uint8_t address = index == 7 ? LCD_I2C_ADDR : index;
        const bool candidate = address == LCD_I2C_ADDR || (address >= 0x20 && address <= 0x27)
                               || (address >= 0x38 && address <= 0x3F);
        if (!candidate && !scanAll) continue;
        // Sau NACK, SCL có thể còn LOW khi bộ điều khiển đang phát STOP.
        // Để Wire xử lý timeout thay vì bỏ qua các địa chỉ tiếp theo.
        Wire.beginTransmission(address);
        const uint8_t result = Wire.endTransmission();
        ++probes;
        if (result == 5) {
            Serial.printf("[LCD] I2C timeout at 0x%02X\n", address);
            break;
        }
        if (result != 0) {
            delayMicroseconds(250);
            continue;
        }
        Serial.printf("[I2C] SDA=%d SCL=%d ACK=0x%02X\n", sda, scl, address);
        if (candidate && (!found || address == LCD_I2C_ADDR)) found = address;
        if (found == LCD_I2C_ADDR) break;
    }
    if (found) {
        Wire.setClock(50000);
        if (!lcd.begin(found)) return;
        lastLcdSync = millis();
        Serial.printf("[LCD] I2C 0x%02X SDA=%d SCL=%d\n", found, sda, scl);
        updateLCD();
        return;
    }
    Wire.end();
    pinMode(sda, INPUT_PULLUP);
    pinMode(scl, INPUT_PULLUP);
    delay(1);
    Serial.printf("[LCD] No response after %u probes, idle SDA GPIO%d=%d SCL GPIO%d=%d\n",
                  probes, sda, digitalRead(sda), scl, digitalRead(scl));
}

void serviceLCD() {
    static unsigned long lastAttempt = 0;
    if (lcd.connected()) {
        // Không thể phát hiện ký tự rác chỉ qua ACK của PCF8574.
        if (millis() - lastLcdSync >= 15000 && lcd.resync()) {
            lastLcdSync = millis();
            updateLCD();
        }
        return;
    }
    if (lastAttempt && millis() - lastAttempt < 5000) return;
    const bool firstCheck = lastAttempt == 0;
    lastAttempt = millis();
    detectLCD(PIN_I2C_SDA, PIN_I2C_SCL, SENSOR_TEST && firstCheck);
    if (SENSOR_TEST && firstCheck && !lcd.connected()) {
        // Kiểm tra trường hợp đảo SDA/SCL một lần lúc khởi động.
        detectLCD(PIN_I2C_SCL, PIN_I2C_SDA, true);
    }
}

void setupServos() {
    servoEntry.attach(PIN_SERVO_ENTRY);
    servoExit.attach(PIN_SERVO_EXIT);
    servoEntry.write(BARRIER_CLOSE_ANGLE);
    servoExit.write(BARRIER_CLOSE_ANGLE);
}

void reportReaders() {
    const byte entry = rfidEntry.checkConnection();
    const byte exit = rfidExit.checkConnection();
    Serial.printf("[RFID] entry GPIO%u=0x%02X%s%s | exit GPIO%u=0x%02X%s%s\n",
                  rfidEntry.ss(), entry,
                  rfidEntry.connected ? "" : " NO RESPONSE",
                  rfidEntry.reinitialized ? " REINIT" : "",
                  rfidExit.ss(), exit,
                  rfidExit.connected ? "" : " NO RESPONSE",
                  rfidExit.reinitialized ? " REINIT" : "");
}

#if SENSOR_TEST
// Hai chip cùng phiên bản vẫn phải giữ được hai trạng thái anten khác nhau.
bool checkSelection(GateReader& active, GateReader& inactive) {
    inactive.PCD_AntennaOff();
    active.PCD_AntennaOn();
    const bool separate = (active.PCD_ReadRegister(MFRC522::TxControlReg) & 3) == 3 &&
                          (inactive.PCD_ReadRegister(MFRC522::TxControlReg) & 3) == 0;
    active.PCD_AntennaOff();
    inactive.PCD_AntennaOff();
    return separate;
}

// Kiểm tra SS và VersionReg trước khi giao bus cho ngoại vi SPI.
byte slowTransfer(byte tx) {
    byte rx = 0;
    for (byte mask = 0x80; mask; mask >>= 1) {
        digitalWrite(PIN_SPI_MOSI, (tx & mask) ? HIGH : LOW);
        delayMicroseconds(10);
        digitalWrite(PIN_SPI_SCK, HIGH);
        delayMicroseconds(5);
        rx = (rx << 1) | digitalRead(PIN_SPI_MISO);
        digitalWrite(PIN_SPI_SCK, LOW);
    }
    return rx;
}

void testReaderPins(byte ss, byte other) {
    digitalWrite(ss, LOW);
    delayMicroseconds(20);
    const bool selected = digitalRead(ss) == LOW && digitalRead(other) == HIGH;
    slowTransfer(0x80 | MFRC522::VersionReg);
    const byte version = slowTransfer(0);
    digitalWrite(ss, HIGH);
    delayMicroseconds(20);
    Serial.printf("[SOFT SPI] GPIO%u SS=%s RST=%d version=0x%02X\n", ss,
                  selected && digitalRead(ss) == HIGH ? "OK" : "ERROR",
                  digitalRead(PIN_RFID_RST), version);
}
#endif

void setup() {
    Serial.begin(115200);
    Serial.printf("[ESP32-S3] Flash=%u MB, PSRAM=%u MB\n",
                  ESP.getFlashChipSize() / 1048576, ESP.getPsramSize() / 1048576);

    // Giữ cả hai SS ở mức cao và reset chung một lần trước khi cấu hình từng RC522.
    pinMode(PIN_RFID_ENTRY_SS, OUTPUT);
    pinMode(PIN_RFID_EXIT_SS, OUTPUT);
    digitalWrite(PIN_RFID_ENTRY_SS, HIGH);
    digitalWrite(PIN_RFID_EXIT_SS, HIGH);
    pinMode(PIN_RFID_RST, OUTPUT);
    digitalWrite(PIN_RFID_RST, LOW);
    delay(10);
    digitalWrite(PIN_RFID_RST, HIGH);
    delay(100);
#if SENSOR_TEST
    pinMode(PIN_SPI_MISO, INPUT_PULLUP);
    pinMode(PIN_SPI_MOSI, OUTPUT);
    pinMode(PIN_SPI_SCK, OUTPUT);
    digitalWrite(PIN_SPI_SCK, LOW);
    testReaderPins(rfidEntry.ss(), rfidExit.ss());
    testReaderPins(rfidExit.ss(), rfidEntry.ss());
#endif
    SPI.begin(PIN_SPI_SCK, PIN_SPI_MISO, PIN_SPI_MOSI);
    gpio_pullup_en(static_cast<gpio_num_t>(PIN_SPI_MISO));
    rfidEntry.begin();
    rfidExit.begin();
    reportReaders();
#if SENSOR_TEST
    if (rfidEntry.connected && rfidExit.connected) {
        const bool entry = checkSelection(rfidEntry, rfidExit);
        const bool exit = checkSelection(rfidExit, rfidEntry);
        Serial.printf("[RFID] Independent selection: entry=%s exit=%s\n",
                      entry ? "OK" : "FAIL", exit ? "OK" : "FAIL");
    }
#endif

    for (const Slot& slot : slots) {
        pinMode(slot.pin, IR_OCCUPIED_LEVEL == LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
    }
    for (OverrideButton& btn : buttons) {
        pinMode(btn.pin, BTN_ACTIVE_LEVEL == LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
        const bool pressed = digitalRead(btn.pin) == BTN_ACTIVE_LEVEL;
        btn.lastRaw = pressed;
        btn.stable = pressed;
        btn.lastChangeMs = millis();
    }
    Serial.printf("[BTN] Manual override ready: entry=GPIO%u exit=GPIO%u (active=%s)\n",
                  PIN_BTN_ENTRY, PIN_BTN_EXIT, BTN_ACTIVE_LEVEL == LOW ? "LOW" : "HIGH");
    setupServos();
    if (SENSOR_TEST) Serial.println("[TEST] RFID + MH IR + buttons + barrier / UART0 115200");

    delay(IR_SAMPLE_MS);
    scanSlots(true);
    serviceLCD();
    lastSensorCheck = millis();
    if (SENSOR_TEST) return;

    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    mqttClient.setBufferSize(MQTT_BUFFER_SIZE);
    mqttClient.setServer(MQTT_SERVER, MQTT_PORT);
    mqttClient.setCallback(mqttCallback);
}

bool publishRfidEvent(const char* gate, const String& uid) {
    JsonDocument doc;
    doc["gate"] = gate;
    doc["uid"] = uid;
    doc["timestamp"] = millis();
    String payload;
    serializeJson(doc, payload);
    const bool sent = mqttClient.publish(TOPIC_RFID_EVENT, payload.c_str());
    Serial.printf("[MQTT] %s RFID event %s\n", gate, sent ? "sent" : "publish failed");
    return sent;
}

void scanReader(GateReader& reader, GateReader& other, bool online) {
    // Chỉ bật anten của đầu đọc đang quét để tránh nhiễu RF 13.56 MHz giữa cổng vào/ra
    // và tránh đầu đọc cổng ra bắt nhầm thẻ khi quẹt ở cổng vào.
    digitalWrite(PIN_RFID_ENTRY_SS, HIGH);
    digitalWrite(PIN_RFID_EXIT_SS, HIGH);
    if (other.connected) other.PCD_AntennaOff();
    reader.PCD_AntennaOn();
    delay(6); // Chờ thẻ nạp đủ năng lượng theo chuẩn ISO 14443-3 (~5 ms).

    // VersionReg chỉ dùng chẩn đoán, vẫn thử đọc UID khi SPI chập chờn.
    if (!reader.PICC_IsNewCardPresent()) {
        reader.PCD_AntennaOff();
        return;
    }
    if (!reader.PICC_ReadCardSerial()) {
        reader.PCD_WriteRegister(MFRC522::CommandReg, MFRC522::PCD_Idle);
        reader.PCD_StopCrypto1();
        reader.PCD_AntennaOff();
        reader.recoverAfterReadFailure();
        Serial.printf("[RFID] GPIO%u card detected, UID read failed\n", reader.ss());
        return;
    }

    String uid;
    for (byte i = 0; i < reader.uid.size; ++i) {
        if (reader.uid.uidByte[i] < 0x10) uid += '0';
        uid += String(reader.uid.uidByte[i], HEX);
    }
    uid.toUpperCase();
    reader.PICC_HaltA();
    reader.PCD_StopCrypto1();
    reader.PCD_AntennaOff();

    const unsigned long now = millis();
    if (uid == reader.lastUid && reader.lastReadMs != 0 && now - reader.lastReadMs < 1500) {
        reader.lastReadMs = now; // Thẻ vẫn đặt trên đầu đọc: chỉ tính một lần quẹt.
        return;
    }
    reader.lastUid = uid;
    reader.lastReadMs = now;
    reader.failedReads = 0;

    Serial.printf("[%s RFID] SS=GPIO%u Card UID: %s\n",
                  reader.isEntry() ? "ENTRY" : "EXIT", reader.ss(), uid.c_str());

    // Có MQTT: chỉ báo cho backend. Backend kiểm tra thẻ, so biển số rồi mới gửi cmd/barrier để mở.
    if (online && publishRfidEvent(reader.gate(), uid)) return;

    // Mất MQTT: tự quyết theo danh sách thẻ đồng bộ lần cuối. Thẻ khác phải nhờ nhân viên bấm nút.
    if (!SENSOR_TEST) {
        Serial.println("[MQTT] Offline, deciding from synced card list");
        captureOverLan(reader.gate(), "rfid", uid);
        if (!isCardAllowed(uid)) {
            Serial.printf("[BARRIER] %s kept closed: card %s not in synced list (%u cards)\n",
                          reader.gate(), uid.c_str(), unsigned(allowedCards.size()));
            return;
        }
    }
    if (!reader.isEntry()) openExitBarrier();
    else if (availableSlots > 0) openEntryBarrier();
    else Serial.printf("[BARRIER] Entry kept closed: parking FULL (%d/%d)\n", availableSlots, TOTAL_SLOTS);
}

void scanButtons(bool online) {
    const unsigned long now = millis();
    for (OverrideButton& btn : buttons) {
        const bool raw = digitalRead(btn.pin) == BTN_ACTIVE_LEVEL;
        if (raw != btn.lastRaw) {
            btn.lastRaw = raw;
            btn.lastChangeMs = now;
        }
        if ((now - btn.lastChangeMs) >= BTN_DEBOUNCE_MS && raw != btn.stable) {
            btn.stable = raw;
            if (!btn.stable) continue; // Chỉ kích hoạt khi nhấn xuống.

            const char* gate = btn.isEntry ? "entry" : "exit";
            const String eventId = makeEventId(gate);
            Serial.printf("[BUTTON] %s GPIO%u pressed (eventId=%s)\n",
                          btn.isEntry ? "ENTRY" : "EXIT", btn.pin, eventId.c_str());
            // Dự phòng khẩn cấp: luôn mở barrier ngay cả khi mất mạng/MQTT/hỏng đầu đọc/hết chỗ.
            if (btn.isEntry) openEntryBarrier();
            else openExitBarrier();
            // Có MQTT: backend ghi lịch sử và ra lệnh chụp ảnh.
            if (online) publishBarrierEvent(gate, eventId, "button", online);
            else captureOverLan(gate, "button", "");
        }
    }
}

void loop() {
    serviceBarriers();
    serviceLCD();
    if (millis() - lastSensorCheck >= IR_SAMPLE_MS) {
        lastSensorCheck = millis();
        scanSlots();
    }

    const bool wifiConnected = !SENSOR_TEST && WiFi.status() == WL_CONNECTED;
    const bool online = wifiConnected && mqttClient.connected() && mqttClient.loop();
    static unsigned long lastSerialReport = 0;
    const unsigned long now = millis();
    if (now - lastSerialReport >= (SENSOR_TEST ? 1000UL : 3000UL)) {
        lastSerialReport = now;
        // Gửi đủ bốn ô đã lọc nhiễu để backend đồng bộ khi mở COM sau lúc khởi động.
        Serial.printf("[%s] uptime=%lus IR", SENSOR_TEST ? "TEST" : "IR", now / 1000);
        for (const Slot& slot : slots) {
            const bool low = slot.isOccupied == (IR_OCCUPIED_LEVEL == LOW);
            Serial.printf(" GPIO%d=%s", slot.pin, low ? "LOW" : "HIGH");
        }
        Serial.println();
        if (!SENSOR_TEST) {
            Serial.printf("[STATUS] uptime=%lus WiFi=%s MQTT=%s free=%d/%d\n",
                          now / 1000, wifiConnected ? "up" : "down",
                          online ? "up" : "down", availableSlots, TOTAL_SLOTS);
        }
        reportReaders();
    }

    // Ưu tiên nút bấm dự phòng để mở barrier tức thì kể cả khi RFID hoặc mạng lỗi.
    scanButtons(online);

    scanReader(rfidEntry, rfidExit, online);
    scanReader(rfidExit, rfidEntry, online);
    if (online) {
        if (statusPending || millis() - lastMqttReport >= MQTT_REPORT_MS) publishStatus();
        if (telemetryPending || millis() - lastTelemetry >= TELEMETRY_MS) publishTelemetry();
    } else {
        if (wifiConnected) reconnectMQTT();
        delay(5);
    }
}
