// ==================== KHỞI TẠO BIỂU ĐỒ CHART.JS ====================
let tempChart = null;
const MAX_POINTS = 40;
const chartLabels = [];
const chartTemps = [];
const chartThresholds = [];

function initChart() {
  if (typeof Chart === 'undefined') return;
  const ctx = document.getElementById('tempChart').getContext('2d');

  tempChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: chartLabels,
      datasets: [
        {
          label: 'Nhiệt độ Kho lạnh (°C)',
          data: chartTemps,
          borderColor: '#38bdf8',
          backgroundColor: 'rgba(56, 189, 248, 0.12)',
          borderWidth: 2.5,
          pointRadius: 2.5,
          tension: 0.3,
          fill: true
        },
        {
          label: 'Ngưỡng Báo động (°C)',
          data: chartThresholds,
          borderColor: '#ef4444',
          borderWidth: 1.8,
          borderDash: [6, 6],
          pointRadius: 0,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      plugins: {
        legend: {
          labels: { color: '#cbd5e1', font: { size: 12 } }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', maxTicksLimit: 10 },
          grid: { color: 'rgba(148, 163, 184, 0.08)' }
        },
        y: {
          ticks: {
            color: '#94a3b8',
            callback: (val) => `${val}°C`
          },
          grid: { color: 'rgba(148, 163, 184, 0.1)' }
        }
      }
    }
  });
}

function pushChartPoint(isoTime, temp, threshold) {
  const timeLabel = isoTime
    ? new Date(isoTime).toLocaleTimeString('vi-VN', { hour12: false })
    : new Date().toLocaleTimeString('vi-VN', { hour12: false });

  chartLabels.push(timeLabel);
  chartTemps.push(Number(temp));
  chartThresholds.push(Number(threshold));

  if (chartLabels.length > MAX_POINTS) {
    chartLabels.shift();
    chartTemps.shift();
    chartThresholds.shift();
  }

  if (tempChart) tempChart.update();
}

// ==================== CẬP NHẬT GIAO DIỆN ====================
let formInitialized = false;

function updateConnectionBadges({ mqttConnected, deviceOnline }) {
  const mqttBadge = document.getElementById('mqttBadge');
  const mqttText = document.getElementById('mqttStatusText');
  mqttBadge.className = `badge ${mqttConnected ? 'online' : 'offline'}`;
  mqttText.textContent = mqttConnected ? 'MQTT Broker: Đã kết nối' : 'MQTT Broker: Mất kết nối';

  const devBadge = document.getElementById('deviceBadge');
  const devText = document.getElementById('deviceStatusText');
  devBadge.className = `badge ${deviceOnline ? 'online' : 'offline'}`;
  devText.textContent = deviceOnline ? 'ESP32 Wokwi: ONLINE' : 'ESP32 Wokwi: OFFLINE';
}

function getAlarmMessage(reason) {
  switch (reason) {
    case 'QUA_NHIET_VA_MO_CUA':
      return 'Kho lạnh đang QUÁ NHIỆT và CỬA KHO MỞ QUÁ LÂU! Kiểm tra ngay lập tức!';
    case 'QUA_NHIET_KHO_LANH':
      return 'Nhiệt độ kho lạnh đã vượt ngưỡng báo động cho phép!';
    case 'QUEN_DONG_CUA_KHO':
      return 'Phát hiện nhân viên quên đóng cửa kho lạnh vượt thời gian quy định!';
    default:
      return 'Phát hiện sự cố bất thường tại kho lạnh.';
  }
}

