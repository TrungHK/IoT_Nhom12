#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <LittleFS.h>
#include "esp_camera.h"

#include "config.h"
#include "mqtt_topics.h"
#include "cam_config.h"

// ==========================================
// HÀNG ĐỢI TẠM ẢNH JPEG (PSRAM + LITTLEFS BACKUP)
// ==========================================
struct CapturedFrame {
    uint8_t* data = nullptr;
    size_t len = 0;
    String eventId;
    String uid;
    String source;
    unsigned long capturedAt = 0;
    uint8_t attempts = 0;
};

CapturedFrame frameQueue[CAM_QUEUE_MAX];
size_t queueHead = 0;
size_t queueCount = 0;

bool littleFsReady = false;
size_t backupCount = 0;
uint32_t backupSeq = 1;

bool cameraReady = false;
unsigned long lastUploadAttempt = 0;
unsigned long lastHeartbeat = 0;
unsigned long lastMqttAttempt = 0;
String lastEventId;
bool lastUploadOk = false;
String lastImageUrl;
uint32_t localSeq = 0;
unsigned long lastWifiRetry = 0;
wl_status_t lastWifiStatus = WL_IDLE_STATUS;

WiFiClient espClient;
PubSubClient mqttClient(espClient);
WebServer server(80);

struct PendingTrigger {
    bool active = false;
    String eventId;
    String uid;
    String source;
} pendingTrigger;

uint8_t* allocBuffer(size_t size) {
    if (psramFound()) {
        uint8_t* ptr = static_cast<uint8_t*>(ps_malloc(size));
        if (ptr) return ptr;
    }
    return static_cast<uint8_t*>(malloc(size));
}

void releaseFrame(CapturedFrame& frame) {
    if (frame.data) {
        free(frame.data);
        frame.data = nullptr;
    }
    frame.len = 0;
    frame.eventId = "";
    frame.uid = "";
    frame.source = "";
    frame.capturedAt = 0;
    frame.attempts = 0;
}

// ==========================================
// LITTLEFS PERSISTENT TEMPORARY BACKUP
// ==========================================
String baseName(const char* rawPath) {
    if (!rawPath) return "";
    const char* slash = strrchr(rawPath, '/');
    return String(slash ? slash + 1 : rawPath);
}

String backupPath(uint32_t seq, const char* ext) {
    char buf[40];
    snprintf(buf, sizeof(buf), "%s/q_%08lu.%s", CAM_BACKUP_DIR, (unsigned long)seq, ext);
    return String(buf);
}

bool parseBackupSeq(const String& filename, const char* ext, uint32_t& outSeq) {
    const String suffix = String(".") + ext;
    if (!filename.startsWith("q_") || !filename.endsWith(suffix)) return false;
    const String numPart = filename.substring(2, filename.length() - suffix.length());
    if (numPart.length() == 0) return false;
    char* end = nullptr;
    const unsigned long val = strtoul(numPart.c_str(), &end, 10);
    if (!end || *end != '\0' || val == 0) return false;
    outSeq = static_cast<uint32_t>(val);
    return true;
}

size_t backupFreeBytes() {
    if (!littleFsReady) return 0;
    const size_t total = LittleFS.totalBytes();
    const size_t used = LittleFS.usedBytes();
    return total > used ? (total - used) : 0;
}

bool findOldestBackupSeq(uint32_t& outSeq) {
    if (!littleFsReady) return false;
    File dir = LittleFS.open(CAM_BACKUP_DIR);
    if (!dir || !dir.isDirectory()) return false;

    bool found = false;
    uint32_t minSeq = 0;
    File entry = dir.openNextFile();
    while (entry) {
        uint32_t seq = 0;
        if (!entry.isDirectory() && parseBackupSeq(baseName(entry.name()), "json", seq)) {
            if (!found || seq < minSeq) {
                found = true;
                minSeq = seq;
            }
        }
        entry = dir.openNextFile();
    }
    if (found) outSeq = minSeq;
    return found;
}

void removeBackupEntry(uint32_t seq) {
    LittleFS.remove(backupPath(seq, "json"));
    LittleFS.remove(backupPath(seq, "jpg"));
}

