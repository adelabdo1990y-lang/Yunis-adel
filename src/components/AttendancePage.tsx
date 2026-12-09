import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ShieldAlert,
  Wifi,
  WifiOff,
  Save,
  Lock,
  Unlock,
  Users,
  Search,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceSession,
  AttendanceShift,
  AttendanceStatus,
  Department,
  Employee,
  NetworkPoint,
  NetworkRecordType,
  Site,
  SystemSettings,
  UserAccount,
} from '../models/types';
import { ATTENDANCE_STATUS_LABELS, SHIFT_LABELS } from '../models/types';
import { hasPermission } from '../models/permissions';
import {
  approveAttendanceSession,
  buildRecordId,
  buildSessionId,
  recordAttendanceBatch,
  revokeAttendanceSession,
} from '../services/attendanceService';

interface Props {
  userProfile: UserAccount;
  employees: Employee[];
  departments: Department[];
  sites: Site[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  networkPoints: NetworkPoint[];
  settings: SystemSettings | null;
  initialShift?: AttendanceShift;
  isOnline: boolean;
  gatewayOnline: boolean;
  onRefreshData: () => Promise<void>;
}

const STATUS_BUTTONS: { value: AttendanceStatus; label: string; activeClass: string }[] = [
  { value: 'present', label: 'حاضر', activeClass: 'bg-emerald-600 text-white border-emerald-600' },
  { value: 'absent', label: 'غائب', activeClass: 'bg-red-600 text-white border-red-600' },
  { value: 'late', label: 'متأخر', activeClass: 'bg-amber-600 text-white border-amber-600' },
  { value: 'leave', label: 'إجازة', activeClass: 'bg-blue-600 text-white border-blue-600' },
  { value: 'official_mission', label: 'مهمة رسمية', activeClass: 'bg-[#0B192C] text-white border-[#0B192C]' },
  { value: 'suspended', label: 'موقوف', activeClass: 'bg-slate-700 text-white border-slate-700' },
];

export function AttendancePage({
  userProfile,
  employees,
  departments,
  sites,
  sessions,
  records,
  networkPoints,
  settings,
  initialShift = 'morning',
  isOnline,
  gatewayOnline,
  onRefreshData,
}: Props) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shift, setShift] = useState<AttendanceShift>(initialShift);
  const [departmentId, setDepartmentId] = useState<string>(departments[0]?.id || 'all');
  const [siteId, setSiteId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNetworkId, setSelectedNetworkId] = useState<string>(
    networkPoints.find((n) => n.isAllowed)?.id || ''
  );

  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [bulkStatus, setBulkStatus] = useState<AttendanceStatus>('present');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [showRevokeModal, setShowRevokeModal] = useState(false);

  useEffect(() => {
    setShift(initialShift);
  }, [initialShift]);

  useEffect(() => {
    if (departmentId === 'all' && departments.length > 0) {
      setDepartmentId(departments[0].id);
    }
  }, [departments, departmentId]);

  const filteredSites = useMemo(() => {
    if (departmentId === 'all') return sites;
    return sites.filter((s) => s.departmentId === departmentId);
  }, [sites, departmentId]);

  const activeSiteId = useMemo(() => {
    if (siteId !== 'all') return siteId;
    return filteredSites[0]?.id || sites[0]?.id || 'site_hq';
  }, [siteId, filteredSites, sites]);

  const activeDeptId = useMemo(() => {
    if (departmentId !== 'all') return departmentId;
    return departments[0]?.id || 'dept_ops';
  }, [departmentId, departments]);

  const visibleEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (e.employmentStatus !== 'active') return false;
      if (departmentId !== 'all' && e.departmentId !== departmentId) return false;
      if (siteId !== 'all' && e.siteId !== siteId) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          e.fullName.toLowerCase().includes(q) ||
          e.jobNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [employees, departmentId, siteId, searchQuery]);

  const currentSessionId = buildSessionId(date, shift, activeDeptId, activeSiteId);

  const currentSession = useMemo(
    () => sessions.find((s) => s.id === currentSessionId),
    [sessions, currentSessionId]
  );

  const existingRecordMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of records) {
      if (r.date === date && r.shift === shift) {
        map.set(r.employeeId, r);
      }
    }
    return map;
  }, [records, date, shift]);

  const sessionRecords = useMemo(() => {
    return records.filter(
      (r) =>
        r.date === date &&
        r.shift === shift &&
        (departmentId === 'all' || r.departmentId === departmentId) &&
        (siteId === 'all' || r.siteId === siteId)
    );
  }, [records, date, shift, departmentId, siteId]);

  const selectedNetwork = useMemo(
    () => networkPoints.find((n) => n.id === selectedNetworkId),
    [networkPoints, selectedNetworkId]
  );

  const networkPolicyBlocked = useMemo(() => {
    if (!settings?.enforceAuthorizedNetwork) return false;
    if (!isOnline) return false; // Offline queue explicitly permitted when disconnected
    if (!selectedNetwork) return true;
    return !selectedNetwork.isAllowed;
  }, [settings, isOnline, selectedNetwork]);

  const canRecord = hasPermission(userProfile.role, 'attendance.record');
  const canApprove = hasPermission(userProfile.role, 'attendance.approve');
  const canRevoke = hasPermission(userProfile.role, 'attendance.revoke');
  const isSessionLocked = currentSession?.status === 'approved';

  const summaryCounts = useMemo(() => {
    const counts = {
      present: 0,
      absent: 0,
      late: 0,
      leave: 0,
      official_mission: 0,
      suspended: 0,
      unmarked: 0,
    };
    for (const emp of visibleEmployees) {
      const status =
        draftStatuses[emp.id] || existingRecordMap.get(emp.id)?.status;
      if (!status) {
        counts.unmarked++;
      } else {
        counts[status]++;
      }
    }
    return counts;
  }, [visibleEmployees, draftStatuses, existingRecordMap]);

  function getEmployeeEffectiveStatus(empId: string): AttendanceStatus | undefined {
    return draftStatuses[empId] || existingRecordMap.get(empId)?.status;
  }

  function handleSetSingleStatus(empId: string, status: AttendanceStatus) {
    if (!canRecord || isSessionLocked) return;
    setDraftStatuses((prev) => ({ ...prev, [empId]: status }));
  }

  function handleApplyBulkToSelected() {
    if (!canRecord || isSessionLocked) return;
    const pickedIds = visibleEmployees.filter((e) => selectedIds[e.id]).map((e) => e.id);
    const targetIds = pickedIds.length > 0 ? pickedIds : visibleEmployees.map((e) => e.id);
    setDraftStatuses((prev) => {
      const next = { ...prev };
      for (const id of targetIds) {
        next[id] = bulkStatus;
      }
      return next;
    });
  }

  async function handleSaveAttendance(onlyEmployee?: Employee) {
    if (!canRecord) {
      setFeedback({ type: 'error', text: 'ليس لديك صلاحية تسجيل التحضير.' });
      return;
    }
    if (isSessionLocked) {
      setFeedback({
        type: 'error',
        text: 'الجلسة معتمدة ومغلقة. يلزم إلغاء الاعتماد من مدير النظام قبل أي تعديل.',
      });
      return;
    }
    if (networkPolicyBlocked) {
      setFeedback({
        type: 'error',
        text: 'سياسة الإدارة تمنع التسجيل من خارج نقاط الشبكة المعتمدة. اختر شبكة معتمدة أولاً.',
      });
      return;
    }

    const targetList = onlyEmployee ? [onlyEmployee] : visibleEmployees;
    const entries: { employee: Employee; status: AttendanceStatus; notes?: string }[] = [];

    for (const emp of targetList) {
      const status = getEmployeeEffectiveStatus(emp.id);
      if (status) {
        entries.push({
          employee: emp,
          status,
          notes:
            draftNotes[emp.id] !== undefined
              ? draftNotes[emp.id]
              : existingRecordMap.get(emp.id)?.notes || '',
        });
      }
    }

    if (entries.length === 0) {
      setFeedback({ type: 'error', text: 'حدد حالة التحضير لفرد واحد على الأقل قبل الحفظ.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const netType: NetworkRecordType = !isOnline
        ? 'offline_cache'
        : selectedNetwork?.connectionType || (gatewayOnline ? 'lan_gateway' : 'ethernet_lan');

      const res = await recordAttendanceBatch({
        entries,
        date,
        shift,
        departmentId: activeDeptId,
        siteId: activeSiteId,
        networkPointId: selectedNetwork?.id,
        networkType: netType,
        actor: userProfile,
        isOnline,
        gatewayOnline,
      });

      await onRefreshData();
      setDraftStatuses({});
      setSelectedIds({});
      if (res.queuedOffline > 0) {
        setFeedback({
          type: 'success',
          text: `تم حفظ ${res.queuedOffline} عملية في الطابور المحلي دون إنترنت. ستتم المزامنة تلقائياً فور عودة الاتصال.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `تم تسجيل وحفظ ${res.savedOnline} سجل بنجاح (${SHIFT_LABELS[shift]} - ${date}) دون تكرار.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'حدث خطأ أثناء حفظ سجلات التحضير.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!canApprove || !currentSession) return;
    setSaving(true);
    setFeedback(null);
    try {
      await approveAttendanceSession(currentSession, sessionRecords, userProfile);
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم اعتماد جلسة التحضير وإقفال السجلات بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر اعتماد الجلسة.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRevoke() {
    if (!canRevoke || !currentSession) return;
    setSaving(true);
    setFeedback(null);
    try {
      await revokeAttendanceSession(currentSession, sessionRecords, revokeReason, userProfile);
      setShowRevokeModal(false);
      setRevokeReason('');
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم إلغاء الاعتماد وإعادة فتح الجلسة للمراجعة.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر إلغاء الاعتماد.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Filters & Shift Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(['morning', 'evening', 'night'] as AttendanceShift[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setShift(s);
                  setDraftStatuses({});
                }}
                className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  shift === s
                    ? 'bg-[#0B192C] text-white'
                    : 'text-slate-700 hover:text-[#0B192C]'
                }`}
              >
                {SHIFT_LABELS[s]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              {isOnline ? (
                <Wifi className="w-4 h-4 text-emerald-600" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-600" />
              )}
              <span>{isOnline ? 'متصل بالسحابة' : 'وضع عدم الاتصال (حفظ محلي)'}</span>
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600">
              بوابة المعسكر المحلية: {gatewayOnline ? 'متاحة' : 'غير متصلة'}
            </span>
            {currentSession && (
              <>
                <span className="text-slate-300">·</span>
                <span
                  className={`font-semibold ${
                    currentSession.status === 'approved'
                      ? 'text-emerald-700'
                      : currentSession.status === 'revoked'
                        ? 'text-red-700'
                        : 'text-amber-700'
                  }`}
                >
                  حالة الجلسة:{' '}
                  {currentSession.status === 'approved'
                    ? `معتمدة (${currentSession.approvedByName || ''})`
                    : currentSession.status === 'revoked'
                      ? 'ملغى اعتمادها'
                      : 'مسودة قيد التحضير'}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">التاريخ</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">الإدارة</label>
            <select
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setSiteId('all');
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">جميع الإدارات</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">الموقع الإداري</label>
            <select
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">جميع المواقع</option>
              {filteredSites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">نقطة الشبكة المعتمدة</label>
            <select
              value={selectedNetworkId}
              onChange={(e) => setSelectedNetworkId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">اتصال مباشر موثق</option>
              {networkPoints.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name} ({n.isAllowed ? 'معتمدة' : 'محظورة'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">بحث سريع</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="الاسم أو الرقم الوظيفي..."
                className="w-full pr-8 pl-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Live Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-slate-500">الإجمالي</div>
          <div className="text-lg font-bold text-[#0B192C] font-mono-num">{visibleEmployees.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-emerald-700 font-semibold">حاضر</div>
          <div className="text-lg font-bold text-emerald-700 font-mono-num">{summaryCounts.present}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-red-700 font-semibold">غائب</div>
          <div className="text-lg font-bold text-red-700 font-mono-num">{summaryCounts.absent}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-amber-700 font-semibold">متأخر</div>
          <div className="text-lg font-bold text-amber-700 font-mono-num">{summaryCounts.late}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-blue-700 font-semibold">إجازة</div>
          <div className="text-lg font-bold text-blue-700 font-mono-num">{summaryCounts.leave}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-[#0B192C] font-semibold">مهمة رسمية</div>
          <div className="text-lg font-bold text-[#0B192C] font-mono-num">{summaryCounts.official_mission}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="text-[11px] text-slate-600 font-semibold">موقوف / غير محدد</div>
          <div className="text-lg font-bold text-slate-700 font-mono-num">
            {summaryCounts.suspended} / {summaryCounts.unmarked}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs font-medium flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Batch Toolbar + Approval Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <Users className="w-4 h-4 text-[#0B192C]" />
            <span className="font-semibold">التحضير الجماعي:</span>
          </div>
          <select
            value={bulkStatus}
            onChange={(e) => setBulkStatus(e.target.value as AttendanceStatus)}
            disabled={!canRecord || isSessionLocked}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {STATUS_BUTTONS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!canRecord || isSessionLocked || visibleEmployees.length === 0}
            onClick={handleApplyBulkToSelected}
            className="px-3.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            تطبيق على المحددين أو الكل
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canRecord && !isSessionLocked && (
            <button
              type="button"
              disabled={saving || visibleEmployees.length === 0}
              onClick={() => handleSaveAttendance()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg hover:bg-[#132743] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ التحضير الجماعي'}</span>
            </button>
          )}
          {canApprove && currentSession && currentSession.status !== 'approved' && (
            <button
              type="button"
              disabled={saving || sessionRecords.length === 0}
              onClick={handleApprove}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-4 h-4" />
              <span>اعتماد التحضير</span>
            </button>
          )}
          {canRevoke && currentSession && currentSession.status === 'approved' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setShowRevokeModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Unlock className="w-4 h-4" />
              <span>إلغاء الاعتماد</span>
            </button>
          )}
        </div>
      </div>

      {/* Attendance Roster Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {visibleEmployees.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            لا يوجد أفراد مطابقون للتصفية الحالية.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="p-3 w-10">
                    <input
                      type="checkbox"
                      checked={
                        visibleEmployees.length > 0 &&
                        visibleEmployees.every((e) => selectedIds[e.id])
                      }
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const next: Record<string, boolean> = {};
                        if (checked) {
                          for (const emp of visibleEmployees) next[emp.id] = true;
                        }
                        setSelectedIds(next);
                      }}
                    />
                  </th>
                  <th className="p-3 font-semibold">الرقم الوظيفي</th>
                  <th className="p-3 font-semibold">الاسم والرتبة</th>
                  <th className="p-3 font-semibold">الحالة المسجلة</th>
                  <th className="p-3 font-semibold">تحديد الحالة</th>
                  <th className="p-3 font-semibold">ملاحظات / المسؤول</th>
                  <th className="p-3 font-semibold">حفظ فردي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleEmployees.map((emp) => {
                  const savedRec = existingRecordMap.get(emp.id);
                  const currentStatus = getEmployeeEffectiveStatus(emp.id);
                  const noteVal =
                    draftNotes[emp.id] !== undefined
                      ? draftNotes[emp.id]
                      : savedRec?.notes || '';

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={!!selectedIds[emp.id]}
                          onChange={(e) =>
                            setSelectedIds((prev) => ({ ...prev, [emp.id]: e.target.checked }))
                          }
                        />
                      </td>
                      <td className="p-3 font-mono-num font-semibold text-[#0B192C] whitespace-nowrap">
                        {emp.jobNumber}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-[#0B192C]">{emp.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {emp.rank || 'فرد'} · {emp.section}
                        </div>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {savedRec ? (
                          <div>
                            <span
                              className={`font-semibold ${
                                savedRec.status === 'present'
                                  ? 'text-emerald-700'
                                  : savedRec.status === 'absent'
                                    ? 'text-red-700'
                                    : savedRec.status === 'late'
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                              }`}
                            >
                              {ATTENDANCE_STATUS_LABELS[savedRec.status]}
                            </span>
                            <div className="text-[10px] text-slate-400">
                              {savedRec.isApproved ? 'معتمد' : 'غير معتمد'} ·{' '}
                              {savedRec.recordedByName}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">لم يُسجّل بعد</span>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1">
                          {STATUS_BUTTONS.map((btn) => {
                            const active = currentStatus === btn.value;
                            return (
                              <button
                                key={btn.value}
                                type="button"
                                disabled={!canRecord || isSessionLocked}
                                onClick={() => handleSetSingleStatus(emp.id, btn.value)}
                                className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                  active
                                    ? btn.activeClass
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                                }`}
                              >
                                {btn.label}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="p-3">
                        <input
                          type="text"
                          value={noteVal}
                          disabled={!canRecord || isSessionLocked}
                          onChange={(e) =>
                            setDraftNotes((prev) => ({ ...prev, [emp.id]: e.target.value }))
                          }
                          placeholder="ملاحظة..."
                          className="w-36 px-2 py-1 text-xs border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          disabled={
                            !canRecord || isSessionLocked || !currentStatus || saving
                          }
                          onClick={() => handleSaveAttendance(emp)}
                          className="px-3 py-1.5 text-[11px] font-semibold bg-slate-100 text-[#0B192C] rounded hover:bg-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          تسجيل
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Revoke Approval Modal */}
      {showRevokeModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-[#0B192C]">إلغاء اعتماد جلسة التحضير</h3>
            <p className="text-xs text-slate-600">
              يُسمح بإلغاء الاعتماد لمدير النظام والمشرف العام فقط، ويتم توثيق السبب في سجل التدقيق غير القابل للتعديل.
            </p>
            <textarea
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="اكتب سبب إلغاء الاعتماد..."
              className="w-full p-3 text-xs border border-slate-300 rounded-lg"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRevokeModal(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleRevoke}
                className="px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700"
              >
                تأكيد إلغاء الاعتماد
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
