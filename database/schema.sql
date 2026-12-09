-- Third Division Daily Attendance System
-- Canonical SQLite Schema for Local LAN Gateway & Android Mirror

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS gateway_attendance_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  record_id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  job_number TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  department_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  attendance_date TEXT NOT NULL,
  shift TEXT NOT NULL CHECK (shift IN ('morning', 'evening', 'night')),
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late', 'leave', 'official_mission', 'suspended')),
  notes TEXT DEFAULT '',
  network_point_id TEXT DEFAULT '',
  network_type TEXT NOT NULL DEFAULT 'lan_gateway',
  recorded_by TEXT NOT NULL,
  recorded_by_name TEXT NOT NULL,
  client_recorded_at TEXT NOT NULL,
  gateway_received_at TEXT NOT NULL,
  synced_to_cloud_at TEXT,
  sync_state TEXT NOT NULL DEFAULT 'pending' CHECK (sync_state IN ('pending', 'synced', 'failed', 'conflict')),
  last_error TEXT DEFAULT '',
  source_ip TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_gateway_queue_sync_state ON gateway_attendance_queue(sync_state);
CREATE INDEX IF NOT EXISTS idx_gateway_queue_date_shift ON gateway_attendance_queue(attendance_date, shift);

CREATE TABLE IF NOT EXISTS gateway_audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_uid TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  source_ip TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