bool removeOldestBackup() {
    uint32_t oldest = 0;
    if (!findOldestBackupSeq(oldest)) return false;
    Serial.printf("[CAM:%s] Backup full, removing oldest seq=%lu\n",
                  CAM_GATE, (unsigned long)oldest);
    removeBackupEntry(oldest);
    if (backupCount > 0) --backupCount;
    return true;
}

void initBackupStorage() {
    if (!LittleFS.begin(true)) {
        Serial.printf("[CAM:%s] LittleFS mount failed, backup disabled\n", CAM_GATE);
        littleFsReady = false;
        return;
    }
    if (!LittleFS.exists(CAM_BACKUP_DIR)) {
        LittleFS.mkdir(CAM_BACKUP_DIR);
    }
    littleFsReady = true;
    backupCount = 0;
    uint32_t maxSeq = 0;

    // Quét các cặp q_<seq>.json + q_<seq>.jpg hợp lệ và dọn file mồ côi do mất điện giữa chừng.
    File dir = LittleFS.open(CAM_BACKUP_DIR);
    if (dir && dir.isDirectory()) {
        File entry = dir.openNextFile();
        while (entry) {
            if (!entry.isDirectory()) {
                const String name = baseName(entry.name());
                uint32_t seq = 0;
                if (parseBackupSeq(name, "json", seq)) {
                    if (LittleFS.exists(backupPath(seq, "jpg"))) {
                        ++backupCount;
                        if (seq > maxSeq) maxSeq = seq;
                    } else {
                        LittleFS.remove(backupPath(seq, "json"));
                    }
                } else if (parseBackupSeq(name, "jpg", seq)) {
                    if (!LittleFS.exists(backupPath(seq, "json"))) {
                        LittleFS.remove(backupPath(seq, "jpg"));
                    } else if (seq > maxSeq) {
                        maxSeq = seq;
                    }
                }
            }
            entry = dir.openNextFile();
        }
    }
    backupSeq = maxSeq + 1;
    Serial.printf("[CAM:%s] LittleFS ready: total=%u KB free=%u KB pending=%u\n",
                  CAM_GATE,
                  unsigned(LittleFS.totalBytes() / 1024),
                  unsigned(backupFreeBytes() / 1024),
                  unsigned(backupCount));
}

bool saveToBackup(const uint8_t* data, size_t len, const String& eventId,
                  const String& uid, const String& source, unsigned long capturedAt) {
    if (!littleFsReady || !data || len == 0) return false;

    while (backupCount >= CAM_BACKUP_MAX_FILES ||
           backupFreeBytes() < (len + CAM_BACKUP_MIN_FREE_BYTES)) {
        if (!removeOldestBackup()) break;
    }

    const uint32_t seq = backupSeq++;
    const String jpgPath = backupPath(seq, "jpg");
    const String metaPath = backupPath(seq, "json");

    File jpg = LittleFS.open(jpgPath, FILE_WRITE);
    if (!jpg) {
        Serial.printf("[CAM:%s] Backup open failed: %s\n", CAM_GATE, jpgPath.c_str());
        return false;
    }
    const size_t written = jpg.write(data, len);
    jpg.close();
    if (written != len) {
        LittleFS.remove(jpgPath);
        Serial.printf("[CAM:%s] Backup short write %u/%u\n",
                      CAM_GATE, unsigned(written), unsigned(len));
        return false;
    }

    // Ghi file metadata sau cùng để đánh dấu bản backup đã hoàn chỉnh.
    JsonDocument doc;
    doc["eventId"] = eventId;
    doc["uid"] = uid;
    doc["source"] = source;
    doc["capturedAt"] = capturedAt;
    File meta = LittleFS.open(metaPath, FILE_WRITE);
    if (!meta || serializeJson(doc, meta) == 0) {
        if (meta) meta.close();
        removeBackupEntry(seq);
        Serial.printf("[CAM:%s] Backup metadata write failed\n", CAM_GATE);
        return false;
    }
    meta.close();

    ++backupCount;
    Serial.printf("[CAM:%s] Backed up to Flash seq=%lu eventId=%s (%u bytes, backupQueued=%u)\n",
                  CAM_GATE, (unsigned long)seq, eventId.c_str(),
                  unsigned(len), unsigned(backupCount));
    return true;
}

