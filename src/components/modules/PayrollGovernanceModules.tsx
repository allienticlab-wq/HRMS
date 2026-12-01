import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Mail,
  MessageSquare,
  Palette,
  RefreshCw,
  Send,
  Shield,
  Sliders,
} from 'lucide-react';
import { useAuth, WhitelabelBrand } from '../../context/AuthContext';
import { ROLE_LABELS, ROLES, RoleCode } from '../../lib/rbac';
import { ThemeToggleSwitch } from '../ThemeToggleSwitch';

const INPUT_CLS =
  'w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

// ================= PAYROLL & OFFICIAL ZOHO PAYROLL INTEGRATION =================
interface ZohoStatusData {
  status: string;
  isEnvConfigured: boolean;
  orgId: string;
  accountsDomain: string;
  apiDomain: string;
  callbackUrl: string;
  syncSchedule: string;
  allowLocalPayrollOverride: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  mappedEmployeeCount: number;
  totalEmployeeCount: number;
  logs: Array<{
    id: number;
    syncType: string;
    triggerMode: string;
    status: string;
    recordsProcessed: number;
    recordsFailed: number;
    message: string;
    createdAt: string;
  }>;
}

interface PayrollResponse {
  primaryEngine: string;
  zohoStatus: string;
  allowLocalPayrollOverride: boolean;
  records: Array<{
    id: number;
    employeeName: string;
    payPeriod: string;
    grossSalary: number;
    deductions: number;
    netSalary: number;
    currency: string;
    source: string;
    status: string;
  }>;
}

