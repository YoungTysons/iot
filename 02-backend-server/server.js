const http = require('node:http');
const path = require('node:path');
const express = require('express');
const mqtt = require('mqtt');
const { WebSocketServer } = require('ws');

const db = require('./db');
const { sendTelegramMessage } = require('./telegram');

// ==================== CẤU HÌNH HỆ THỐNG ====================
const PORT = process.env.PORT || 3000;
const MQTT_BROKER_URL = 'mqtt://broker.emqx.io:1883';

const TOPIC_TELEMETRY = 'btl_iot_kholanh_2026/kho1/telemetry';
const TOPIC_STATUS    = 'btl_iot_kholanh_2026/kho1/status';
const TOPIC_COMMAND   = 'btl_iot_kholanh_2026/kho1/command';

// ==================== TRẠNG THÁI HIỆN TẠI ====================
let mqttConnected = false;
let deviceOnline = false;
let lastTelemetryTime = 0;
let previousAlarmReason = 'NORMAL';

let latestTelemetry = {
  warehouseId: 'KHO_DONG_01',
  temp: -18.5,
  humidity: 82.0,
  doorOpen: false,
  doorOpenSec: 0,
  compressorOn: false,
  compressorMode: 'auto',
  alarm: false,
  alarmReason: 'NORMAL',
  tempMin: -22.0,
  tempMax: -16.0,
  tempAlarm: -10.0,
  updatedAt: null
};

// ==================== KHỞI TẠO EXPRESS & WEBSOCKET ====================
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '../03-web-dashboard')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

function formatReasonLabel(reason) {
  switch (reason) {
    case 'QUA_NHIET_VA_MO_CUA':
      return 'Quá nhiệt kho lạnh & Quên đóng cửa kho!';
    case 'QUA_NHIET_KHO_LANH':
      return 'Nhiệt độ kho lạnh vượt ngưỡng nguy hiểm!';
    case 'QUEN_DONG_CUA_KHO':
      return 'Cửa kho lạnh mở quá thời gian quy định!';
    default:
      return 'Bình thường';
  }
}

async function notifyTelegramIfConfigured(htmlMessage) {
  const botToken = db.getSetting('telegram_bot_token', '');
  const chatId = db.getSetting('telegram_chat_id', '');
  if (!botToken || !chatId) return;

  const res = await sendTelegramMessage(botToken, chatId, htmlMessage);
  if (!res.ok) {
    console.warn('[Telegram] Gửi thất bại:', res.reason);
  } else {
    console.log('[Telegram] Đã gửi tin nhắn cảnh báo thành công!');
  }
}

// ==================== KẾT NỐI MQTT BROKER ====================
const mqttClient = mqtt.connect(MQTT_BROKER_URL, {
  clientId: 'KhoLanh-Server-' + Math.random().toString(16).slice(2, 8),
  reconnectPeriod: 3000
});

mqttClient.on('connect', () => {
  mqttConnected = true;
  console.log(`[MQTT] Đã kết nối Broker: ${MQTT_BROKER_URL}`);
  mqttClient.subscribe([TOPIC_TELEMETRY, TOPIC_STATUS], (err) => {
    if (!err) {
      console.log(`[MQTT] Đang lắng nghe: ${TOPIC_TELEMETRY}`);
    }
  });
  broadcast('connection', { mqttConnected, deviceOnline });
});

mqttClient.on('close', () => {
  mqttConnected = false;
  broadcast('connection', { mqttConnected, deviceOnline });
});

