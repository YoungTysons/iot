# Đề Cương Báo Cáo Bài Tập Lớn & Chuẩn Giao Thức Hệ Thống

## 1. Cấu trúc cuốn Báo cáo Word (5 Chương chuẩn)
- **Chương 1: Tổng quan đề tài**
  - Bài toán bảo quản chuỗi cung ứng lạnh (thực phẩm đông lạnh, vắc-xin, dược phẩm).
  - Các rủi ro thực tế tại kho lạnh: hỏng lốc máy nén, nhân viên quên đóng cửa kho, mất điện/mất kết nối.
  - Mục tiêu và phạm vi đề tài.
- **Chương 2: Cơ sở lý thuyết**
  - Tổng quan kiến trúc hệ thống IoT 4 tầng.
  - Vi điều khiển ESP32, cảm biến nhiệt ẩm dải âm DHT22 / đầu dò DS18B20.
  - Giao thức truyền thông MQTT (Publish/Subscribe, QoS, Retained Message, Last Will and Testament).
- **Chương 3: Phân tích và Thiết kế hệ thống**
  - Sơ đồ khối toàn hệ thống.
  - Thiết kế mạch phần cứng (Sơ đồ đấu nối trên Wokwi).
  - Lưu đồ thuật toán Firmware ESP32 (logic trễ nhiệt Hysteresis & trễ chống báo động giả).
  - Thiết kế MQTT Topics và lược đồ cơ sở dữ liệu SQLite.
- **Chương 4: Triển khai, Mô phỏng và Đánh giá kết quả**
  - Kết quả mô phỏng mạch trên Wokwi trong các kịch bản vận hành.
  - Giao diện Web Dashboard giám sát & điều khiển 2 chiều.
  - Thử nghiệm cảnh báo sự cố qua Telegram Bot.
- **Chương 5: Kết luận và Hướng phát triển**
  - Đánh giá ưu/nhược điểm.
  - Hướng mở rộng: Bổ sung nguồn dự phòng UPS, truyền thông LoRa cho cụm kho diện tích lớn, tích hợp AI dự đoán hỏng lốc làm lạnh sớm.

---

## 2. Đặc tả Bản tin MQTT của Hệ thống

- **MQTT Broker:** `broker.emqx.io` (TCP Port `1883`)

### a) Bản tin Dữ liệu Cảm biến (`Publish` từ ESP32 mỗi 3 giây)
- **Topic:** `btl_iot_kholanh_2026/kho1/telemetry`
- **Payload mẫu:**
```json
{
  "warehouseId": "KHO_DONG_01",
  "temp": -18.5,
  "humidity": 82.0,
  "doorOpen": false,
  "doorOpenSec": 0,
  "compressorOn": false,
  "compressorMode": "auto",
  "alarm": false,
  "alarmReason": "NORMAL",
  "tempMin": -22.0,
  "tempMax": -16.0,
  "tempAlarm": -10.0
}
```

### b) Bản tin Trạng thái Kết nối Thiết bị (MQTT Last Will & Retained)
- **Topic:** `btl_iot_kholanh_2026/kho1/status`
- **Payload:** `{"online": true}` hoặc `{"online": false}`

### c) Bản tin Điều khiển Từ xa (`Publish` từ Web Server xuống ESP32)
- **Topic:** `btl_iot_kholanh_2026/kho1/command`
- **Payload mẫu:**
```json
{
  "tempMin": -22.0,
  "tempMax": -16.0,
  "tempAlarm": -10.0,
  "compressorMode": "auto",
  "muteBuzzer": false
}
```
