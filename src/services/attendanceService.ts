import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  addDoc,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AttendanceRecord,
  AttendanceSession,
  AttendanceShift,
  AttendanceStatus,
  AuditLog,
  Department,
  Employee,
  NetworkPoint,
  NetworkRecordType,
  NotificationItem,
  Site,
  SyncQueueItem,
  SystemSettings,
  UserAccount,
  UserRole,
} from '../models/types';
import { ATTENDANCE_STATUS_LABELS, SHIFT_LABELS } from '../models/types';
import { enqueueOfflineAttendance } from './offlineSync';

export function buildSessionId(
  date: string,
  shift: AttendanceShift,
  departmentId: string,
  siteId: string
): string {
  return `${date}_${shift}_${departmentId}_${siteId}`;
}

export function buildRecordId(
  date: string,
  shift: AttendanceShift,
  employeeId: string
): string {
  return `${date}_${shift}_${employeeId}`;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '');
  }
  return `uuid_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function logAuditEvent(params: {
  action: string;
  category: AuditLog['category'];
  actorId: string;
  actorName: string;
  actorRole: string;
  targetPath?: string;
  details: string;
  severity?: AuditLog['severity'];
}): Promise<void> {
  try {
    await addDoc(collection(db, 'audit_logs'), {
      action: params.action.slice(0, 80),
      category: params.category,
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 120),
      actorRole: params.actorRole.slice(0, 32),
      targetPath: (params.targetPath || '').slice(0, 180),
      details: params.details.slice(0, 500),
      severity: params.severity || 'info',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit logging during degraded connectivity
  }
}

export async function createNotification(params: {
  type: NotificationItem['type'];
  title: string;
  message: string;
  severity?: NotificationItem['severity'];
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await addDoc(collection(db, 'notifications'), {
      type: params.type,
      title: params.title.slice(0, 140),
      message: params.message.slice(0, 400),
      severity: params.severity || 'info',
      isRead: false,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort notification
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  const path = `notifications/${id}`;
  try {
    await updateDoc(doc(db, 'notifications', id), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveDepartment(
  dept: Omit<Department, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
  actor: UserAccount
): Promise<void> {
  const path = `departments/${dept.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'departments', dept.id), {
        code: dept.code.trim(),
        name: dept.name.trim(),
        sections: dept.sections.slice(0, 30),
        commanderName: (dept.commanderName || '').trim(),
        isActive: dept.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'departments', dept.id), {
        code: dept.code.trim(),
        name: dept.name.trim(),
        sections: dept.sections.slice(0, 30),
        commanderName: (dept.commanderName || '').trim(),
        isActive: dept.isActive,
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      action: isNew ? 'إنشاء إدارة' : 'تحديث إدارة',
      category: 'personnel',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: path,
      details: `${isNew ? 'إضافة' : 'تعديل'} الإدارة: ${dept.name} (${dept.code})`,
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function saveSite(
  site: Omit<Site, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
  actor: UserAccount
): Promise<void> {
  const path = `sites/${site.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'sites', site.id), {
        code: site.code.trim(),
        name: site.name.trim(),
        departmentId: site.departmentId,
        location: (site.location || '').trim(),
        isActive: site.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'sites', site.id), {
        code: site.code.trim(),
        name: site.name.trim(),
        departmentId: site.departmentId,
        location: (site.location || '').trim(),
        isActive: site.isActive,
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      action: isNew ? 'إنشاء موقع' : 'تحديث موقع',
      category: 'personnel',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: path,
      details: `${isNew ? 'إضافة' : 'تعديل'} الموقع: ${site.name} (${site.code})`,
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function saveEmployee(
  employee: Omit<Employee, 'createdAt' | 'updatedAt' | 'createdBy'>,
  isNew: boolean,
  actor: UserAccount,
  existingEmployees: Employee[]
): Promise<void> {
  const cleanJobNumber = employee.jobNumber.trim();
  const duplicate = existingEmployees.find(
    (e) => e.jobNumber.toLowerCase() === cleanJobNumber.toLowerCase() && e.id !== employee.id
  );
  if (duplicate) {
    throw new Error(`الرقم الوظيفي (${cleanJobNumber}) مسجل مسبقاً للفرد: ${duplicate.fullName}`);
  }

  const path = `employees/${employee.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'employees', employee.id), {
        jobNumber: cleanJobNumber,
        fullName: employee.fullName.trim(),
        rank: (employee.rank || '').trim(),
        departmentId: employee.departmentId,
        section: employee.section.trim(),
        siteId: employee.siteId,
        employmentStatus: employee.employmentStatus,
        phone: (employee.phone || '').trim(),
        email: (employee.email || '').trim(),
        hireDate: employee.hireDate,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'employees', employee.id), {
        jobNumber: cleanJobNumber,
        fullName: employee.fullName.trim(),
        rank: (employee.rank || '').trim(),
        departmentId: employee.departmentId,
        section: employee.section.trim(),
        siteId: employee.siteId,
        employmentStatus: employee.employmentStatus,
        phone: (employee.phone || '').trim(),
        email: (employee.email || '').trim(),
        hireDate: employee.hireDate,
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      action: isNew ? 'إضافة فرد' : 'تحديث بيانات فرد',
      category: 'personnel',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: path,
      details: `${employee.fullName} - الرقم الوظيفي: ${cleanJobNumber}`,
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function recordAttendanceBatch(params: {
  entries: { employee: Employee; status: AttendanceStatus; notes?: string }[];
  date: string;
  shift: AttendanceShift;
  departmentId: string;
  siteId: string;
  networkPointId?: string;
  networkType: NetworkRecordType;
  actor: UserAccount;
  isOnline: boolean;
  gatewayOnline: boolean;
}): Promise<{ savedOnline: number; queuedOffline: number; sentToGateway: number }> {
  const {
    entries,
    date,
    shift,
    departmentId,
    siteId,
    networkPointId,
    networkType,
    actor,
    isOnline,
    gatewayOnline,
  } = params;

  const sessionId = buildSessionId(date, shift, departmentId, siteId);
  const clientRecordedAt = new Date().toISOString();

  let savedOnline = 0;
  let queuedOffline = 0;
  let sentToGateway = 0;

  if (!isOnline) {
    for (const entry of entries) {
      const recordId = buildRecordId(date, shift, entry.employee.id);
      const uuid = generateUuid();
      await enqueueOfflineAttendance({
        uuid,
        recordId,
        sessionId,
        employeeId: entry.employee.id,
        jobNumber: entry.employee.jobNumber,
        employeeName: entry.employee.fullName,
        departmentId: entry.employee.departmentId,
        siteId: entry.employee.siteId,
        date,
        shift,
        status: entry.status,
        notes: entry.notes || '',
        networkPointId: networkPointId || '',
        networkType: 'offline_cache',
        recordedBy: actor.uid,
        recordedByName: actor.displayName,
        recordedByRole: actor.role,
        clientRecordedAt,
        syncSource: 'web',
        queueStatus: 'pending',
        retryCount: 0,
      });
      queuedOffline++;
    }
    return { savedOnline, queuedOffline, sentToGateway };
  }

  // Verify session is not already approved
  const sessionRef = doc(db, 'attendance_sessions', sessionId);
  const existingSessionSnap = await getDoc(sessionRef);
  if (existingSessionSnap.exists() && existingSessionSnap.data().status === 'approved') {
    throw new Error('هذه الفترة معتمدة ومغلقة. يتطلب التعديل إلغاء الاعتماد من مدير النظام أولاً.');
  }

  const counts = {
    total: entries.length,
    present: 0,
    absent: 0,
    late: 0,
    leave: 0,
    mission: 0,
    suspended: 0,
  };
  for (const e of entries) {
    if (e.status === 'present') counts.present++;
    if (e.status === 'absent') counts.absent++;
    if (e.status === 'late') counts.late++;
    if (e.status === 'leave') counts.leave++;
    if (e.status === 'official_mission') counts.mission++;
    if (e.status === 'suspended') counts.suspended++;
  }

  try {
    if (!existingSessionSnap.exists()) {
      await setDoc(sessionRef, {
        date,
        shift,
        departmentId,
        siteId,
        status: 'draft',
        totalCount: counts.total,
        presentCount: counts.present,
        absentCount: counts.absent,
        lateCount: counts.late,
        leaveCount: counts.leave,
        missionCount: counts.mission,
        suspendedCount: counts.suspended,
        createdBy: actor.uid,
        createdByName: actor.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(sessionRef, {
        totalCount: counts.total,
        presentCount: counts.present,
        absentCount: counts.absent,
        lateCount: counts.late,
        leaveCount: counts.leave,
        missionCount: counts.mission,
        suspendedCount: counts.suspended,
        updatedAt: serverTimestamp(),
      });
    }

    const token = await auth.currentUser?.getIdToken().catch(() => null);

    // Chunk writes into batches of 200
    for (let i = 0; i < entries.length; i += 200) {
      const chunk = entries.slice(i, i + 200);
      const batch = writeBatch(db);

      for (const entry of chunk) {
        const recordId = buildRecordId(date, shift, entry.employee.id);
        const recordRef = doc(db, 'attendance_records', recordId);
        const existingRecSnap = await getDoc(recordRef);
        const uuid = existingRecSnap.exists()
          ? existingRecSnap.data().idempotencyUuid
          : generateUuid();

        if (existingRecSnap.exists()) {
          batch.update(recordRef, {
            status: entry.status,
            notes: (entry.notes || '').slice(0, 300),
            networkPointId: networkPointId || '',
            networkType,
            recordedBy: actor.uid,
            recordedByName: actor.displayName,
            clientRecordedAt,
            syncedAt: new Date().toISOString(),
            syncSource: 'web',
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(recordRef, {
            idempotencyUuid: uuid,
            sessionId,
            employeeId: entry.employee.id,
            jobNumber: entry.employee.jobNumber,
            employeeName: entry.employee.fullName,
            departmentId: entry.employee.departmentId,
            siteId: entry.employee.siteId,
            date,
            shift,
            status: entry.status,
            notes: (entry.notes || '').slice(0, 300),
            networkPointId: networkPointId || '',
            networkType,
            recordedBy: actor.uid,
            recordedByName: actor.displayName,
            clientRecordedAt,
            syncedAt: new Date().toISOString(),
            syncSource: 'web',
            isApproved: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        savedOnline++;

        if (gatewayOnline && token) {
          fetch('/api/gateway/attendance', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              uuid,
              recordId,
              sessionId,
              employeeId: entry.employee.id,
              jobNumber: entry.employee.jobNumber,
              employeeName: entry.employee.fullName,
              departmentId: entry.employee.departmentId,
              siteId: entry.employee.siteId,
              date,
              shift,
              status: entry.status,
              notes: entry.notes || '',
              networkPointId: networkPointId || '',
              networkType,
              clientRecordedAt,
            }),
          })
            .then((r) => {
              if (r.ok) sentToGateway++;
            })
            .catch(() => {});
        }
      }
      await batch.commit();
    }

    await logAuditEvent({
      action: 'تسجيل تحضير',
      category: 'attendance',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: `attendance_sessions/${sessionId}`,
      details: `تسجيل ${savedOnline} سجل (${SHIFT_LABELS[shift]} - ${date}) · حاضر: ${counts.present} · غائب: ${counts.absent} · متأخر: ${counts.late}`,
    });

    if (counts.absent > 0) {
      await createNotification({
        type: 'absence_alert',
        title: `تنبيه غياب (${SHIFT_LABELS[shift]})`,
        message: `تم رصد ${counts.absent} حالة غياب بتاريخ ${date} في جلسة ${sessionId}.`,
        severity: 'warning',
      });
    }

    return { savedOnline, queuedOffline, sentToGateway };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `attendance_sessions/${sessionId}`);
  }
}

export async function approveAttendanceSession(
  session: AttendanceSession,
  records: AttendanceRecord[],
  actor: UserAccount
): Promise<void> {
  const sessionRef = doc(db, 'attendance_sessions', session.id);
  try {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();

    batch.update(sessionRef, {
      status: 'approved',
      approvedBy: actor.uid,
      approvedByName: actor.displayName,
      approvedAt: nowIso,
      updatedAt: serverTimestamp(),
    });

    for (const r of records) {
      if (!r.isApproved) {
        batch.update(doc(db, 'attendance_records', r.id), {
          isApproved: true,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();

    await logAuditEvent({
      action: 'اعتماد التحضير',
      category: 'attendance',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: `attendance_sessions/${session.id}`,
      details: `اعتماد جلسة ${SHIFT_LABELS[session.shift]} بتاريخ ${session.date} (${records.length} فرد)`,
    });

    await createNotification({
      type: 'session_approved',
      title: 'تم اعتماد التحضير اليومي',
      message: `اعتمد ${actor.displayName} تحضير ${SHIFT_LABELS[session.shift]} ليوم ${session.date}.`,
      severity: 'info',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `attendance_sessions/${session.id}`);
  }
}

export async function revokeAttendanceSession(
  session: AttendanceSession,
  records: AttendanceRecord[],
  reason: string,
  actor: UserAccount
): Promise<void> {
  const sessionRef = doc(db, 'attendance_sessions', session.id);
  try {
    const batch = writeBatch(db);
    batch.update(sessionRef, {
      status: 'revoked',
      revokedBy: actor.uid,
      revokedReason: reason.trim().slice(0, 240) || 'إلغاء اعتماد للمراجعة الإدارية',
      updatedAt: serverTimestamp(),
    });

    for (const r of records) {
      if (r.isApproved) {
        batch.update(doc(db, 'attendance_records', r.id), {
          isApproved: false,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();

    await logAuditEvent({
      action: 'إلغاء اعتماد التحضير',
      category: 'security',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: `attendance_sessions/${session.id}`,
      details: `إلغاء اعتماد جلسة ${session.id} · السبب: ${reason}`,
      severity: 'warning',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `attendance_sessions/${session.id}`);
  }
}

export async function updateUserAccountAdmin(
  targetUid: string,
  updates: {
    role: UserRole;
    isActive: boolean;
    jobNumber?: string;
    departmentId?: string;
    siteId?: string;
    displayName: string;
  },
  actor: UserAccount
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      displayName: updates.displayName.trim(),
      role: updates.role,
      isActive: updates.isActive,
      jobNumber: (updates.jobNumber || '').trim(),
      departmentId: updates.departmentId || '',
      siteId: updates.siteId || '',
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      action: 'تحديث صلاحيات مستخدم',
      category: 'auth',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: path,
      details: `تعديل حساب ${updates.displayName} -> الدور: ${updates.role} · الحالة: ${updates.isActive ? 'نشط' : 'معطل'}`,
      severity: 'warning',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveNetworkPoint(
  point: Omit<NetworkPoint, 'createdAt' | 'updatedAt' | 'createdBy'>,
  isNew: boolean,
  actor: UserAccount
): Promise<void> {
  const path = `network_points/${point.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'network_points', point.id), {
        name: point.name.trim(),
        connectionType: point.connectionType,
        identifier: point.identifier.trim(),
        gatewayEndpoint: (point.gatewayEndpoint || '').trim(),
        siteId: point.siteId,
        isAllowed: point.isAllowed,
        requireServerAuth: point.requireServerAuth,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'network_points', point.id), {
        name: point.name.trim(),
        connectionType: point.connectionType,
        identifier: point.identifier.trim(),
        gatewayEndpoint: (point.gatewayEndpoint || '').trim(),
        siteId: point.siteId,
        isAllowed: point.isAllowed,
        requireServerAuth: point.requireServerAuth,
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      action: isNew ? 'إضافة نقطة شبكة' : 'تحديث نقطة شبكة',
      category: 'network',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: path,
      details: `${point.name} (${point.connectionType}) - ${point.isAllowed ? 'معتمدة' : 'موقوفة'}`,
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function saveSystemSettings(
  settings: Omit<SystemSettings, 'id' | 'createdAt' | 'updatedAt' | 'updatedBy'>,
  actor: UserAccount
): Promise<void> {
  const path = 'system_settings/global';
  try {
    const existing = await getDoc(doc(db, 'system_settings', 'global'));
    if (existing.exists()) {
      await updateDoc(doc(db, 'system_settings', 'global'), {
        ...settings,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'system_settings', 'global'), {
        ...settings,
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      action: 'تحديث إعدادات النظام',
      category: 'settings',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      targetPath: path,
      details: 'تحديث مواقيت الفترات وسياسة الشبكات والمزامنة',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function exportEmployeesToExcel(
  employees: Employee[],
  departments: Department[],
  sites: Site[]
): void {
  const deptMap = new Map(departments.map((d) => [d.id, d.name]));
  const siteMap = new Map(sites.map((s) => [s.id, s.name]));

  const rows = employees.map((e) => ({
    'الرقم الوظيفي': e.jobNumber,
    'الرتبة': e.rank || '',
    'الاسم الكامل': e.fullName,
    'الإدارة': deptMap.get(e.departmentId) || e.departmentId,
    'القسم': e.section,
    'الموقع الإداري': siteMap.get(e.siteId) || e.siteId,
    'الحالة الوظيفية': e.employmentStatus,
    'رقم الهاتف': e.phone || '',
    'البريد الإلكتروني': e.email || '',
    'تاريخ التعيين': e.hireDate,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'الأفراد');
  XLSX.writeFile(wb, `ThirdDivision_Personnel_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportAttendanceReportToExcel(
  records: AttendanceRecord[],
  departments: Department[],
  sites: Site[],
  title = 'تقرير التحضير المعتمد'
): void {
  const deptMap = new Map(departments.map((d) => [d.id, d.name]));
  const siteMap = new Map(sites.map((s) => [s.id, s.name]));

  const rows = records.map((r) => ({
    'التاريخ': r.date,
    'الفترة': SHIFT_LABELS[r.shift] || r.shift,
    'الرقم الوظيفي': r.jobNumber,
    'الاسم': r.employeeName,
    'الإدارة': deptMap.get(r.departmentId) || r.departmentId,
    'الموقع': siteMap.get(r.siteId) || r.siteId,
    'الحالة': ATTENDANCE_STATUS_LABELS[r.status] || r.status,
    'معتمد': r.isApproved ? 'نعم' : 'لا',
    'مسؤول التحضير': r.recordedByName,
    'الشبكة': r.networkType,
    'ملاحظات': r.notes || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 30));
  XLSX.writeFile(wb, `ThirdDivision_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function parseAndImportEmployeesExcel(
  file: File,
  departments: Department[],
  sites: Site[],
  existingEmployees: Employee[],
  actor: UserAccount
): Promise<{ imported: number; skippedDuplicates: number }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  const existingJobs = new Set(existingEmployees.map((e) => e.jobNumber.toLowerCase()));
  const defaultDept = departments[0]?.id || 'dept_ops';
  const defaultSite = sites[0]?.id || 'site_hq';

  let imported = 0;
  let skippedDuplicates = 0;
  const batch = writeBatch(db);

  for (const row of rawRows.slice(0, 300)) {
    const jobNumber = String(
      row['الرقم الوظيفي'] || row['jobNumber'] || row['JobNumber'] || ''
    ).trim();
    const fullName = String(
      row['الاسم الكامل'] || row['fullName'] || row['FullName'] || ''
    ).trim();

    if (!jobNumber || !fullName || !/^[a-zA-Z0-9_-]+$/.test(jobNumber)) continue;
    if (existingJobs.has(jobNumber.toLowerCase())) {
      skippedDuplicates++;
      continue;
    }
    existingJobs.add(jobNumber.toLowerCase());

    const deptInput = String(row['الإدارة'] || row['departmentId'] || '').trim();
    const matchedDept = departments.find(
      (d) => d.id === deptInput || d.name === deptInput || d.code === deptInput
    );
    const siteInput = String(row['الموقع الإداري'] || row['الموقع'] || row['siteId'] || '').trim();
    const matchedSite = sites.find(
      (s) => s.id === siteInput || s.name === siteInput || s.code === siteInput
    );

    const empId = `emp_${jobNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    batch.set(doc(db, 'employees', empId), {
      jobNumber,
      fullName: fullName.slice(0, 140),
      rank: String(row['الرتبة'] || row['rank'] || 'جندي').slice(0, 60),
      departmentId: matchedDept?.id || defaultDept,
      section: String(row['القسم'] || row['section'] || 'القسم العام').slice(0, 100),
      siteId: matchedSite?.id || defaultSite,
      employmentStatus: 'active',
      phone: String(row['رقم الهاتف'] || row['phone'] || '').slice(0, 32),
      email: String(row['البريد الإلكتروني'] || row['email'] || '').slice(0, 160),
      hireDate: String(row['تاريخ التعيين'] || row['hireDate'] || '2024-01-01').slice(0, 10),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    imported++;
  }

  if (imported > 0) {
    await batch.commit();
    await logAuditEvent({
      action: 'استيراد أفراد من Excel',
      category: 'personnel',
      actorId: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      details: `تم استيراد ${imported} فرداً وتجاهل ${skippedDuplicates} رقم وظيفي مكرر.`,
    });
  }

  return { imported, skippedDuplicates };
}

// Explicit staging/development dataset generator (100 employees across 5 departments & 6 sites)
// Only runs when explicitly invoked by an Admin button—never runs automatically in production.
export async function seedDevelopmentRoster(actor: UserAccount): Promise<number> {
  const departments: Omit<Department, 'createdAt' | 'updatedAt'>[] = [
    { id: 'dept_ops', code: 'OPS-01', name: 'إدارة العمليات والطوارئ', sections: ['غرفة العمليات', 'التدخل السريع', 'المناوبات الميدانية'], commanderName: 'العقيد ناصر الحمادي', isActive: true },
    { id: 'dept_sec', code: 'SEC-02', name: 'إدارة الأمن والحماية', sections: ['أمن المنشآت', 'الدوريات', 'التفتيش'], commanderName: 'المقدم صالح المقطري', isActive: true },
    { id: 'dept_hr', code: 'HR-03', name: 'إدارة شؤون الأفراد', sections: ['السجلات والتجنيد', 'التحضير والمتابعة', 'الإجازات'], commanderName: 'الرائد خالد العواضي', isActive: true },
    { id: 'dept_log', code: 'LOG-04', name: 'إدارة الإمداد والتموين', sections: ['النقل والآليات', 'المخازن', 'الاتصالات'], commanderName: 'الرائد علي الشميري', isActive: true },
    { id: 'dept_trn', code: 'TRN-05', name: 'إدارة التدريب والتأهيل', sections: ['اللياقة الميدانية', 'التدريب التخصصي'], commanderName: 'النقيب سامي الوصابي', isActive: true },
  ];

  const sites: Omit<Site, 'createdAt' | 'updatedAt'>[] = [
    { id: 'site_hq', code: 'HQ-01', name: 'مقر قيادة الفرقة الثالثة', departmentId: 'dept_ops', location: 'المعسكر الرئيسي', isActive: true },
    { id: 'site_north', code: 'NTH-02', name: 'نقطة القطاع الشمالي', departmentId: 'dept_sec', location: 'البوابة الشمالية', isActive: true },
    { id: 'site_south', code: 'STH-03', name: 'نقطة القطاع الجنوبي', departmentId: 'dept_sec', location: 'المحور الجنوبي', isActive: true },
    { id: 'site_log', code: 'LOG-04', name: 'معسكر الإمداد والآليات', departmentId: 'dept_log', location: 'المنطقة اللوجستية', isActive: true },
    { id: 'site_trn', code: 'TRN-05', name: 'ميدان التدريب الميداني', departmentId: 'dept_trn', location: 'الساحة الشرقية', isActive: true },
    { id: 'site_hr', code: 'HR-06', name: 'مجمع الشؤون الإدارية', departmentId: 'dept_hr', location: 'مبنى الأفراد', isActive: true },
  ];

  const batch1 = writeBatch(db);
  for (const d of departments) {
    batch1.set(doc(db, 'departments', d.id), { ...d, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  for (const s of sites) {
    batch1.set(doc(db, 'sites', s.id), { ...s, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  batch1.set(doc(db, 'network_points', 'net_hq_lan'), {
    name: 'الشبكة السلكية الرئيسية - قيادة الفرقة',
    connectionType: 'ethernet_lan',
    identifier: '192.168.30.0/24',
    gatewayEndpoint: '/api/gateway/health',
    siteId: 'site_hq',
    isAllowed: true,
    requireServerAuth: true,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch1.set(doc(db, 'network_points', 'net_camp_wifi'), {
    name: 'شبكة Wi-Fi قطاع العمليات',
    connectionType: 'wifi',
    identifier: '3RD-DIV-OPS-WIFI',
    gatewayEndpoint: '/api/gateway/health',
    siteId: 'site_north',
    isAllowed: true,
    requireServerAuth: true,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch1.commit();

  const firstNames = ['أحمد', 'محمد', 'علي', 'صالح', 'خالد', 'عبدالله', 'سعيد', 'ناصر', 'فهد', 'ياسر'];
  const middleNames = ['علي', 'حسين', 'قاسم', 'سالم', 'محسن', 'عمر', 'صادق', 'منصور', 'راشد', 'هادي'];
  const lastNames = ['الحمادي', 'المقطري', 'العواضي', 'الشميري', 'الوصابي', 'الأصبحي', 'الشرعبي', 'العبسي', 'الخولاني', 'اليافعي'];
  const ranks = ['جندي', 'جندي أول', 'عريف', 'رقيب', 'رقيب أول', 'مساعد', 'ملازم ثاني', 'ملازم أول', 'نقيب'];

  const batch2 = writeBatch(db);
  for (let i = 1; i <= 100; i++) {
    const dept = departments[(i - 1) % departments.length];
    const matchingSites = sites.filter((s) => s.departmentId === dept.id);
    const site = matchingSites[(i - 1) % matchingSites.length] || sites[0];
    const section = dept.sections[(i - 1) % dept.sections.length];
    const jobNum = `TD-${String(3000 + i)}`;
    const fullName = `${firstNames[(i - 1) % 10]} ${middleNames[Math.floor((i - 1) / 10) % 10]} ${lastNames[(i * 3) % 10]}`;

    batch2.set(doc(db, 'employees', `emp_${jobNum}`), {
      jobNumber: jobNum,
      fullName,
      rank: ranks[i % ranks.length],
      departmentId: dept.id,
      section,
      siteId: site.id,
      employmentStatus: 'active',
      phone: `77${String(1000000 + i * 73).slice(0, 7)}`,
      email: `${jobNum.toLowerCase()}@third-division.local`,
      hireDate: `202${(i % 4) + 1}-0${(i % 9) + 1}-15`,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch2.commit();

  await logAuditEvent({
    action: 'تجهيز بيانات المرحلة التجريبية',
    category: 'settings',
    actorId: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    details: 'تم تحميل 5 إدارات و6 مواقع و100 فرد بنجاح.',
  });

  return 100;
}
