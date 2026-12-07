# Hệ Thống Giám Sát Nhiệt Độ Kho Lạnh IoT (Bài Tập Lớn)

Dự án mô phỏng hoàn chỉnh theo kiến trúc IoT 4 tầng sử dụng **ESP32 (Wokwi)** + **MQTT (EMQX)** + **Backend Node.js & SQLite** + **Web Dashboard** + **Cảnh báo Telegram**.

---

## Cấu trúc thư mục dự án

```text
iot-kholanh/
├── CHAY_SERVER.bat        # Click đúp để bật ngay Server + mở trình duyệt Web Dashboard
├── 01-wokwi-esp32/        # [Chặng 1 & 2] Mạch mô phỏng ESP32 trên Wokwi
│   ├── sketch.ino         # Code C++ điều khiển kho lạnh, đọc cảm biến, LCD, còi, Relay & MQTT
│   ├── diagram.json       # Sơ đồ nối dây tự động cho Wokwi
│   └── libraries.txt      # Danh sách thư viện cần nạp trên Wokwi
├── 02-backend-server/     # [Chặng 3 & 4] Server Node.js nhận MQTT, lưu SQLite & gửi Telegram
│   ├── server.js          # HTTP + WebSocket + MQTT Client xử lý sự cố thời gian thực
│   ├── db.js              # Cơ sở dữ liệu SQLite (tự tạo file data/cold_storage.sqlite)
│   └── telegram.js        # Module bắn cảnh báo khẩn cấp qua Telegram Bot API
├── 03-web-dashboard/      # [Chặng 3] Giao diện Web theo dõi realtime, biểu đồ & điều khiển 2 chiều
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── 04-bao-cao-docs/       # Đề cương 5 chương & chuẩn bản tin JSON MQTT
    └── de-cuong-bao-cao.md
```

---

## Cách chạy toàn bộ hệ thống (2 bước)

### Bước 1: Bật mạch mô phỏng trên Wokwi
1. Mở project của bạn trên **https://wokwi.com** và bấm nút **Play (màu xanh lá)** để mạch ESP32 bắt đầu gửi dữ liệu lên MQTT Broker.

### Bước 2: Bật Web Server & Dashboard trên máy tính
- **Cách 1 (Nhanh nhất):** Nháy đúp chuột vào file **`CHAY_SERVER.bat`**.
- **Cách 2 (Chạy bằng dòng lệnh):**
  ```powershell
  cd 02-backend-server
  npm start
  ```
- Mở trình duyệt truy cập: **http://localhost:3000**

---

## Bảng đấu nối chân linh kiện (ESP32 DevKitC V4)

| Linh kiện | Vai trò trong Kho lạnh | Chân nối trên ESP32 |
| :--- | :--- | :--- |
| **DHT22** | Đo nhiệt độ âm (-40°C ~ 80°C) & độ ẩm kho | `GPIO 15` (VCC -> 3V3) |
| **Slide Switch** | Cảm biến từ phát hiện Mở / Đóng cửa kho | `GPIO 13` (LOW: Đóng, HIGH: Mở) |
| **LCD 16x2 (I2C)** | Bảng hiển thị thông số treo ngoài cửa kho | `SDA -> GPIO 21`, `SCL -> GPIO 22` |
| **Relay + LED Xanh** | Đóng/ngắt lốc máy nén dàn lạnh | `GPIO 26` |
| **Buzzer (Còi)** | Hú còi cảnh báo tại chỗ khi có sự cố | `GPIO 25` |
| **LED Đỏ** | Đèn chớp cảnh báo sự cố kho lạnh | `GPIO 27` |
