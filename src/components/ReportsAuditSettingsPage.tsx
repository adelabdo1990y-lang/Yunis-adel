import { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Printer,
  Bell,
  ShieldCheck,
  Settings,
  Download,
  CheckCircle2,
  DatabaseBackup,
} from 'lucide-react';
import { auth } from '../firebase';
import type {
  AttendanceRecord,
  AuditLog,
  Department,
  Employee,
  NotificationItem,
  Site,
  SystemSettings,
  UserAccount,
} from '../models/types';
import { ATTENDANCE_STATUS_LABELS, SHIFT_LABELS } from '../models/types';
import { hasPermission } from '../models/permissions';
import {
  exportAttendanceReportToExcel,
  markNotificationRead,
  saveSystemSettings,
} from '../services/attendanceService';
import type { OfflineAttendancePayload } from '../services/offlineSync';

interface Props {
  activeSection: 'reports' | 'notifications' | 'audit' | 'settings';
  userProfile: UserAccount;
  employees: Employee[];
  departments: Department[];
  sites: Site[];
  records: AttendanceRecord[];
  auditLogs: AuditLog[];
  notifications: NotificationItem[];
  offlineQueue: OfflineAttendancePayload[];
  settings: SystemSettings | null;
  onRefreshData: () => Promise<void>;
}

type ReportType =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'by_department'
  | 'by_site'
  | 'by_shift'
  | 'absence'
  | 'late'
  | 'managers'
  | 'unsynced';

