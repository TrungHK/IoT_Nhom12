// ESP32-CAM chụp biển số ở một cổng (vào hoặc ra)
//   - Báo còn sống qua MQTT <prefix>/camera/status mỗi 15 giây
//   - Nhận lệnh chụp <prefix>/cmd/capture { gate, requestId } khi có xe quẹt thẻ hợp lệ
//   - Chụp JPEG, gửi lên backend: POST <BACKEND_URL>/api/camera/<gate>/snapshot?requestId=...
// Việc đọc biển số (OCR) và so sánh biển vào/ra do backend + ocr-service làm.
#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include "camera_config.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Chua co include/secrets.h: chep include/secrets.example.h thanh secrets.h roi dien Wi-Fi va khoa camera"
#endif

// Chân camera OV2640 của board AI-Thinker ESP32-CAM
#define PWDN_GPIO_NUM   32
#define RESET_GPIO_NUM  -1
#define XCLK_GPIO_NUM   0
#define SIOD_GPIO_NUM   26
#define SIOC_GPIO_NUM   27
#define Y9_GPIO_NUM     35
#define Y8_GPIO_NUM     34
#define Y7_GPIO_NUM     39
#define Y6_GPIO_NUM     36
#define Y5_GPIO_NUM     21
#define Y4_GPIO_NUM     19
#define Y3_GPIO_NUM     18
#define Y2_GPIO_NUM     5
#define VSYNC_GPIO_NUM  25
#define HREF_GPIO_NUM   23
#define PCLK_GPIO_NUM   22
#define FLASH_LED_PIN   4

WiFiClient mqttNet;
PubSubClient mqtt(mqttNet);

const String topicCapture = String(TOPIC_PREFIX) + "/cmd/capture";
const String topicStatus = String(TOPIC_PREFIX) + "/camera/status";

unsigned long lastHeartbeat = 0;
bool captureRequested = false;
String requestId;
SemaphoreHandle_t cameraMutex = NULL;
httpd_handle_t streamServer = NULL;

bool initCamera() {
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = CAMERA_FRAME_SIZE;
  config.jpeg_quality = CAMERA_JPEG_QUALITY;
  config.fb_count = psramFound() ? 2 : 1;
  config.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  config.grab_mode = CAMERA_GRAB_LATEST; // luôn lấy khung hình mới nhất, không lấy ảnh cũ trong bộ đệm

  if (esp_camera_init(&config) != ESP_OK) return false;
  sensor_t *sensor = esp_camera_sensor_get();
  sensor->set_vflip(sensor, CAMERA_VFLIP);
  sensor->set_hmirror(sensor, CAMERA_HMIRROR);
  return true;
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Dang ket noi Wi-Fi %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " OK, IP " + WiFi.localIP().toString() : " that bai, thu lai sau");
}

void sendHeartbeat() {
  JsonDocument doc;
  doc["gate"] = CAMERA_GATE;
  doc["ipAddress"] = WiFi.localIP().toString();
  doc["wifiRssi"] = WiFi.RSSI();
  doc["uptime"] = millis() / 1000;
  doc["streamPort"] = STREAM_PORT;
  char payload[192];
  serializeJson(doc, payload);
  mqtt.publish(topicStatus.c_str(), payload);
  lastHeartbeat = millis();
}

// Luồng MJPEG: GET http://<ip>:81/stream (backend proxy về web để nhiều trình duyệt cùng xem)
static esp_err_t streamHandler(httpd_req_t *req) {
  static const char *CONTENT_TYPE = "multipart/x-mixed-replace;boundary=frame";
  static const char *PART_HEADER = "\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

  httpd_resp_set_type(req, CONTENT_TYPE);
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-cache");

  char headerBuf[96];
  while (true) {
    if (captureRequested) {
      vTaskDelay(pdMS_TO_TICKS(50)); // nhường camera cho lệnh chụp OCR
      continue;
    }
    if (xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(1000)) != pdTRUE) continue;
    camera_fb_t *frame = esp_camera_fb_get();
    if (!frame) {
      xSemaphoreGive(cameraMutex);
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }
    int headerLen = snprintf(headerBuf, sizeof(headerBuf), PART_HEADER, frame->len);
    esp_err_t res = httpd_resp_send_chunk(req, headerBuf, headerLen);
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, (const char *)frame->buf, frame->len);
    esp_camera_fb_return(frame);
    xSemaphoreGive(cameraMutex);

    if (res != ESP_OK) break; // client đã đóng kết nối
    vTaskDelay(pdMS_TO_TICKS(STREAM_FRAME_DELAY_MS));
  }
  return ESP_OK;
}

