import { useMemo, useState } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  RefreshCw,
  Database,
  CheckCircle2,
  ArrowUpLeft,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceSession,
  AuditLog,
  Department,
  Employee,
  Site,
  UserAccount,
} from '../models/types';
import { SHIFT_LABELS } from '../models/types';
import { isAdminRole } from '../models/permissions';
import { seedDevelopmentRoster } from '../services/attendanceService';
import type { OfflineAttendancePayload } from '../services/offlineSync';

interface Props {
  userProfile: UserAccount;
  employees: Employee[];
  departments: Department[];
  sites: Site[];
  sessions: AttendanceSession[];
  todayRecords: AttendanceRecord[];
  auditLogs: AuditLog[];
  offlineQueue: OfflineAttendancePayload[];
  onNavigate: (tab: string) => void;
  onRefreshData: () => Promise<void>;
}

export function OverviewPage({
  userProfile,
  employees,
  departments,
  sites,
  sessions,
  todayRecords,
  auditLogs,
  offlineQueue,
  onNavigate,
  onRefreshData,
}: Props) {
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState('');

  const todayDate = new Date().toISOString().slice(0, 10);
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.employmentStatus === 'active'),
    [employees]
  );

  const todayStats = useMemo(() => {
    const present = todayRecords.filter((r) => r.status === 'present').length;
    const absent = todayRecords.filter((r) => r.status === 'absent').length;
    const late = todayRecords.filter((r) => r.status === 'late').length;
    const missionOrLeave = todayRecords.filter(
      (r) => r.status === 'leave' || r.status === 'official_mission'
    ).length;
    const approvedCount = todayRecords.filter((r) => r.isApproved).length;
    return { present, absent, late, missionOrLeave, approvedCount, total: todayRecords.length };
  }, [todayRecords]);

  const pendingSyncCount = useMemo(
    () => offlineQueue.filter((q) => q.queueStatus === 'pending' || q.queueStatus === 'failed' || q.queueStatus === 'conflict').length,
    [offlineQueue]
  );

  const deptDistribution = useMemo(() => {
    return departments.map((dept) => {
      const deptEmps = activeEmployees.filter((e) => e.departmentId === dept.id);
      const deptToday = todayRecords.filter((r) => r.departmentId === dept.id);
      const present = deptToday.filter((r) => r.status === 'present').length;
      const absent = deptToday.filter((r) => r.status === 'absent').length;
      const late = deptToday.filter((r) => r.status === 'late').length;
      const pct = deptEmps.length > 0 ? Math.round((present / deptEmps.length) * 100) : 0;
      return {
        id: dept.id,
        name: dept.name,
        total: deptEmps.length,
        present,
        absent,
        late,
        pct,
      };
    });
  }, [departments, activeEmployees, todayRecords]);

  const todaySessions = useMemo(
    () => sessions.filter((s) => s.date === todayDate),
    [sessions, todayDate]
  );

  async function handleSeedStaging() {
    setSeeding(true);
    setSeedMessage('');
    try {
      const count = await seedDevelopmentRoster(userProfile);
      await onRefreshData();
      setSeedMessage(`تم تحميل بيانات التهيئة التجريبية بنجاح (${count} فرد، 5 إدارات، 6 مواقع).`);
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'تعذر تحميل البيانات التجريبية.');
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-6">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">
            الموقف اليومي العام – الفرقة الثالثة
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            التاريخ التشغيلي: <span className="font-mono-num font-semibold text-[#0B192C]">{todayDate}</span>
            <span className="mx-2 text-slate-300">·</span>
            الإدارات النشطة: <span className="font-mono-num">{departments.length}</span>
            <span className="mx-2 text-slate-300">·</span>
            المواقع: <span className="font-mono-num">{sites.length}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {employees.length === 0 && isAdminRole(userProfile.role) && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedStaging}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-slate-300 text-[#0B192C] bg-slate-50 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'جاري التحميل...' : 'تهيئة بيانات المرحلة التجريبية (100 فرد)'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>فتح التحضير اليومي</span>
            <ArrowUpLeft className="w-4 h-4" />
          </button>
        </div>
      </div>

      {seedMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{seedMessage}</span>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-3">
            <span>إجمالي القوة الفعالة</span>
            <Users className="w-4 h-4 text-[#0B192C]" />
          </div>
          <div className="text-3xl font-bold text-[#0B192C] font-mono-num">
            {activeEmployees.length}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            من أصل {employees.length} سجل مسجل بالنظام
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-3">
            <span>الحضور المسجل اليوم</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-3xl font-bold text-emerald-700 font-mono-num">
            {todayStats.present}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            إجازة أو مهمة رسمية: <span className="font-mono-num">{todayStats.missionOrLeave}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-3">
            <span>الغياب والتأخير اليوم</span>
            <UserX className="w-4 h-4 text-red-600" />
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-bold text-red-700 font-mono-num">
              {todayStats.absent}
            </span>
            <span className="text-xs text-slate-400">غائب</span>
            <span className="text-slate-300">/</span>
            <span className="text-2xl font-bold text-amber-600 font-mono-num">
              {todayStats.late}
            </span>
            <span className="text-xs text-slate-400">متأخر</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            السجلات المعتمدة اليوم: <span className="font-mono-num">{todayStats.approvedCount}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-3">
            <span>عمليات بانتظار المزامنة</span>
            <RefreshCw className="w-4 h-4 text-[#0B192C]" />
          </div>
          <div className="text-3xl font-bold text-[#0B192C] font-mono-num">
            {pendingSyncCount}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            إجمالي سجلات الطابور المحلي: <span className="font-mono-num">{offlineQueue.length}</span>
          </div>
        </div>
      </div>

      {/* Main Content Split: Department Breakdown + Shift Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-base font-bold text-[#0B192C]">
                نسب التحضير حسب الإدارات اليوم
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                مقارنة القوة المسجلة بحالات الحضور والغياب والتأخير
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-[#0B192C] hover:underline"
            >
              عرض التقارير التفصيلية
            </button>
          </div>

          {deptDistribution.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              لا توجد إدارات مسجلة بعد. أضف الإدارات والمواقع للبدء.
            </div>
          ) : (
            <div className="space-y-4">
              {deptDistribution.map((d) => (
                <div key={d.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0B192C]">{d.name}</span>
                    <span className="text-slate-600 font-mono-num">
                      حاضر: {d.present} / {d.total} ({d.pct}%) · غائب: {d.absent} · متأخر: {d.late}
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
                    <div
                      className="bg-emerald-600 h-full transition-all"
                      style={{ width: `${Math.min(d.pct, 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-base font-bold text-[#0B192C]">جلسات التحضير اليومية</h3>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          {todaySessions.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-3">
              <p>لم يتم فتح جلسات تحضير لتاريخ اليوم بعد.</p>
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="px-4 py-2 bg-[#0B192C] text-white rounded-lg font-medium hover:bg-[#132743]"
              >
                بدء التحضير الآن
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {todaySessions.slice(0, 6).map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-[#0B192C]">
                      {SHIFT_LABELS[s.shift]}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      بواسطة {s.createdByName} · حاضر {s.presentCount}/{s.totalCount}
                    </div>
                  </div>
                  <span
                    className={`font-semibold ${
                      s.status === 'approved'
                        ? 'text-emerald-700'
                        : s.status === 'revoked'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {s.status === 'approved'
                      ? 'معتمد'
                      : s.status === 'revoked'
                        ? 'ملغى الاعتماد'
                        : 'قيد التحضير'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-[#0B192C]">أحدث العمليات المسجلة</h3>
          <button
            type="button"
            onClick={() => onNavigate('audit')}
            className="text-xs font-semibold text-[#0B192C] hover:underline"
          >
            سجل التدقيق الكامل
          </button>
        </div>
        {auditLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            لا توجد عمليات مسجلة في سجل التدقيق حتى الآن.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 font-semibold">العملية</th>
                  <th className="py-2.5 font-semibold">المسؤول</th>
                  <th className="py-2.5 font-semibold">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.slice(0, 6).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-semibold text-[#0B192C] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 text-slate-600 whitespace-nowrap">{log.actorName}</td>
                    <td className="py-2.5 text-slate-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
