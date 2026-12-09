import { useMemo, useRef, useState } from 'react';
import {
  UserPlus,
  Search,
  Download,
  Upload,
  Building2,
  MapPin,
  Edit3,
  Power,
  ArrowRightLeft,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type {
  Department,
  Employee,
  EmploymentStatus,
  Site,
  UserAccount,
} from '../models/types';
import { EMPLOYMENT_STATUS_LABELS } from '../models/types';
import { hasPermission } from '../models/permissions';
import {
  exportEmployeesToExcel,
  parseAndImportEmployeesExcel,
  saveDepartment,
  saveEmployee,
  saveSite,
} from '../services/attendanceService';

interface Props {
  userProfile: UserAccount;
  employees: Employee[];
  departments: Department[];
  sites: Site[];
  initialSubTab?: 'employees' | 'departments' | 'sites';
  onRefreshData: () => Promise<void>;
}

export function PersonnelPage({
  userProfile,
  employees,
  departments,
  sites,
  initialSubTab = 'employees',
  onRefreshData,
}: Props) {
  const [subTab, setSubTab] = useState<'employees' | 'departments' | 'sites'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [filterDept, setFilterDept] = useState('all');
  const [filterSite, setFilterSite] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canManagePersonnel = hasPermission(userProfile.role, 'personnel.manage');
  const canImportExport = hasPermission(userProfile.role, 'personnel.import_export');
  const canManageOrg = hasPermission(userProfile.role, 'org.manage');

  // Employee form modal state
  const [empModal, setEmpModal] = useState<null | {
    isNew: boolean;
    id: string;
    jobNumber: string;
    fullName: string;
    rank: string;
    departmentId: string;
    section: string;
    siteId: string;
    employmentStatus: EmploymentStatus;
    phone: string;
    email: string;
    hireDate: string;
  }>(null);

  // Department form state
  const [deptForm, setDeptForm] = useState<{
    id: string;
    code: string;
    name: string;
    sectionsText: string;
    commanderName: string;
    isNew: boolean;
  } | null>(null);

  // Site form state
  const [siteForm, setSiteForm] = useState<{
    id: string;
    code: string;
    name: string;
    departmentId: string;
    location: string;
    isNew: boolean;
  } | null>(null);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (filterDept !== 'all' && e.departmentId !== filterDept) return false;
      if (filterSite !== 'all' && e.siteId !== filterSite) return false;
      if (filterStatus !== 'all' && e.employmentStatus !== filterStatus) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          e.fullName.toLowerCase().includes(q) ||
          e.jobNumber.toLowerCase().includes(q) ||
          (e.phone || '').includes(q)
        );
      }
      return true;
    });
  }, [employees, filterDept, filterSite, filterStatus, search]);

  async function handleSaveEmployee(e: React.FormEvent) {
    e.preventDefault();
    if (!empModal) return;
    setSaving(true);
    setFeedback(null);
    try {
      const targetId = empModal.isNew
        ? `emp_${empModal.jobNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '_')}`
        : empModal.id;
      await saveEmployee(
        {
          id: targetId,
          jobNumber: empModal.jobNumber,
          fullName: empModal.fullName,
          rank: empModal.rank,
          departmentId: empModal.departmentId,
          section: empModal.section,
          siteId: empModal.siteId,
          employmentStatus: empModal.employmentStatus,
          phone: empModal.phone,
          email: empModal.email,
          hireDate: empModal.hireDate,
        },
        empModal.isNew,
        userProfile,
        employees
      );
      setEmpModal(null);
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم حفظ بيانات الفرد بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ بيانات الفرد.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleEmployeeStatus(emp: Employee) {
    if (!canManagePersonnel) return;
    setSaving(true);
    try {
      const nextStatus: EmploymentStatus =
        emp.employmentStatus === 'active' ? 'inactive' : 'active';
      await saveEmployee(
        { ...emp, employmentStatus: nextStatus },
        false,
        userProfile,
        employees
      );
      await onRefreshData();
      setFeedback({
        type: 'success',
        text: `تم ${nextStatus === 'active' ? 'تفعيل' : 'تعطيل'} سجل ${emp.fullName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر تغيير حالة الفرد.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await parseAndImportEmployeesExcel(
        file,
        departments,
        sites,
        employees,
        userProfile
      );
      await onRefreshData();
      setFeedback({
        type: 'success',
        text: `تم استيراد ${res.imported} فرد بنجاح (تجاهل ${res.skippedDuplicates} رقم وظيفي مكرر).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر قراءة ملف Excel.',
      });
    } finally {
      setSaving(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSaveDept(e: React.FormEvent) {
    e.preventDefault();
    if (!deptForm) return;
    setSaving(true);
    setFeedback(null);
    try {
      const sections = deptForm.sectionsText
        .split(/[,،\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const id = deptForm.isNew
        ? `dept_${deptForm.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`
        : deptForm.id;
      await saveDepartment(
        {
          id,
          code: deptForm.code,
          name: deptForm.name,
          sections: sections.length > 0 ? sections : ['القسم العام'],
          commanderName: deptForm.commanderName,
          isActive: true,
        },
        deptForm.isNew,
        userProfile
      );
      setDeptForm(null);
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم حفظ بيانات الإدارة بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ الإدارة.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSite(e: React.FormEvent) {
    e.preventDefault();
    if (!siteForm) return;
    setSaving(true);
    setFeedback(null);
    try {
      const id = siteForm.isNew
        ? `site_${siteForm.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`
        : siteForm.id;
      await saveSite(
        {
          id,
          code: siteForm.code,
          name: siteForm.name,
          departmentId: siteForm.departmentId,
          location: siteForm.location,
          isActive: true,
        },
        siteForm.isNew,
        userProfile
      );
      setSiteForm(null);
      await onRefreshData();
      setFeedback({ type: 'success', text: 'تم حفظ بيانات الموقع بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ الموقع.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSubTab('employees')}
            className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              subTab === 'employees' ? 'bg-[#0B192C] text-white' : 'text-slate-700'
            }`}
          >
            الأفراد ({employees.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('departments')}
            className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              subTab === 'departments' ? 'bg-[#0B192C] text-white' : 'text-slate-700'
            }`}
          >
            الإدارات والأقسام ({departments.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('sites')}
            className={`px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              subTab === 'sites' ? 'bg-[#0B192C] text-white' : 'text-slate-700'
            }`}
          >
            المواقع الإدارية ({sites.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'employees' && canImportExport && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleExcelUpload}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد Excel</span>
              </button>
              <button
                type="button"
                onClick={() => exportEmployeesToExcel(filteredEmployees, departments, sites)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير Excel</span>
              </button>
            </>
          )}

          {subTab === 'employees' && canManagePersonnel && (
            <button
              type="button"
              onClick={() =>
                setEmpModal({
                  isNew: true,
                  id: '',
                  jobNumber: '',
                  fullName: '',
                  rank: 'جندي',
                  departmentId: departments[0]?.id || '',
                  section: departments[0]?.sections[0] || 'القسم العام',
                  siteId: sites[0]?.id || '',
                  employmentStatus: 'active',
                  phone: '',
                  email: '',
                  hireDate: new Date().toISOString().slice(0, 10),
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>إضافة فرد جديد</span>
            </button>
          )}

          {subTab === 'departments' && canManageOrg && (
            <button
              type="button"
              onClick={() =>
                setDeptForm({
                  isNew: true,
                  id: '',
                  code: '',
                  name: '',
                  sectionsText: 'القسم العام، المناوبات',
                  commanderName: '',
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] cursor-pointer whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>إضافة إدارة</span>
            </button>
          )}

          {subTab === 'sites' && canManageOrg && (
            <button
              type="button"
              onClick={() =>
                setSiteForm({
                  isNew: true,
                  id: '',
                  code: '',
                  name: '',
                  departmentId: departments[0]?.id || '',
                  location: '',
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743] cursor-pointer whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>إضافة موقع</span>
            </button>
          )}
        </div>
      </div>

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
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Employees Tab */}
      {subTab === 'employees' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم أو الرقم الوظيفي..."
                className="w-full pr-9 pl-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={filterDept}
              onChange={(e) => setFilterDept(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">جميع الإدارات</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={filterSite}
              onChange={(e) => setFilterSite(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">جميع المواقع</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">كل الحالات الوظيفية</option>
              <option value="active">على رأس العمل</option>
              <option value="inactive">معطل</option>
              <option value="transferred">منقول</option>
              <option value="suspended">موقوف</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredEmployees.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">
                لا توجد بيانات أفراد مطابقة للبحث.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-3 font-semibold">الرقم الوظيفي</th>
                      <th className="p-3 font-semibold">الاسم الكامل</th>
                      <th className="p-3 font-semibold">الإدارة والقسم</th>
                      <th className="p-3 font-semibold">الموقع</th>
                      <th className="p-3 font-semibold">الحالة</th>
                      <th className="p-3 font-semibold">الهاتف</th>
                      <th className="p-3 font-semibold">تاريخ التعيين</th>
                      {canManagePersonnel && <th className="p-3 font-semibold">إجراءات</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEmployees.map((emp) => (
                      <tr key={emp.id} className="hover:bg-slate-50/70">
                        <td className="p-3 font-mono-num font-semibold text-[#0B192C] whitespace-nowrap">
                          {emp.jobNumber}
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-[#0B192C]">{emp.fullName}</div>
                          <div className="text-[11px] text-slate-500">{emp.rank || 'جندي'}</div>
                        </td>
                        <td className="p-3">
                          <div>{deptMap.get(emp.departmentId)?.name || emp.departmentId}</div>
                          <div className="text-[11px] text-slate-500">{emp.section}</div>
                        </td>
                        <td className="p-3 text-slate-700">
                          {siteMap.get(emp.siteId)?.name || emp.siteId}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              emp.employmentStatus === 'active'
                                ? 'text-emerald-700'
                                : emp.employmentStatus === 'inactive'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {EMPLOYMENT_STATUS_LABELS[emp.employmentStatus]}
                          </span>
                        </td>
                        <td className="p-3 font-mono-num text-slate-600">{emp.phone || '—'}</td>
                        <td className="p-3 font-mono-num text-slate-600">{emp.hireDate}</td>
                        {canManagePersonnel && (
                          <td className="p-3">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                title="تعديل / نقل"
                                onClick={() =>
                                  setEmpModal({
                                    isNew: false,
                                    id: emp.id,
                                    jobNumber: emp.jobNumber,
                                    fullName: emp.fullName,
                                    rank: emp.rank || '',
                                    departmentId: emp.departmentId,
                                    section: emp.section,
                                    siteId: emp.siteId,
                                    employmentStatus: emp.employmentStatus,
                                    phone: emp.phone || '',
                                    email: emp.email || '',
                                    hireDate: emp.hireDate,
                                  })
                                }
                                className="p-1.5 text-slate-600 hover:text-[#0B192C] border border-slate-200 rounded cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="نقل إدارة/موقع"
                                onClick={() =>
                                  setEmpModal({
                                    isNew: false,
                                    id: emp.id,
                                    jobNumber: emp.jobNumber,
                                    fullName: emp.fullName,
                                    rank: emp.rank || '',
                                    departmentId: emp.departmentId,
                                    section: emp.section,
                                    siteId: emp.siteId,
                                    employmentStatus: 'transferred',
                                    phone: emp.phone || '',
                                    email: emp.email || '',
                                    hireDate: emp.hireDate,
                                  })
                                }
                                className="p-1.5 text-slate-600 hover:text-[#0B192C] border border-slate-200 rounded cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title={emp.employmentStatus === 'active' ? 'تعطيل' : 'تفعيل'}
                                onClick={() => handleToggleEmployeeStatus(emp)}
                                className="p-1.5 text-slate-600 hover:text-red-700 border border-slate-200 rounded cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Departments Tab */}
      {subTab === 'departments' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((d) => {
            const count = employees.filter((e) => e.departmentId === d.id).length;
            return (
              <div key={d.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono-num text-slate-500">{d.code}</div>
                    <h3 className="text-base font-bold text-[#0B192C] mt-0.5">{d.name}</h3>
                  </div>
                  {canManageOrg && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeptForm({
                          isNew: false,
                          id: d.id,
                          code: d.code,
                          name: d.name,
                          sectionsText: d.sections.join('، '),
                          commanderName: d.commanderName || '',
                        })
                      }
                      className="p-1.5 text-slate-500 hover:text-[#0B192C] border border-slate-200 rounded"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-xs text-slate-600">
                  القائد: {d.commanderName || 'غير محدد'} · القوة: <span className="font-mono-num font-semibold">{count}</span> فرد
                </div>
                <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                  الأقسام: {d.sections.join(' · ')}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sites Tab */}
      {subTab === 'sites' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sites.map((s) => {
            const count = employees.filter((e) => e.siteId === s.id).length;
            return (
              <div key={s.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono-num text-slate-500">{s.code}</div>
                    <h3 className="text-base font-bold text-[#0B192C] mt-0.5">{s.name}</h3>
                  </div>
                  {canManageOrg && (
                    <button
                      type="button"
                      onClick={() =>
                        setSiteForm({
                          isNew: false,
                          id: s.id,
                          code: s.code,
                          name: s.name,
                          departmentId: s.departmentId,
                          location: s.location || '',
                        })
                      }
                      className="p-1.5 text-slate-500 hover:text-[#0B192C] border border-slate-200 rounded"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-xs text-slate-600">
                  الإدارة التابعة: {deptMap.get(s.departmentId)?.name || s.departmentId}
                </div>
                <div className="text-xs text-slate-500">
                  الموقع الجغرافي: {s.location || '—'} · القوة: <span className="font-mono-num font-semibold">{count}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Employee Modal */}
      {empModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEmployee}
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-[#0B192C]">
              {empModal.isNew ? 'إضافة فرد جديد' : 'تعديل / نقل بيانات الفرد'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الرقم الوظيفي *</label>
                <input
                  required
                  value={empModal.jobNumber}
                  onChange={(e) => setEmpModal({ ...empModal, jobNumber: e.target.value })}
                  placeholder="TD-3001"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الاسم الكامل *</label>
                <input
                  required
                  value={empModal.fullName}
                  onChange={(e) => setEmpModal({ ...empModal, fullName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الرتبة</label>
                <input
                  value={empModal.rank}
                  onChange={(e) => setEmpModal({ ...empModal, rank: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الإدارة *</label>
                <select
                  required
                  value={empModal.departmentId}
                  onChange={(e) => setEmpModal({ ...empModal, departmentId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">القسم *</label>
                <input
                  required
                  value={empModal.section}
                  onChange={(e) => setEmpModal({ ...empModal, section: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الموقع الإداري *</label>
                <select
                  required
                  value={empModal.siteId}
                  onChange={(e) => setEmpModal({ ...empModal, siteId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الحالة الوظيفية</label>
                <select
                  value={empModal.employmentStatus}
                  onChange={(e) =>
                    setEmpModal({
                      ...empModal,
                      employmentStatus: e.target.value as EmploymentStatus,
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">على رأس العمل</option>
                  <option value="inactive">معطل</option>
                  <option value="transferred">منقول</option>
                  <option value="suspended">موقوف</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">تاريخ التعيين *</label>
                <input
                  type="date"
                  required
                  value={empModal.hireDate}
                  onChange={(e) => setEmpModal({ ...empModal, hireDate: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">رقم الهاتف</label>
                <input
                  value={empModal.phone}
                  onChange={(e) => setEmpModal({ ...empModal, phone: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={empModal.email}
                  onChange={(e) => setEmpModal({ ...empModal, email: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  dir="ltr"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEmpModal(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132743]"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ البيانات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Department Modal */}
      {deptForm && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDept}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#0B192C]">
              {deptForm.isNew ? 'إضافة إدارة جديدة' : 'تعديل الإدارة'}
            </h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">رمز الإدارة *</label>
              <input
                required
                value={deptForm.code}
                onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                placeholder="OPS-01"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">اسم الإدارة *</label>
              <input
                required
                value={deptForm.name}
                onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الأقسام (مفصولة بفاصلة)</label>
              <input
                required
                value={deptForm.sectionsText}
                onChange={(e) => setDeptForm({ ...deptForm, sectionsText: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">مدير / قائد الإدارة</label>
              <input
                value={deptForm.commanderName}
                onChange={(e) => setDeptForm({ ...deptForm, commanderName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeptForm(null)}
                className="px-4 py-2 font-semibold border border-slate-300 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 font-semibold bg-[#0B192C] text-white rounded-lg"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Site Modal */}
      {siteForm && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSite}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#0B192C]">
              {siteForm.isNew ? 'إضافة موقع إداري' : 'تعديل الموقع'}
            </h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">رمز الموقع *</label>
              <input
                required
                value={siteForm.code}
                onChange={(e) => setSiteForm({ ...siteForm, code: e.target.value })}
                placeholder="HQ-01"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">اسم الموقع *</label>
              <input
                required
                value={siteForm.name}
                onChange={(e) => setSiteForm({ ...siteForm, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الإدارة المسؤولة *</label>
              <select
                required
                value={siteForm.departmentId}
                onChange={(e) => setSiteForm({ ...siteForm, departmentId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الوصف الجغرافي</label>
              <input
                value={siteForm.location}
                onChange={(e) => setSiteForm({ ...siteForm, location: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSiteForm(null)}
                className="px-4 py-2 font-semibold border border-slate-300 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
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