void publishCamStatus(const char* status, const String& eventId = "",
                      size_t bytes = 0, const String& imageUrl = "") {
    if (!mqttClient.connected()) return;
    JsonDocument doc;
    doc["gate"] = CAM_GATE;
    doc["status"] = status;
    doc["cameraReady"] = cameraReady;
    doc["queued"] = queueCount + backupCount;
    doc["psramQueued"] = queueCount;
    doc["backupQueued"] = backupCount;
    doc["backupReady"] = littleFsReady;
    doc["backupFreeBytes"] = backupFreeBytes();
    doc["ip"] = WiFi.localIP().toString();
    doc["rssi"] = WiFi.RSSI();
    doc["uptime"] = millis() / 1000;
    if (eventId.length() > 0) doc["eventId"] = eventId;
    if (bytes > 0) doc["bytes"] = bytes;
    if (imageUrl.length() > 0) doc["imageUrl"] = imageUrl;

    String payload;
    serializeJson(doc, payload);
    mqttClient.publish(TOPIC_CAM_STATUS, payload.c_str());
}

void flushPsramToBackup() {
    if (!littleFsReady) return;
    while (queueCount > 0) {
        CapturedFrame& frame = frameQueue[queueHead];
        if (!saveToBackup(frame.data, frame.len, frame.eventId,
                          frame.uid, frame.source, frame.capturedAt)) {
            break;
        }
        const String eventId = frame.eventId;
        const size_t bytes = frame.len;
        releaseFrame(frame);
        queueHead = (queueHead + 1) % CAM_QUEUE_MAX;
        --queueCount;
        publishCamStatus("backed_up", eventId, bytes);
    }
}

bool enqueueFrame(const uint8_t* src, size_t len, const String& eventId,
                  const String& uid, const String& source) {
    const unsigned long capturedAt = millis();

    // Khi mất Wi-Fi, ghi thẳng xuống Flash LittleFS để không mất ảnh dù reset/mất điện.
    if (WiFi.status() != WL_CONNECTED && littleFsReady) {
        return saveToBackup(src, len, eventId, uid, source, capturedAt);
    }

    uint8_t* copy = allocBuffer(len);
    if (!copy) {
        Serial.printf("[CAM:%s] Out of memory buffering %u bytes, trying Flash backup\n",
                      CAM_GATE, unsigned(len));
        return saveToBackup(src, len, eventId, uid, source, capturedAt);
    }
    memcpy(copy, src, len);

    if (queueCount == CAM_QUEUE_MAX) {
        CapturedFrame& oldest = frameQueue[queueHead];
        const bool saved = saveToBackup(oldest.data, oldest.len, oldest.eventId,
                                        oldest.uid, oldest.source, oldest.capturedAt);
        if (!saved) {
            Serial.printf("[CAM:%s] Queue full, dropping oldest eventId=%s\n",
                          CAM_GATE, oldest.eventId.c_str());
        }
        releaseFrame(oldest);
        queueHead = (queueHead + 1) % CAM_QUEUE_MAX;
        --queueCount;
    }

    const size_t tail = (queueHead + queueCount) % CAM_QUEUE_MAX;
    CapturedFrame& slot = frameQueue[tail];
    slot.data = copy;
    slot.len = len;
    slot.eventId = eventId;
    slot.uid = uid;
    slot.source = source;
    slot.capturedAt = capturedAt;
    slot.attempts = 0;
    ++queueCount;
    return true;
}

String makeLocalEventId() {
    ++localSeq;
    return String(CAM_GATE) + "-cam-" + String(millis()) + "-" + String(localSeq);
}

