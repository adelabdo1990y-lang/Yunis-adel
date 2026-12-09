import type { Timestamp } from 'firebase/firestore';

export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'attendance_manager'
  | 'supervisor'
  | 'employee'
  | 'reports_viewer';

export type AttendanceShift = 'morning' | 'evening' | 'night';

export type AttendanceStatus =
  | 'present'
  | 'absent'
  | 'late'
  | 'leave'
  | 'official_mission'
  | 'suspended';

export type EmploymentStatus = 'active' | 'inactive' | 'transferred' | 'suspended';

export type ConnectionType = 'wifi' | 'ethernet_lan' | 'lan_gateway';
export type NetworkRecordType = ConnectionType | 'offline_cache';
export type SyncSource = 'web' | 'android' | 'lan_gateway';
export type SessionStatus = 'draft' | 'approved' | 'revoked';
export type SyncQueueStatus = 'pending' | 'synced' | 'failed' | 'conflict' | 'resolved';

export interface UserAccount {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  jobNumber?: string;
  role: UserRole;
  departmentId?: string;
  siteId?: string;
  isActive: boolean;
  lastLoginAt?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  sections: string[];
  commanderName?: string;
  isActive: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface Site {
  id: string;
  code: string;
  name: string;
  departmentId: string;
  location?: string;
  isActive: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface Employee {
  id: string;
  jobNumber: string;
  fullName: string;
  rank?: string;
  departmentId: string;
  section: string;
  siteId: string;
  employmentStatus: EmploymentStatus;
  phone?: string;
  email?: string;
  hireDate: string;
  createdBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AttendanceSession {
  id: string;
  date: string;
  shift: AttendanceShift;
  departmentId: string;
  siteId: string;
  status: SessionStatus;
  totalCount: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  leaveCount: number;
  missionCount: number;
  suspendedCount: number;
  createdBy: string;
  createdByName: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  revokedBy?: string;
  revokedReason?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AttendanceRecord {
  id: string;
  idempotencyUuid: string;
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
  clientRecordedAt: string;
  syncedAt?: string;
  syncSource: SyncSource;
  isApproved: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface NetworkPoint {
  id: string;
  name: string;
  connectionType: ConnectionType;
  identifier: string;
  gatewayEndpoint?: string;
  siteId: string;
  isAllowed: boolean;
  requireServerAuth: boolean;
  createdBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface SyncQueueItem {
  id: string;
  uuid: string;
  operationType: 'attendance_record' | 'attendance_session';
  targetDocId: string;
  deviceLabel: string;
  userId: string;
  userName: string;
  status: SyncQueueStatus;
  conflictReason?: string;
  payloadSummary?: string;
  clientTimestamp: string;
  syncedTimestamp?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AuditLog {
  id: string;
  action: string;
  category: 'attendance' | 'personnel' | 'auth' | 'network' | 'sync' | 'security' | 'settings';
  actorId: string;
  actorName: string;
  actorRole: string;
  targetPath?: string;
  details: string;
  severity: 'info' | 'warning' | 'critical';
  createdAt?: Timestamp | string;
}

export interface NotificationItem {
  id: string;
  type:
    | 'session_completed'
    | 'absence_alert'
    | 'sync_delay'
    | 'connection_failure'
    | 'session_approved'
    | 'record_modified'
    | 'security_alert';
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  isRead: boolean;
  createdBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface SystemSettings {
  id: string;
  divisionName: string;
  morningStart: string;
  morningEnd: string;
  eveningStart: string;
  eveningEnd: string;
  nightStart: string;
  nightEnd: string;
  enforceAuthorizedNetwork: boolean;
  allowOfflineQueue: boolean;
  lastBackupAt?: string;
  updatedBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'المشرف العام (Super Admin)',
  admin: 'مدير النظام (Admin)',
  attendance_manager: 'مسؤول التحضير',
  supervisor: 'مشرف موقع',
  employee: 'فرد / منتسب',
  reports_viewer: 'مطلع تقارير',
};

export const SHIFT_LABELS: Record<AttendanceShift, string> = {
  morning: 'الفترة الصباحية',
  evening: 'الفترة المسائية',
  night: 'الفترة الليلية',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'حاضر',
  absent: 'غائب',
  late: 'متأخر',
  leave: 'إجازة',
  official_mission: 'مهمة رسمية',
  suspended: 'موقوف',
};

export const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
  active: 'على رأس العمل',
  inactive: 'معطل / موقوف قيده',
  transferred: 'منقول',
  suspended: 'موقوف إدارياً',
};

export const CONNECTION_TYPE_LABELS: Record<NetworkRecordType, string> = {
  wifi: 'شبكة Wi-Fi معتمدة',
  ethernet_lan: 'شبكة سلكية Ethernet LAN',
  lan_gateway: 'بوابة المعسكر المحلية LAN Gateway',
  offline_cache: 'تخزين محلي دون إنترنت',
};
