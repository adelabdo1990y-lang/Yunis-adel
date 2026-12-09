import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getGatewayDb,
  insertOrUpdateGatewayAttendance,
  getGatewayStats,
  markGatewayRecordsSynced,
  createSqliteBackup,
} from '../lan-gateway/sqliteStore.ts';

function runVerificationTests() {
  console.log('Running Third Division Security & Gateway Verification Tests...');

  // 1. Verify firebase-blueprint.json & firestore.rules structural alignment
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')
  ) as { firestore: Record<string, unknown> };
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');

  const expectedCollections = [
    'users',
    'departments',
    'sites',
    'employees',
    'attendance_sessions',
    'attendance_records',
    'network_points',
    'sync_queue',
    'audit_logs',
    'notifications',
    'system_settings',
  ];

  for (const col of expectedCollections) {
    assert.ok(
      rulesText.includes(`match /${col}/`),
      `Missing Firestore rules block for collection: ${col}`
    );
    const hasBlueprintPath = Object.keys(blueprint.firestore).some((p) =>
      p.startsWith(`/${col}/`)
    );
    assert.ok(hasBlueprintPath, `Missing blueprint path for collection: ${col}`);
  }

  // 2. Verify hardened rules invariants (Dirty Dozen protections)
  assert.ok(rulesText.includes('allow read, write: if false;'), 'Missing global default-deny');
  assert.ok(
    rulesText.includes('request.auth.token.email_verified == true'),
    'Missing email_verified gate'
  );
  assert.ok(
    rulesText.includes('allow update, delete: if false;'),
    'Audit logs must be immutable'
  );
  assert.ok(
    rulesText.includes("incoming().role == 'employee'"),
    'Self-registration must lock non-admin users to employee role'
  );

  // 3. Verify LAN Gateway SQLite store & UUID deduplication
  getGatewayDb();
  const testUuid = `test_uuid_${Date.now()}`;
  const testRecordId = `2026-12-09_morning_emp_test_${Date.now()}`;
  const basePayload = {
    uuid: testUuid,
    record_id: testRecordId,
    session_id: '2026-12-09_morning_dept_ops_site_hq',
    employee_id: 'emp_test',
    job_number: 'TD-9999',
    employee_name: 'اختبار النظام',
    department_id: 'dept_ops',
    site_id: 'site_hq',
    attendance_date: '2026-12-09',
    shift: 'morning' as const,
    status: 'present' as const,
    notes: '',
    network_point_id: 'net_hq_lan',
    network_type: 'lan_gateway',
    recorded_by: 'test_uid',
    recorded_by_name: 'اختبار',
    client_recorded_at: new Date().toISOString(),
    gateway_received_at: new Date().toISOString(),
    synced_to_cloud_at: null,
    sync_state: 'pending' as const,
    last_error: '',
    source_ip: '127.0.0.1',
  };

  const firstInsert = insertOrUpdateGatewayAttendance(basePayload);
  assert.equal(firstInsert.duplicate, false, 'First insert must not be marked duplicate');

  const secondInsert = insertOrUpdateGatewayAttendance(basePayload);
  assert.equal(secondInsert.duplicate, true, 'Duplicate UUID must be rejected/deduplicated');

  const marked = markGatewayRecordsSynced([testUuid]);
  assert.equal(marked, 1, 'Sync ack must update exactly 1 record');

  const stats = getGatewayStats();
  assert.ok(stats.total >= 1, 'Gateway stats must reflect stored records');

  const backup = createSqliteBackup();
  assert.ok(backup.sizeBytes > 0, 'SQLite backup must produce non-empty file');

  console.log('All Security Rules Structural & Gateway Deduplication Tests Passed!');
}

runVerificationTests();