bool initCamera() {
    camera_config_t cfg = {};
    cfg.ledc_channel = LEDC_CHANNEL_0;
    cfg.ledc_timer = LEDC_TIMER_0;
    cfg.pin_d0 = Y2_GPIO_NUM;
    cfg.pin_d1 = Y3_GPIO_NUM;
    cfg.pin_d2 = Y4_GPIO_NUM;
    cfg.pin_d3 = Y5_GPIO_NUM;
    cfg.pin_d4 = Y6_GPIO_NUM;
    cfg.pin_d5 = Y7_GPIO_NUM;
    cfg.pin_d6 = Y8_GPIO_NUM;
    cfg.pin_d7 = Y9_GPIO_NUM;
    cfg.pin_xclk = XCLK_GPIO_NUM;
    cfg.pin_pclk = PCLK_GPIO_NUM;
    cfg.pin_vsync = VSYNC_GPIO_NUM;
    cfg.pin_href = HREF_GPIO_NUM;
    cfg.pin_sccb_sda = SIOD_GPIO_NUM;
    cfg.pin_sccb_scl = SIOC_GPIO_NUM;
    cfg.pin_pwdn = PWDN_GPIO_NUM;
    cfg.pin_reset = RESET_GPIO_NUM;
    cfg.xclk_freq_hz = 20000000;
    cfg.pixel_format = PIXFORMAT_JPEG;
    cfg.frame_size = psramFound() ? CAM_FRAME_SIZE : FRAMESIZE_QVGA;
    cfg.jpeg_quality = CAM_JPEG_QUALITY;
    cfg.fb_count = psramFound() ? 2 : 1;
    cfg.grab_mode = CAMERA_GRAB_LATEST;
    cfg.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;

    const esp_err_t err = esp_camera_init(&cfg);
    if (err != ESP_OK) {
        Serial.printf("[CAM:%s] esp_camera_init failed: 0x%x\n", CAM_GATE, err);
        return false;
    }
    Serial.printf("[CAM:%s] OV2640 ready (PSRAM=%s, frame=%d, queueMax=%d)\n",
                  CAM_GATE, psramFound() ? "yes" : "no", cfg.frame_size, CAM_QUEUE_MAX);
    return true;
}

bool captureToQueue(const String& rawEventId, const String& uid, const String& source) {
    if (!cameraReady) {
        Serial.printf("[CAM:%s] Capture skipped: camera not ready\n", CAM_GATE);
        publishCamStatus("camera_error", rawEventId);
        return false;
    }
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb || fb->format != PIXFORMAT_JPEG || fb->len == 0) {
        if (fb) esp_camera_fb_return(fb);
        Serial.printf("[CAM:%s] Capture failed\n", CAM_GATE);
        publishCamStatus("capture_failed", rawEventId);
        return false;
    }

    const String eventId = rawEventId.length() > 0 ? rawEventId : makeLocalEventId();
    const bool offline = WiFi.status() != WL_CONNECTED;
    const bool ok = enqueueFrame(fb->buf, fb->len, eventId, uid, source);
    const size_t bytes = fb->len;
    esp_camera_fb_return(fb);

    if (ok) {
        lastEventId = eventId;
        Serial.printf("[CAM:%s] %s %u bytes eventId=%s source=%s (psram=%u backup=%u)\n",
                      CAM_GATE, offline ? "Backed up" : "Buffered",
                      unsigned(bytes), eventId.c_str(), source.c_str(),
                      unsigned(queueCount), unsigned(backupCount));
        publishCamStatus(offline ? "backed_up" : "queued", eventId, bytes);
    }
    return ok;
}