mqttClient.on('message', async (topic, messageBuffer) => {
  try {
  const raw = messageBuffer.toString();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }

  // 1. Xử lý bản tin trạng thái thiết bị (Online / Offline từ Last Will)
  if (topic === TOPIC_STATUS) {
    const wasOnline = deviceOnline;
    deviceOnline = Boolean(data.online);
    broadcast('connection', { mqttConnected, deviceOnline });

    if (wasOnline && !deviceOnline) {
      const evt = db.saveAlarmEvent({
        warehouseId: latestTelemetry.warehouseId,
        severity: 'warning',
        eventType: 'MAT_KET_NOI',
        description: 'Thiết bị ESP32 tại kho lạnh bị mất kết nối hoặc mất nguồn điện (MQTT LWT).',
        temp: latestTelemetry.temp
      });
      broadcast('alarm_event', evt);
      await notifyTelegramIfConfigured(
        `⚠️ <b>CẢNH BÁO MẤT KẾT NỐI KHO LẠNH</b>\n` +
        `Kho: <b>${latestTelemetry.warehouseId}</b>\n` +
        `Trạng thái: Mạch cảm biến không phản hồi (nghi ngờ mất điện/Wi-Fi).`
      );
    }
    return;
  }

  // 2. Xử lý bản tin Telemetry định kỳ từ ESP32 Wokwi
  if (topic === TOPIC_TELEMETRY) {
    lastTelemetryTime = Date.now();
    if (!deviceOnline) {
      deviceOnline = true;
      broadcast('connection', { mqttConnected, deviceOnline });
    }

    const createdAt = db.saveTelemetry(data);
    latestTelemetry = {
      ...latestTelemetry,
      ...data,
      updatedAt: createdAt
    };

    broadcast('telemetry', latestTelemetry);

    // Kiểm tra chuyển trạng thái sự cố để ghi Nhật ký & bắn Telegram
    const currentReason = data.alarm ? String(data.alarmReason || 'ALARM') : 'NORMAL';
    if (currentReason !== previousAlarmReason) {
      if (currentReason !== 'NORMAL') {
        const label = formatReasonLabel(currentReason);
        const evt = db.saveAlarmEvent({
          warehouseId: latestTelemetry.warehouseId,
          severity: 'danger',
          eventType: currentReason,
          description: `${label} (Nhiệt độ: ${latestTelemetry.temp}°C, Độ ẩm: ${latestTelemetry.humidity}%)`,
          temp: latestTelemetry.temp
        });
        broadcast('alarm_event', evt);

        await notifyTelegramIfConfigured(
          `🚨 <b>BÁO ĐỘNG KHẨN CẤP KHO LẠNH!</b>\n` +
          `• Mã kho: <b>${latestTelemetry.warehouseId}</b>\n` +
          `• Sự cố: <b>${label}</b>\n` +
          `• Nhiệt độ hiện tại: <b>${latestTelemetry.temp}°C</b> (Ngưỡng tối đa: ${latestTelemetry.tempAlarm}°C)\n` +
          `• Cửa kho: <b>${latestTelemetry.doorOpen ? `ĐANG MỞ (${latestTelemetry.doorOpenSec}s)` : 'Đang đóng'}</b>\n` +
          `• Thời gian: ${new Date().toLocaleString('vi-VN')}`
        );
      } else if (previousAlarmReason !== 'NORMAL') {
        const evt = db.saveAlarmEvent({
          warehouseId: latestTelemetry.warehouseId,
          severity: 'resolved',
          eventType: 'DA_KHAC_PHUC',
          description: `Kho lạnh đã trở lại trạng thái an toàn (Nhiệt độ: ${latestTelemetry.temp}°C, Cửa đóng).`,
          temp: latestTelemetry.temp
        });
        broadcast('alarm_event', evt);

        await notifyTelegramIfConfigured(
          `✅ <b>KHO LẠNH ĐÃ AN TOÀN TRỞ LẠI</b>\n` +
          `• Mã kho: <b>${latestTelemetry.warehouseId}</b>\n` +
          `• Nhiệt độ hiện tại: <b>${latestTelemetry.temp}°C</b>\n` +
          `• Cửa kho: <b>${latestTelemetry.doorOpen ? 'Đang mở' : 'Đã đóng kín'}</b>`
        );
      }
      previousAlarmReason = currentReason;
    }
  }
  } catch (err) {
    console.error('[MQTT Message Error]', err);
  }
});

// Watchdog phát hiện trường hợp tắt tab Wokwi đột ngột (tăng lên 90 giây để tránh báo nhầm khi trình duyệt bóp tốc độ tab ẩn)
setInterval(() => {
  if (deviceOnline && lastTelemetryTime > 0 && Date.now() - lastTelemetryTime > 90000) {
    deviceOnline = false;
    broadcast('connection', { mqttConnected, deviceOnline });
  }
}, 5000);

// ==================== CÁC API CHO GIAO DIỆN WEB ====================

// Lấy toàn bộ trạng thái khởi đầu khi mở trang Web
app.get('/api/state', (req, res) => {
  res.json({
    mqttConnected,
    deviceOnline,
    latest: latestTelemetry,
    history: db.getRecentTelemetry(60),
    events: db.getRecentEvents(25),
    telegramConfigured: Boolean(
      db.getSetting('telegram_bot_token', '') && db.getSetting('telegram_chat_id', '')
    )
  });
});

