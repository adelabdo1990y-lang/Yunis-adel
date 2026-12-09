import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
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
} from 'firebase/firestore';
import {
  LayoutDashboard,
  ClipboardCheck,
  Users,
  Building2,
  Shield,
  Wifi,
  RefreshCw,
  BarChart3,
  Bell,
  FileText,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType, testConnection } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthView } from './components/AuthView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OverviewPage } from './components/OverviewPage';
import { AttendancePage } from './components/AttendancePage';
import { PersonnelPage } from './components/PersonnelPage';
import { UsersNetworksSyncPage } from './components/UsersNetworksSyncPage';
import { ReportsAuditSettingsPage } from './components/ReportsAuditSettingsPage';
import {
  ROLE_LABELS,
  type AttendanceRecord,
  type AttendanceSession,
  type AttendanceShift,
  type AuditLog,
  type Department,
  type Employee,
  type NetworkPoint,
  type NotificationItem,
  type Site,
  type SyncQueueItem,
  type SystemSettings,
  type UserAccount,
} from './models/types';
import { hasPermission } from './models/permissions';
import {
  getAllOfflineQueueItems,
  syncPendingQueue,
  type OfflineAttendancePayload,
} from './services/offlineSync';

type NavTab =
  | 'overview'
  | 'attendance'
  | 'morning'
  | 'evening'
  | 'night'
  | 'employees'
  | 'departments'
  | 'sites'
  | 'users'
  | 'networks'
  | 'sync'
  | 'reports'
  | 'notifications'
  | 'audit'
  | 'settings';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof LayoutDashboard; permission?: Parameters<typeof hasPermission>[1] }[] = [
  { id: 'overview', label: 'الرئيسية', icon: LayoutDashboard },
  { id: 'attendance', label: 'التحضير اليومي', icon: ClipboardCheck, permission: 'attendance.record' },
  { id: 'morning', label: 'التحضير الصباحي', icon: ClipboardCheck, permission: 'attendance.record' },
  { id: 'evening', label: 'التحضير المسائي', icon: ClipboardCheck, permission: 'attendance.record' },
  { id: 'night', label: 'التحضير الليلي', icon: ClipboardCheck, permission: 'attendance.record' },
  { id: 'employees', label: 'إدارة الأفراد', icon: Users, permission: 'personnel.view' },
  { id: 'departments', label: 'الإدارات والأقسام', icon: Building2, permission: 'org.view' },
  { id: 'sites', label: 'المواقع الإدارية', icon: Building2, permission: 'org.view' },
  { id: 'users', label: 'المسؤولون والصلاحيات', icon: Shield, permission: 'users.view' },
  { id: 'networks', label: 'حالة الشبكات', icon: Wifi, permission: 'network.view' },
  { id: 'sync', label: 'حالة المزامنة', icon: RefreshCw, permission: 'sync.view' },
  { id: 'reports', label: 'التقارير', icon: BarChart3, permission: 'reports.view' },
  { id: 'notifications', label: 'الإشعارات', icon: Bell, permission: 'reports.view' },
  { id: 'audit', label: 'سجل العمليات', icon: FileText, permission: 'audit.view' },
  { id: 'settings', label: 'إعدادات النظام', icon: Settings, permission: 'settings.view' },
];

const PRIMARY_ADMIN_EMAIL = 'adelabdo1990y@gmail.com';

function AttendanceDashboardShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccount | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [gatewayOnline, setGatewayOnline] = useState(false);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [networkPoints, setNetworkPoints] = useState<NetworkPoint[]>([]);
  const [cloudSyncQueue, setCloudSyncQueue] = useState<SyncQueueItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<OfflineAttendancePayload[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  useEffect(() => {
    testConnection();
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const refreshOfflineQueue = useCallback(async () => {
    const items = await getAllOfflineQueueItems();
    setOfflineQueue(items);
  }, []);

  const runFirestoreRead = useCallback(
    async <T,>(path: string, op: OperationType, fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (err) {
        handleFirestoreError(err, op, path);
      }
    },
    []
  );

  const loadAllData = useCallback(
    async (profile: UserAccount) => {
      if (!auth.currentUser) return;
      setLoadingData(true);
      try {
        const [deptSnap, siteSnap, settingsSnap] = await Promise.all([
          runFirestoreRead('departments', OperationType.LIST, () =>
            getDocs(query(collection(db, 'departments'), limit(50)))
          ),
          runFirestoreRead('sites', OperationType.LIST, () =>
            getDocs(query(collection(db, 'sites'), limit(100)))
          ),
          runFirestoreRead('system_settings/global', OperationType.GET, () =>
            getDoc(doc(db, 'system_settings', 'global'))
          ),
        ]);

        setDepartments(
          deptSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Department, 'id'>) }))
        );
        setSites(
          siteSnap.docs.map((s) => ({ id: s.id, ...(s.data() as Omit<Site, 'id'>) }))
        );
        if (settingsSnap.exists()) {
          setSettings({
            id: settingsSnap.id,
            ...(settingsSnap.data() as Omit<SystemSettings, 'id'>),
          });
        }

        if (hasPermission(profile.role, 'personnel.view')) {
          const empSnap = await runFirestoreRead('employees', OperationType.LIST, () =>
            getDocs(query(collection(db, 'employees'), limit(300)))
          );
          setEmployees(
            empSnap.docs.map((e) => ({ id: e.id, ...(e.data() as Omit<Employee, 'id'>) }))
          );
        }

        if (hasPermission(profile.role, 'reports.view')) {
          const [sessSnap, recSnap, netSnap, syncSnap, auditSnap, notifSnap] = await Promise.all([
            runFirestoreRead('attendance_sessions', OperationType.LIST, () =>
              getDocs(query(collection(db, 'attendance_sessions'), orderBy('date', 'desc'), limit(100)))
            ),
            runFirestoreRead('attendance_records', OperationType.LIST, () =>
              getDocs(query(collection(db, 'attendance_records'), orderBy('date', 'desc'), limit(300)))
            ),
            runFirestoreRead('network_points', OperationType.LIST, () =>
              getDocs(query(collection(db, 'network_points'), limit(50)))
            ),
            runFirestoreRead('sync_queue', OperationType.LIST, () =>
              getDocs(query(collection(db, 'sync_queue'), orderBy('createdAt', 'desc'), limit(50)))
            ),
            runFirestoreRead('audit_logs', OperationType.LIST, () =>
              getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100)))
            ),
            runFirestoreRead('notifications', OperationType.LIST, () =>
              getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(50)))
            ),
          ]);
          setSessions(
            sessSnap.docs.map((s) => ({ id: s.id, ...(s.data() as Omit<AttendanceSession, 'id'>) }))
          );
          setRecords(
            recSnap.docs.map((r) => ({ id: r.id, ...(r.data() as Omit<AttendanceRecord, 'id'>) }))
          );
          setNetworkPoints(
            netSnap.docs.map((n) => ({ id: n.id, ...(n.data() as Omit<NetworkPoint, 'id'>) }))
          );
          setCloudSyncQueue(
            syncSnap.docs.map((q) => ({ id: q.id, ...(q.data() as Omit<SyncQueueItem, 'id'>) }))
          );
          setAuditLogs(
            auditSnap.docs.map((a) => ({ id: a.id, ...(a.data() as Omit<AuditLog, 'id'>) }))
          );
          setNotifications(
            notifSnap.docs.map((n) => ({ id: n.id, ...(n.data() as Omit<NotificationItem, 'id'>) }))
          );
        } else if (profile.jobNumber) {
          const ownRecSnap = await runFirestoreRead('attendance_records', OperationType.LIST, () =>
            getDocs(
              query(
                collection(db, 'attendance_records'),
                where('jobNumber', '==', profile.jobNumber),
                limit(60)
              )
            )
          );
          setRecords(
            ownRecSnap.docs.map((r) => ({ id: r.id, ...(r.data() as Omit<AttendanceRecord, 'id'>) }))
          );
        }

        if (hasPermission(profile.role, 'users.view')) {
          const usersSnap = await runFirestoreRead('users', OperationType.LIST, () =>
            getDocs(query(collection(db, 'users'), limit(100)))
          );
          setUsers(
            usersSnap.docs.map((u) => ({ id: u.id, ...(u.data() as Omit<UserAccount, 'id'>) }))
          );
        }

        const gw = await fetch('/api/gateway/health').catch(() => null);
        setGatewayOnline(Boolean(gw && gw.ok));
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        setLoadingData(false);
      }
    },
    [runFirestoreRead]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setFatalError(null);
      if (!user) {
        setUserProfile(null);
        setAuthReady(true);
        return;
      }

      const userRef = doc(db, 'users', user.uid);
      let loadedProfile: UserAccount | null = null;
      try {
        const snap = await getDoc(userRef);
        const nowIso = new Date().toISOString();
        if (!snap.exists()) {
          const isPrimary = user.email === PRIMARY_ADMIN_EMAIL && user.emailVerified;
          const initialProfile: UserAccount = {
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || user.email || 'مستخدم النظام',
            role: isPrimary ? 'super_admin' : 'employee',
            isActive: true,
            lastLoginAt: nowIso,
          };
          await setDoc(userRef, {
            ...initialProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          loadedProfile = initialProfile;
          setUserProfile(initialProfile);
        } else {
          const data = snap.data() as UserAccount;
          await updateDoc(userRef, {
            lastLoginAt: nowIso,
            updatedAt: serverTimestamp(),
          });
          loadedProfile = { ...data, lastLoginAt: nowIso };
          setUserProfile(loadedProfile);
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        } catch (wrapped) {
          setFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }

      if (loadedProfile && loadedProfile.isActive) {
        await loadAllData(loadedProfile);
      }

      await refreshOfflineQueue();
      setAuthReady(true);
    });
    return unsub;
  }, [loadAllData, refreshOfflineQueue]);

  // Automatic background sync when connection returns
  useEffect(() => {
    if (!authReady || !isOnline || !userProfile?.isActive) return;
    syncPendingQueue(userProfile.role)
      .then((res) => {
        if (res.synced > 0 || res.conflicts > 0) {
          refreshOfflineQueue();
          loadAllData(userProfile);
        }
      })
      .catch(() => {});
  }, [authReady, isOnline, userProfile, refreshOfflineQueue, loadAllData]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const visibleNavItems = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (!item.permission) return true;
      return hasPermission(userProfile?.role, item.permission);
    });
  }, [userProfile?.role]);

  if (fatalError) {
    throw fatalError;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6" dir="rtl">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#0B192C] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#0B192C]">
            جاري تهيئة منظومة الفرقة الثالثة...
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !userProfile) {
    return <AuthView />;
  }

  if (!userProfile.isActive) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6" dir="rtl">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-700">الحساب معطل إدارياً</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            تم إيقاف صلاحية دخول هذا الحساب. يرجى مراجعة مدير النظام أو المشرف العام لإعادة التفعيل.
          </p>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="px-5 py-2.5 bg-[#0B192C] text-white text-xs font-semibold rounded-lg"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  const todayDate = new Date().toISOString().slice(0, 10);
  const todayRecords = records.filter((r) => r.date === todayDate);

  const activeShiftForTab: AttendanceShift =
    activeTab === 'evening' ? 'evening' : activeTab === 'night' ? 'night' : 'morning';

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex" dir="rtl">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 bg-[#0B192C] text-white flex-col shrink-0 no-print">
        <div className="p-5 border-b border-white/10 flex items-center gap-3">
          <img
            src="/src/assets/images/division_emblem_1796827727930.jpg"
            alt="شعار الفرقة"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-lg object-cover border border-white/20 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">الفرقة الثالثة طوارئ</div>
            <div className="text-[11px] text-slate-300 truncate">نظام التحضير اليومي</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#0B192C] font-semibold'
                    : 'text-slate-200 hover:bg-[#132743]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadNotifCount > 0 && (
                  <span className="font-mono-num text-[11px] font-bold text-amber-500">
                    {unreadNotifCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5 text-xs">
          <div>
            <div className="font-semibold truncate">{userProfile.displayName}</div>
            <div className="text-[11px] text-slate-300 truncate">
              {ROLE_LABELS[userProfile.role]}
            </div>
          </div>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 bg-[#0B192C] text-white flex flex-col h-full p-4">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <span className="text-sm font-bold">القائمة الرئيسية</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-3 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium rounded-lg ${
                      activeTab === item.id ? 'bg-white text-[#0B192C]' : 'text-slate-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="space-y-2 pt-2 border-t border-white/10">
              <PWAInstallButton variant="sidebar" />
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-white/10 rounded-lg text-xs font-semibold"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Header */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 border border-slate-200 rounded-lg text-[#0B192C]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base font-bold text-[#0B192C] whitespace-nowrap truncate">
              قوات الطوارئ اليمنية – الفرقة الثالثة
            </h1>
          </div>

          <div className="hidden md:flex items-center gap-4 text-xs text-slate-600 whitespace-nowrap">
            <span>{isOnline ? 'الاتصال السحابي نشط' : 'وضع عدم الاتصال'}</span>
            <span aria-hidden="true">·</span>
            <span>{ROLE_LABELS[userProfile.role]}</span>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => loadAllData(userProfile)}
              disabled={loadingData}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-20 lg:pb-6 max-w-[1440px] w-full mx-auto">
          {!isOnline && (
            <div className="mb-4 px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-3 no-print">
              <span>وضع العمل دون إنترنت — تُحفظ عمليات التحضير محلياً وتُزامن تلقائياً فور عودة الاتصال.</span>
              <button
                type="button"
                onClick={() => setActiveTab('sync')}
                className="underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                طابور المزامنة
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPage
              userProfile={userProfile}
              employees={employees}
              departments={departments}
              sites={sites}
              sessions={sessions}
              todayRecords={todayRecords}
              auditLogs={auditLogs}
              offlineQueue={offlineQueue}
              onNavigate={(t) => setActiveTab(t as NavTab)}
              onRefreshData={() => loadAllData(userProfile)}
            />
          )}

          {(activeTab === 'attendance' ||
            activeTab === 'morning' ||
            activeTab === 'evening' ||
            activeTab === 'night') && (
            <AttendancePage
              userProfile={userProfile}
              employees={employees}
              departments={departments}
              sites={sites}
              sessions={sessions}
              records={records}
              networkPoints={networkPoints}
              settings={settings}
              initialShift={activeShiftForTab}
              isOnline={isOnline}
              gatewayOnline={gatewayOnline}
              onRefreshData={() => loadAllData(userProfile)}
            />
          )}

          {(activeTab === 'employees' ||
            activeTab === 'departments' ||
            activeTab === 'sites') && (
            <PersonnelPage
              userProfile={userProfile}
              employees={employees}
              departments={departments}
              sites={sites}
              initialSubTab={
                activeTab === 'departments'
                  ? 'departments'
                  : activeTab === 'sites'
                    ? 'sites'
                    : 'employees'
              }
              onRefreshData={() => loadAllData(userProfile)}
            />
          )}

          {(activeTab === 'users' || activeTab === 'networks' || activeTab === 'sync') && (
            <UsersNetworksSyncPage
              activeSection={activeTab}
              userProfile={userProfile}
              users={users}
              departments={departments}
              sites={sites}
              networkPoints={networkPoints}
              cloudSyncQueue={cloudSyncQueue}
              offlineQueue={offlineQueue}
              isOnline={isOnline}
              gatewayOnline={gatewayOnline}
              onRefreshData={() => loadAllData(userProfile)}
              onRefreshOfflineQueue={refreshOfflineQueue}
            />
          )}

          {(activeTab === 'reports' ||
            activeTab === 'notifications' ||
            activeTab === 'audit' ||
            activeTab === 'settings') && (
            <ReportsAuditSettingsPage
              activeSection={activeTab}
              userProfile={userProfile}
              employees={employees}
              departments={departments}
              sites={sites}
              records={records}
              auditLogs={auditLogs}
              notifications={notifications}
              offlineQueue={offlineQueue}
              settings={settings}
              onRefreshData={() => loadAllData(userProfile)}
            />
          )}
        </main>

        {/* Mobile App Bottom Navigation Bar */}
        <nav
          aria-label="التنقل السريع"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 grid grid-cols-4 h-14 no-print"
        >
          {[
            { id: 'overview' as NavTab, label: 'الرئيسية', icon: LayoutDashboard },
            { id: 'attendance' as NavTab, label: 'التحضير', icon: ClipboardCheck },
            { id: 'employees' as NavTab, label: 'الأفراد', icon: Users },
            { id: 'reports' as NavTab, label: 'التقارير', icon: BarChart3 },
          ].map((item) => {
            const Icon = item.icon;
            const active =
              activeTab === item.id ||
              (item.id === 'attendance' &&
                (activeTab === 'morning' || activeTab === 'evening' || activeTab === 'night'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#0B192C]' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AttendanceDashboardShell />
    </ErrorBoundary>
  );
}
