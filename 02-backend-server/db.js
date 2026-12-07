const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'cold_storage.sqlite');
const db = new DatabaseSync(dbPath);

// Giữ tham chiếu toàn cục để V8 Garbage Collector không bao giờ giải phóng kết nối SQLite
global.__COLD_STORAGE_DB__ = db;

// Khởi tạo các bảng lưu trữ dữ liệu chuẩn IoT
db.exec(`
  CREATE TABLE IF NOT EXISTS telemetry_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    warehouse_id TEXT NOT NULL,
    temp REAL NOT NULL,
    humidity REAL NOT NULL,
    door_open INTEGER NOT NULL,
    door_open_sec INTEGER NOT NULL,
    compressor_on INTEGER NOT NULL,
    compressor_mode TEXT NOT NULL,
    alarm INTEGER NOT NULL,
    alarm_reason TEXT NOT NULL,
    temp_min REAL,
    temp_max REAL,
    temp_alarm REAL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS alarm_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    warehouse_id TEXT NOT NULL,
    severity TEXT NOT NULL,
    event_type TEXT NOT NULL,
    description TEXT NOT NULL,
    temp REAL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

function nowISO() {
  return new Date().toISOString();
}

function saveTelemetry(payload) {
  const createdAt = nowISO();
  db.prepare(`
    INSERT INTO telemetry_logs (
      warehouse_id, temp, humidity, door_open, door_open_sec,
      compressor_on, compressor_mode, alarm, alarm_reason,
      temp_min, temp_max, temp_alarm, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    payload.warehouseId || 'KHO_DONG_01',
    Number(payload.temp ?? 0),
    Number(payload.humidity ?? 0),
    payload.doorOpen ? 1 : 0,
    Number(payload.doorOpenSec ?? 0),
    payload.compressorOn ? 1 : 0,
    String(payload.compressorMode || 'auto'),
    payload.alarm ? 1 : 0,
    String(payload.alarmReason || 'NORMAL'),
    Number(payload.tempMin ?? -22),
    Number(payload.tempMax ?? -16),
    Number(payload.tempAlarm ?? -10),
    createdAt
  );
  return createdAt;
}

function saveAlarmEvent({ warehouseId = 'KHO_DONG_01', severity, eventType, description, temp = null }) {
  const createdAt = nowISO();
  const result = db.prepare(`
    INSERT INTO alarm_events (warehouse_id, severity, event_type, description, temp, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(warehouseId, severity, eventType, description, temp, createdAt);

  return {
    id: Number(result.lastInsertRowid),
    warehouse_id: warehouseId,
    severity,
    event_type: eventType,
    description,
    temp,
    created_at: createdAt
  };
}

function getRecentTelemetry(limit = 60) {
  return db.prepare(`
    SELECT * FROM (
      SELECT * FROM telemetry_logs ORDER BY id DESC LIMIT ?
    ) ORDER BY id ASC
  `).all(limit);
}

function getExportTelemetry(limit = 1000) {
  return db.prepare(`
    SELECT * FROM telemetry_logs ORDER BY id DESC LIMIT ?
  `).all(limit);
}

function getRecentEvents(limit = 30) {
  return db.prepare(`
    SELECT * FROM alarm_events ORDER BY id DESC LIMIT ?
  `).all(limit);
}

function setSetting(key, value) {
  db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value ?? ''));
}

function getSetting(key, defaultValue = '') {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = ?`).get(key);
  return row ? row.value : defaultValue;
}

module.exports = {
  db,
  saveTelemetry,
  saveAlarmEvent,
  getRecentTelemetry,
  getExportTelemetry,
  getRecentEvents,
  setSetting,
  getSetting
};