bool uploadRawFrame(const uint8_t* data, size_t len, const String& eventId,
                    const String& uid, const String& source, unsigned long capturedAt,
                    int& outHttpCode, String& outImageUrl) {
    outHttpCode = 0;
    outImageUrl = "";

    HTTPClient http;
    http.setConnectTimeout(CAM_UPLOAD_TIMEOUT_MS);
    http.setTimeout(CAM_UPLOAD_TIMEOUT_MS);
    if (!http.begin(BACKEND_UPLOAD_URL)) {
        Serial.printf("[CAM:%s] HTTP begin failed: %s\n", CAM_GATE, BACKEND_UPLOAD_URL);
        return false;
    }

    http.addHeader("Content-Type", "image/jpeg");
    http.addHeader("X-Camera-Gate", CAM_GATE);
    http.addHeader("X-Event-Id", eventId);
    http.addHeader("X-Trigger-Source", source);
    http.addHeader("X-Capture-Timestamp", String(capturedAt));
    if (uid.length() > 0) http.addHeader("X-Card-Uid", uid);
    if (CAM_API_KEY[0] != '\0') http.addHeader("X-Camera-Key", CAM_API_KEY);

    outHttpCode = http.POST(const_cast<uint8_t*>(data), len);
    const String resp = http.getString();
    if (outHttpCode < 0) {
        Serial.printf("[CAM:%s] HTTP POST failed code=%d reason=%s url=%s\n",
                      CAM_GATE, outHttpCode, HTTPClient::errorToString(outHttpCode).c_str(),
                      BACKEND_UPLOAD_URL);
    }
    http.end();

    if (outHttpCode == 200 || outHttpCode == 201) {
        JsonDocument doc;
        if (deserializeJson(doc, resp) == DeserializationError::Ok) {
            outImageUrl = doc["data"]["imageUrl"] | "";
        }
        return true;
    }
    return false;
}

void processUploadOldestBackup() {
    uint32_t seq = 0;
    if (!findOldestBackupSeq(seq)) {
        backupCount = 0;
        return;
    }

    String eventId, uid, source = "backup";
    unsigned long capturedAt = 0;
    File meta = LittleFS.open(backupPath(seq, "json"), FILE_READ);
    if (meta) {
        JsonDocument doc;
        if (deserializeJson(doc, meta) == DeserializationError::Ok) {
            eventId = doc["eventId"] | "";
            uid = doc["uid"] | "";
            source = doc["source"] | "backup";
            capturedAt = doc["capturedAt"] | 0UL;
        }
        meta.close();
    }

    File jpg = LittleFS.open(backupPath(seq, "jpg"), FILE_READ);
    if (!jpg || jpg.size() == 0) {
        if (jpg) jpg.close();
        removeBackupEntry(seq);
        if (backupCount > 0) --backupCount;
        return;
    }

    const size_t len = jpg.size();
    uint8_t* buf = allocBuffer(len);
    if (!buf) {
        jpg.close();
        Serial.printf("[CAM:%s] Out of memory reading backup seq=%lu\n",
                      CAM_GATE, (unsigned long)seq);
        return;
    }
    const size_t readLen = jpg.read(buf, len);
    jpg.close();
    if (readLen != len) {
        free(buf);
        removeBackupEntry(seq);
        if (backupCount > 0) --backupCount;
        return;
    }

    int httpCode = 0;
    String imageUrl;
    const bool ok = uploadRawFrame(buf, len, eventId, uid, source, capturedAt, httpCode, imageUrl);
    free(buf);

    if (ok) {
        removeBackupEntry(seq);
        if (backupCount > 0) --backupCount;
        lastUploadOk = true;
        lastImageUrl = imageUrl;
        lastUploadAttempt = 0; // Tiếp tục đẩy bù ngay ảnh kế tiếp.
        Serial.printf("[CAM:%s] Uploaded backup seq=%lu eventId=%s (%u bytes) HTTP=%d (backupQueued=%u)\n",
                      CAM_GATE, (unsigned long)seq, eventId.c_str(),
                      unsigned(len), httpCode, unsigned(backupCount));
        publishCamStatus("uploaded", eventId, len, imageUrl);
    } else {
        lastUploadOk = false;
        Serial.printf("[CAM:%s] Backup upload failed seq=%lu eventId=%s HTTP=%d (backupQueued=%u)\n",
                      CAM_GATE, (unsigned long)seq, eventId.c_str(),
                      httpCode, unsigned(backupCount));
        publishCamStatus("retry_pending", eventId, len);
    }
}