void startStreamServer() {
  if (streamServer) return;
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = STREAM_PORT;
  config.ctrl_port = STREAM_PORT + 1;
  config.max_open_sockets = 2;
  httpd_uri_t streamUri = { .uri = "/stream", .method = HTTP_GET, .handler = streamHandler, .user_ctx = NULL };
  if (httpd_start(&streamServer, &config) == ESP_OK) {
    httpd_register_uri_handler(streamServer, &streamUri);
    Serial.printf("MJPEG stream san sang: http://%s:%d/stream\n", WiFi.localIP().toString().c_str(), STREAM_PORT);
  }
}

// Lệnh chụp: chỉ đánh dấu, việc chụp + gửi HTTP làm trong loop() cho khỏi chặn MQTT
void onMqttMessage(char *topic, byte *payload, unsigned int length) {
  JsonDocument doc;
  if (deserializeJson(doc, payload, length)) return;
  if (String(doc["gate"] | "") != CAMERA_GATE) return; // lệnh cho camera cổng kia
  requestId = String(doc["requestId"] | "");
  captureRequested = true;
}

void connectMqtt() {
  static unsigned long lastTry = 0;
  if (mqtt.connected() || (lastTry && millis() - lastTry < 3000)) return; // thử lại mỗi 3 giây
  lastTry = millis();
  String clientId = String("ESP32CAM_") + CAMERA_GATE + "_" + String((uint32_t)ESP.getEfuseMac(), HEX);
  Serial.print("Dang ket noi MQTT... ");
  bool ok = strlen(MQTT_USER) ? mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASSWORD) : mqtt.connect(clientId.c_str());
  if (ok) {
    Serial.println("OK");
    mqtt.subscribe(topicCapture.c_str());
    sendHeartbeat();
  } else {
    Serial.printf("loi %d\n", mqtt.state());
  }
}

void captureAndUpload() {
  if (xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(2000)) != pdTRUE) {
    Serial.println("Camera dang ban stream, bo qua luot chup");
    return;
  }
  if (USE_FLASH) {
    digitalWrite(FLASH_LED_PIN, HIGH);
    delay(150);
  }
  // Bỏ 1 khung hình để camera kịp chỉnh sáng (nhất là khi vừa bật flash)
  camera_fb_t *frame = esp_camera_fb_get();
  if (frame) esp_camera_fb_return(frame);
  frame = esp_camera_fb_get();
  digitalWrite(FLASH_LED_PIN, LOW);
  if (!frame) {
    xSemaphoreGive(cameraMutex);
    Serial.println("Chup anh loi");
    return;
  }

  HTTPClient http;
  String url = String(BACKEND_URL) + "/api/camera/" + CAMERA_GATE + "/snapshot?requestId=" + requestId;
  http.begin(url);
  http.setTimeout(5000);
  http.addHeader("Content-Type", "image/jpeg");
  http.addHeader("X-Camera-Key", CAMERA_API_KEY);
  int status = http.POST(frame->buf, frame->len);
  Serial.printf("Gui anh %u byte -> HTTP %d\n", frame->len, status);
  http.end();
  esp_camera_fb_return(frame);
  xSemaphoreGive(cameraMutex);
}

void setup() {
  Serial.begin(115200);
  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);
  cameraMutex = xSemaphoreCreateMutex();
  if (!initCamera()) {
    Serial.println("Khong khoi dong duoc camera, kiem tra day cap camera. Khoi dong lai sau 5 giay...");
    delay(5000);
    ESP.restart();
  }
  connectWiFi();
  if (WiFi.status() == WL_CONNECTED) startStreamServer();
  mqtt.setServer(MQTT_SERVER, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  Serial.printf("ESP32-CAM cong %s san sang, gui anh toi %s\n", CAMERA_GATE, BACKEND_URL);
}

void loop() {
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) {
    delay(1000);
    return;
  }
  if (!streamServer) startStreamServer();
  connectMqtt();
  mqtt.loop();

  if (captureRequested) {
    captureRequested = false;
    captureAndUpload();
  }
  if (mqtt.connected() && millis() - lastHeartbeat > HEARTBEAT_INTERVAL) sendHeartbeat();
}