function renderTelemetry(data, appendChart = true) {
  if (!data) return;

  document.getElementById('warehouseIdText').textContent = data.warehouseId || 'KHO_DONG_01';
  document.getElementById('lastUpdatedText').textContent = data.updatedAt
    ? new Date(data.updatedAt).toLocaleTimeString('vi-VN', { hour12: false })
    : '--:--:--';

  // 1. Thẻ Nhiệt độ
  const temp = Number(data.temp ?? 0);
  const tempMin = Number(data.tempMin ?? -22);
  const tempMax = Number(data.tempMax ?? -16);
  const tempAlarm = Number(data.tempAlarm ?? -10);

  document.getElementById('tempValue').textContent = temp.toFixed(1);
  document.getElementById('tempRangeText').textContent =
    `Dải làm lạnh: ${tempMin}°C → ${tempMax}°C (Báo động > ${tempAlarm}°C)`;

  const tempCard = document.getElementById('tempCard');
  const tempPill = document.getElementById('tempStatePill');
  if (temp > tempAlarm) {
    tempCard.classList.add('danger-state');
    tempPill.className = 'pill pill-danger';
    tempPill.textContent = 'Quá nhiệt!';
  } else if (temp > tempMax) {
    tempCard.classList.remove('danger-state');
    tempPill.className = 'pill pill-warn';
    tempPill.textContent = 'Đang hạ nhiệt';
  } else {
    tempCard.classList.remove('danger-state');
    tempPill.className = 'pill';
    tempPill.textContent = 'Đạt chuẩn';
  }

  // 2. Thẻ Độ ẩm
  const hum = Number(data.humidity ?? 0);
  document.getElementById('humidityValue').textContent = hum.toFixed(1);
  document.getElementById('humidityBar').style.width = `${Math.min(100, Math.max(0, hum))}%`;

  // 3. Thẻ Cửa kho
  const doorCard = document.getElementById('doorCard');
  const doorPill = document.getElementById('doorPill');
  const doorVal = document.getElementById('doorStatusValue');
  const doorDur = document.getElementById('doorDurationText');

  if (data.doorOpen) {
    doorVal.textContent = 'CỬA ĐANG MỞ';
    doorDur.textContent = `Thời gian mở liên tục: ${data.doorOpenSec || 0} giây`;
    if (data.alarmReason === 'QUEN_DONG_CUA_KHO' || data.alarmReason === 'QUA_NHIET_VA_MO_CUA') {
      doorCard.classList.add('danger-state');
      doorPill.className = 'pill pill-danger';
      doorPill.textContent = 'Quá hạn mở cửa!';
    } else {
      doorCard.classList.remove('danger-state');
      doorPill.className = 'pill pill-warn';
      doorPill.textContent = 'Đang xuất/nhập';
    }
  } else {
    doorCard.classList.remove('danger-state');
    doorPill.className = 'pill';
    doorPill.textContent = 'Đóng kín';
    doorVal.textContent = 'ĐANG ĐÓNG';
    doorDur.textContent = 'Không thất thoát hơi lạnh';
  }

  // 4. Thẻ Máy nén Dàn lạnh
  const compCard = document.getElementById('compressorCard');
  const compVal = document.getElementById('compressorValue');
  const compModePill = document.getElementById('compressorModePill');

  if (data.compressorOn) {
    compCard.classList.add('active-cooling');
    compVal.textContent = '❄️ ĐANG LÀM LẠNH';
  } else {
    compCard.classList.remove('active-cooling');
    compVal.textContent = 'ĐANG NGHỈ';
  }

  const modeMap = { auto: 'Tự động', on: 'Cưỡng bức ON', off: 'Tắt OFF' };
  compModePill.textContent = `Chế độ: ${modeMap[data.compressorMode] || 'Tự động'}`;

  // 5. Banner Báo động khẩn cấp
  const banner = document.getElementById('alarmBanner');
  if (data.alarm) {
    banner.classList.remove('hidden');
    document.getElementById('alarmDesc').textContent = getAlarmMessage(data.alarmReason);
  } else {
    banner.classList.add('hidden');
  }

  // Đồng bộ giá trị vào form điều khiển ở lần tải đầu tiên
  if (!formInitialized) {
    document.getElementById('inputTempMin').value = tempMin;
    document.getElementById('inputTempMax').value = tempMax;
    document.getElementById('inputTempAlarm').value = tempAlarm;
    document.getElementById('inputCompressorMode').value = data.compressorMode || 'auto';
    formInitialized = true;
  }

  if (appendChart && data.updatedAt) {
    pushChartPoint(data.updatedAt, temp, tempAlarm);
  }
}

// ==================== BẢNG NHẬT KÝ SỰ KIỆN ====================
const eventsList = [];

function severityBadge(severity, eventType) {
  if (severity === 'danger') return `<span class="pill pill-danger">${eventType}</span>`;
  if (severity === 'warning') return `<span class="pill pill-warn">${eventType}</span>`;
  if (severity === 'resolved') return `<span class="pill">${eventType}</span>`;
  return `<span class="pill pill-info">${eventType}</span>`;
}

function renderEventsTable() {
  const tbody = document.getElementById('eventsTableBody');
  if (!eventsList.length) {
    tbody.innerHTML = '<tr><td colspan="3" class="empty-cell">Chưa có sự kiện nào được ghi nhận.</td></tr>';
    return;
  }

  tbody.innerHTML = eventsList.slice(0, 25).map((ev) => {
    const timeStr = new Date(ev.created_at).toLocaleString('vi-VN', { hour12: false });
    return `
      <tr>
        <td>${timeStr}</td>
        <td>${severityBadge(ev.severity, ev.event_type)}</td>
        <td>${ev.description}</td>
      </tr>
    `;
  }).join('');
}