export const PayrollZohoModule: React.FC = () => {
  const { apiFetch, hasPermission } = useAuth();
  const [zoho, setZoho] = useState<ZohoStatusData | null>(null);
  const [payroll, setPayroll] = useState<PayrollResponse | null>(null);
  const [orgId, setOrgId] = useState('');
  const [syncSchedule, setSyncSchedule] = useState('manual');
  const [allowOverride, setAllowOverride] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canManageZoho = hasPermission('zoho_payroll', 'canView');

  const load = async () => {
    const payRes = await apiFetch<PayrollResponse>('/api/payroll/records');
    setPayroll(payRes);
    if (canManageZoho) {
      const zRes = await apiFetch<ZohoStatusData>('/api/integrations/zoho/status');
      setZoho(zRes);
      setOrgId(zRes.orgId || '');
      setSyncSchedule(zRes.syncSchedule || 'manual');
      setAllowOverride(Boolean(zRes.allowLocalPayrollOverride));
    }
  };

  useEffect(() => {
    load();
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'ZOHO_OAUTH_SUCCESS') {
        setNotice('Zoho Payroll connected via official OAuth 2.0.');
        load();
      } else if (ev.data?.type === 'ZOHO_OAUTH_ERROR') {
        setNotice(`Zoho OAuth error: ${ev.data.error}`);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const connectZoho = async () => {
    setNotice(null);
    try {
      const { url } = await apiFetch<{ url: string }>('/api/integrations/zoho/auth-url');
      const popup = window.open(url, 'zoho_payroll_oauth', 'width=620,height=720');
      if (!popup) {
        setNotice('Browser blocked the OAuth popup. Allow popups for this site and click Connect again.');
      }
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to start Zoho OAuth.');
    }
  };

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/integrations/zoho/config', {
      method: 'PUT',
      body: JSON.stringify({ orgId, syncSchedule, allowLocalPayrollOverride: allowOverride }),
    });
    setNotice('Zoho Payroll configuration saved.');
    load();
  };

  const triggerSync = async (syncType: string) => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/integrations/zoho/sync', {
        method: 'POST',
        body: JSON.stringify({ syncType }),
      });
      setNotice(res.message);
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const downloadPayslipPdf = (rec: PayrollResponse['records'][number]) => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('ALLIENTIC LAB TECHNOLOGIES PVT. LTD.', 20, 24);
    doc.setFontSize(12);
    doc.text(`Salary Statement — ${rec.payPeriod}`, 20, 34);
    doc.setFontSize(10);
    doc.text(`Employee: ${rec.employeeName}`, 20, 50);
    doc.text(`Source Engine: ${rec.source}`, 20, 58);
    doc.text(`Status: ${rec.status}`, 20, 66);
    doc.text(`Gross Salary: INR ${rec.grossSalary.toLocaleString('en-IN')}`, 20, 82);
    doc.text(`Deductions: INR ${rec.deductions.toLocaleString('en-IN')}`, 20, 90);
    doc.text(`Net Payable: INR ${rec.netSalary.toLocaleString('en-IN')}`, 20, 98);
    doc.save(`allientic-payslip-${rec.payPeriod}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Payroll & Zoho Payroll Integration</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Zoho Payroll is the primary payroll processing engine. API credentials stay exclusively on the server.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200">
          {notice}
        </div>
      )}

      {canManageZoho && zoho && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Zoho Payroll OAuth 2.0 Connection</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Status:{' '}
                  <span className={zoho.status === 'connected' ? 'text-emerald-600 font-semibold' : 'text-amber-600 font-semibold'}>
                    {zoho.status === 'connected' ? 'Connected' : 'Not Connected'}
                  </span>{' '}
                  · Mapped employees: <span className="font-mono tabular-nums">{zoho.mappedEmployeeCount}/{zoho.totalEmployeeCount}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={connectZoho}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{zoho.status === 'connected' ? 'Reconnect Zoho' : 'Connect Zoho Payroll'}</span>
              </button>
            </div>

            {!zoho.isEnvConfigured && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Server OAuth Credentials Required</span>
                </div>
                <p>
                  Configure <code className="font-mono">ZOHO_CLIENT_ID</code>, <code className="font-mono">ZOHO_CLIENT_SECRET</code>, and{' '}
                  <code className="font-mono">ZOHO_ORG_ID</code> in server environment secrets. Register this exact OAuth Redirect URI in Zoho API Console:
                </p>
                <div className="font-mono bg-white/80 dark:bg-slate-900 px-2.5 py-1.5 rounded border border-amber-200 dark:border-amber-800 break-all">
                  {zoho.callbackUrl}
                </div>
              </div>
            )}

            <form onSubmit={saveConfig} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Zoho Organization ID</label>
                <input value={orgId} onChange={(e) => setOrgId(e.target.value)} placeholder="e.g. 60012345678" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Sync Schedule</label>
                <select value={syncSchedule} onChange={(e) => setSyncSchedule(e.target.value)} className={INPUT_CLS}>
                  <option value="manual">Manual Only</option>
                  <option value="hourly">Hourly</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input type="checkbox" checked={allowOverride} onChange={(e) => setAllowOverride(e.target.checked)} />
                <span>Explicitly allow local payroll staging records (Zoho Payroll remains primary processor)</span>
              </label>
              <div className="sm:col-span-2 flex flex-wrap gap-2 pt-2">
                <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer">
                  Save Configuration
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => triggerSync('employees')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Sync Employees</span>
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => triggerSync('full')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                >
                  <span>Full Zoho Sync</span>
                </button>
              </div>
            </form>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">Synchronization & API Error Logs</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {zoho.logs.map((l) => (
                <div key={l.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{l.syncType} ({l.triggerMode})</span>
                    <span className={l.status === 'success' ? 'text-emerald-600 font-medium' : l.status === 'not_configured' ? 'text-amber-600 font-medium' : 'text-red-600 font-medium'}>
                      {l.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-500 dark:text-slate-400">{l.message}</p>
                  <div className="mt-0.5 text-[11px] font-mono text-slate-400">{new Date(l.createdAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Payroll & Payslip Records */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Salary Records & Payslips</h2>
            <p className="text-xs text-slate-500">Only verified Zoho Payroll synced records or authorized staging entries appear here.</p>
          </div>
        </div>
        {!payroll || payroll.records.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No payroll runs synced from Zoho Payroll yet. Connect your Zoho Payroll account above to synchronize genuine payruns and payslips.
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Period</th>
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4 text-right">Gross</th>
                <th className="py-3 px-4 text-right">Net Pay</th>
                <th className="py-3 px-4">Source & Status</th>
                <th className="py-3 px-4 text-right">Payslip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {payroll.records.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-4 font-mono tabular-nums">{r.payPeriod}</td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{r.employeeName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">₹{r.grossSalary.toLocaleString('en-IN')}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">₹{r.netSalary.toLocaleString('en-IN')}</td>
                  <td className="py-3 px-4 text-slate-500">{r.source} · {r.status}</td>
                  <td className="py-3 px-4 text-right">
                    <button type="button" onClick={() => downloadPayslipPdf(r)} className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline cursor-pointer">
                      Download PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

// ================= ADVANCED REPORTING CENTER =================
const REPORT_CATALOG = [
  { id: 'directory', title: 'Employee Directory Report', desc: 'Employee codes, emails, employment types, statuses, and Zoho mapping.' },
  { id: 'departments', title: 'Department Distribution', desc: 'Organizational units, heads, and current headcounts.' },
  { id: 'attendance', title: 'Attendance & Overtime Log', desc: 'Daily check-in/out times, work minutes, late arrivals, and overtime.' },
  { id: 'leaves', title: 'Leave Ledger & Approvals', desc: 'Leave applications, durations, reasons, and approval states.' },
  { id: 'payroll', title: 'Payroll Status Report', desc: 'Synced Zoho Payroll payruns and authorized staging records.' },
  { id: 'expenses', title: 'Expenses & Reimbursements', desc: 'Expense claims, categories, INR amounts, and payout statuses.' },
  { id: 'onboarding', title: 'Onboarding Pipeline', desc: 'Candidate invitations, document statuses, HR & manager sign-offs.' },
  { id: 'offboarding', title: 'Offboarding & Exit Clearance', desc: 'Resignations, asset returns, access revocations, and settlements.' },
  { id: 'performance', title: 'Performance Appraisals', desc: 'Quarterly/annual review cycles, self & manager ratings.' },
  { id: 'audit', title: 'Security & Audit Trail', desc: 'Immutable backend audit log with timestamps, actors, and IP addresses.' },
];

export const ReportsModule: React.FC = () => {
  const { apiDownload, apiFetch } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);

  const exportCsv = async (id: string) => {
    setBusy(id);
    try {
      await apiDownload(`/api/reports/${id}/export`, `allientic-${id}-report.csv`);
    } finally {
      setBusy(null);
    }
  };

  const exportExecutivePdf = async () => {
    setBusy('exec_pdf');
    try {
      const dash = await apiFetch<{ metrics: Record<string, number>; payrollOverview: Record<string, unknown> }>('/api/dashboard/admin');
      const doc = new jsPDF();
      doc.setFontSize(18);
      doc.text('ALLIENTIC HRMS — Executive Summary Report', 20, 24);
      doc.setFontSize(10);
      doc.text(`Company: Allientic Lab Technologies Pvt. Ltd. | Domain: https://hr.xperiserv.in`, 20, 34);
      doc.text(`Generated: ${new Date().toLocaleString()}`, 20, 41);
      let y = 58;
      Object.entries(dash.metrics).forEach(([k, v]) => {
        doc.text(`${k.replace(/([A-Z])/g, ' $1')}: ${v}`, 20, y);
        y += 8;
      });
      doc.text(`Zoho Payroll Status: ${String(dash.payrollOverview.zohoStatus)}`, 20, y + 6);
      doc.save('allientic-executive-summary.pdf');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Reports & Analytics</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Permission-enforced CSV and PDF exports audited in PostgreSQL
          </p>
        </div>
        <button
          type="button"
          onClick={exportExecutivePdf}
          disabled={busy === 'exec_pdf'}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Executive PDF</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {REPORT_CATALOG.map((rep) => (
          <div key={rep.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{rep.title}</h3>
              <p className="text-xs text-slate-500 mt-0.5">{rep.desc}</p>
            </div>
            <button
              type="button"
              disabled={busy === rep.id}
              onClick={() => exportCsv(rep.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

// ================= USER MANAGEMENT & 9-ROLE RBAC PERMISSION MATRIX =================
interface UserAccount {
  id: number;
  email: string;
  fullName: string;
  role: RoleCode;
  status: string;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
}

interface PermMatrixRow {
  id: number;
  role: RoleCode;
  module: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canReject: boolean;
  canDelete: boolean;
  canDownload: boolean;
  canExport: boolean;
}

export const UsersRolesModule: React.FC = () => {
  const { apiFetch } = useAuth();
  const [tab, setTab] = useState<'users' | 'rbac'>('users');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [perms, setPerms] = useState<PermMatrixRow[]>([]);
  const [selectedRole, setSelectedRole] = useState<RoleCode>('HR_ADMIN');
  const [newUser, setNewUser] = useState({ email: '', fullName: '', role: 'EMPLOYEE' as RoleCode, password: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [u, p] = await Promise.all([
      apiFetch<UserAccount[]>('/api/admin/users'),
      apiFetch<PermMatrixRow[]>('/api/admin/roles/permissions'),
    ]);
    setUsers(u);
    setPerms(p);
  };

  useEffect(() => {
    load();
  }, []);

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newUser.email,
          fullName: newUser.fullName,
          role: newUser.role,
          password: newUser.password || undefined,
        }),
      });
      setNewUser({ email: '', fullName: '', role: 'EMPLOYEE', password: '' });
      setMsg('User account provisioned.');
      load();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Unable to create user.');
    }
  };

  const updateUser = async (id: number, patch: Record<string, string>) => {
    await apiFetch(`/api/admin/users/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
    load();
  };

  const togglePerm = async (row: PermMatrixRow, key: keyof Omit<PermMatrixRow, 'id' | 'role' | 'module'>) => {
    const updated = { ...row, [key]: !row[key] };
    await apiFetch('/api/admin/roles/permissions', { method: 'PUT', body: JSON.stringify(updated) });
    setPerms((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
  };

  const roleRows = perms.filter((p) => p.role === selectedRole);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Users, Roles & Granular RBAC</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          9 enterprise roles with backend-enforced View, Create, Edit, Approve, Reject, Delete, Download, and Export permissions
        </p>
      </div>

      <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
        <button type="button" onClick={() => setTab('users')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'users' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
          User Accounts ({users.length})
        </button>
        <button type="button" onClick={() => setTab('rbac')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'rbac' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
          Permission Matrix (9 Roles)
        </button>
      </div>

      {msg && <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">{msg}</div>}

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">MFA</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{u.fullName}</div>
                      <div className="text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => updateUser(u.id, { role: e.target.value })}
                        className="h-8 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">{u.mfaEnabled ? 'Enabled' : 'Off'}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.status}
                        onChange={(e) => updateUser(u.id, { status: e.target.value })}
                        className="h-8 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs"
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={createUser} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Provision User Account</h3>
            <input required placeholder="Full Name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} className={INPUT_CLS} />
            <input required type="email" placeholder="Work Email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className={INPUT_CLS} />
            <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as RoleCode })} className={INPUT_CLS}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <input type="password" minLength={10} placeholder="Initial Password (optional, >=10 chars)" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className={INPUT_CLS} />
            <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Create User</button>
          </form>
        </div>
      )}

      {tab === 'rbac' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setSelectedRole(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  selectedRole === r
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Module</th>
                  {['View', 'Create', 'Edit', 'Approve', 'Reject', 'Delete', 'Download', 'Export'].map((h) => (
                    <th key={h} className="py-3 px-3 text-center">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {roleRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-800 dark:text-slate-200">{row.module}</td>
                    {(['canView', 'canCreate', 'canEdit', 'canApprove', 'canReject', 'canDelete', 'canDownload', 'canExport'] as const).map((k) => (
                      <td key={k} className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={row[k]}
                          disabled={row.role === 'SUPER_ADMIN'}
                          onChange={() => togglePerm(row, k)}
                          className="cursor-pointer"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ================= AUDIT LOGS & SUPER ADMIN SETTINGS =================
interface AuditRow {
  id: number;
  userEmail: string;
  userRole: string;
  action: string;
  module: string;
  resourceId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export const AuditLogsModule: React.FC = () => {
  const { apiFetch } = useAuth();
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    apiFetch<AuditRow[]>('/api/admin/audit-logs').then(setLogs).catch(() => setLogs([]));
  }, []);

  const visible = logs.filter(
    (l) => !filter || l.action.toLowerCase().includes(filter.toLowerCase()) || l.userEmail.toLowerCase().includes(filter.toLowerCase()) || l.module.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Audit Logs</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Immutable compliance trail for authentication, RBAC changes, payroll sync, and document access</p>
        </div>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by action, user, or module..." className="w-64 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 text-xs" />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[740px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Actor</th>
              <th className="py-3 px-4">Action</th>
              <th className="py-3 px-4">Module</th>
              <th className="py-3 px-4">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {visible.map((l) => (
              <tr key={l.id}>
                <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{new Date(l.createdAt).toLocaleString()}</td>
                <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">{l.userEmail} <span className="text-slate-400">({l.userRole})</span></td>
                <td className="py-2.5 px-4 font-mono font-medium text-indigo-600 dark:text-indigo-400">{l.action}</td>
                <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{l.module}</td>
                <td className="py-2.5 px-4 font-mono text-slate-400">{l.ipAddress || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface SmtpFormState {
  configured: boolean;
  source: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  hasPassword: boolean;
  fromName: string;
  fromEmail: string;
}

interface CpaasFormState {
  configured: boolean;
  source: string;
  provider: 'twilio' | 'msg91' | 'gupshup' | 'vonage' | 'custom_webhook';
  channelMode: 'sms' | 'whatsapp' | 'both';
  accountSid: string;
  authToken: string;
  hasAuthToken: boolean;
  senderId: string;
  whatsappFrom: string;
  templateId: string;
  customUrl: string;
}

const BRAND_COLOR_PRESETS = ['#4f46e5', '#0f172a', '#2563eb', '#059669', '#7c3aed', '#dc2626'];

export const SystemSettingsModule: React.FC = () => {
  const { apiFetch, refreshBootstrap } = useAuth();
  const [activeSection, setActiveSection] = useState<'smtp' | 'zoho' | 'cpaas' | 'whitelabel'>('smtp');
  const [settings, setSettings] = useState<Record<string, Record<string, unknown>>>({});
  const [smtp, setSmtp] = useState<SmtpFormState>({
    configured: false,
    source: 'none',
    host: '',
    port: 587,
    secure: false,
    username: '',
    password: '',
    hasPassword: false,
    fromName: 'Allientic HRMS',
    fromEmail: 'hr@xperiserv.in',
  });
  const [cpaas, setCpaas] = useState<CpaasFormState>({
    configured: false,
    source: 'none',
    provider: 'twilio',
    channelMode: 'sms',
    accountSid: '',
    authToken: '',
    hasAuthToken: false,
    senderId: '',
    whatsappFrom: '',
    templateId: '',
    customUrl: '',
  });
  const [brand, setBrand] = useState<WhitelabelBrand>({
    brandName: 'Allientic HRMS',
    companyName: 'Allientic Lab Technologies Pvt. Ltd.',
    primaryDomain: 'https://hr.xperiserv.in',
    supportEmail: 'hr@xperiserv.in',
    logoUrl: '/icon.svg',
    faviconUrl: '/icon.svg',
    primaryColor: '#4f46e5',
    loginHeadline: 'Unified Workforce Platform',
    loginSubtitle: 'Secure Admin & Employee Self-Service portal with OTP authentication and Zoho Payroll sync.',
    footerText: 'Allientic Lab Technologies Pvt. Ltd.',
    hidePoweredBy: true,
  });

  const [testEmailTo, setTestEmailTo] = useState('');
  const [testPhoneTo, setTestPhoneTo] = useState('');
  const [testPhoneChannel, setTestPhoneChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<{
      settings: Record<string, Record<string, unknown>>;
      smtpStatus: Omit<SmtpFormState, 'password'>;
      cpaasStatus: Omit<CpaasFormState, 'authToken'>;
      whitelabel: WhitelabelBrand;
    }>('/api/admin/settings');
    setSettings(res.settings);
    if (res.smtpStatus) setSmtp({ ...res.smtpStatus, password: '' });
    if (res.cpaasStatus) setCpaas({ ...res.cpaasStatus, authToken: '' });
    if (res.whitelabel) setBrand(res.whitelabel);
  };

  useEffect(() => {
    load();
  }, []);

  const saveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const updated = await apiFetch<Omit<SmtpFormState, 'password'>>('/api/admin/integrations/smtp', {
        method: 'PUT',
        body: JSON.stringify(smtp),
      });
      setSmtp({ ...updated, password: '' });
      setNotice('SMTP configuration saved with AES-256-GCM encryption. Email OTP login is ready.');
      await refreshBootstrap();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to save SMTP settings.');
    } finally {
      setBusy(false);
    }
  };

  const sendTestSmtp = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ detail: string }>('/api/admin/integrations/smtp/test', {
        method: 'POST',
        body: JSON.stringify({ to: testEmailTo || undefined }),
      });
      setNotice(res.detail);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'SMTP test failed.');
    } finally {
      setBusy(false);
    }
  };

  const saveCpaas = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const updated = await apiFetch<Omit<CpaasFormState, 'authToken'>>('/api/admin/integrations/cpaas', {
        method: 'PUT',
        body: JSON.stringify(cpaas),
      });
      setCpaas({ ...updated, authToken: '' });
      setNotice('CPaaS gateway credentials saved with AES-256-GCM encryption.');
      await refreshBootstrap();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to save CPaaS configuration.');
    } finally {
      setBusy(false);
    }
  };

  const sendTestCpaas = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ detail: string }>('/api/admin/integrations/cpaas/test', {
        method: 'POST',
        body: JSON.stringify({ to: testPhoneTo, channel: testPhoneChannel }),
      });
      setNotice(res.detail);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'CPaaS test failed.');
    } finally {
      setBusy(false);
    }
  };

  const saveWhitelabel = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const saved = await apiFetch<WhitelabelBrand>('/api/admin/whitelabel', {
        method: 'PUT',
        body: JSON.stringify(brand),
      });
      setBrand(saved);
      await refreshBootstrap();
      setNotice('Whitelabel branding saved and applied live across Admin & Employee portals.');
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to save Whitelabel settings.');
    } finally {
      setBusy(false);
    }
  };

  const saveKey = async (key: string, value: Record<string, unknown>) => {
    await apiFetch(`/api/admin/settings/${key}`, { method: 'PUT', body: JSON.stringify({ value }) });
    setNotice(`Saved ${key.replace('_', ' ')} setting.`);
    await Promise.all([load(), refreshBootstrap()]);
  };

  const maint = settings.maintenance_mode || {};
  const idFmt = settings.employee_id_format || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Integrations & Whitelabel</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure SMTP, Zoho Payroll, CPaaS SMS/WhatsApp OTP gateways, and Whitelabel branding
          </p>
        </div>
        <Sliders className="w-5 h-5 text-[var(--brand-primary)]" />
      </div>

      {/* Strict 4-Tab Integration Switcher: ONLY SMTP, Zoho, CPaaS, Whitelabel */}
      <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
        {(
          [
            { id: 'smtp', label: 'SMTP', icon: Mail, ready: smtp.configured },
            { id: 'zoho', label: 'Zoho', icon: Link2, ready: null },
            { id: 'cpaas', label: 'CPaaS', icon: MessageSquare, ready: cpaas.configured },
            { id: 'whitelabel', label: 'Whitelabel', icon: Palette, ready: true },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveSection(tab.id);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.ready === true && tab.id !== 'whitelabel' && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-label="Configured" />
              )}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200">
          {notice}
        </div>
      )}

      {/* TAB 1: SMTP */}
      {activeSection === 'smtp' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={saveSmtp} className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">SMTP Email & Email OTP Server</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Powers Email OTP logins, onboarding invites, and system alerts. Passwords are AES-256-GCM encrypted at rest.
                </p>
              </div>
              <span className={`text-xs font-semibold ${smtp.configured ? 'text-emerald-600' : 'text-amber-600'}`}>
                {smtp.configured ? `Active (${smtp.source})` : 'Not Configured'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">SMTP Host</label>
                <input required value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} placeholder="smtp.zoho.in or smtp.sendgrid.net" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Port</label>
                <input required type="number" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })} className={INPUT_CLS} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">SMTP Username</label>
                <input required value={smtp.username} onChange={(e) => setSmtp({ ...smtp, username: e.target.value })} placeholder="hr@xperiserv.in" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  SMTP Password {smtp.hasPassword ? '(saved — leave blank to keep)' : ''}
                </label>
                <input
                  type="password"
                  value={smtp.password}
                  onChange={(e) => setSmtp({ ...smtp, password: e.target.value })}
                  placeholder={smtp.hasPassword ? '••••••••••••' : 'App password / SMTP secret'}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">From Display Name</label>
                <input required value={smtp.fromName} onChange={(e) => setSmtp({ ...smtp, fromName: e.target.value })} placeholder="Allientic HRMS" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">From Email Address</label>
                <input required type="email" value={smtp.fromEmail} onChange={(e) => setSmtp({ ...smtp, fromEmail: e.target.value })} placeholder="hr@xperiserv.in" className={INPUT_CLS} />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input type="checkbox" checked={smtp.secure} onChange={(e) => setSmtp({ ...smtp, secure: e.target.checked })} />
              <span>Use Implicit SSL/TLS (typically port 465; leave unchecked for STARTTLS on port 587)</span>
            </label>

            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-medium cursor-pointer disabled:opacity-60">
              {busy ? 'Saving...' : 'Save SMTP Configuration'}
            </button>
          </form>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Test SMTP Delivery</h3>
            <p className="text-xs text-slate-500">Send a live verification email to confirm Email OTP login delivery works end-to-end.</p>
            <input
              type="email"
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="Recipient email (defaults to yours)"
              className={INPUT_CLS}
            />
            <button
              type="button"
              disabled={busy}
              onClick={sendTestSmtp}
              className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Test Email</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: ZOHO PAYROLL */}
      {activeSection === 'zoho' && <PayrollZohoModule />}

      {/* TAB 3: CPAAS (SMS & WHATSAPP OTP) */}
      {activeSection === 'cpaas' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={saveCpaas} className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">CPaaS Gateway (SMS & WhatsApp OTP)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Deliver 6-digit login OTPs over SMS or WhatsApp via Twilio, MSG91, Gupshup, Vonage, or a custom HTTPS CPaaS webhook.
                </p>
              </div>
              <span className={`text-xs font-semibold ${cpaas.configured ? 'text-emerald-600' : 'text-amber-600'}`}>
                {cpaas.configured ? `Active (${cpaas.provider.toUpperCase()})` : 'Not Configured'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">CPaaS Provider</label>
                <select
                  value={cpaas.provider}
                  onChange={(e) => setCpaas({ ...cpaas, provider: e.target.value as CpaasFormState['provider'] })}
                  className={INPUT_CLS}
                >
                  <option value="twilio">Twilio (SMS & WhatsApp)</option>
                  <option value="msg91">MSG91 (India DLT SMS)</option>
                  <option value="gupshup">Gupshup (WhatsApp & SMS)</option>
                  <option value="vonage">Vonage / Nexmo</option>
                  <option value="custom_webhook">Custom HTTPS CPaaS Gateway</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Enabled OTP Channels</label>
                <select
                  value={cpaas.channelMode}
                  onChange={(e) => setCpaas({ ...cpaas, channelMode: e.target.value as CpaasFormState['channelMode'] })}
                  className={INPUT_CLS}
                >
                  <option value="sms">SMS Only</option>
                  <option value="whatsapp">WhatsApp Only</option>
                  <option value="both">Both SMS & WhatsApp</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Account SID / App Name / API Key</label>
                <input value={cpaas.accountSid} onChange={(e) => setCpaas({ ...cpaas, accountSid: e.target.value })} placeholder="ACxxxxxxxx / App ID" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Auth Token / API Secret {cpaas.hasAuthToken ? '(saved — leave blank to keep)' : ''}
                </label>
                <input
                  type="password"
                  value={cpaas.authToken}
                  onChange={(e) => setCpaas({ ...cpaas, authToken: e.target.value })}
                  placeholder={cpaas.hasAuthToken ? '••••••••••••' : 'Encrypted server-side secret'}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">SMS Sender ID / From</label>
                <input value={cpaas.senderId} onChange={(e) => setCpaas({ ...cpaas, senderId: e.target.value })} placeholder="+14155550100 or ALLHR" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">WhatsApp Sender Number</label>
                <input value={cpaas.whatsappFrom} onChange={(e) => setCpaas({ ...cpaas, whatsappFrom: e.target.value })} placeholder="+919800000000" className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">DLT / OTP Template ID</label>
                <input value={cpaas.templateId} onChange={(e) => setCpaas({ ...cpaas, templateId: e.target.value })} placeholder="Optional DLT Template ID" className={INPUT_CLS} />
              </div>
            </div>

            {cpaas.provider === 'custom_webhook' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Custom HTTPS Endpoint URL</label>
                <input
                  type="url"
                  required
                  value={cpaas.customUrl}
                  onChange={(e) => setCpaas({ ...cpaas, customUrl: e.target.value })}
                  placeholder="https://api.your-cpaas-provider.com/v1/otp/send"
                  className={INPUT_CLS}
                />
              </div>
            )}

            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-medium cursor-pointer disabled:opacity-60">
              {busy ? 'Saving...' : 'Save CPaaS Configuration'}
            </button>
          </form>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Test CPaaS OTP Dispatch</h3>
            <p className="text-xs text-slate-500">Verify live SMS or WhatsApp connectivity with a test message.</p>
            <select value={testPhoneChannel} onChange={(e) => setTestPhoneChannel(e.target.value as 'sms' | 'whatsapp')} className={INPUT_CLS}>
              <option value="sms">SMS</option>
              <option value="whatsapp">WhatsApp</option>
            </select>
            <input
              value={testPhoneTo}
              onChange={(e) => setTestPhoneTo(e.target.value)}
              placeholder="+919876543210"
              className={INPUT_CLS}
            />
            <button
              type="button"
              disabled={busy || !testPhoneTo.trim()}
              onClick={sendTestCpaas}
              className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Test {testPhoneChannel.toUpperCase()}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: WHITELABEL */}
      {activeSection === 'whitelabel' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={saveWhitelabel} className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Whitelabel Brand Identity</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Customize product name, logo, favicon, accent color, domain, and login messaging across both Admin and Employee portals.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Brand / Product Name</label>
                <input required value={brand.brandName} onChange={(e) => setBrand({ ...brand, brandName: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Company Legal Name</label>
                <input required value={brand.companyName} onChange={(e) => setBrand({ ...brand, companyName: e.target.value })} className={INPUT_CLS} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Portal Domain</label>
                <input required value={brand.primaryDomain} onChange={(e) => setBrand({ ...brand, primaryDomain: e.target.value })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Support / HR Email</label>
                <input required type="email" value={brand.supportEmail} onChange={(e) => setBrand({ ...brand, supportEmail: e.target.value })} className={INPUT_CLS} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Logo URL (HTTPS or /asset path)</label>
                <input value={brand.logoUrl} onChange={(e) => setBrand({ ...brand, logoUrl: e.target.value })} placeholder="/icon.svg or https://..." className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Favicon URL</label>
                <input value={brand.faviconUrl} onChange={(e) => setBrand({ ...brand, faviconUrl: e.target.value })} placeholder="/icon.svg" className={INPUT_CLS} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Primary Brand Accent Color</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={brand.primaryColor}
                  onChange={(e) => setBrand({ ...brand, primaryColor: e.target.value })}
                  className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
                />
                <input
                  value={brand.primaryColor}
                  onChange={(e) => setBrand({ ...brand, primaryColor: e.target.value })}
                  className="w-32 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs"
                />
                <div className="flex items-center gap-1.5 ml-2">
                  {BRAND_COLOR_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setBrand({ ...brand, primaryColor: hex })}
                      aria-label={`Select color ${hex}`}
                      className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                        brand.primaryColor.toLowerCase() === hex ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Login Screen Headline</label>
              <input value={brand.loginHeadline} onChange={(e) => setBrand({ ...brand, loginHeadline: e.target.value })} className={INPUT_CLS} />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Login Screen Subtitle</label>
              <input value={brand.loginSubtitle} onChange={(e) => setBrand({ ...brand, loginSubtitle: e.target.value })} className={INPUT_CLS} />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Footer Copyright Text</label>
              <input value={brand.footerText} onChange={(e) => setBrand({ ...brand, footerText: e.target.value })} className={INPUT_CLS} />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input type="checkbox" checked={brand.hidePoweredBy} onChange={(e) => setBrand({ ...brand, hidePoweredBy: e.target.checked })} />
              <span>Full Whitelabel Mode (hide all third-party branding references)</span>
            </label>

            <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-medium cursor-pointer disabled:opacity-60">
              {busy ? 'Applying Brand...' : 'Save & Apply Whitelabel'}
            </button>
          </form>

          <div className="lg:col-span-4 space-y-5">
            {/* Live Whitelabel Preview */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="text-xs font-medium text-slate-500">Live Brand Preview</div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <img src={brand.logoUrl || '/icon.svg'} alt={brand.brandName} className="w-7 h-7 rounded object-contain" />
                  <div>
                    <div className="font-display text-sm font-bold text-slate-900 dark:text-white">{brand.brandName}</div>
                    <div className="text-[11px] font-mono text-slate-500">{brand.primaryDomain.replace(/^https?:\/\//, '')}</div>
                  </div>
                </div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{brand.loginHeadline}</div>
                <div className="h-8 rounded-md text-white text-xs font-medium flex items-center justify-center" style={{ backgroundColor: brand.primaryColor }}>
                  Send Login OTP
                </div>
                <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">{brand.footerText}</div>
              </div>
            </div>

            {/* System Controls (ID Format & Maintenance) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Workspace Controls</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={String(idFmt.prefix || 'ALT')}
                  onChange={(e) => setSettings({ ...settings, employee_id_format: { ...idFmt, prefix: e.target.value } })}
                  placeholder="ID Prefix"
                  className={INPUT_CLS}
                />
                <button
                  type="button"
                  onClick={() => saveKey('employee_id_format', settings.employee_id_format || {})}
                  className="h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                >
                  Save ID Prefix
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={Boolean(maint.enabled)}
                  onChange={(e) => saveKey('maintenance_mode', { ...maint, enabled: e.target.checked })}
                />
                <span>Maintenance Mode (Admin sign-in only)</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ================= PERSONAL SECURITY, MFA, SESSIONS & LOGIN HISTORY =================
export const SecurityMfaModule: React.FC = () => {
  const { user, apiFetch, refreshProfile, recentLogins, activeSessions } = useAuth();
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const startMfa = async () => {
    const res = await apiFetch<{ secret: string; otpauthUrl: string }>('/api/auth/mfa/setup', { method: 'POST' });
    setMfaSetup(res);
  };

  const verifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/auth/mfa/verify', { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
      setMfaSetup(null);
      setMfaCode('');
      setMsg('TOTP Multi-Factor Authentication is now enabled.');
      await refreshProfile();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Invalid code.');
    }
  };

  const disableMfa = async () => {
    await apiFetch('/api/auth/mfa/disable', { method: 'POST' });
    setMsg('MFA disabled.');
    await refreshProfile();
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify(pwForm) });
      setPwForm({ currentPassword: '', newPassword: '' });
      setMsg('Password updated with scrypt hashing.');
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Password update failed.');
    }
  };

  const revokeSession = async (id: number) => {
    await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    await refreshProfile();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Security, MFA & Sessions</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage your password, authenticator app (RFC 6238 TOTP MFA), active sessions, and login history
        </p>
      </div>

      {msg && <div className="rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-2.5 text-xs text-indigo-800 dark:text-indigo-200">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* MFA Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Two-Factor Authentication (TOTP)</h2>
            </div>
            <span className={user?.mfaEnabled ? 'text-xs font-semibold text-emerald-600' : 'text-xs text-slate-500'}>
              {user?.mfaEnabled ? 'Enabled' : 'Not Enabled'}
            </span>
          </div>

          {user?.mfaEnabled ? (
            <button type="button" onClick={disableMfa} className="px-4 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 text-xs font-medium cursor-pointer">
              Disable MFA
            </button>
          ) : !mfaSetup ? (
            <button type="button" onClick={startMfa} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Enroll Authenticator App</span>
            </button>
          ) : (
            <form onSubmit={verifyMfa} className="space-y-3">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Add this Base32 secret to Google Authenticator, 1Password, or Authy:
              </div>
              <div className="font-mono text-xs bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg break-all select-all">
                {mfaSetup.secret}
              </div>
              <div className="flex gap-2">
                <input required maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="6-digit code" className={`${INPUT_CLS} font-mono`} />
                <button type="submit" className="px-4 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer shrink-0">Verify</button>
              </div>
            </form>
          )}
        </div>

        {/* Password Update Card */}
        <form onSubmit={changePassword} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Set / Change Local Password</h2>
          <input type="password" placeholder="Current password (if previously set)" value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} className={INPUT_CLS} />
          <input required type="password" minLength={10} placeholder="New password (minimum 10 characters)" value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} className={INPUT_CLS} />
          <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium cursor-pointer">
            Update Password
          </button>
        </form>
      </div>

      {/* Active Sessions & Login History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">Active Sessions</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {activeSessions.length === 0 ? (
              <div className="py-4 text-slate-400">Signed in via Firebase Google SSO session.</div>
            ) : (
              activeSessions.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-slate-700 dark:text-slate-300">{s.ipAddress || 'Unknown IP'}</div>
                    <div className="text-slate-400 truncate max-w-xs">{s.userAgent}</div>
                  </div>
                  <button type="button" onClick={() => revokeSession(s.id)} className="text-red-600 hover:underline cursor-pointer">Revoke</button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">Recent Login History</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {recentLogins.length === 0 ? (
              <div className="py-4 text-slate-400">No password sign-in events recorded yet.</div>
            ) : (
              recentLogins.map((l) => (
                <div key={l.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className={l.status === 'success' ? 'text-emerald-600 font-medium' : 'text-red-600 font-medium'}>{l.status}</span>
                    <span className="text-slate-500"> · {l.reason || l.ipAddress}</span>
                  </div>
                  <span className="font-mono text-slate-400">{new Date(l.createdAt).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ================= OPENAPI / SWAGGER EXPLORER =================
export const ApiDocsPage: React.FC = () => {
  const [spec, setSpec] = useState<{ info: { title: string; version: string; description: string }; paths: Record<string, Record<string, { summary: string; tags: string[] }>> } | null>(null);

  useEffect(() => {
    fetch('/api/openapi.json').then((r) => r.json()).then(setSpec).catch(() => setSpec(null));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-6 lg:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold">{spec?.info.title || 'Allientic HRMS API'}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              OpenAPI 3.0.3 · Canonical Base URL: <span className="font-mono">https://hr.xperiserv.in/api</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggleSwitch showLabel />
            <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-medium">
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Raw OpenAPI JSON</span>
            </a>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {spec &&
            Object.entries(spec.paths).map(([route, methods]) =>
              Object.entries(methods).map(([method, detail]) => (
                <div key={`${method}-${route}`} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-semibold uppercase text-indigo-600 dark:text-indigo-400 w-12">
                      {method}
                    </span>
                    <span className="font-mono text-xs text-slate-900 dark:text-white">/api{route}</span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{detail.summary}</div>
                </div>
              ))
            )}
        </div>
      </div>
    </div>
  );
};

void CheckCircle2;
