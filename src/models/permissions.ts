import type { UserRole } from './types';

export type Permission =
  | 'dashboard.view'
  | 'attendance.record'
  | 'attendance.batch'
  | 'attendance.approve'
  | 'attendance.revoke'
  | 'personnel.view'
  | 'personnel.manage'
  | 'personnel.import_export'
  | 'org.view'
  | 'org.manage'
  | 'users.view'
  | 'users.manage'
  | 'network.view'
  | 'network.manage'
  | 'sync.view'
  | 'sync.resolve_conflicts'
  | 'reports.view'
  | 'reports.export'
  | 'audit.view'
  | 'settings.view'
  | 'settings.manage'
  | 'backup.manage';

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  super_admin: [
    'dashboard.view',
    'attendance.record',
    'attendance.batch',
    'attendance.approve',
    'attendance.revoke',
    'personnel.view',
    'personnel.manage',
    'personnel.import_export',
    'org.view',
    'org.manage',
    'users.view',
    'users.manage',
    'network.view',
    'network.manage',
    'sync.view',
    'sync.resolve_conflicts',
    'reports.view',
    'reports.export',
    'audit.view',
    'settings.view',
    'settings.manage',
    'backup.manage',
  ],
  admin: [
    'dashboard.view',
    'attendance.record',
    'attendance.batch',
    'attendance.approve',
    'attendance.revoke',
    'personnel.view',
    'personnel.manage',
    'personnel.import_export',
    'org.view',
    'org.manage',
    'users.view',
    'users.manage',
    'network.view',
    'network.manage',
    'sync.view',
    'sync.resolve_conflicts',
    'reports.view',
    'reports.export',
    'audit.view',
    'settings.view',
    'settings.manage',
    'backup.manage',
  ],
  attendance_manager: [
    'dashboard.view',
    'attendance.record',
    'attendance.batch',
    'attendance.approve',
    'personnel.view',
    'org.view',
    'network.view',
    'sync.view',
    'reports.view',
    'reports.export',
    'audit.view',
    'settings.view',
  ],
  supervisor: [
    'dashboard.view',
    'attendance.record',
    'attendance.batch',
    'personnel.view',
    'org.view',
    'network.view',
    'sync.view',
    'reports.view',
    'audit.view',
    'settings.view',
  ],
  reports_viewer: [
    'dashboard.view',
    'personnel.view',
    'org.view',
    'network.view',
    'sync.view',
    'reports.view',
    'reports.export',
    'audit.view',
    'settings.view',
  ],
  employee: ['dashboard.view'],
};

export function hasPermission(role: UserRole | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function isStaffRole(role: UserRole | undefined | null): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'attendance_manager' || role === 'supervisor';
}

export function isAdminRole(role: UserRole | undefined | null): boolean {
  return role === 'super_admin' || role === 'admin';
}