// ==================== GỌI API & WEBSOCKET ====================
async function loadInitialState() {
  try {
    const res = await fetch('/api/state');
    const state = await res.json();

    updateConnectionBadges(state);

    if (Array.isArray(state.history)) {
      for (const row of state.history) {
        pushChartPoint(row.created_at, row.temp, row.temp_alarm ?? -10);
      }
    }

    if (Array.isArray(state.events)) {
      eventsList.splice(0, eventsList.length, ...state.events);
      renderEventsTable();
    }

    renderTelemetry(state.latest, false);

    const tgRes = await fetch('/api/telegram-config');
    const tgCfg = await tgRes.json();
    if (tgCfg.botTokenMasked) {
      document.getElementById('tgBotToken').value = tgCfg.botTokenMasked;
    }
    if (tgCfg.chatId) {
      document.getElementById('tgChatId').value = tgCfg.chatId;
    }
  } catch (err) {
    console.error('Lỗi tải trạng thái ban đầu:', err);
  }
}

function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'connection') {
      updateConnectionBadges(msg.payload);
    } else if (msg.type === 'telemetry') {
      renderTelemetry(msg.payload, true);
    } else if (msg.type === 'alarm_event') {
      eventsList.unshift(msg.payload);
      renderEventsTable();
    }
  };

  ws.onclose = () => {
    setTimeout(connectWebSocket, 2500);
  };
}

// ==================== SỰ KIỆN NÚT BẤM ĐIỀU KHIỂN ====================
document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('inputTempMin').value = btn.dataset.min;
    document.getElementById('inputTempMax').value = btn.dataset.max;
    document.getElementById('inputTempAlarm').value = btn.dataset.alarm;
    document.getElementById('inputCompressorMode').value = 'auto';
  });
});

document.getElementById('controlForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const feedback = document.getElementById('controlFeedback');
  const tempMin = Number(document.getElementById('inputTempMin').value);
  const tempMax = Number(document.getElementById('inputTempMax').value);
  const tempAlarm = Number(document.getElementById('inputTempAlarm').value);
  const compressorMode = document.getElementById('inputCompressorMode').value;

  if (tempMin >= tempMax) {
    feedback.className = 'feedback-msg error';
    feedback.textContent = '⚠️ Ngưỡng Min phải nhỏ hơn ngưỡng Max!';
    return;
  }

  try {
    const res = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tempMin, tempMax, tempAlarm, compressorMode })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Lỗi gửi lệnh');

    feedback.className = 'feedback-msg';
    feedback.textContent = '✅ Đã gửi lệnh cập nhật xuống mạch ESP32 trên Wokwi!';
  } catch (err) {
    feedback.className = 'feedback-msg error';
    feedback.textContent = `❌ ${err.message}`;
  }
});

document.getElementById('muteAlarmBtn').addEventListener('click', async () => {
  await fetch('/api/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ muteBuzzer: true })
  });
});

// ==================== SỰ KIỆN CẤU HÌNH TELEGRAM ====================
document.getElementById('telegramForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fb = document.getElementById('telegramFeedback');
  const botToken = document.getElementById('tgBotToken').value;
  const chatId = document.getElementById('tgChatId').value;

  const res = await fetch('/api/telegram-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId })
  });
  if (res.ok) {
    fb.className = 'feedback-msg';
    fb.textContent = '✅ Đã lưu cấu hình Telegram Bot vào SQLite!';
  }
});

document.getElementById('testTelegramBtn').addEventListener('click', async () => {
  const fb = document.getElementById('telegramFeedback');
  fb.className = 'feedback-msg';
  fb.textContent = 'Đang gửi tin nhắn thử nghiệm...';

  const botToken = document.getElementById('tgBotToken').value;
  const chatId = document.getElementById('tgChatId').value;

  await fetch('/api/telegram-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId })
  });

  const res = await fetch('/api/telegram-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId })
  });
  const data = await res.json();
  if (res.ok && data.ok) {
    fb.className = 'feedback-msg';
    fb.textContent = '🎉 Đã gửi tin nhắn tới điện thoại! Hãy kiểm tra Telegram.';
  } else {
    fb.className = 'feedback-msg error';
    fb.textContent = `❌ Lỗi: ${data.error}`;
  }
});

// Khởi chạy ứng dụng
initChart();
loadInitialState();
connectWebSocket();