void processUploadQueue() {
    if (WiFi.status() != WL_CONNECTED) {
        if (queueCount > 0) flushPsramToBackup();
        return;
    }
    if (queueCount == 0 && backupCount == 0) return;
    if (lastUploadAttempt && millis() - lastUploadAttempt < CAM_RETRY_MS) return;
    lastUploadAttempt = millis();

    // Ưu tiên đẩy bù ảnh backup trong Flash theo đúng thứ tự FIFO trước.
    if (backupCount > 0) {
        processUploadOldestBackup();
        return;
    }

    CapturedFrame& frame = frameQueue[queueHead];
    ++frame.attempts;

    int httpCode = 0;
    String imageUrl;
    const bool ok = uploadRawFrame(frame.data, frame.len, frame.eventId,
                                   frame.uid, frame.source, frame.capturedAt,
                                   httpCode, imageUrl);

    if (ok) {
        const String eventId = frame.eventId;
        const size_t bytes = frame.len;
        lastUploadOk = true;
        lastImageUrl = imageUrl;

        releaseFrame(frame);
        queueHead = (queueHead + 1) % CAM_QUEUE_MAX;
        --queueCount;
        lastUploadAttempt = 0;

        Serial.printf("[CAM:%s] Uploaded eventId=%s (%u bytes) HTTP=%d url=%s (psram=%u backup=%u)\n",
                      CAM_GATE, eventId.c_str(), unsigned(bytes), httpCode,
                      imageUrl.c_str(), unsigned(queueCount), unsigned(backupCount));
        publishCamStatus("uploaded", eventId, bytes, imageUrl);
    } else {
        lastUploadOk = false;
        Serial.printf("[CAM:%s] Upload failed eventId=%s HTTP=%d attempt=%u -> backing up to Flash\n",
                      CAM_GATE, frame.eventId.c_str(), httpCode, frame.attempts);
        // Lỗi gửi lên server -> chuyển toàn bộ hàng đợi PSRAM xuống LittleFS để an toàn.
        if (littleFsReady) flushPsramToBackup();
        else publishCamStatus("retry_pending", frame.eventId, frame.len);
    }
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
    if (String(topic) != TOPIC_CAM_CAPTURE) return;
    JsonDocument doc;
    if (deserializeJson(doc, payload, length) != DeserializationError::Ok) return;

    const String gate = doc["gate"] | "";
    if (gate != CAM_GATE && gate != "all") return;

    pendingTrigger.active = true;
    pendingTrigger.eventId = doc["eventId"] | "";
    pendingTrigger.uid = doc["uid"] | "";
    pendingTrigger.source = doc["source"] | "mqtt";
}

void reconnectMQTT() {
    if (WiFi.status() != WL_CONNECTED) return;
    if (lastMqttAttempt && millis() - lastMqttAttempt < 3000) return;
    lastMqttAttempt = millis();
    if (mqttClient.connect(CAM_CLIENT_ID, MQTT_USER, MQTT_PASSWORD)) {
        mqttClient.subscribe(TOPIC_CAM_CAPTURE);
        Serial.printf("[CAM:%s] MQTT connected\n", CAM_GATE);
        publishCamStatus("online");
    } else {
        Serial.printf("[CAM:%s] MQTT connect failed rc=%d\n", CAM_GATE, mqttClient.state());
    }
}

bool checkApiKey() {
    if (CAM_API_KEY[0] == '\0') return true;
    return server.hasHeader("X-Camera-Key") && server.header("X-Camera-Key") == CAM_API_KEY;
}

