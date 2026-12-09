import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  collection,
  addDoc,
} from 'firebase/firestore';
import { db, auth, OperationType, handleFirestoreError } from '../firebase';
import type {
  AttendanceShift,
  AttendanceStatus,
  NetworkRecordType,
  SyncQueueStatus,
  UserRole,
} from '../models/types';
import { isStaffRole } from '../models/permissions';

const DB_NAME = 'third_division_offline_sync_db';
const DB_VERSION = 1;
const STORE_NAME = 'offline_attendance_queue';

export interface OfflineAttendancePayload {
  uuid: string;
  recordId: string;
  sessionId: string;
  employeeId: string;
  jobNumber: string;
  employeeName: string;
  departmentId: string;
  siteId: string;
  date: string;
  shift: AttendanceShift;
  status: AttendanceStatus;
  notes?: string;
  networkPointId?: string;
  networkType: NetworkRecordType;
  recordedBy: string;
  recordedByName: string;
  recordedByRole: UserRole;
  clientRecordedAt: string;
  syncSource: 'web' | 'android' | 'lan_gateway';
  queueStatus: SyncQueueStatus;
  retryCount: number;
  lastError?: string;
  conflictServerStatus?: AttendanceStatus;
  conflictServerRecordedBy?: string;
  syncedAt?: string;
}

function openSyncDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(STORE_NAME)) {
        const store = idb.createObjectStore(STORE_NAME, { keyPath: 'uuid' });
        store.createIndex('recordId', 'recordId', { unique: false });
        store.createIndex('queueStatus', 'queueStatus', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllOfflineQueueItems(): Promise<OfflineAttendancePayload[]> {
  try {
    const idb = await openSyncDb();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflineAttendancePayload[]) || [];
        items.sort((a, b) => b.clientRecordedAt.localeCompare(a.clientRecordedAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function enqueueOfflineAttendance(item: OfflineAttendancePayload): Promise<void> {
  if (!isStaffRole(item.recordedByRole)) {
    throw new Error('صلاحيات الحساب لا تسمح بتسجيل التحضير حتى في وضع عدم الاتصال.');
  }
  const idb = await openSyncDb();
  const existingItems = await getAllOfflineQueueItems();
  const duplicatePending = existingItems.find(
    (q) => q.recordId === item.recordId && (q.queueStatus === 'pending' || q.queueStatus === 'failed')
  );
  const itemToStore: OfflineAttendancePayload = duplicatePending
    ? {
        ...item,
        uuid: duplicatePending.uuid,
        retryCount: 0,
      }
    : item;

  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(itemToStore);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateOfflineQueueItem(item: OfflineAttendancePayload): Promise<void> {
  const idb = await openSyncDb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeOfflineQueueItem(uuid: string): Promise<void> {
  const idb = await openSyncDb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(uuid);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function syncPendingQueue(
  currentUserRole: UserRole | undefined,
  forceOverwriteUuid?: string
): Promise<{ synced: number; conflicts: number; failed: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid || !navigator.onLine) {
    return { synced: 0, conflicts: 0, failed: 0 };
  }
  if (!isStaffRole(currentUserRole)) {
    return { synced: 0, conflicts: 0, failed: 0 };
  }

  const items = await getAllOfflineQueueItems();
  const targets = items.filter((item) =>
    forceOverwriteUuid
      ? item.uuid === forceOverwriteUuid
      : item.queueStatus === 'pending' || item.queueStatus === 'failed'
  );

  let synced = 0;
  let conflicts = 0;
  let failed = 0;

  for (const item of targets) {
    if (item.recordedBy !== uid) {
      await updateOfflineQueueItem({
        ...item,
        queueStatus: 'failed',
        lastError: 'عدم تطابق هوية المستخدم مع صاحب العملية المحلية.',
      });
      failed++;
      continue;
    }

    const recordRef = doc(db, 'attendance_records', item.recordId);
    try {
      const existingSnap = await getDoc(recordRef);
      const nowIso = new Date().toISOString();

      if (existingSnap.exists() && !forceOverwriteUuid) {
        const serverData = existingSnap.data();
        if (serverData.isApproved) {
          await updateOfflineQueueItem({
            ...item,
            queueStatus: 'conflict',
            conflictServerStatus: serverData.status,
            conflictServerRecordedBy: serverData.recordedByName,
            lastError: 'تم اعتماد الجلسة على الخادم قبل المزامنة.',
          });
          await pushSyncQueueAudit(item, 'conflict', 'الجلسة معتمدة مسبقاً على الخادم.');
          conflicts++;
          continue;
        }
        if (
          serverData.idempotencyUuid !== item.uuid &&
          serverData.status !== item.status
        ) {
          await updateOfflineQueueItem({
            ...item,
            queueStatus: 'conflict',
            conflictServerStatus: serverData.status,
            conflictServerRecordedBy: serverData.recordedByName,
            lastError: `تعارض في الحالة: الخادم (${serverData.status}) مقابل المحلي (${item.status}).`,
          });
          await pushSyncQueueAudit(
            item,
            'conflict',
            `تعارض حالة بين الخادم (${serverData.status}) والمحلي (${item.status})`
          );
          conflicts++;
          continue;
        }
      }

      const sessionRef = doc(db, 'attendance_sessions', item.sessionId);
      const sessionSnap = await getDoc(sessionRef);
      if (!sessionSnap.exists()) {
        await setDoc(sessionRef, {
          date: item.date,
          shift: item.shift,
          departmentId: item.departmentId,
          siteId: item.siteId,
          status: 'draft',
          totalCount: 1,
          presentCount: item.status === 'present' ? 1 : 0,
          absentCount: item.status === 'absent' ? 1 : 0,
          lateCount: item.status === 'late' ? 1 : 0,
          leaveCount: item.status === 'leave' ? 1 : 0,
          missionCount: item.status === 'official_mission' ? 1 : 0,
          suspendedCount: item.status === 'suspended' ? 1 : 0,
          createdBy: uid,
          createdByName: item.recordedByName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (existingSnap.exists()) {
        await setDoc(
          recordRef,
          {
            idempotencyUuid: existingSnap.data().idempotencyUuid,
            sessionId: item.sessionId,
            employeeId: item.employeeId,
            jobNumber: item.jobNumber,
            employeeName: item.employeeName,
            departmentId: item.departmentId,
            siteId: item.siteId,
            date: item.date,
            shift: item.shift,
            status: item.status,
            notes: item.notes || '',
            networkPointId: item.networkPointId || '',
            networkType: item.networkType,
            recordedBy: uid,
            recordedByName: item.recordedByName,
            clientRecordedAt: item.clientRecordedAt,
            syncedAt: nowIso,
            syncSource: item.syncSource,
            isApproved: false,
            createdAt: existingSnap.data().createdAt,
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );
      } else {
        await setDoc(recordRef, {
          idempotencyUuid: item.uuid,
          sessionId: item.sessionId,
          employeeId: item.employeeId,
          jobNumber: item.jobNumber,
          employeeName: item.employeeName,
          departmentId: item.departmentId,
          siteId: item.siteId,
          date: item.date,
          shift: item.shift,
          status: item.status,
          notes: item.notes || '',
          networkPointId: item.networkPointId || '',
          networkType: item.networkType,
          recordedBy: uid,
          recordedByName: item.recordedByName,
          clientRecordedAt: item.clientRecordedAt,
          syncedAt: nowIso,
          syncSource: item.syncSource,
          isApproved: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await updateOfflineQueueItem({
        ...item,
        queueStatus: 'synced',
        syncedAt: nowIso,
        lastError: undefined,
      });
      await pushSyncQueueAudit(item, 'synced');
      synced++;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await updateOfflineQueueItem({
        ...item,
        queueStatus: 'failed',
        retryCount: item.retryCount + 1,
        lastError: msg.slice(0, 220),
      });
      if (msg.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.WRITE, `attendance_records/${item.recordId}`);
      }
      failed++;
    }
  }

  return { synced, conflicts, failed };
}

async function pushSyncQueueAudit(
  item: OfflineAttendancePayload,
  status: SyncQueueStatus,
  conflictReason?: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await setDoc(doc(db, 'sync_queue', item.uuid), {
      uuid: item.uuid,
      operationType: 'attendance_record',
      targetDocId: item.recordId,
      deviceLabel: `Web-Client (${item.syncSource})`,
      userId: uid,
      userName: item.recordedByName,
      status,
      conflictReason: conflictReason || '',
      payloadSummary: `${item.employeeName} (${item.jobNumber}) - ${item.date} / ${item.shift} -> ${item.status}`,
      clientTimestamp: item.clientRecordedAt,
      syncedTimestamp: status === 'synced' ? new Date().toISOString() : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (status === 'conflict') {
      await addDoc(collection(db, 'notifications'), {
        type: 'sync_delay',
        title: 'تعارض مزامنة تحضير',
        message: `تعارض في سجل ${item.employeeName} (${item.date} - ${item.shift}) يتطلب مراجعة المسؤول.`,
        severity: 'warning',
        isRead: false,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking audit mirror for offline resilience
  }
}
