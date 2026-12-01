import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Cake, CalendarClock, Megaphone, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface AdminDashboardData {
  metrics: {
    totalEmployees: number;
    activeEmployees: number;
    inactiveEmployees: number;
    newJoiners: number;
    pendingOnboarding: number;
    onLeaveToday: number;
    checkedInToday: number;
    pendingApprovals: number;
  };
  payrollOverview: {
    zohoStatus: string;
    lastSyncAt: string | null;
    mappedEmployees: number;
    totalEmployees: number;
    syncedRecords: number;
    stagingRecords: number;
  };
  deptStats: Array<{ id: number; name: string; code: string; count: number; active: number }>;
  attendanceTrend: Array<{ date: string; present: number; late: number; totalLogged: number }>;
  upcomingBirthdays: Array<{ id: number; name: string; date: string; avatarUrl: string | null }>;
  upcomingAnniversaries: Array<{ id: number; name: string; dateOfJoining: string; years: number; avatarUrl: string | null }>;
  announcements: Array<{ id: number; title: string; content: string; category: string; publishedBy: string; createdAt: string }>;
  recentActivities: Array<{ id: number; userEmail: string; action: string; module: string; createdAt: string }>;
  pendingSummary: { leaves: number; expenses: number; onboarding: number };
}

export const AdminDashboardView: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminDashboardData>('/api/dashboard/admin');
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-6 text-sm text-red-700 dark:text-red-300 flex items-center justify-between">
        <span>{error || 'Dashboard unavailable.'}</span>
        <button type="button" onClick={load} className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-xs font-medium">
          Retry
        </button>
      </div>
    );
  }

  const kpis = [
    { label: 'Total Employees', value: data.metrics.totalEmployees, sub: `${data.metrics.activeEmployees} active · ${data.metrics.inactiveEmployees} inactive`, action: () => onNavigate('employees') },
    { label: 'New Joiners (30d)', value: data.metrics.newJoiners, sub: `${data.metrics.pendingOnboarding} pending onboarding`, action: () => onNavigate('onboarding') },
    { label: 'Checked In Today', value: data.metrics.checkedInToday, sub: `${data.metrics.onLeaveToday} approved on leave`, action: () => onNavigate('attendance') },
    { label: 'Pending Approvals', value: data.metrics.pendingApprovals, sub: `${data.pendingSummary.leaves} leave · ${data.pendingSummary.expenses} expense`, action: () => onNavigate('leaves') },
  ];

  const zohoConnected = data.payrollOverview.zohoStatus === 'connected';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Executive Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Allientic Lab Technologies · Live workforce, attendance, approvals, and Zoho Payroll status
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.action}
            className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>{kpi.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-indigo-600 dark:text-indigo-400 transition-opacity" />
            </div>
            <div className="mt-2 font-mono text-3xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {kpi.value}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{kpi.sub}</div>
          </button>
        ))}
      </div>

      {/* Zoho Payroll Status Bar (Honest, Zero Fake Data) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Primary Payroll System: Zoho Payroll</span>
            <span aria-hidden="true">·</span>
            <span className={zohoConnected ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-semibold'}>
              {zohoConnected ? 'Connected via OAuth 2.0' : 'Not Connected — Configuration Required'}
            </span>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300">
            <span className="font-mono tabular-nums font-medium">{data.payrollOverview.mappedEmployees}/{data.payrollOverview.totalEmployees}</span> employees mapped to Zoho Payroll IDs ·{' '}
            <span className="font-mono tabular-nums font-medium">{data.payrollOverview.syncedRecords}</span> synced Zoho pay records
            {data.payrollOverview.lastSyncAt ? ` · Last sync ${new Date(data.payrollOverview.lastSyncAt).toLocaleString()}` : ' · No live sync executed yet'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('zoho_payroll')}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          Manage Zoho Payroll
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Department Distribution
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Active headcount by organizational unit</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('organization')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              View structure
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.deptStats} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Employees" fill="#4f46e5" radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                7-Day Attendance Activity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Real check-in records logged in PostgreSQL</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Logs
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.attendanceTrend} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="present" name="On Time" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="late" name="Late" stroke="#d97706" fill="#d97706" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom 3-Column Operational Feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Announcements */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Company Announcements
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('communication')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Manage
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.announcements.map((a) => (
              <div key={a.id} className="py-3 first:pt-0 last:pb-0">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{a.title}</div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{a.content}</p>
                <div className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">
                  {a.category} · {a.publishedBy}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Upcoming Birthdays & Anniversaries */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Cake className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Upcoming Birthdays
              </h2>
            </div>
            <div className="space-y-2.5">
              {data.upcomingBirthdays.map((b) => (
                <div key={b.id} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{b.name}</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">{b.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-3">
              <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Work Anniversaries
              </h2>
            </div>
            <div className="space-y-2.5">
              {data.upcomingAnniversaries.map((w) => (
                <div key={w.id} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{w.name}</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {w.years} yr · {w.dateOfJoining.slice(5)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent Audit Trail Activity */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Recent Audit Activity
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit_logs')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Audit log
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentActivities.slice(0, 6).map((act) => (
              <div key={act.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate">{act.action}</span>
                  <span className="text-[11px] text-slate-400 shrink-0">{act.module}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {act.userEmail} · {new Date(act.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
