# Chặng 3: Giao diện Web Dashboard Giám Sát Kho Lạnh

Thư mục này chứa giao diện người dùng (Frontend):
- Hiển thị thông số thời gian thực: Nhiệt độ âm, Độ ẩm, Trạng thái cửa (Đóng/Mở), Trạng thái máy nén dàn lạnh, Trạng thái kết nối Online/Offline (nhờ MQTT Last Will).
- Biểu đồ đường (Chart.js) theo dõi biến thiên nhiệt độ kho lạnh.
- Bảng điều khiển từ xa: Cài đặt ngưỡng `tempMin`, `tempMax`, `tempAlarm`, bật/tắt cưỡng bức dàn lạnh và tắt còi báo động gửi ngược xuống ESP32 trên Wokwi.
- Xuất lịch sử nhiệt độ ra file `.csv` phục vụ kiểm định an toàn thực phẩm.