export function ReportsAuditSettingsPage({
  activeSection,
  userProfile,
  employees,
  departments,
  sites,
  records,
  auditLogs,
  notifications,
  offlineQueue,
  settings,
  onRefreshData,
}: Props) {
  const [reportType, setReportType] = useState<ReportType>('daily');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [filterDept, setFilterDept] = useState('all');
  const [filterSite, setFilterSite] = useState('all');

  const [auditFilter, setAuditFilter] = useState<string>('all');
  const [settingsForm, setSettingsForm] = useState({
    divisionName: settings?.divisionName || 'قوات الطوارئ اليمنية – الفرقة الثالثة',
    morningStart: settings?.morningStart || '07:00',
    morningEnd: settings?.morningEnd || '13:00',
    eveningStart: settings?.eveningStart || '14:00',
    eveningEnd: settings?.eveningEnd || '21:00',
    nightStart: settings?.nightStart || '22:00',
    nightEnd: settings?.nightEnd || '06:00',
    enforceAuthorizedNetwork: settings?.enforceAuthorizedNetwork ?? false,
    allowOfflineQueue: settings?.allowOfflineQueue ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);
  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s.name])), [sites]);

  const canExport = hasPermission(userProfile.role, 'reports.export');
  const canManageSettings = hasPermission(userProfile.role, 'settings.manage');

  // Strict Rule: Calculate attendance percentages from APPROVED records only
  const approvedFilteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (!r.isApproved) return false;
      if (r.date < startDate || r.date > endDate) return false;
      if (filterDept !== 'all' && r.departmentId !== filterDept) return false;
      if (filterSite !== 'all' && r.siteId !== filterSite) return false;
      if (reportType === 'absence' && r.status !== 'absent') return false;
      if (reportType === 'late' && r.status !== 'late') return false;
      return true;
    });
  }, [records, startDate, endDate, filterDept, filterSite, reportType]);

  const approvedRate = useMemo(() => {
    const base = records.filter(
      (r) =>
        r.isApproved &&
        r.date >= startDate &&
        r.date <= endDate &&
        (filterDept === 'all' || r.departmentId === filterDept) &&
        (filterSite === 'all' || r.siteId === filterSite)
    );
    if (base.length === 0) return { pct: 0, total: 0, present: 0, absent: 0, late: 0 };
    const present = base.filter((r) => r.status === 'present').length;
    const absent = base.filter((r) => r.status === 'absent').length;
    const late = base.filter((r) => r.status === 'late').length;
    return {
      pct: Math.round((present / base.length) * 100),
      total: base.length,
      present,
      absent,
      late,
    };
  }, [records, startDate, endDate, filterDept, filterSite]);

  const groupedSummary = useMemo(() => {
    if (reportType === 'by_department') {
      return departments.map((d) => {
        const rows = approvedFilteredRecords.filter((r) => r.departmentId === d.id);
        const present = rows.filter((r) => r.status === 'present').length;
        return {
          label: d.name,
          total: rows.length,
          present,
          absent: rows.filter((r) => r.status === 'absent').length,
          late: rows.filter((r) => r.status === 'late').length,
          pct: rows.length ? Math.round((present / rows.length) * 100) : 0,
        };
      });
    }
    if (reportType === 'by_site') {
      return sites.map((s) => {
        const rows = approvedFilteredRecords.filter((r) => r.siteId === s.id);
        const present = rows.filter((r) => r.status === 'present').length;
        return {
          label: s.name,
          total: rows.length,
          present,
          absent: rows.filter((r) => r.status === 'absent').length,
          late: rows.filter((r) => r.status === 'late').length,
          pct: rows.length ? Math.round((present / rows.length) * 100) : 0,
        };
      });
    }
    if (reportType === 'by_shift') {
      return (['morning', 'evening', 'night'] as const).map((sh) => {
        const rows = approvedFilteredRecords.filter((r) => r.shift === sh);
        const present = rows.filter((r) => r.status === 'present').length;
        return {
          label: SHIFT_LABELS[sh],
          total: rows.length,
          present,
          absent: rows.filter((r) => r.status === 'absent').length,
          late: rows.filter((r) => r.status === 'late').length,
          pct: rows.length ? Math.round((present / rows.length) * 100) : 0,
        };
      });
    }
    if (reportType === 'managers') {
      const byMgr = new Map<string, AttendanceRecord[]>();
      for (const r of approvedFilteredRecords) {
        const list = byMgr.get(r.recordedByName) || [];
        list.push(r);
        byMgr.set(r.recordedByName, list);
      }
      return Array.from(byMgr.entries()).map(([name, rows]) => {
        const present = rows.filter((r) => r.status === 'present').length;
        return {
          label: name,
          total: rows.length,
          present,
          absent: rows.filter((r) => r.status === 'absent').length,
          late: rows.filter((r) => r.status === 'late').length,
          pct: rows.length ? Math.round((present / rows.length) * 100) : 0,
        };
      });
    }
    return [];
  }, [reportType, departments, sites, approvedFilteredRecords]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await saveSystemSettings(
        {
          ...settingsForm,
          lastBackupAt: settings?.lastBackupAt || '',
        },
        userProfile
      );
      await onRefreshData();
      setMessage('تم حفظ إعدادات النظام بنجاح.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setBusy(false);
    }
  }

  function handleExportJsonBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      division: settingsForm.divisionName,
      departments,
      sites,
      employees,
      recordsCount: records.length,
      records,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ThirdDivision_FullBackup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('تم إنشاء وتنزيل نسخة احتياطية كاملة بصيغة JSON.');
  }

  async function handleGatewaySqliteBackup() {
    setBusy(true);
    setMessage('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('يرجى تسجيل الدخول أولاً.');
      const resp = await fetch('/api/gateway/backup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json()) as { ok?: boolean; filename?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || 'فشل النسخ الاحتياطي للبوابة.');
      setMessage(`تم أخذ نسخة احتياطية لقاعدة SQLite المحلية: ${data.filename}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'تعذر أخذ النسخة الاحتياطية.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 print-container">
      {/* REPORTS SECTION */}
      {activeSection === 'reports' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#0B192C]">
                  التقارير والإحصائيات الرسمية
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  تُحتسب نسب الحضور والإحصائيات من <strong className="text-[#0B192C]">السجلات المعتمدة فقط</strong> لضمان دقة الانضباط.
                </p>
              </div>
              {canExport && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      exportAttendanceReportToExcel(
                        approvedFilteredRecords,
                        departments,
                        sites
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                    <span>تصدير Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة / تصدير PDF</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">نوع التقرير</label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as ReportType)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="daily">التحضير اليومي</option>
                  <option value="weekly">التحضير الأسبوعي</option>
                  <option value="monthly">التحضير الشهري</option>
                  <option value="yearly">التحضير السنوي</option>
                  <option value="by_department">الحضور حسب الإدارة</option>
                  <option value="by_site">الحضور حسب الموقع</option>
                  <option value="by_shift">الحضور حسب الفترة</option>
                  <option value="absence">تقرير الغياب</option>
                  <option value="late">تقرير التأخير</option>
                  <option value="managers">تقرير مسؤولي التحضير</option>
                  <option value="unsynced">العمليات غير المتزامنة</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">الإدارة</label>
                <select
                  value={filterDept}
                  onChange={(e) => setFilterDept(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                <label className="block font-semibold text-slate-600 mb-1">الموقع</label>
                <select
                  value={filterSite}
                  onChange={(e) => setFilterSite(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">جميع المواقع</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Printable Header */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-[#0B192C]">
                  قوات الطوارئ اليمنية – الفرقة الثالثة
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تقرير تحضير معتمد · الفترة من {startDate} إلى {endDate}
                </p>
              </div>
              <div className="text-left">
                <div className="text-xs text-slate-500">نسبة الانضباط المعتمدة</div>
                <div className="text-2xl font-bold text-emerald-700 font-mono-num">
                  {approvedRate.pct}%
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500">إجمالي السجلات المعتمدة</span>
                <div className="text-lg font-bold text-[#0B192C] font-mono-num mt-0.5">
                  {approvedRate.total}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-emerald-700">حاضر معتمد</span>
                <div className="text-lg font-bold text-emerald-700 font-mono-num mt-0.5">
                  {approvedRate.present}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-red-700">غائب معتمد</span>
                <div className="text-lg font-bold text-red-700 font-mono-num mt-0.5">
                  {approvedRate.absent}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-amber-700">متأخر معتمد</span>
                <div className="text-lg font-bold text-amber-700 font-mono-num mt-0.5">
                  {approvedRate.late}
                </div>
              </div>
            </div>

            {reportType === 'unsynced' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-3 font-semibold">الفرد</th>
                      <th className="p-3 font-semibold">التاريخ والفترة</th>
                      <th className="p-3 font-semibold">الحالة</th>
                      <th className="p-3 font-semibold">حالة المزامنة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {offlineQueue
                      .filter((q) => q.queueStatus !== 'synced')
                      .map((q) => (
                        <tr key={q.uuid}>
                          <td className="p-3 font-semibold">{q.employeeName}</td>
                          <td className="p-3 font-mono-num">
                            {q.date} - {q.shift}
                          </td>
                          <td className="p-3">{ATTENDANCE_STATUS_LABELS[q.status]}</td>
                          <td className="p-3 text-red-700 font-semibold">{q.queueStatus}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : groupedSummary.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-3 font-semibold">التصنيف</th>
                      <th className="p-3 font-semibold">إجمالي المعتمد</th>
                      <th className="p-3 font-semibold">حاضر</th>
                      <th className="p-3 font-semibold">غائب</th>
                      <th className="p-3 font-semibold">متأخر</th>
                      <th className="p-3 font-semibold">نسبة الحضور</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {groupedSummary.map((row) => (
                      <tr key={row.label}>
                        <td className="p-3 font-semibold text-[#0B192C]">{row.label}</td>
                        <td className="p-3 font-mono-num">{row.total}</td>
                        <td className="p-3 font-mono-num text-emerald-700">{row.present}</td>
                        <td className="p-3 font-mono-num text-red-700">{row.absent}</td>
                        <td className="p-3 font-mono-num text-amber-700">{row.late}</td>
                        <td className="p-3 font-mono-num font-bold">{row.pct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : approvedFilteredRecords.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                لا توجد سجلات معتمدة ضمن النطاق الزمني المحدد. اعتمد جلسات التحضير أولاً لإدراجها في التقارير الرسمية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-3 font-semibold">التاريخ</th>
                      <th className="p-3 font-semibold">الفترة</th>
                      <th className="p-3 font-semibold">الرقم الوظيفي</th>
                      <th className="p-3 font-semibold">الاسم</th>
                      <th className="p-3 font-semibold">الإدارة والموقع</th>
                      <th className="p-3 font-semibold">الحالة</th>
                      <th className="p-3 font-semibold">المسؤول</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {approvedFilteredRecords.map((r) => (
                      <tr key={r.id}>
                        <td className="p-3 font-mono-num">{r.date}</td>
                        <td className="p-3">{SHIFT_LABELS[r.shift]}</td>
                        <td className="p-3 font-mono-num">{r.jobNumber}</td>
                        <td className="p-3 font-semibold text-[#0B192C]">{r.employeeName}</td>
                        <td className="p-3">
                          {deptMap.get(r.departmentId) || r.departmentId} ·{' '}
                          {siteMap.get(r.siteId) || r.siteId}
                        </td>
                        <td className="p-3 font-semibold">
                          {ATTENDANCE_STATUS_LABELS[r.status]}
                        </td>
                        <td className="p-3 text-slate-600">{r.recordedByName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* NOTIFICATIONS SECTION */}
      {activeSection === 'notifications' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <h2 className="text-base font-bold text-[#0B192C]">مركز الإشعارات والتنبيهات</h2>
            <Bell className="w-5 h-5 text-[#0B192C]" />
          </div>
          {notifications.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              لا توجد إشعارات جديدة حالياً.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`py-3.5 flex items-start justify-between gap-4 ${
                    n.isRead ? 'opacity-65' : ''
                  }`}
                >
                  <div>
                    <div className="text-sm font-bold text-[#0B192C]">{n.title}</div>
                    <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={async () => {
                        await markNotificationRead(n.id);
                        await onRefreshData();
                      }}
                      className="px-3 py-1 text-xs font-semibold border border-slate-300 rounded hover:bg-slate-50 shrink-0 cursor-pointer"
                    >
                      تحديد كمقروء
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* IMMUTABLE AUDIT LOGS */}
      {activeSection === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-[#0B192C]">
                سجل العمليات والتدقيق غير القابل للتعديل
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                جميع الإجراءات الأمنية والتعديلات محمية بقواعد منع التعديل والحذف في Firestore.
              </p>
            </div>
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">جميع التصنيفات</option>
              <option value="attendance">التحضير اليومي</option>
              <option value="personnel">الأفراد والإدارات</option>
              <option value="auth">الحسابات والصلاحيات</option>
              <option value="security">الأمان ومحاولات الوصول</option>
              <option value="network">الشبكات</option>
              <option value="settings">الإعدادات</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="p-3 font-semibold">العملية</th>
                  <th className="p-3 font-semibold">التصنيف</th>
                  <th className="p-3 font-semibold">المستخدم / الدور</th>
                  <th className="p-3 font-semibold">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs
                  .filter((l) => auditFilter === 'all' || l.category === auditFilter)
                  .map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="p-3 font-semibold text-[#0B192C] whitespace-nowrap">
                        {l.action}
                      </td>
                      <td className="p-3 whitespace-nowrap">{l.category}</td>
                      <td className="p-3 whitespace-nowrap">
                        {l.actorName} ({l.actorRole})
                      </td>
                      <td className="p-3 text-slate-600">{l.details}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SETTINGS & BACKUP */}
      {activeSection === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-[#0B192C]">إعدادات الفترات وسياسات الأمان</h2>
              <Settings className="w-5 h-5 text-[#0B192C]" />
            </div>

            {message && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">اسم الجهة</label>
              <input
                required
                disabled={!canManageSettings}
                value={settingsForm.divisionName}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, divisionName: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">بداية الصباحي</label>
                <input
                  type="time"
                  disabled={!canManageSettings}
                  value={settingsForm.morningStart}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, morningStart: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">نهاية الصباحي</label>
                <input
                  type="time"
                  disabled={!canManageSettings}
                  value={settingsForm.morningEnd}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, morningEnd: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">بداية المسائي</label>
                <input
                  type="time"
                  disabled={!canManageSettings}
                  value={settingsForm.eveningStart}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, eveningStart: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">نهاية المسائي</label>
                <input
                  type="time"
                  disabled={!canManageSettings}
                  value={settingsForm.eveningEnd}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, eveningEnd: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">بداية الليلي</label>
                <input
                  type="time"
                  disabled={!canManageSettings}
                  value={settingsForm.nightStart}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, nightStart: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">نهاية الليلي</label>
                <input
                  type="time"
                  disabled={!canManageSettings}
                  value={settingsForm.nightEnd}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, nightEnd: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                disabled={!canManageSettings}
                checked={settingsForm.enforceAuthorizedNetwork}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    enforceAuthorizedNetwork: e.target.checked,
                  })
                }
              />
              <span>إلزام التسجيل من نقاط الشبكة المعتمدة فقط</span>
            </label>

            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                disabled={!canManageSettings}
                checked={settingsForm.allowOfflineQueue}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, allowOfflineQueue: e.target.checked })
                }
              />
              <span>السماح بالتخزين المحلي والمزامنة عند انقطاع الإنترنت</span>
            </label>

            {canManageSettings && (
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 bg-[#0B192C] text-white font-semibold rounded-lg hover:bg-[#132743] cursor-pointer"
              >
                {busy ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
              </button>
            )}
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-[#0B192C]">النسخ الاحتياطي والتوثيق التشغيلي</h2>
              <ShieldCheck className="w-5 h-5 text-[#0B192C]" />
            </div>

            <div className="space-y-3">
              <p className="text-slate-600 leading-relaxed">
                يمكن لمدير النظام تنزيل نسخة احتياطية كاملة من السجلات والأفراد والإدارات، أو أخذ نسخة احتياطية فورية لقاعدة SQLite الخاصة ببوابة المعسكر المحلية.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleExportJsonBackup}
                  className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-300 rounded-lg font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل نسخة احتياطية (JSON)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGatewaySqliteBackup}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B192C] text-white rounded-lg font-semibold hover:bg-[#132743] cursor-pointer"
                >
                  <DatabaseBackup className="w-4 h-4" />
                  <span>نسخ احتياطي لبوابة SQLite</span>
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2 text-slate-600">
              <h3 className="font-bold text-[#0B192C]">ملفات التشغيل والتوثيق المرفقة بالمشروع:</h3>
              <ul className="list-disc pr-5 space-y-1">
                <li>تطبيق Android (Kotlin + SQLite + Firestore Offline): مجلد <span className="font-mono-num">android/</span></li>
                <li>خادم البوابة المحلية (Node.js + SQLite + TLS/HMAC): مجلد <span className="font-mono-num">lan-gateway/</span></li>
                <li>أدلة التثبيت، إعداد Firebase، النسخ الاحتياطي، وإدارة المستخدمين: مجلد <span className="font-mono-num">docs/</span></li>
                <li>اختبارات قواعد الأمان: مجلد <span className="font-mono-num">tests/</span></li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