// Gửi lệnh điều khiển từ Web xuống mạch ESP32 trên Wokwi
app.post('/api/command', (req, res) => {
  if (!mqttConnected) {
    return res.status(503).json({ ok: false, error: 'Server chưa kết nối được MQTT Broker' });
  }

  const cmd = {};
  if (req.body.tempMin !== undefined) cmd.tempMin = Number(req.body.tempMin);
  if (req.body.tempMax !== undefined) cmd.tempMax = Number(req.body.tempMax);
  if (req.body.tempAlarm !== undefined) cmd.tempAlarm = Number(req.body.tempAlarm);
  if (req.body.compressorMode !== undefined) cmd.compressorMode = String(req.body.compressorMode);
  if (req.body.muteBuzzer !== undefined) cmd.muteBuzzer = Boolean(req.body.muteBuzzer);

  // Dùng QoS 1 & Retain cho cấu hình ngưỡng để kể cả Wokwi đang chậm vẫn nhận được ngay
  const shouldRetain = req.body.muteBuzzer === undefined;
  mqttClient.publish(TOPIC_COMMAND, JSON.stringify(cmd), { qos: 1, retain: shouldRetain });
  console.log('[Lệnh gửi xuống ESP32]', cmd);

  const evt = db.saveAlarmEvent({
    warehouseId: latestTelemetry.warehouseId,
    severity: 'info',
    eventType: 'DIEU_KHIEN_TU_XA',
    description: `Cập nhật cấu hình từ Web: ${JSON.stringify(cmd)}`,
    temp: latestTelemetry.temp
  });
  broadcast('alarm_event', evt);

  res.json({ ok: true, sent: cmd });
});

// Cấu hình Telegram Bot ngay trên giao diện Web
app.get('/api/telegram-config', (req, res) => {
  const token = db.getSetting('telegram_bot_token', '');
  const chatId = db.getSetting('telegram_chat_id', '');
  res.json({
    botTokenMasked: token ? `${token.slice(0, 8)}...${token.slice(-4)}` : '',
    hasToken: Boolean(token),
    chatId
  });
});

app.post('/api/telegram-config', (req, res) => {
  const { botToken, chatId } = req.body;
  if (botToken && !botToken.includes('...')) {
    db.setSetting('telegram_bot_token', botToken.trim());
  }
  if (chatId !== undefined) {
    db.setSetting('telegram_chat_id', String(chatId).trim());
  }
  res.json({ ok: true });
});

app.post('/api/telegram-test', async (req, res) => {
  const botToken = req.body.botToken && !req.body.botToken.includes('...')
    ? req.body.botToken.trim()
    : db.getSetting('telegram_bot_token', '');
  const chatId = req.body.chatId !== undefined
    ? String(req.body.chatId).trim()
    : db.getSetting('telegram_chat_id', '');

  const result = await sendTelegramMessage(
    botToken,
    chatId,
    `❄️ <b>KIỂM TRA HỆ THỐNG GIÁM SÁT KHO LẠNH IOT</b>\n` +
    `Kết nối cảnh báo Telegram thành công!\n` +
    `Nhiệt độ hiện tại của <b>${latestTelemetry.warehouseId}</b>: <b>${latestTelemetry.temp}°C</b>`
  );

  if (!result.ok) {
    return res.status(400).json({ ok: false, error: result.reason });
  }
  res.json({ ok: true });
});

// Xuất báo cáo lịch sử nhiệt độ ra file Excel (.CSV chuẩn UTF-8)
app.get('/api/export-csv', (req, res) => {
  const rows = db.getExportTelemetry(1000);
  const header = [
    'ID',
    'Ma Kho',
    'Nhiet Do (C)',
    'Do Am (%)',
    'Cua Kho',
    'So Giay Mo Cua',
    'May Nen Dan Lanh',
    'Che Do',
    'Bao Dong',
    'Nguyen Nhan',
    'Thoi Gian (UTC)'
  ].join(',');

  const lines = rows.map((r) => [
    r.id,
    r.warehouse_id,
    r.temp,
    r.humidity,
    r.door_open ? 'DANG_MO' : 'DONG',
    r.door_open_sec,
    r.compressor_on ? 'ON' : 'OFF',
    r.compressor_mode,
    r.alarm ? 'CO_SU_CO' : 'AN_TOAN',
    r.alarm_reason,
    r.created_at
  ].join(','));

  const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="lich-su-nhiet-do-kho-lanh.csv"');
  res.send(csvContent);
});

server.listen(PORT, () => {
  console.log('====================================================');
  console.log(`❄️  SERVER GIÁM SÁT KHO LẠNH IOT ĐANG CHẠY!`);
  console.log(`🌐 Mở trình duyệt tại: http://localhost:${PORT}`);
  console.log('====================================================');
});
