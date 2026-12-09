import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'lan-gateway', 'data');
const BACKUP_DIR = path.resolve(process.cwd(), 'lan-gateway', 'backups');
const DB_PATH = path.join(DATA_DIR, 'gateway.sqlite');

export interface GatewayQueueRecord {
  id?: number;
  uuid: string;
  record_id: string;
  session_id: string;
  employee_id: string;
  job_number: string;
  employee_name: string;
  department_id: string;
  site_id: string;
  attendance_date: string;
  shift: 'morning' | 'evening' | 'night';
  status: 'present' | 'absent' | 'late' | 'leave' | 'official_mission' | 'suspended';
  notes: string;
  network_point_id: string;
  network_type: string;
  recorded_by: string;
  recorded_by_name: string;
  client_recorded_at: string;
  gateway_received_at: string;
  synced_to_cloud_at: string | null;
  sync_state: 'pending' | 'synced' | 'failed' | 'conflict';
  last_error: string;
  source_ip: string;
}

let dbInstance: DatabaseSync | null = null;

export function getGatewayDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'database', 'schema.sql'), 'utf-8');
  db.exec(schemaSql);
  dbInstance = db;
  return db;
}

export function insertOrUpdateGatewayAttendance(record: Omit<GatewayQueueRecord, 'id'>): {
  duplicate: boolean;
  recordId: string;
} {
  const db = getGatewayDb();
  const existingByUuid = db
    .prepare('SELECT uuid FROM gateway_attendance_queue WHERE uuid = ?')
    .get(record.uuid) as { uuid: string } | undefined;

  if (existingByUuid) {
    return { duplicate: true, recordId: record.record_id };
  }

  const upsert = db.prepare(`
    INSERT INTO gateway_attendance_queue (
      uuid, record_id, session_id, employee_id, job_number, employee_name,
      department_id, site_id, attendance_date, shift, status, notes,
      network_point_id, network_type, recorded_by, recorded_by_name,
      client_recorded_at, gateway_received_at, synced_to_cloud_at, sync_state, last_error, source_ip
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(record_id) DO UPDATE SET
      uuid = excluded.uuid,
      status = excluded.status,
      notes = excluded.notes,
      network_point_id = excluded.network_point_id,
      network_type = excluded.network_type,
      recorded_by = excluded.recorded_by,
      recorded_by_name = excluded.recorded_by_name,
      client_recorded_at = excluded.client_recorded_at,
      gateway_received_at = excluded.gateway_received_at,
      sync_state = 'pending',
      last_error = ''
  `);

  upsert.run(
    record.uuid,
    record.record_id,
    record.session_id,
    record.employee_id,
    record.job_number,
    record.employee_name,
    record.department_id,
    record.site_id,
    record.attendance_date,
    record.shift,
    record.status,
    record.notes,
    record.network_point_id,
    record.network_type,
    record.recorded_by,
    record.recorded_by_name,
    record.client_recorded_at,
    record.gateway_received_at,
    record.synced_to_cloud_at,
    record.sync_state,
    record.last_error,
    record.source_ip
  );

  return { duplicate: false, recordId: record.record_id };
}

export function listGatewayQueue(limitCount = 100): GatewayQueueRecord[] {
  const db = getGatewayDb();
  const stmt = db.prepare(
    'SELECT * FROM gateway_attendance_queue ORDER BY id DESC LIMIT ?'
  );
  return stmt.all(Math.min(Math.max(limitCount, 1), 500)) as unknown as GatewayQueueRecord[];
}

export function getGatewayStats(): {
  total: number;
  pending: number;
  synced: number;
  failed: number;
  conflict: number;
} {
  const db = getGatewayDb();
  const rows = db
    .prepare('SELECT sync_state, COUNT(*) as cnt FROM gateway_attendance_queue GROUP BY sync_state')
    .all() as { sync_state: string; cnt: number }[];
  const counts = { total: 0, pending: 0, synced: 0, failed: 0, conflict: 0 };
  for (const r of rows) {
    const c = Number(r.cnt) || 0;
    counts.total += c;
    if (r.sync_state === 'pending') counts.pending = c;
    if (r.sync_state === 'synced') counts.synced = c;
    if (r.sync_state === 'failed') counts.failed = c;
    if (r.sync_state === 'conflict') counts.conflict = c;
  }
  return counts;
}

export function markGatewayRecordsSynced(uuids: string[]): number {
  const db = getGatewayDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    "UPDATE gateway_attendance_queue SET sync_state = 'synced', synced_to_cloud_at = ?, last_error = '' WHERE uuid = ?"
  );
  let updated = 0;
  for (const u of uuids) {
    const info = stmt.run(now, u);
    updated += Number(info.changes || 0);
  }
  return updated;
}

export function appendGatewayAudit(
  actorUid: string,
  actorEmail: string,
  action: string,
  details: string,
  sourceIp: string
): void {
  const db = getGatewayDb();
  db.prepare(
    'INSERT INTO gateway_audit_events (actor_uid, actor_email, action, details, source_ip, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(actorUid, actorEmail, action, details, sourceIp, new Date().toISOString());
}

export function createSqliteBackup(): { filename: string; sizeBytes: number } {
  getGatewayDb();
  const safeName = `gateway-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
  const target = path.resolve(BACKUP_DIR, safeName);
  if (!target.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Invalid backup path.');
  }
  fs.copyFileSync(DB_PATH, target);
  const stat = fs.statSync(target);
  return { filename: safeName, sizeBytes: stat.size };
}