void setupHttpServer() {
    static const char* headerKeys[] = {"X-Camera-Key"};
    server.collectHeaders(headerKeys, 1);

    server.on("/health", HTTP_GET, []() {
        JsonDocument doc;
        doc["gate"] = CAM_GATE;
        doc["cameraReady"] = cameraReady;
        doc["ip"] = WiFi.localIP().toString();
        doc["rssi"] = WiFi.RSSI();
        doc["queued"] = queueCount + backupCount;
        doc["psramQueued"] = queueCount;
        doc["backupQueued"] = backupCount;
        doc["backupReady"] = littleFsReady;
        doc["backupFreeBytes"] = backupFreeBytes();
        doc["lastEventId"] = lastEventId;
        doc["lastUploadOk"] = lastUploadOk;
        doc["lastImageUrl"] = lastImageUrl;
        doc["uptime"] = millis() / 1000;
        String out;
        serializeJson(doc, out);
        server.send(200, "application/json", out);
    });

    server.on("/capture", HTTP_POST, []() {
        if (!checkApiKey()) {
            server.send(401, "application/json", "{\"success\":false,\"message\":\"Unauthorized\"}");
            return;
        }
        String eventId, uid, source = "lan_http";
        if (server.hasArg("plain") && server.arg("plain").length() > 0) {
            JsonDocument doc;
            if (deserializeJson(doc, server.arg("plain")) == DeserializationError::Ok) {
                eventId = doc["eventId"] | "";
                uid = doc["uid"] | "";
                source = doc["source"] | "lan_http";
            }
        }
        const bool ok = captureToQueue(eventId, uid, source);
        JsonDocument resp;
        resp["success"] = ok;
        resp["gate"] = CAM_GATE;
        resp["eventId"] = lastEventId;
        resp["queued"] = queueCount + backupCount;
        resp["psramQueued"] = queueCount;
        resp["backupQueued"] = backupCount;
        String out;
        serializeJson(resp, out);
        server.send(ok ? 202 : 500, "application/json", out);
    });

    server.on("/snapshot", HTTP_GET, []() {
        if (!cameraReady) {
            server.send(503, "text/plain", "Camera not ready");
            return;
        }
        camera_fb_t* fb = esp_camera_fb_get();
        if (!fb) {
            server.send(500, "text/plain", "Capture failed");
            return;
        }
        server.setContentLength(fb->len);
        server.send(200, "image/jpeg", "");
        server.client().write(fb->buf, fb->len);
        esp_camera_fb_return(fb);
    });

    server.begin();
    Serial.printf("[CAM:%s] LAN HTTP server started on port 80\n", CAM_GATE);
}

void setup() {
    Serial.begin(115200);
    delay(200);
    Serial.printf("[ESP32-S3 CAM] gate=%s Flash=%u MB PSRAM=%u MB\n",
                  CAM_GATE, ESP.getFlashChipSize() / 1048576, ESP.getPsramSize() / 1048576);

    initBackupStorage();
    cameraReady = initCamera();

#if CAM_USE_STATIC_IP
    WiFi.config(IPAddress(CAM_LOCAL_IP), IPAddress(CAM_GATEWAY_IP),
                IPAddress(CAM_SUBNET_MASK), IPAddress(CAM_DNS_IP));
#endif
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 10000) {
        delay(250);
    }
    lastWifiStatus = WiFi.status();
    Serial.printf("[CAM:%s] WiFi=%s status=%d SSID=%s IP=%s RSSI=%d\n", CAM_GATE,
                  lastWifiStatus == WL_CONNECTED ? "up" : "down",
                  static_cast<int>(lastWifiStatus), WIFI_SSID,
                  WiFi.localIP().toString().c_str(),
                  lastWifiStatus == WL_CONNECTED ? WiFi.RSSI() : 0);

    mqttClient.setBufferSize(512);
    mqttClient.setServer(MQTT_SERVER, MQTT_PORT);
    mqttClient.setCallback(mqttCallback);
    setupHttpServer();
}

void loop() {
    server.handleClient();

    const wl_status_t wifiStatus = WiFi.status();
    if (wifiStatus != lastWifiStatus) {
        lastWifiStatus = wifiStatus;
        Serial.printf("[CAM:%s] WiFi status=%d IP=%s\n", CAM_GATE,
                      static_cast<int>(wifiStatus), WiFi.localIP().toString().c_str());
    }
    if (wifiStatus == WL_CONNECTED) {
        if (!mqttClient.connected()) reconnectMQTT();
        else mqttClient.loop();
    } else if (!lastWifiRetry || millis() - lastWifiRetry >= 10000) {
        lastWifiRetry = millis();
        Serial.printf("[CAM:%s] WiFi reconnect attempt SSID=%s status=%d\n",
                      CAM_GATE, WIFI_SSID, static_cast<int>(wifiStatus));
        WiFi.disconnect(false, false);
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }

    if (pendingTrigger.active) {
        pendingTrigger.active = false;
        captureToQueue(pendingTrigger.eventId, pendingTrigger.uid, pendingTrigger.source);
    }

    processUploadQueue();

    if (millis() - lastHeartbeat >= CAM_HEARTBEAT_MS) {
        lastHeartbeat = millis();
        publishCamStatus("heartbeat");
    }

    delay(5);
}
