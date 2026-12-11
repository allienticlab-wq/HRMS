import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { AlertTriangle, Check, CheckCircle2, Copy, FileDown, Mail, Plus, Search, Sparkles, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { OnboardingWizard, WizardOnboardingRecord } from '../OnboardingWizard';

interface EmployeeRow {
  id: number;
  userId?: number | null;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  personalEmail: string | null;
  phone: string | null;
  departmentId: number | null;
  departmentName: string | null;
  designationId: number | null;
  designationTitle: string | null;
  branchId: number | null;
  branchName: string | null;
  shiftId: number | null;
  shiftName: string | null;
  employmentType: string;
  status: string;
  dateOfJoining: string;
  panMasked: string | null;
  bankName: string | null;
  bankAccountMasked: string | null;
  ifscCode: string | null;
  zohoEmployeeId: string | null;
  annualCtc: number | null;
  avatarUrl: string | null;
  currentAddress: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  educationSummary: string | null;
  dpdpConsentGiven: boolean;
}

interface OrgData {
  departments: Array<{ id: number; name: string; code: string; description: string | null; headName: string | null }>;
  designations: Array<{ id: number; title: string; code: string; level: string }>;
  branches: Array<{ id: number; name: string; code: string; city: string; state: string; address: string | null; isHeadquarters: boolean }>;
  shifts: Array<{ id: number; name: string; code: string; startTime: string; endTime: string; graceMinutes: number; minHours: number; weeklyOffDays: string[] }>;
}

interface OnboardingRow {
  id: number;
  inviteToken: string;
  inviteEmail: string;
  candidateName: string;
  departmentId: number | null;
  designationId: number | null;
  currentStep: number;
  status: string;
  emailVerified: boolean;
  offerLetterStatus: string;
  agreementStatus: string;
  hrVerifiedBy: string | null;
  managerApprovedBy: string | null;
  draftData: Record<string, unknown>;
  checklist: Array<{ id: string; label: string; done: boolean }>;
  createdAt: string;
}

interface OffboardingRow {
  id: number;
  employeeId: number;
  employeeName: string;
  resignationDate: string;
  lastWorkingDay: string;
  reason: string;
  status: string;
  managerApprovedBy: string | null;
  hrApprovedBy: string | null;
  exitInterviewNotes: string | null;
  assetsReturned: boolean;
  accessRevoked: boolean;
  handoverCompleted: boolean;
  finalSettlementStatus: string;
}

const INPUT_CLS =
  'w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

// ================= EMPLOYEE DIRECTORY =================
export const EmployeesModule: React.FC = () => {
  const { apiFetch, hasPermission, user } = useAuth();
  const [rows, setRows] = useState<EmployeeRow[]>([]);
  const [org, setOrg] = useState<OrgData>({ departments: [], designations: [], branches: [], shifts: [] });
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selected, setSelected] = useState<EmployeeRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRow | null>(null);
  const [removeAccount, setRemoveAccount] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [notifyCreateEmail, setNotifyCreateEmail] = useState(true);
  const [notifyEditEmail, setNotifyEditEmail] = useState(true);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    workEmail: '',
    personalEmail: '',
    phone: '',
    departmentId: '',
    designationId: '',
    branchId: '',
    shiftId: '',
    employmentType: 'Full-Time',
    dateOfJoining: new Date().toISOString().slice(0, 10),
    panNumber: '',
    bankName: '',
    bankAccountNumber: '',
    ifscCode: '',
    annualCtc: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [emps, orgRes] = await Promise.all([
        apiFetch<EmployeeRow[]>('/api/employees'),
        apiFetch<OrgData>('/api/organization'),
      ]);
      setRows(emps);
      setOrg(orgRes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await apiFetch<{
        workEmail: string;
        employeeCode: string;
        emailDelivery?: { delivered: boolean; status: string; detail: string } | null;
      }>('/api/employees', {
        method: 'POST',
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          workEmail: form.workEmail,
          personalEmail: form.personalEmail || undefined,
          phone: form.phone || undefined,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          designationId: form.designationId ? Number(form.designationId) : null,
          branchId: form.branchId ? Number(form.branchId) : null,
          shiftId: form.shiftId ? Number(form.shiftId) : null,
          employmentType: form.employmentType,
          dateOfJoining: form.dateOfJoining,
          panNumber: form.panNumber || undefined,
          bankName: form.bankName || undefined,
          bankAccountNumber: form.bankAccountNumber || undefined,
          ifscCode: form.ifscCode || undefined,
          annualCtc: form.annualCtc ? Number(form.annualCtc) : null,
          notifyByEmail: notifyCreateEmail,
        }),
      });
      setShowCreate(false);
      const emailMsg = res.emailDelivery
        ? res.emailDelivery.delivered
          ? ` Welcome email sent to corporate office mail ID (${res.workEmail}).`
          : ` (${res.emailDelivery.detail})`
        : '';
      setNotice(`Employee ${res.employeeCode} created with Corporate Email ${res.workEmail}.${emailMsg}`);
      setForm({
        firstName: '',
        lastName: '',
        workEmail: '',
        personalEmail: '',
        phone: '',
        departmentId: '',
        designationId: '',
        branchId: '',
        shiftId: '',
        employmentType: 'Full-Time',
        dateOfJoining: new Date().toISOString().slice(0, 10),
        panNumber: '',
        bankName: '',
        bankAccountNumber: '',
        ifscCode: '',
        annualCtc: '',
      });
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to create employee.');
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const isAdminUser = user?.role !== 'EMPLOYEE';
    try {
      const res = await apiFetch<{
        workEmail: string;
        emailDelivery?: { delivered: boolean; status: string; detail: string; recipient?: string | null } | null;
      }>(`/api/employees/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...(isAdminUser
            ? {
                workEmail: selected.workEmail,
                departmentId: selected.departmentId,
                designationId: selected.designationId,
                branchId: selected.branchId,
                shiftId: selected.shiftId,
                status: selected.status,
                notifyByEmail: notifyEditEmail,
              }
            : {}),
          personalEmail: selected.personalEmail || '',
          phone: selected.phone,
          currentAddress: selected.currentAddress,
          emergencyContactName: selected.emergencyContactName,
          emergencyContactPhone: selected.emergencyContactPhone,
          educationSummary: selected.educationSummary,
          dpdpConsentGiven: selected.dpdpConsentGiven,
        }),
      });
      const mailSuffix = res.emailDelivery
        ? res.emailDelivery.delivered
          ? ` Change notification emailed to office mail ID (${res.emailDelivery.recipient || res.workEmail}).`
          : ` (${res.emailDelivery.detail})`
        : '';
      setNotice(`Employee profile updated.${mailSuffix}`);
      setSelected(null);
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setNotice(null);
    try {
      await apiFetch(`/api/employees/${deleteTarget.id}?removeAccount=${removeAccount ? 'true' : 'false'}`, {
        method: 'DELETE',
      });
      setNotice(
        `Removed ${deleteTarget.firstName} ${deleteTarget.lastName} (${deleteTarget.employeeCode}) from the directory${
          removeAccount ? ' and revoked their portal account' : ' and deactivated their login'
        }.`
      );
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      setRemoveAccount(true);
      await load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Failed to delete employee.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeactivateInstead = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setNotice(null);
    try {
      await apiFetch(`/api/employees/${deleteTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'inactive' }),
      });
      setNotice(`Marked ${deleteTarget.firstName} ${deleteTarget.lastName} as Inactive while preserving historical records.`);
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      await load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Failed to update employee status.');
    } finally {
      setDeleting(false);
    }
  };

  const canDeleteEmployee = (emp: EmployeeRow) =>
    hasPermission('employees', 'canDelete') &&
    emp.id !== user?.employeeId &&
    (!emp.userId || emp.userId !== user?.id);

  const filtered = rows.filter((r) => {
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) ||
      r.employeeCode.toLowerCase().includes(q) ||
      r.workEmail.toLowerCase().includes(q) ||
      (r.personalEmail || '').toLowerCase().includes(q);
    const matchesDept = deptFilter === 'all' || String(r.departmentId) === deptFilter;
    return matchesSearch && matchesDept;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Employee Directory</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {rows.length} record(s) · PAN & bank accounts encrypted at rest with AES-256-GCM
          </p>
        </div>
        {hasPermission('employees', 'canCreate') && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Employee</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-2.5 text-xs text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-1"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, employee code, or work email..."
            className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="h-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-sm text-slate-700 dark:text-slate-200"
        >
          <option value="all">All Departments</option>
          {org.departments.map((d) => (
            <option key={d.id} value={String(d.id)}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {/* Responsive Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Code</th>
              <th className="py-3 px-4">Department & Role</th>
              <th className="py-3 px-4">Location & Shift</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">Loading directory...</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">No matching employees found.</td>
              </tr>
            ) : (
              filtered.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      {emp.avatarUrl ? (
                        <img
                          src={emp.avatarUrl}
                          alt={`${emp.firstName} ${emp.lastName}`}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center shrink-0">
                          {emp.firstName[0]}
                          {emp.lastName[0]}
                        </div>
                      )}
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {emp.firstName} {emp.lastName}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                          {emp.workEmail}
                        </div>
                        {emp.personalEmail && emp.personalEmail.toLowerCase() !== emp.workEmail.toLowerCase() && (
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            Personal: {emp.personalEmail}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                    {emp.employeeCode}
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-slate-800 dark:text-slate-200 text-xs font-medium">{emp.designationTitle || 'Unassigned'}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{emp.departmentName || 'General'}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-slate-700 dark:text-slate-300 text-xs">{emp.branchName || 'Unassigned'}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{emp.shiftName || 'Unassigned'}</div>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <span
                      className={
                        emp.status === 'active'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : emp.status === 'offboarding'
                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {emp.status.charAt(0).toUpperCase() + emp.status.slice(1)}
                    </span>
                    <span className="text-slate-400"> · {emp.employmentType}</span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center justify-end gap-3">
                      <button
                        type="button"
                        onClick={() => setSelected(emp)}
                        className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        View / Edit
                      </button>
                      {canDeleteEmployee(emp) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTarget(emp);
                            setRemoveAccount(true);
                          }}
                          title={`Delete ${emp.firstName} ${emp.lastName}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add Employee Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Add New Employee</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">First Name</label>
                <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Last Name</label>
                <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Corporate / Office Email ID (Assigned in HRMS) *
                </label>
                <input
                  required
                  type="email"
                  value={form.workEmail}
                  onChange={(e) => setForm({ ...form, workEmail: e.target.value })}
                  placeholder="name@xperiserv.in"
                  className={INPUT_CLS}
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Used for portal sign-in, company announcements, and official HR change alerts.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Personal Email ID (Separate)
                </label>
                <input
                  type="email"
                  value={form.personalEmail}
                  onChange={(e) => setForm({ ...form, personalEmail: e.target.value })}
                  placeholder="personal@gmail.com"
                  className={INPUT_CLS}
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Stored separately for personal contact only — announcements go to Office Email.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Phone</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98..." className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Department</label>
                <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={INPUT_CLS}>
                  <option value="">Select department</option>
                  {org.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Designation</label>
                <select value={form.designationId} onChange={(e) => setForm({ ...form, designationId: e.target.value })} className={INPUT_CLS}>
                  <option value="">Select designation</option>
                  {org.designations.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Branch / Location</label>
                <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className={INPUT_CLS}>
                  <option value="">Select branch</option>
                  {org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Shift Schedule</label>
                <select value={form.shiftId} onChange={(e) => setForm({ ...form, shiftId: e.target.value })} className={INPUT_CLS}>
                  <option value="">Select shift</option>
                  {org.shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.startTime}-{s.endTime})</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date of Joining</label>
                <input required type="date" value={form.dateOfJoining} onChange={(e) => setForm({ ...form, dateOfJoining: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Annual CTC (INR)</label>
                <input type="number" value={form.annualCtc} onChange={(e) => setForm({ ...form, annualCtc: e.target.value })} placeholder="1800000" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">PAN (Encrypted)</label>
                <input value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value })} placeholder="ABCDE1234F" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Bank Name</label>
                <input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="HDFC Bank" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Bank Account No. (Encrypted)</label>
                <input value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">IFSC Code</label>
                <input value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} placeholder="HDFC0000184" className={INPUT_CLS} />
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyCreateEmail}
                  onChange={(e) => setNotifyCreateEmail(e.target.checked)}
                />
                <span>Send corporate email assignment &amp; welcome notice to the Office Email ID</span>
              </label>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer">
                  Create Employee
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Detail / Edit Drawer Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {selected.firstName} {selected.lastName}
                </h2>
                <p className="text-xs font-mono text-slate-500">
                  {selected.employeeCode} · {selected.workEmail}
                </p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 py-3 border-y border-slate-100 dark:border-slate-800 text-xs mb-4">
              <div><span className="text-slate-500">PAN (Masked):</span> <span className="font-mono">{selected.panMasked || 'Not added'}</span></div>
              <div><span className="text-slate-500">Bank:</span> <span className="font-mono">{selected.bankName || 'N/A'} {selected.bankAccountMasked || ''}</span></div>
              <div><span className="text-slate-500">Zoho Payroll ID:</span> <span className="font-mono">{selected.zohoEmployeeId || 'Unmapped'}</span></div>
              <div><span className="text-slate-500">Joining Date:</span> <span className="font-mono">{selected.dateOfJoining}</span></div>
            </div>

            <form onSubmit={handleProfileSave} className="space-y-3">
              {/* Corporate / Office Email vs Personal Email */}
              <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Corporate / Office Email ID
                    </label>
                    <input
                      required
                      type="email"
                      disabled={user?.role === 'EMPLOYEE'}
                      value={selected.workEmail}
                      onChange={(e) => setSelected({ ...selected, workEmail: e.target.value })}
                      placeholder="employee@xperiserv.in"
                      className={`${INPUT_CLS} disabled:opacity-65 font-mono text-xs`}
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Assigned by HR · Receives all announcements &amp; official HRMS updates.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Personal Email ID (Separate)
                    </label>
                    <input
                      type="email"
                      value={selected.personalEmail || ''}
                      onChange={(e) => setSelected({ ...selected, personalEmail: e.target.value })}
                      placeholder="personal@gmail.com"
                      className={INPUT_CLS}
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Kept separate from corporate communications.
                    </p>
                  </div>
                </div>
              </div>

              {user?.role !== 'EMPLOYEE' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Department</label>
                    <select
                      value={selected.departmentId ?? ''}
                      onChange={(e) =>
                        setSelected({ ...selected, departmentId: e.target.value ? Number(e.target.value) : null })
                      }
                      className={INPUT_CLS}
                    >
                      <option value="">Unassigned</option>
                      {org.departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Designation</label>
                    <select
                      value={selected.designationId ?? ''}
                      onChange={(e) =>
                        setSelected({ ...selected, designationId: e.target.value ? Number(e.target.value) : null })
                      }
                      className={INPUT_CLS}
                    >
                      <option value="">Unassigned</option>
                      {org.designations.map((d) => (
                        <option key={d.id} value={d.id}>{d.title}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Branch / Location</label>
                    <select
                      value={selected.branchId ?? ''}
                      onChange={(e) =>
                        setSelected({ ...selected, branchId: e.target.value ? Number(e.target.value) : null })
                      }
                      className={INPUT_CLS}
                    >
                      <option value="">Unassigned</option>
                      {org.branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Shift Schedule</label>
                    <select
                      value={selected.shiftId ?? ''}
                      onChange={(e) =>
                        setSelected({ ...selected, shiftId: e.target.value ? Number(e.target.value) : null })
                      }
                      className={INPUT_CLS}
                    >
                      <option value="">Unassigned</option>
                      {org.shifts.map((s) => (
                        <option key={s.id} value={s.id}>{s.name} ({s.startTime}-{s.endTime})</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Phone</label>
                  <input value={selected.phone || ''} onChange={(e) => setSelected({ ...selected, phone: e.target.value })} className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Status</label>
                  <select
                    disabled={user?.role === 'EMPLOYEE'}
                    value={selected.status}
                    onChange={(e) => setSelected({ ...selected, status: e.target.value })}
                    className={INPUT_CLS}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="onboarding">Onboarding</option>
                    <option value="offboarding">Offboarding</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Current Address</label>
                <input value={selected.currentAddress || ''} onChange={(e) => setSelected({ ...selected, currentAddress: e.target.value })} className={INPUT_CLS} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Emergency Contact</label>
                  <input value={selected.emergencyContactName || ''} onChange={(e) => setSelected({ ...selected, emergencyContactName: e.target.value })} className={INPUT_CLS} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Emergency Phone</label>
                  <input value={selected.emergencyContactPhone || ''} onChange={(e) => setSelected({ ...selected, emergencyContactPhone: e.target.value })} className={INPUT_CLS} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Education Summary</label>
                <input value={selected.educationSummary || ''} onChange={(e) => setSelected({ ...selected, educationSummary: e.target.value })} className={INPUT_CLS} />
              </div>
              {user?.role !== 'EMPLOYEE' && (
                <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyEditEmail}
                    onChange={(e) => setNotifyEditEmail(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>Email official change summary to employee&apos;s Corporate / Office Email ID ({selected.workEmail})</span>
                </label>
              )}
              <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={selected.dpdpConsentGiven}
                  onChange={(e) => setSelected({ ...selected, dpdpConsentGiven: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>DPDP Act 2023 Consent recorded for employment, HR, and statutory Zoho Payroll processing.</span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  {canDeleteEmployee(selected) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(selected);
                        setRemoveAccount(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-xs font-medium cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Employee</span>
                    </button>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer">
                    Close
                  </button>
                  <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer">
                    Save Changes
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete / Remove Employee Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Delete Employee
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  You are about to remove <span className="font-semibold text-slate-800 dark:text-slate-200">{deleteTarget.firstName} {deleteTarget.lastName}</span> ({deleteTarget.employeeCode}).
                </p>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/25 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-1 mb-4">
              <p className="font-medium">Permanent deletion cannot be undone.</p>
              <p className="text-rose-700/90 dark:text-rose-300/80">
                This removes the employee directory record along with attendance logs, leave balances, payroll records, and expenses, and immediately revokes active sessions.
              </p>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 mb-5 cursor-pointer">
              <input
                type="checkbox"
                checked={removeAccount}
                onChange={(e) => setRemoveAccount(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <span>
                Also delete the linked portal login account ({deleteTarget.workEmail}). If unchecked, the login account will be deactivated instead.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeactivateInstead}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                Mark Inactive Instead
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleting ? 'Removing...' : 'Delete Permanently'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ================= ONBOARDING WORKFLOW =================
export const OnboardingModule: React.FC = () => {
  const { apiFetch, hasPermission } = useAuth();
  const [records, setRecords] = useState<OnboardingRow[]>([]);
  const [org, setOrg] = useState<OrgData>({ departments: [], designations: [], branches: [], shifts: [] });
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardRecord, setWizardRecord] = useState<WizardOnboardingRecord | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [resendingId, setResendingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | 'banner' | null>(null);
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [completeTarget, setCompleteTarget] = useState<OnboardingRow | null>(null);
  const [assignedCorpEmail, setAssignedCorpEmail] = useState('');
  const [completing, setCompleting] = useState(false);
  const [inviteForm, setInviteForm] = useState({ candidateName: '', inviteEmail: '', departmentId: '', designationId: '', dateOfJoining: new Date().toISOString().slice(0, 10) });

  const load = async () => {
    const [recs, orgRes] = await Promise.all([apiFetch<OnboardingRow[]>('/api/onboarding'), apiFetch<OrgData>('/api/organization')]);
    setRecords(recs);
    setOrg(orgRes);
  };

  useEffect(() => {
    load();
  }, []);

  const buildLocalInviteUrl = (token: string) => `${window.location.origin}/onboard/${token}`;

  const copyInviteUrl = async (url: string, key: number | 'banner') => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(key);
      setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      setNotice(`Copy this onboarding link: ${url}`);
    }
  };

  const openNewWizard = () => {
    setWizardRecord(null);
    setWizardOpen(true);
  };

  const openResumeWizard = (rec: OnboardingRow) => {
    setWizardRecord({
      id: rec.id,
      inviteEmail: rec.inviteEmail,
      candidateName: rec.candidateName,
      departmentId: rec.departmentId,
      designationId: rec.designationId,
      currentStep: rec.currentStep,
      status: rec.status,
      emailVerified: rec.emailVerified,
      offerLetterStatus: rec.offerLetterStatus,
      agreementStatus: rec.agreementStatus,
      draftData: rec.draftData || {},
      checklist: rec.checklist || [],
    });
    setWizardOpen(true);
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingInvite(true);
    setNotice(null);
    try {
      const res = await apiFetch<{
        inviteToken: string;
        inviteUrl?: string;
        inviteEmail: string;
        emailDelivery?: { delivered: boolean; status: string; detail: string };
      }>('/api/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          candidateName: inviteForm.candidateName,
          inviteEmail: inviteForm.inviteEmail,
          departmentId: inviteForm.departmentId ? Number(inviteForm.departmentId) : null,
          designationId: inviteForm.designationId ? Number(inviteForm.designationId) : null,
          dateOfJoining: inviteForm.dateOfJoining,
          sendEmail: true,
        }),
      });
      const shareUrl = buildLocalInviteUrl(res.inviteToken);
      setLastInviteLink(shareUrl);
      setShowInvite(false);
      setInviteForm({ candidateName: '', inviteEmail: '', departmentId: '', designationId: '', dateOfJoining: new Date().toISOString().slice(0, 10) });

      if (res.emailDelivery?.delivered) {
        setNotice(`Onboarding link emailed to ${res.inviteEmail}. You can also copy the direct link below.`);
      } else {
        setNotice(
          `Onboarding link created for ${res.inviteEmail}. Email could not be sent (${res.emailDelivery?.detail || 'SMTP not configured'}) — copy and share the link below, or configure SMTP in Integrations.`
        );
      }
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to send onboarding invite.');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleResendEmail = async (rec: OnboardingRow) => {
    setResendingId(rec.id);
    setNotice(null);
    try {
      const res = await apiFetch<{
        inviteUrl: string;
        emailDelivery: { delivered: boolean; status: string; detail: string };
      }>(`/api/onboarding/${rec.id}/resend-invite`, { method: 'POST' });
      const shareUrl = buildLocalInviteUrl(rec.inviteToken);
      setLastInviteLink(shareUrl);
      if (res.emailDelivery.delivered) {
        setNotice(`Onboarding link re-sent to ${rec.inviteEmail}.`);
      } else {
        setNotice(`Email not delivered (${res.emailDelivery.detail}). Copy the link directly from the card below.`);
      }
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to resend onboarding email.');
    } finally {
      setResendingId(null);
    }
  };

  const suggestCorporateEmail = (rec: OnboardingRow) => {
    const existing = typeof rec.draftData?.workEmail === 'string' ? rec.draftData.workEmail.trim() : '';
    if (existing && existing.includes('@')) return existing;
    const parts = rec.candidateName.trim().toLowerCase().split(/\s+/);
    const first = (parts[0] || 'employee').replace(/[^a-z0-9]/g, '');
    const last = parts.slice(1).join('').replace(/[^a-z0-9]/g, '');
    return `${last ? `${first}.${last}` : first}@xperiserv.in`;
  };

  const advance = async (id: number, action: string, extra?: Record<string, unknown>) => {
    try {
      const res = await apiFetch<{
        employee?: { employeeCode: string; workEmail: string } | null;
        emailDelivery?: { delivered: boolean; detail: string } | null;
      }>(`/api/onboarding/${id}/advance`, {
        method: 'POST',
        body: JSON.stringify({ action, ...extra }),
      });
      if (action === 'complete' && res.employee) {
        const mailInfo = res.emailDelivery?.delivered
          ? ` Welcome email sent to ${res.employee.workEmail}.`
          : res.emailDelivery?.detail
          ? ` (${res.emailDelivery.detail})`
          : '';
        setNotice(`Employee ${res.employee.employeeCode} created with Corporate Email ${res.employee.workEmail}.${mailInfo}`);
      } else {
        setNotice(`Onboarding workflow updated (${action.replace('_', ' ')}).`);
      }
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to update onboarding workflow.');
    }
  };

  const handleCompleteWithCorpEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    setCompleting(true);
    try {
      await advance(completeTarget.id, 'complete', { workEmail: assignedCorpEmail.trim() });
      setCompleteTarget(null);
      setAssignedCorpEmail('');
    } finally {
      setCompleting(false);
    }
  };

  const downloadCertificate = (rec: OnboardingRow) => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text('ALLIENTIC LAB TECHNOLOGIES', 20, 26);
    doc.setFontSize(13);
    doc.text('Employee Onboarding Completion Acknowledgement', 20, 38);
    doc.setFontSize(10);
    doc.text(`Portal Domain: https://hr.xperiserv.in`, 20, 48);
    doc.text(`Candidate / Employee Name: ${rec.candidateName}`, 20, 64);
    doc.text(`Email: ${rec.inviteEmail}`, 20, 72);
    doc.text(`Workflow Status: ${rec.status.toUpperCase()}`, 20, 80);
    doc.text(`Offer Letter: ${rec.offerLetterStatus} | Employment Agreement: ${rec.agreementStatus}`, 20, 88);
    doc.text(`HR Verified By: ${rec.hrVerifiedBy || 'Pending'}`, 20, 96);
    doc.text(`Manager Approved By: ${rec.managerApprovedBy || 'Pending'}`, 20, 104);
    doc.text(`Generated At: ${new Date().toLocaleString()}`, 20, 120);
    doc.save(`allientic-onboarding-${rec.candidateName.toLowerCase().replace(/\s+/g, '-')}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Employee Onboarding</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Step-by-step onboarding wizard with personal info validation, encrypted bank & PAN setup, and document submission
          </p>
        </div>
        {hasPermission('onboarding', 'canCreate') && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowInvite(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Quick Invite</span>
            </button>
            <button
              type="button"
              onClick={openNewWizard}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--brand-primary)] hover:opacity-95 text-white text-xs font-medium cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Start Onboarding Wizard</span>
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setLastInviteLink(null);
              }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {lastInviteLink && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <code className="flex-1 min-w-[200px] truncate rounded-lg bg-white/80 dark:bg-slate-900/80 border border-indigo-200/80 dark:border-indigo-800 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                {lastInviteLink}
              </code>
              <button
                type="button"
                onClick={() => copyInviteUrl(lastInviteLink, 'banner')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
              >
                {copiedId === 'banner' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'banner' ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {records.map((rec) => {
          const completedChecks = (rec.checklist || []).filter((c) => c.done).length;
          const totalChecks = (rec.checklist || []).length || 5;
          const uploadedDocsCount = Array.isArray(rec.draftData?.uploadedDocs) ? rec.draftData.uploadedDocs.length : 0;
          const hasBankSetup = Boolean(rec.draftData?.hasEncryptedBank);
          const boundedStep = Math.max(1, Math.min(4, rec.currentStep || 1));
          const progressPct = rec.status === 'completed' ? 100 : Math.round((boundedStep / 4) * 100);

          return (
            <div key={rec.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">{rec.candidateName}</h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {rec.inviteEmail} · Step {boundedStep}/4 · Status:{' '}
                    <span className="font-medium text-[var(--brand-primary)]">{rec.status.replace('_', ' ')}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => downloadCertificate(rec)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </div>

              {/* Wizard Progress Track */}
              <div className="space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${rec.status === 'completed' ? 'bg-emerald-500' : 'bg-[var(--brand-primary)]'}`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Bank & PAN: <strong className="font-medium text-slate-800 dark:text-slate-200">{hasBankSetup ? 'Encrypted' : 'Pending'}</strong></span>
                  <span className="font-mono tabular-nums">Docs: {uploadedDocsCount}/5</span>
                  <span className="font-mono tabular-nums">Checklist: {completedChecks}/{totalChecks}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => openResumeWizard(rec)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {rec.status === 'completed' ? 'Inspect Dossier' : 'Continue Onboarding Wizard'}
                </button>
                {rec.status !== 'completed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => copyInviteUrl(buildLocalInviteUrl(rec.inviteToken), rec.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedId === rec.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === rec.id ? 'Link Copied' : 'Copy Link'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={resendingId === rec.id}
                      onClick={() => handleResendEmail(rec)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 cursor-pointer disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>{resendingId === rec.id ? 'Sending...' : 'Email Link'}</span>
                    </button>
                  </>
                )}
                {rec.status === 'submitted' && (
                  <button
                    type="button"
                    onClick={() => advance(rec.id, 'hr_verify')}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
                  >
                    HR Verify
                  </button>
                )}
                {rec.status === 'hr_verified' && (
                  <button
                    type="button"
                    onClick={() => advance(rec.id, 'manager_approve')}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-medium hover:bg-violet-700 cursor-pointer"
                  >
                    Manager Approve
                  </button>
                )}
                {rec.status === 'manager_approved' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCompleteTarget(rec);
                      setAssignedCorpEmail(suggestCorporateEmail(rec));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 cursor-pointer"
                  >
                    Assign Corp Email &amp; Issue ID
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Assign Corporate Email & Complete Onboarding Modal */}
      {completeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Assign Corporate / Office Email ID
              </h2>
              <button type="button" onClick={() => setCompleteTarget(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Assign the official company email ID for <strong className="text-slate-800 dark:text-slate-200">{completeTarget.candidateName}</strong>. Their personal email (<span className="font-mono">{completeTarget.inviteEmail}</span>) will remain stored separately, while all announcements and HR updates will go to their Corporate Email ID.
            </p>
            <form onSubmit={handleCompleteWithCorpEmail} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Personal Email ID (Separate)
                </label>
                <input disabled value={completeTarget.inviteEmail} className={`${INPUT_CLS} opacity-65 font-mono text-xs`} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Corporate / Office Email ID *
                </label>
                <input
                  required
                  type="email"
                  value={assignedCorpEmail}
                  onChange={(e) => setAssignedCorpEmail(e.target.value)}
                  placeholder="name@xperiserv.in"
                  className={`${INPUT_CLS} font-mono text-xs`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  disabled={completing}
                  onClick={() => setCompleteTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={completing}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  {completing ? 'Completing...' : 'Assign Email & Issue ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Invite Modal */}
      {showInvite && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Quick Onboarding Invite</h2>
              <button type="button" onClick={() => setShowInvite(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              A private self-onboarding link will be emailed to the candidate so they can fill in personal info, encrypted bank/PAN details, and upload KYC documents.
            </p>
            <form onSubmit={handleInvite} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Candidate Full Name</label>
                <input required value={inviteForm.candidateName} onChange={(e) => setInviteForm({ ...inviteForm, candidateName: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Candidate Personal Email</label>
                <input required type="email" value={inviteForm.inviteEmail} onChange={(e) => setInviteForm({ ...inviteForm, inviteEmail: e.target.value })} placeholder="candidate@gmail.com" className={INPUT_CLS} />
                <p className="mt-1 text-[11px] text-slate-400">Used to send the onboarding link; Corporate / Office Email ID is assigned by HR in HRMS.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Department</label>
                <select value={inviteForm.departmentId} onChange={(e) => setInviteForm({ ...inviteForm, departmentId: e.target.value })} className={INPUT_CLS}>
                  <option value="">Select department</option>
                  {org.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Designation</label>
                <select value={inviteForm.designationId} onChange={(e) => setInviteForm({ ...inviteForm, designationId: e.target.value })} className={INPUT_CLS}>
                  <option value="">Select designation</option>
                  {org.designations.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expected Joining Date</label>
                <input type="date" value={inviteForm.dateOfJoining} onChange={(e) => setInviteForm({ ...inviteForm, dateOfJoining: e.target.value })} className={INPUT_CLS} />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button type="button" disabled={sendingInvite} onClick={() => setShowInvite(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium">Cancel</button>
                <button type="submit" disabled={sendingInvite} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-medium cursor-pointer disabled:opacity-60">
                  <Mail className="w-3.5 h-3.5" />
                  <span>{sendingInvite ? 'Sending Link...' : 'Send Invite Link'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Step-by-Step New Employee Onboarding Wizard */}
      {wizardOpen && (
        <OnboardingWizard
          initialRecord={wizardRecord}
          org={org}
          onClose={() => {
            setWizardOpen(false);
            setWizardRecord(null);
          }}
          onSaved={(msg) => {
            setWizardOpen(false);
            setWizardRecord(null);
            setNotice(msg);
            load();
          }}
        />
      )}
    </div>
  );
};

// ================= OFFBOARDING WORKFLOW =================
export const OffboardingModule: React.FC = () => {
  const { apiFetch, hasPermission } = useAuth();
  const [rows, setRows] = useState<OffboardingRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ resignationDate: new Date().toISOString().slice(0, 10), lastWorkingDay: '', reason: '' });

  const load = async () => {
    const res = await apiFetch<OffboardingRow[]>('/api/offboarding');
    setRows(res);
  };

  useEffect(() => {
    load();
  }, []);

  const submitResignation = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/offboarding', { method: 'POST', body: JSON.stringify(form) });
    setShowForm(false);
    setForm({ resignationDate: new Date().toISOString().slice(0, 10), lastWorkingDay: '', reason: '' });
    load();
  };

  const updateClearance = async (id: number, patch: Record<string, unknown>) => {
    await apiFetch(`/api/offboarding/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Employee Offboarding</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Resignation workflow, manager & HR approvals, asset return, IT access revocation, and final settlement
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium cursor-pointer"
        >
          Submit Resignation / Offboarding
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          No active offboarding or resignation workflows.
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-white">{r.employeeName}</h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Resigned {r.resignationDate} · Last Working Day {r.lastWorkingDay} · Status:{' '}
                    <span className="font-medium text-amber-600 dark:text-amber-400">{r.status.replace('_', ' ')}</span>
                  </div>
                </div>
                <div className="text-xs font-mono text-slate-500">Settlement: {r.finalSettlementStatus}</div>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">{r.reason}</p>

              {hasPermission('offboarding', 'canApprove') && (
                <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={r.assetsReturned} onChange={(e) => updateClearance(r.id, { assetsReturned: e.target.checked })} />
                    <span>Assets Returned</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={r.accessRevoked} onChange={(e) => updateClearance(r.id, { accessRevoked: e.target.checked })} />
                    <span>IT Access Revoked</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={r.handoverCompleted} onChange={(e) => updateClearance(r.id, { handoverCompleted: e.target.checked })} />
                    <span>Handover Done</span>
                  </label>
                  <div className="ml-auto flex flex-wrap gap-2">
                    {r.status === 'submitted' && (
                      <button type="button" onClick={() => updateClearance(r.id, { status: 'manager_approved' })} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">
                        Manager Approve
                      </button>
                    )}
                    {r.status === 'manager_approved' && (
                      <button type="button" onClick={() => updateClearance(r.id, { status: 'hr_approved' })} className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-medium cursor-pointer">
                        HR Approve
                      </button>
                    )}
                    {r.status !== 'completed' && (
                      <button type="button" onClick={() => updateClearance(r.id, { status: 'completed', finalSettlementStatus: 'processed_via_zoho' })} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium cursor-pointer">
                        Complete Exit
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-4">Submit Resignation</h2>
            <form onSubmit={submitResignation} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Resignation Date</label>
                <input required type="date" value={form.resignationDate} onChange={(e) => setForm({ ...form, resignationDate: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Proposed Last Working Day</label>
                <input required type="date" value={form.lastWorkingDay} onChange={(e) => setForm({ ...form, lastWorkingDay: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason & Handover Note</label>
                <textarea required rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Submit</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ================= ORGANIZATION STRUCTURE (DEPTS, DESIGNATIONS, BRANCHES, SHIFTS) =================
export const OrganizationModule: React.FC = () => {
  const { apiFetch, hasPermission } = useAuth();
  const [tab, setTab] = useState<'departments' | 'designations' | 'branches' | 'shifts'>('departments');
  const [org, setOrg] = useState<OrgData>({ departments: [], designations: [], branches: [], shifts: [] });
  const [deptForm, setDeptForm] = useState({ name: '', code: '', headName: '', description: '' });
  const [desigForm, setDesigForm] = useState({ title: '', code: '', level: 'L4' });
  const [branchForm, setBranchForm] = useState({ name: '', code: '', city: '', state: '', address: '' });
  const [shiftForm, setShiftForm] = useState({ name: '', code: '', startTime: '09:30', endTime: '18:30', graceMinutes: 15, minHours: 8 });
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<OrgData>('/api/organization');
    setOrg(res);
  };

  useEffect(() => {
    load();
  }, []);

  const canCreate = hasPermission('organization', 'canCreate');

  const createItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      if (tab === 'departments') {
        await apiFetch('/api/organization/departments', { method: 'POST', body: JSON.stringify(deptForm) });
        setDeptForm({ name: '', code: '', headName: '', description: '' });
      } else if (tab === 'designations') {
        await apiFetch('/api/organization/designations', { method: 'POST', body: JSON.stringify(desigForm) });
        setDesigForm({ title: '', code: '', level: 'L4' });
      } else if (tab === 'branches') {
        await apiFetch('/api/organization/branches', { method: 'POST', body: JSON.stringify(branchForm) });
        setBranchForm({ name: '', code: '', city: '', state: '', address: '' });
      } else {
        await apiFetch('/api/organization/shifts', { method: 'POST', body: JSON.stringify(shiftForm) });
        setShiftForm({ name: '', code: '', startTime: '09:30', endTime: '18:30', graceMinutes: 15, minHours: 8 });
      }
      setMsg('Saved successfully.');
      load();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Unable to save.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Organization & Shifts</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Departments, designations, office branches, and configurable shift schedules
        </p>
      </div>

      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
        {(['departments', 'designations', 'branches', 'shifts'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
              tab === t
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {msg && <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {tab === 'departments' &&
            org.departments.map((d) => (
              <div key={d.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {d.name} <span className="font-mono text-xs text-slate-400 ml-1">{d.code}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{d.description || 'Department unit'}</div>
                </div>
                <div className="text-xs text-slate-500 shrink-0">Head: {d.headName || 'Unassigned'}</div>
              </div>
            ))}

          {tab === 'designations' &&
            org.designations.map((d) => (
              <div key={d.id} className="p-4 flex items-center justify-between">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{d.title}</div>
                <div className="text-xs font-mono text-slate-500">{d.code} · {d.level}</div>
              </div>
            ))}

          {tab === 'branches' &&
            org.branches.map((b) => (
              <div key={b.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {b.name} {b.isHeadquarters ? '· HQ' : ''}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{b.address || `${b.city}, ${b.state}`}</div>
                </div>
                <div className="text-xs font-mono text-slate-500 shrink-0">{b.code}</div>
              </div>
            ))}

          {tab === 'shifts' &&
            org.shifts.map((s) => (
              <div key={s.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{s.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Grace {s.graceMinutes}m · Min {s.minHours}h · Weekly off: {(s.weeklyOffDays || []).join(', ')}
                  </div>
                </div>
                <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400 tabular-nums shrink-0">
                  {s.startTime} – {s.endTime}
                </div>
              </div>
            ))}
        </div>

        {canCreate && (
          <form onSubmit={createItem} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white capitalize">Add {tab.slice(0, -1)}</h2>
            {tab === 'departments' && (
              <>
                <input required placeholder="Department Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="Code (e.g. OPS)" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className={INPUT_CLS} />
                <input placeholder="Department Head" value={deptForm.headName} onChange={(e) => setDeptForm({ ...deptForm, headName: e.target.value })} className={INPUT_CLS} />
                <input placeholder="Description" value={deptForm.description} onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })} className={INPUT_CLS} />
              </>
            )}
            {tab === 'designations' && (
              <>
                <input required placeholder="Designation Title" value={desigForm.title} onChange={(e) => setDesigForm({ ...desigForm, title: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="Code (e.g. STAFF-ENG)" value={desigForm.code} onChange={(e) => setDesigForm({ ...desigForm, code: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="Grade Level (e.g. L5)" value={desigForm.level} onChange={(e) => setDesigForm({ ...desigForm, level: e.target.value })} className={INPUT_CLS} />
              </>
            )}
            {tab === 'branches' && (
              <>
                <input required placeholder="Branch Name" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="Code (e.g. PUN-01)" value={branchForm.code} onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="City" value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="State" value={branchForm.state} onChange={(e) => setBranchForm({ ...branchForm, state: e.target.value })} className={INPUT_CLS} />
                <input placeholder="Street Address" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} className={INPUT_CLS} />
              </>
            )}
            {tab === 'shifts' && (
              <>
                <input required placeholder="Shift Name" value={shiftForm.name} onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })} className={INPUT_CLS} />
                <input required placeholder="Code (e.g. NIGHT-US)" value={shiftForm.code} onChange={(e) => setShiftForm({ ...shiftForm, code: e.target.value })} className={INPUT_CLS} />
                <div className="grid grid-cols-2 gap-2">
                  <input required type="time" value={shiftForm.startTime} onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })} className={INPUT_CLS} />
                  <input required type="time" value={shiftForm.endTime} onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })} className={INPUT_CLS} />
                </div>
                <input type="number" placeholder="Grace minutes" value={shiftForm.graceMinutes} onChange={(e) => setShiftForm({ ...shiftForm, graceMinutes: Number(e.target.value) })} className={INPUT_CLS} />
              </>
            )}
            <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

void Check;
