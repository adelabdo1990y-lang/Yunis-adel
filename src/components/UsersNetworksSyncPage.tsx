import { useEffect, useState } from 'react';
import {
  Shield,
  Wifi,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Edit3,
  Server,
  Trash2,
} from 'lucide-react';
import { auth, testConnection } from '../firebase';
import type {
  ConnectionType,
  Department,
  NetworkPoint,
  Site,
  SyncQueueItem,
  UserAccount,
  UserRole,
} from '../models/types';
import { ROLE_LABELS } from '../models/types';
import { hasPermission } from '../models/permissions';
import { saveNetworkPoint, updateUserAccountAdmin } from '../services/attendanceService';
import {
  removeOfflineQueueItem,
  syncPendingQueue,
  type OfflineAttendancePayload,
} from '../services/offlineSync';

interface Props {
  activeSection: 'users' | 'networks' | 'sync';
  userProfile: UserAccount;
  users: UserAccount[];
  departments: Department[];
  sites: Site[];
  networkPoints: NetworkPoint[];
  cloudSyncQueue: SyncQueueItem[];
  offlineQueue: OfflineAttendancePayload[];
  isOnline: boolean;
  gatewayOnline: boolean;
  onRefreshData: () => Promise<void>;
  onRefreshOfflineQueue: () => Promise<void>;
}

