# Chặng 3 & 4: Backend Server (Node.js + SQLite + MQTT + Telegram Bot)

Thư mục này dành cho phần Server xử lý trung tâm trên máy tính của bạn:
- Kết nối MQTT Broker (`broker.emqx.io`) nhận dữ liệu từ mạch Wokwi (`01-wokwi-esp32`).
- Lưu lịch sử nhiệt độ, độ ẩm và nhật ký sự cố vào cơ sở dữ liệu `SQLite` (tích hợp sẵn trong Node.js v22).
- Đẩy dữ liệu thời gian thực lên giao diện `03-web-dashboard`.
- Bắn tin nhắn cảnh báo tự động qua **Telegram Bot** khi quá nhiệt hoặc quên đóng cửa kho.
