import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar, CheckSquare, Clock, FileText, Megaphone, Receipt } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface EmployeeDashData {
  todayAttendance: {
    id: number;
    checkInAt: string | null;
    checkOutAt: string | null;
    workMinutes: number;
    status: string;
  } | null;
  leaveBalances: Array<{
    id: number;
    leaveTypeName: string;
    leaveTypeCode: string;
    allocated: number;
    used: number;
    pending: number;
    carryForward: number;
  }>;
  assignedTasks: Array<{ id: number; title: string; projectName: string; status: string; dueDate: string | null }>;
  recentPayslips: Array<{ id: number; payPeriod: string; netSalary: number; source: string; status: string }>;
  upcomingHolidays: Array<{ id: number; name: string; date: string; type: string }>;
  announcements: Array<{ id: number; title: string; content: string; category: string }>;
}

export const EmployeeDashboardView: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { apiFetch, user, employee } = useAuth();
  const [data, setData] = useState<EmployeeDashData | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiFetch<EmployeeDashData>('/api/dashboard/employee');
    setData(res);
  };

  useEffect(() => {
    load();
  }, []);

  const quickAttendance = async () => {
    setBusy(true);
    try {
      if (!data?.todayAttendance) {
        await apiFetch('/api/attendance/check-in', { method: 'POST', body: JSON.stringify({ locationConsent: false }) });
      } else if (!data.todayAttendance.checkOutAt) {
        await apiFetch('/api/attendance/check-out', { method: 'POST' });
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const todayStatus = data?.todayAttendance
    ? data.todayAttendance.checkOutAt
      ? `Checked out · ${Math.floor(data.todayAttendance.workMinutes / 60)}h ${data.todayAttendance.workMinutes % 60}m logged`
      : `Checked in at ${new Date(data.todayAttendance.checkInAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'Not checked in yet today';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Good day, {employee?.firstName || user?.fullName.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {employee?.employeeCode || 'Allientic Workspace'} · Self-Service Portal on hr.xperiserv.in/employee
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
        >
          Manage Profile & DPDP Consent
        </button>
      </div>

      {/* Primary Mobile-Friendly Attendance Action Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Today's Attendance</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{todayStatus}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {(!data?.todayAttendance || !data.todayAttendance.checkOutAt) && (
            <button
              type="button"
              disabled={busy}
              onClick={quickAttendance}
              className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer transition-colors"
            >
              {!data?.todayAttendance ? 'Quick Check In' : 'Quick Check Out'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            History
          </button>
        </div>
      </div>

      {/* Quick Self-Service Actions */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Apply Leave', sub: 'Check balances & submit', icon: Calendar, tab: 'leaves' },
          { label: 'Expense Claim', sub: 'Submit & track payout', icon: Receipt, tab: 'expenses' },
          { label: 'Payslips', sub: 'Zoho Payroll records', icon: FileText, tab: 'payroll' },
          { label: 'My Tasks', sub: `${data?.assignedTasks.length || 0} assigned`, icon: CheckSquare, tab: 'tasks' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigate(item.tab)}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
            >
              <Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <div className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">{item.label}</div>
              <div className="text-xs text-slate-500 mt-0.5">{item.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Leave Balances Strip */}
      {data && data.leaveBalances.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">My Leave Balances (2026)</h2>
            <button type="button" onClick={() => onNavigate('leaves')} className="text-xs text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 cursor-pointer">
              <span>Apply</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {data.leaveBalances.map((b) => (
              <div key={b.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                <div className="text-xs text-slate-500">{b.leaveTypeName}</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {Math.max(0, b.allocated + b.carryForward - b.used - b.pending)}d
                </div>
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">{b.used} used</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Holidays & Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">Upcoming Holidays</h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {(data?.upcomingHolidays || []).map((h) => (
              <div key={h.id} className="py-2.5 flex items-center justify-between">
                <span className="font-medium text-slate-800 dark:text-slate-200">{h.name}</span>
                <span className="font-mono text-slate-500 tabular-nums">{h.date} · {h.type}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Megaphone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Company Announcements</h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.announcements || []).map((a) => (
              <div key={a.id} className="py-2.5 first:pt-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">{a.title}</div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{a.content}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