export function UsersNetworksSyncPage({
  activeSection,
  userProfile,
  users,
  departments,
  sites,
  networkPoints,
  cloudSyncQueue,
  offlineQueue,
  isOnline,
  gatewayOnline,
  onRefreshData,
  onRefreshOfflineQueue,
}: Props) {
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // User edit modal
  const [editUser, setEditUser] = useState<UserAccount | null>(null);

  // Network point modal
  const [netModal, setNetModal] = useState<null | {
    isNew: boolean;
    id: string;
    name: string;
    connectionType: ConnectionType;
    identifier: string;
    gatewayEndpoint: string;
    siteId: string;
    isAllowed: boolean;
    requireServerAuth: boolean;
  }>(null);

  // Sync tab filter: Pending Sync | Synced | Sync Failed | Conflict Review
  const [syncFilter, setSyncFilter] = useState<
    'all' | 'pending' | 'synced' | 'failed' | 'conflict'
  >('all');
  const [probeResult, setProbeResult] = useState<string>('');
  const [gatewayQueue, setGatewayQueue] = useState<{
    pending: number;
    synced: number;
    failed: number;
    conflict: number;
  } | null>(null);

  const canManageUsers = hasPermission(userProfile.role, 'users.manage');
  const canManageNetworks = hasPermission(userProfile.role, 'network.manage');
  const canResolveConflicts = hasPermission(userProfile.role, 'sync.resolve_conflicts');

  useEffect(() => {
    if (activeSection === 'networks' || activeSection === 'sync') {
      fetchGatewayStats();
    }
  }, [activeSection]);

  async function fetchGatewayStats() {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const resp = await fetch('/api/gateway/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          stats: { pending: number; synced: number; failed: number; conflict: number };
        };
        setGatewayQueue(data.stats);
      }
    } catch {
      // Gateway unavailable
    }
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editUser) return;
    setBusy(true);
    setFeedback(null);
    try {
      await updateUserAccountAdmin(
        editUser.uid,
        {
          displayName: editUser.displayName,
          role: editUser.role,
          isActive: editUser.isActive,
          jobNumber: editUser.jobNumber || '',
          departmentId: editUser.departmentId || '',
          siteId: editUser.siteId || '',
        },
        userProfile
      );
      setEditUser(null);
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم تحديث صلاحيات وبيانات الحساب بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تحديث الحساب.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNetwork(e: React.FormEvent) {
    e.preventDefault();
    if (!netModal) return;
    setBusy(true);
    setFeedback(null);
    try {
      const id = netModal.isNew
        ? `net_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        : netModal.id;
      await saveNetworkPoint(
        {
          id,
          name: netModal.name,
          connectionType: netModal.connectionType,
          identifier: netModal.identifier,
          gatewayEndpoint: netModal.gatewayEndpoint,
          siteId: netModal.siteId,
          isAllowed: netModal.isAllowed,
          requireServerAuth: netModal.requireServerAuth,
        },
        netModal.isNew,
        userProfile
      );
      setNetModal(null);
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم حفظ إعدادات نقطة الشبكة بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ نقطة الشبكة.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleProbeServers() {
    setBusy(true);
    setProbeResult('');
    try {
      const fsConn = await testConnection();
      const gwResp = await fetch('/api/gateway/health').catch(() => null);
      const gwOk = Boolean(gwResp && gwResp.ok);
      await fetchGatewayStats();
      setProbeResult(
        `خادم Firestore: ${fsConn.reachable && !fsConn.offline ? 'متاح ومستجيب' : 'غير متصل'} · البوابة المحلية LAN Gateway: ${
          gwOk ? 'متاحة (SQLite جاهز)' : 'غير متصلة'
        }`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow(overwriteUuid?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await syncPendingQueue(userProfile.role, overwriteUuid);
      await onRefreshOfflineQueue();
      await onRefreshData();
      setFeedback({
        type: 'success',
        text: `نتيجة المزامنة — تمت مزامنة: ${res.synced} · تعارضات: ${res.conflicts} · فشل: ${res.failed}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إتمام المزامنة.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscardLocalConflict(uuid: string) {
    await removeOfflineQueueItem(uuid);
    await onRefreshOfflineQueue();
    setFeedback({ type: 'success', text: 'تم اعتماد نسخة الخادم وحذف النسخة المحلية المتعارضة.' });
  }

  const filteredOffline = offlineQueue.filter((item) => {
    if (syncFilter === 'all') return true;
    return item.queueStatus === syncFilter;
  });

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* USERS & RBAC SECTION */}
      {activeSection === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0B192C]">المسؤولون وصلاحيات الوصول (RBAC)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                إدارة الأدوار الستة، ربط الرقم الوظيفي، وتعطيل أو تفعيل الحسابات. لا يُسمح لأي مستخدم برفع صلاحيته ذاتياً.
              </p>
            </div>
            <Shield className="w-5 h-5 text-[#0B192C]" />
          </div>
          {users.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              لا توجد حسابات مسجلة للعرض وفق صلاحياتك الحالية.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="p-3 font-semibold">الاسم والبريد</th>
                    <th className="p-3 font-semibold">الرقم الوظيفي</th>
                    <th className="p-3 font-semibold">الدور الوظيفي</th>
                    <th className="p-3 font-semibold">الحالة</th>
                    <th className="p-3 font-semibold">آخر دخول</th>
                    {canManageUsers && <th className="p-3 font-semibold">إدارة</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-50">
                      <td className="p-3">
                        <div className="font-semibold text-[#0B192C]">{u.displayName}</div>
                        <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                          {u.email}
                        </div>
                      </td>
                      <td className="p-3 font-mono-num">{u.jobNumber || '—'}</td>
                      <td className="p-3 font-semibold text-[#0B192C]">
                        {ROLE_LABELS[u.role]}
                      </td>
                      <td className="p-3">
                        <span
                          className={`font-semibold ${
                            u.isActive ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {u.isActive ? 'نشط' : 'معطل'}
                        </span>
                      </td>
                      <td className="p-3 font-mono-num text-slate-500">
                        {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : '—'}
                      </td>
                      {canManageUsers && (
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => setEditUser({ ...u })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-200 rounded text-[#0B192C] hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>تعديل الدور</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* NETWORKS & GATEWAY SECTION */}
      {activeSection === 'networks' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#0B192C]">
                حالة الشبكات وبوابة المعسكر المحلية (Wi-Fi / LAN Gateway)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                يعتمد التحضير على المصادقة الموثقة مع الخادم والتحقق من هوية المسؤول، ولا يكتفي باسم الشبكة أو BSSID.
              </p>
              {probeResult && (
                <p className="text-xs font-semibold text-emerald-700 mt-2">{probeResult}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleProbeServers}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Server className="w-4 h-4" />
                <span>فحص الوصول للخادم والبوابة</span>
              </button>
              {canManageNetworks && (
                <button
                  type="button"
                  onClick={() =>
                    setNetModal({
                      isNew: true,
                      id: '',
                      name: '',
                      connectionType: 'wifi',
                      identifier: '',
                      gatewayEndpoint: '/api/gateway/health',
                      siteId: sites[0]?.id || '',
                      isAllowed: true,
                      requireServerAuth: true,
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة شبكة معتمدة</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">الاتصال السحابي (Firestore)</div>
              <div className="text-base font-bold mt-1 text-[#0B192C]">
                {isOnline ? 'متصل وجاهز للمزامنة' : 'وضع عدم الاتصال'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">خادم LAN Gateway (SQLite)</div>
              <div className="text-base font-bold mt-1 text-[#0B192C]">
                {gatewayOnline ? 'يعمل داخل الشبكة المحلية' : 'غير متصل'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">طابور البوابة المحلية</div>
              <div className="text-base font-bold mt-1 font-mono-num text-[#0B192C]">
                منتظر: {gatewayQueue?.pending ?? 0} · متزامن: {gatewayQueue?.synced ?? 0}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="p-3 font-semibold">اسم الشبكة</th>
                    <th className="p-3 font-semibold">نوع الاتصال</th>
                    <th className="p-3 font-semibold">المعرّف / النطاق</th>
                    <th className="p-3 font-semibold">التوثيق عبر الخادم</th>
                    <th className="p-3 font-semibold">الاعتماد</th>
                    {canManageNetworks && <th className="p-3 font-semibold">تعديل</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {networkPoints.map((np) => (
                    <tr key={np.id} className="hover:bg-slate-50">
                      <td className="p-3 font-semibold text-[#0B192C] flex items-center gap-2">
                        <Wifi className="w-3.5 h-3.5 text-slate-500" />
                        <span>{np.name}</span>
                      </td>
                      <td className="p-3">{np.connectionType}</td>
                      <td className="p-3 font-mono-num" dir="ltr">
                        {np.identifier}
                      </td>
                      <td className="p-3">
                        {np.requireServerAuth ? 'إلزامي (موثق)' : 'اختياري'}
                      </td>
                      <td className="p-3">
                        <span
                          className={`font-semibold ${
                            np.isAllowed ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {np.isAllowed ? 'مسموح بها' : 'محظورة'}
                        </span>
                      </td>
                      {canManageNetworks && (
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() =>
                              setNetModal({
                                isNew: false,
                                id: np.id,
                                name: np.name,
                                connectionType: np.connectionType,
                                identifier: np.identifier,
                                gatewayEndpoint: np.gatewayEndpoint || '',
                                siteId: np.siteId,
                                isAllowed: np.isAllowed,
                                requireServerAuth: np.requireServerAuth,
                              })
                            }
                            className="p-1.5 border border-slate-200 rounded hover:bg-slate-100"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {networkPoints.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">
                        لا توجد شبكات مضافة بعد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* OFFLINE & SYNC SECTION */}
      {activeSection === 'sync' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#0B192C]">
                مركز العمل دون إنترنت والمزامنة التلقائية (Offline-First & Conflict Review)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                الحالة الحالية: {isOnline ? 'متصل بالسحابة (Firestore Persistent Cache نشط)' : 'وضع عدم الاتصال (Offline Mode)'} · جميع العمليات محمية بمعرف UUID فريد لمنع التكرار.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !isOnline}
              onClick={() => handleSyncNow()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              <span>مزامنة العمليات المعلقة الآن</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
            {[
              { id: 'all', label: `الكل (${offlineQueue.length})` },
              {
                id: 'pending',
                label: `بانتظار المزامنة (${offlineQueue.filter((q) => q.queueStatus === 'pending').length})`,
              },
              {
                id: 'synced',
                label: `تمت المزامنة (${offlineQueue.filter((q) => q.queueStatus === 'synced').length})`,
              },
              {
                id: 'failed',
                label: `فشل المزامنة (${offlineQueue.filter((q) => q.queueStatus === 'failed').length})`,
              },
              {
                id: 'conflict',
                label: `مراجعة التعارضات (${offlineQueue.filter((q) => q.queueStatus === 'conflict').length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  setSyncFilter(tab.id as 'all' | 'pending' | 'synced' | 'failed' | 'conflict')
                }
                className={`px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  syncFilter === tab.id ? 'bg-white text-[#0B192C] shadow-sm' : 'text-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredOffline.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                لا توجد عمليات في هذا التصنيف ضمن الطابور المحلي للجهاز.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-3 font-semibold">الفرد / الرقم الوظيفي</th>
                      <th className="p-3 font-semibold">التاريخ والفترة</th>
                      <th className="p-3 font-semibold">الحالة المحلية</th>
                      <th className="p-3 font-semibold">وقت التسجيل الأصلي</th>
                      <th className="p-3 font-semibold">حالة المزامنة</th>
                      <th className="p-3 font-semibold">إجراءات / حل التعارض</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOffline.map((item) => (
                      <tr key={item.uuid} className="hover:bg-slate-50">
                        <td className="p-3">
                          <div className="font-semibold text-[#0B192C]">{item.employeeName}</div>
                          <div className="text-[11px] font-mono-num text-slate-500">
                            {item.jobNumber}
                          </div>
                        </td>
                        <td className="p-3 font-mono-num">
                          {item.date} · {item.shift}
                        </td>
                        <td className="p-3 font-semibold">{item.status}</td>
                        <td className="p-3 font-mono-num text-slate-500">
                          {item.clientRecordedAt.slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="p-3">
                          <span
                            className={`font-semibold ${
                              item.queueStatus === 'synced'
                                ? 'text-emerald-700'
                                : item.queueStatus === 'conflict' || item.queueStatus === 'failed'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {item.queueStatus}
                          </span>
                          {item.lastError && (
                            <div className="text-[11px] text-red-600 mt-0.5">{item.lastError}</div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-1.5">
                            {item.queueStatus === 'conflict' && canResolveConflicts && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleSyncNow(item.uuid)}
                                  className="px-2.5 py-1 bg-[#0B192C] text-white rounded text-[11px] cursor-pointer"
                                >
                                  اعتماد المحلي
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDiscardLocalConflict(item.uuid)}
                                  className="px-2.5 py-1 border border-slate-300 rounded text-[11px] cursor-pointer"
                                >
                                  إبقاء السحابة
                                </button>
                              </>
                            )}
                            {item.queueStatus === 'synced' && (
                              <button
                                type="button"
                                onClick={() => handleDiscardLocalConflict(item.uuid)}
                                className="p-1 text-slate-400 hover:text-red-600"
                                title="تنظيف من الطابور"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {cloudSyncQueue.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-sm font-bold text-[#0B192C] mb-3">
                سجل المزامنة المركزي على السحابة (آخر 30 عملية)
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {cloudSyncQueue.slice(0, 15).map((sq) => (
                  <div key={sq.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-semibold text-[#0B192C]">{sq.payloadSummary}</span>
                      <div className="text-[11px] text-slate-500">
                        {sq.userName} · {sq.deviceLabel}
                      </div>
                    </div>
                    <span className="font-mono-num text-slate-600">{sq.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* User Role Edit Modal */}
      {editUser && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveUser}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#0B192C]">تحديث صلاحيات الحساب</h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الاسم</label>
              <input
                required
                value={editUser.displayName}
                onChange={(e) => setEditUser({ ...editUser, displayName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الدور الوظيفي (RBAC)</label>
              <select
                value={editUser.role}
                onChange={(e) => setEditUser({ ...editUser, role: e.target.value as UserRole })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(ROLE_LABELS) as UserRole[]).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {ROLE_LABELS[roleKey]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الرقم الوظيفي المرتبط</label>
              <input
                value={editUser.jobNumber || ''}
                onChange={(e) => setEditUser({ ...editUser, jobNumber: e.target.value })}
                placeholder="TD-3001"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الإدارة</label>
                <select
                  value={editUser.departmentId || ''}
                  onChange={(e) => setEditUser({ ...editUser, departmentId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">غير محدد</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الموقع</label>
                <select
                  value={editUser.siteId || ''}
                  onChange={(e) => setEditUser({ ...editUser, siteId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">غير محدد</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={editUser.isActive}
                onChange={(e) => setEditUser({ ...editUser, isActive: e.target.checked })}
              />
              <span>الحساب مفعل</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditUser(null)}
                className="px-4 py-2 font-semibold border border-slate-300 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 font-semibold bg-[#0B192C] text-white rounded-lg"
              >
                حفظ التغييرات
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Network Point Modal */}
      {netModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNetwork}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#0B192C]">
              {netModal.isNew ? 'إضافة نقطة شبكة معتمدة' : 'تعديل نقطة الشبكة'}
            </h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">اسم الشبكة *</label>
              <input
                required
                value={netModal.name}
                onChange={(e) => setNetModal({ ...netModal, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">نوع الاتصال</label>
              <select
                value={netModal.connectionType}
                onChange={(e) =>
                  setNetModal({ ...netModal, connectionType: e.target.value as ConnectionType })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="wifi">Wi-Fi معتمد</option>
                <option value="ethernet_lan">Ethernet LAN سلكي</option>
                <option value="lan_gateway">Local LAN Gateway</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">المعرف / النطاق (Subnet/SSID) *</label>
              <input
                required
                value={netModal.identifier}
                onChange={(e) => setNetModal({ ...netModal, identifier: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الموقع *</label>
              <select
                required
                value={netModal.siteId}
                onChange={(e) => setNetModal({ ...netModal, siteId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={netModal.isAllowed}
                onChange={(e) => setNetModal({ ...netModal, isAllowed: e.target.checked })}
              />
              <span>معتمدة ومسموح بالتحضير عبرها</span>
            </label>
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={netModal.requireServerAuth}
                onChange={(e) => setNetModal({ ...netModal, requireServerAuth: e.target.checked })}
              />
              <span>إلزام التحقق الموثق مع الخادم</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNetModal(null)}
                className="px-4 py-2 font-semibold border border-slate-300 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 font-semibold bg-[#0B192C] text-white rounded-lg"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
