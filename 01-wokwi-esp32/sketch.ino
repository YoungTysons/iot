/*
 * BÀI TẬP LỚN: HỆ THỐNG GIÁM SÁT NHIỆT ĐỘ KHO LẠNH IOT
 * Vi điều khiển: ESP32 (Mô phỏng trên Wokwi)
 * Chức năng:
 *  1. Đọc nhiệt độ âm & độ ẩm kho lạnh (DHT22) + trạng thái cửa kho (Slide Switch).
 *  2. Tự động đóng/ngắt Relay máy nén dàn lạnh theo dải nhiệt cài đặt (có Hysteresis).
 *  3. Chống báo động giả: Chỉ hú còi khi quá nhiệt hoặc mở cửa vượt thời gian cho phép.
 *  4. Hiển thị trực tiếp lên LCD 16x2 ngoài cửa kho (vẫn chạy độc lập nếu mất Wi-Fi).
 *  5. Truyền nhận dữ liệu 2 chiều qua MQTT (kèm Last Will báo mất điện/mất kết nối).
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoJson.h>
#include "DHTesp.h"

// ==================== 1. CẤU HÌNH CHÂN GPIO ====================
const int DHT_PIN       = 15; // Cảm biến nhiệt độ & độ ẩm kho lạnh
const int DOOR_PIN      = 13; // Cảm biến từ cửa kho (LOW = Đóng, HIGH = Mở)
const int BUZZER_PIN    = 25; // Còi hú báo động tại chỗ
const int RELAY_PIN     = 26; // Relay điều khiển máy nén dàn lạnh
const int ALARM_LED_PIN = 27; // Đèn đỏ báo động sự cố

// ==================== 2. CẤU HÌNH WIFI & MQTT ====================
const char* WIFI_SSID   = "Wokwi-GUEST";
const char* WIFI_PASS   = "";

const char* MQTT_BROKER = "broker.emqx.io";
const int   MQTT_PORT   = 1883;

// Đổi chuỗi định danh bên dưới thành mã sinh viên/nhóm để không trùng với người khác
const char* TOPIC_TELEMETRY = "btl_iot_kholanh_2026/kho1/telemetry";
const char* TOPIC_STATUS    = "btl_iot_kholanh_2026/kho1/status";
const char* TOPIC_COMMAND   = "btl_iot_kholanh_2026/kho1/command";

// ==================== 3. THÔNG SỐ VẬN HÀNH KHO ĐÔNG ====================
float tempMin            = -22.0; // Đạt ngưỡng này thì ngắt dàn lạnh nghỉ
float tempMax            = -16.0; // Cao hơn ngưỡng này thì bật dàn lạnh
float tempAlarmThreshold = -10.0; // Ngưỡng nguy hiểm (hỏng lốc / mất nhiệt)

// Thời gian trễ chống báo động giả (đặt 10 giây để tiện demo; thực tế 180-300 giây)
const unsigned long TEMP_ALARM_DELAY_MS = 10000;
const unsigned long DOOR_ALARM_DELAY_MS = 10000;

// Chế độ điều khiển dàn lạnh: "auto", "on", "off"
String compressorMode = "auto";
bool muteBuzzer       = false;

// ==================== 4. BIẾN TRẠNG THÁI HỆ THỐNG ====================
DHTesp dht;
LiquidCrystal_I2C lcd(0x27, 16, 2);
WiFiClient espClient;
PubSubClient mqttClient(espClient);

float currentTemp     = -18.5;
float currentHum      = 80.0;
bool  doorOpen        = false;
bool  compressorOn    = false;
bool  alarmActive     = false;
String alarmReason    = "NORMAL";

unsigned long doorOpenedSince   = 0;
unsigned long overTempSince     = 0;
unsigned long lastSensorReadMs  = 0;
unsigned long lastMqttPublishMs = 0;
unsigned long lastMqttRetryMs   = 0;
bool sirenHighTone              = false;

// ==================== HÀM NHẬN LỆNH TỪ WEB DASHBOARD ====================
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String message;
  for (unsigned int i = 0; i < length; i++) {
    message += (char)payload[i];
  }
  Serial.println("[MQTT Nhận lệnh] " + message);

#if ARDUINOJSON_VERSION_MAJOR >= 7
  JsonDocument doc;
#else
  StaticJsonDocument<512> doc;
#endif

  DeserializationError err = deserializeJson(doc, message);
  if (err) {
    Serial.println("[Lỗi JSON] Không đọc được gói lệnh!");
    return;
  }

  if (!doc["tempMin"].isNull())        tempMin = doc["tempMin"].as<float>();
  if (!doc["tempMax"].isNull())        tempMax = doc["tempMax"].as<float>();
  if (!doc["tempAlarm"].isNull())      tempAlarmThreshold = doc["tempAlarm"].as<float>();
  if (!doc["compressorMode"].isNull()) compressorMode = doc["compressorMode"].as<String>();
  if (!doc["muteBuzzer"].isNull())     muteBuzzer = doc["muteBuzzer"].as<bool>();

  Serial.printf("[Cập nhật] Ngưỡng làm lạnh: %.1fC -> %.1fC | Báo động: > %.1fC | Mode: %s\n",
                tempMin, tempMax, tempAlarmThreshold, compressorMode.c_str());
}

// ==================== KẾT NỐI MQTT KHÔNG GÂY TREO MẠCH ====================
void ensureMqttConnected() {
  if (WiFi.status() != WL_CONNECTED || mqttClient.connected()) return;

  unsigned long now = millis();
  if (now - lastMqttRetryMs < 5000) return;
  lastMqttRetryMs = now;

  String clientId = "ESP32-KhoLanh1-" + String(random(1000, 9999));
  Serial.print("[MQTT] Đang kết nối tới Broker... ");

  // Đăng ký Last Will (LWT): Nếu ESP32 mất điện, Broker tự báo offline
  if (mqttClient.connect(clientId.c_str(), TOPIC_STATUS, 1, true, "{\"online\":false}")) {
    Serial.println("Thành công!");
    mqttClient.publish(TOPIC_STATUS, "{\"online\":true}", true);
    mqttClient.subscribe(TOPIC_COMMAND);
  } else {
    Serial.printf("Thất bại (rc=%d), mạch vẫn tự vận hành Offline.\n", mqttClient.state());
  }
}

// ==================== XỬ LÝ LOGIC ĐIỀU KHIỂN & CẢNH BÁO ====================
void evaluateColdStorageLogic() {
  unsigned long now = millis();

  // 1. Theo dõi thời gian mở cửa kho
  if (doorOpen) {
    if (doorOpenedSince == 0) doorOpenedSince = now;
  } else {
    doorOpenedSince = 0;
  }

  // 2. Theo dõi thời gian quá nhiệt liên tục
  if (currentTemp > tempAlarmThreshold) {
    if (overTempSince == 0) overTempSince = now;
  } else {
    overTempSince = 0;
  }

  // 3. Điều khiển Relay máy nén dàn lạnh (có trễ nhiệt Hysteresis bảo vệ lốc)
  if (compressorMode == "on") {
    compressorOn = true;
  } else if (compressorMode == "off") {
    compressorOn = false;
  } else {
    if (currentTemp >= tempMax) {
      compressorOn = true;
    } else if (currentTemp <= tempMin) {
      compressorOn = false;
    }
  }
  digitalWrite(RELAY_PIN, compressorOn ? HIGH : LOW);

  // 4. Xác định cảnh báo sự cố (chỉ báo khi vượt thời gian trễ)
  bool doorTooLong = (doorOpen && (now - doorOpenedSince >= DOOR_ALARM_DELAY_MS));
  bool tempTooHigh = (overTempSince > 0 && (now - overTempSince >= TEMP_ALARM_DELAY_MS));

  if (tempTooHigh && doorTooLong) {
    alarmActive = true;
    alarmReason = "QUA_NHIET_VA_MO_CUA";
  } else if (tempTooHigh) {
    alarmActive = true;
    alarmReason = "QUA_NHIET_KHO_LANH";
  } else if (doorTooLong) {
    alarmActive = true;
    alarmReason = "QUEN_DONG_CUA_KHO";
  } else {
    alarmActive = false;
    alarmReason = "NORMAL";
    muteBuzzer  = false; // Tự động bật lại còi cho lần sự cố tiếp theo
  }

  // 5. Kích hoạt đèn cảnh báo & còi hú tại chỗ
  digitalWrite(ALARM_LED_PIN, alarmActive ? HIGH : LOW);
  if (alarmActive && !muteBuzzer) {
    sirenHighTone = !sirenHighTone;
    tone(BUZZER_PIN, sirenHighTone ? 1800 : 1200);
  } else {
    noTone(BUZZER_PIN);
  }
}

// ==================== HIỂN THỊ MÀN HÌNH LCD NGOÀI CỬA KHO ====================
void updateLcdDisplay() {
  char line0[17];
  char line1[17];

  // Dòng 1: Nhiệt độ & Độ ẩm (VD: "T:-18.5C H:82% ")
  snprintf(line0, sizeof(line0), "T:%5.1fC H:%2.0f%%  ", currentTemp, currentHum);

  // Dòng 2: Trạng thái cửa, dàn lạnh hoặc cảnh báo
  if (alarmActive) {
    if (alarmReason == "QUEN_DONG_CUA_KHO") {
      snprintf(line1, sizeof(line1), "!DONG CUA NGAY! ");
    } else {
      snprintf(line1, sizeof(line1), "!BAO DONG NHIET!");
    }
  } else {
    snprintf(line1, sizeof(line1), "Cua:%s Loc:%s",
             doorOpen ? "MO  " : "DONG",
             compressorOn ? "ON " : "OFF");
  }

  lcd.setCursor(0, 0);
  lcd.print(line0);
  lcd.setCursor(0, 1);
  lcd.print(line1);
}

// ==================== GỬI BẢN TIN JSON LÊN MQTT ====================
void publishTelemetry() {
  if (!mqttClient.connected()) return;

#if ARDUINOJSON_VERSION_MAJOR >= 7
  JsonDocument doc;
#else
  StaticJsonDocument<512> doc;
#endif

  unsigned long doorOpenSec = doorOpen ? (millis() - doorOpenedSince) / 1000 : 0;

  doc["warehouseId"]    = "KHO_DONG_01";
  doc["temp"]           = serialized(String(currentTemp, 1));
  doc["humidity"]       = serialized(String(currentHum, 1));
  doc["doorOpen"]       = doorOpen;
  doc["doorOpenSec"]    = doorOpenSec;
  doc["compressorOn"]   = compressorOn;
  doc["compressorMode"] = compressorMode;
  doc["alarm"]          = alarmActive;
  doc["alarmReason"]    = alarmReason;
  doc["tempMin"]        = tempMin;
  doc["tempMax"]        = tempMax;
  doc["tempAlarm"]      = tempAlarmThreshold;

  char buffer[512];
  serializeJson(doc, buffer);
  mqttClient.publish(TOPIC_TELEMETRY, buffer);
  Serial.println(String("[MQTT Gửi] ") + buffer);
}

// ==================== KHỞI TẠO HỆ THỐNG ====================
void setup() {
  Serial.begin(115200);
  pinMode(DOOR_PIN, INPUT);
  pinMode(RELAY_PIN, OUTPUT);
  pinMode(ALARM_LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);

  dht.setup(DHT_PIN, DHTesp::DHT22);

  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("KHO LANH IOT...");
  lcd.setCursor(0, 1);
  lcd.print("Dang khoi dong!");

  // Kết nối Wi-Fi ảo của Wokwi (chờ tối đa 6 giây để không chặn mạch nếu mất mạng)
  WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  Serial.print("[WiFi] Đang kết nối Wokwi-GUEST");
  unsigned long startWait = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startWait < 6000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " Đã kết nối!" : " Chạy chế độ Offline!");

  mqttClient.setServer(MQTT_BROKER, MQTT_PORT);
  mqttClient.setKeepAlive(60); // Giữ kết nối 60s để không bị ngắt khi trình duyệt ẩn tab
  mqttClient.setBufferSize(512);
  mqttClient.setCallback(onMqttMessage);
}

unsigned long lastWifiRetryMs = 0;

// ==================== VÒNG LẶP CHÍNH ====================
void loop() {
  unsigned long now = millis();

  // Tự động kết nối lại Wi-Fi nền nếu mạng ảo Wokwi chập chờn
  if (WiFi.status() != WL_CONNECTED && now - lastWifiRetryMs >= 10000) {
    lastWifiRetryMs = now;
    WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  }

  ensureMqttConnected();
  mqttClient.loop();

  // Đọc cảm biến & cập nhật điều khiển mỗi 1 giây
  if (now - lastSensorReadMs >= 1000) {
    lastSensorReadMs = now;

    TempAndHumidity data = dht.getTempAndHumidity();
    if (!isnan(data.temperature) && !isnan(data.humidity)) {
      currentTemp = data.temperature;
      currentHum  = data.humidity;
    }
    doorOpen = (digitalRead(DOOR_PIN) == HIGH);

    evaluateColdStorageLogic();
    updateLcdDisplay();
  }

  // Gửi dữ liệu lên Server mỗi 3 giây
  if (now - lastMqttPublishMs >= 3000) {
    lastMqttPublishMs = now;
    publishTelemetry();
  }
}
