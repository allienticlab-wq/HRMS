import React, { useEffect, useState } from 'react';
import { Calendar, Clock, Download, FileText, MapPin, Plus, Receipt, Upload, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const INPUT_CLS =
  'w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

// ================= ATTENDANCE & SHIFT MANAGEMENT =================
interface AttendanceRow {
  id: number;
  employeeId: number;
  employeeName: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  workMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  status: string;
  locationConsent: boolean;
  checkInLat: number | null;
  checkInLng: number | null;
  correctionRequested: boolean;
  correctionReason: string | null;
  correctionStatus: string | null;
}

export const AttendanceModule: React.FC = () => {
  const { apiFetch, hasPermission, user } = useAuth();
  const [logs, setLogs] = useState<AttendanceRow[]>([]);
  const [locationConsent, setLocationConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [corrId, setCorrId] = useState<number | null>(null);
  const [corrReason, setCorrReason] = useState('');

  const load = async () => {
    const res = await apiFetch<AttendanceRow[]>('/api/attendance');
    setLogs(res);
  };

  useEffect(() => {
    load();
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const myToday = logs.find((l) => l.employeeId === user?.employeeId && l.date === today);

  const handleCheckIn = async () => {
    setBusy(true);
    setMsg(null);
    try {
      let lat: number | undefined;
      let lng: number | undefined;
      if (locationConsent && navigator.geolocation) {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 6000 })
        ).catch(() => null);
        if (pos) {
          lat = Number(pos.coords.latitude.toFixed(5));
          lng = Number(pos.coords.longitude.toFixed(5));
        }
      }
      await apiFetch('/api/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ locationConsent, lat, lng }),
      });
      setMsg('Checked in successfully.');
      load();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Check-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await apiFetch('/api/attendance/check-out', { method: 'POST' });
      setMsg('Checked out and working hours calculated.');
      load();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Check-out failed.');
    } finally {
      setBusy(false);
    }
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrId) return;
    await apiFetch(`/api/attendance/${corrId}/correction`, { method: 'POST', body: JSON.stringify({ reason: corrReason }) });
    setCorrId(null);
    setCorrReason('');
    setMsg('Attendance correction submitted for manager approval.');
    load();
  };

  const decideCorrection = async (id: number, decision: 'approved' | 'rejected') => {
    await apiFetch(`/api/attendance/${id}/approve-correction`, { method: 'POST', body: JSON.stringify({ decision }) });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Attendance & Shifts</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Live check-in/check-out, shift grace evaluation, optional privacy-consented location capture, and correction approvals
        </p>
      </div>

      {/* Live Check-in/Check-out Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span className="font-mono">{today}</span>
            <span>·</span>
            <span>
              {myToday
                ? myToday.checkOutAt
                  ? `Completed (${Math.floor(myToday.workMinutes / 60)}h ${myToday.workMinutes % 60}m)`
                  : `Checked in at ${new Date(myToday.checkInAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Not checked in yet today'}
            </span>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input type="checkbox" checked={locationConsent} onChange={(e) => setLocationConsent(e.target.checked)} />
            <MapPin className="w-3.5 h-3.5 text-slate-400" />
            <span>Consent to capture approximate GPS coordinates for this check-in (optional, DPDP-compliant)</span>
          </label>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy || Boolean(myToday)}
            onClick={handleCheckIn}
            className="h-11 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-medium cursor-pointer transition-colors"
          >
            Check In Now
          </button>
          <button
            type="button"
            disabled={busy || !myToday || Boolean(myToday?.checkOutAt)}
            onClick={handleCheckOut}
            className="h-11 px-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 text-slate-900 dark:text-slate-100 text-xs font-medium cursor-pointer transition-colors"
          >
            Check Out
          </button>
        </div>
      </div>

      {msg && <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[760px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Check In / Out</th>
              <th className="py-3 px-4">Duration & OT</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Correction</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  No attendance entries recorded yet. Click "Check In Now" to record today's real entry.
                </td>
              </tr>
            ) : (
              logs.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-800 dark:text-slate-200">{row.date}</td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{row.employeeName}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {row.checkInAt ? new Date(row.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--'} /{' '}
                    {row.checkOutAt ? new Date(row.checkOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--'}
                    {row.locationConsent && row.checkInLat ? (
                      <div className="text-[11px] text-slate-400">GPS {row.checkInLat}, {row.checkInLng}</div>
                    ) : null}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {Math.floor(row.workMinutes / 60)}h {row.workMinutes % 60}m
                    {row.overtimeMinutes > 0 ? ` (+${row.overtimeMinutes}m OT)` : ''}
                    {row.lateMinutes > 0 ? ` · ${row.lateMinutes}m late` : ''}
                  </td>
                  <td className="py-3 px-4">
                    <span className={row.status === 'late' ? 'text-amber-600 font-medium' : 'text-emerald-600 dark:text-emerald-400 font-medium'}>
                      {row.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {row.correctionRequested ? (
                      row.correctionStatus === 'pending' && hasPermission('attendance', 'canApprove') ? (
                        <div className="inline-flex gap-2">
                          <button type="button" onClick={() => decideCorrection(row.id, 'approved')} className="text-emerald-600 hover:underline font-medium cursor-pointer">Approve</button>
                          <button type="button" onClick={() => decideCorrection(row.id, 'rejected')} className="text-red-600 hover:underline font-medium cursor-pointer">Reject</button>
                        </div>
                      ) : (
                        <span className="text-slate-500">Correction: {row.correctionStatus}</span>
                      )
                    ) : (
                      <button type="button" onClick={() => setCorrId(row.id)} className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer">
                        Request Correction
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {corrId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={submitCorrection} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Attendance Correction Request</h3>
            <textarea
              required
              rows={3}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Explain the missed punch or shift adjustment..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrId(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Submit</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ================= LEAVE MANAGEMENT & HOLIDAYS =================
interface LeaveOverview {
  leaveTypes: Array<{ id: number; name: string; code: string; annualQuota: number; carryForwardMax: number; isPaid: boolean; accrualType: string }>;
  holidays: Array<{ id: number; name: string; date: string; type: string }>;
  balances: Array<{ id: number; leaveTypeId: number; leaveTypeName: string; leaveTypeCode: string; allocated: number; used: number; pending: number; carryForward: number }>;
  requests: Array<{ id: number; employeeId: number; employeeName: string; leaveTypeName: string; startDate: string; endDate: string; days: number; reason: string; status: string }>;
}

export const LeavesModule: React.FC = () => {
  const { apiFetch, hasPermission, user } = useAuth();
  const [data, setData] = useState<LeaveOverview | null>(null);
  const [tab, setTab] = useState<'requests' | 'holidays' | 'policies'>('requests');
  const [showApply, setShowApply] = useState(false);
  const [form, setForm] = useState({ leaveTypeId: '', startDate: '', endDate: '', days: 1, reason: '' });
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '', type: 'national' });
  const [policyForm, setPolicyForm] = useState({ name: '', code: '', annualQuota: 12, carryForwardMax: 0, isPaid: true });

  const load = async () => {
    const res = await apiFetch<LeaveOverview>('/api/leaves/overview');
    setData(res);
  };

  useEffect(() => {
    load();
  }, []);

  const applyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/leaves/requests', {
      method: 'POST',
      body: JSON.stringify({
        leaveTypeId: Number(form.leaveTypeId || data?.leaveTypes[0]?.id),
        startDate: form.startDate,
        endDate: form.endDate,
        days: Number(form.days),
        reason: form.reason,
      }),
    });
    setShowApply(false);
    setForm({ leaveTypeId: '', startDate: '', endDate: '', days: 1, reason: '' });
    load();
  };

  const decide = async (id: number, decision: 'approve' | 'reject' | 'cancel') => {
    await apiFetch(`/api/leaves/requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) });
    load();
  };

  const addHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/leaves/holidays', { method: 'POST', body: JSON.stringify(holidayForm) });
    setHolidayForm({ name: '', date: '', type: 'national' });
    load();
  };

  const addPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/leaves/types', { method: 'POST', body: JSON.stringify(policyForm) });
    setPolicyForm({ name: '', code: '', annualQuota: 12, carryForwardMax: 0, isPaid: true });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Leave & Holidays</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Balances, multi-level manager/HR approvals, custom leave categories, and holiday calendar
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowApply(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Apply Leave</span>
        </button>
      </div>

      {/* Personal Leave Balances */}
      {data && data.balances.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {data.balances.map((b) => {
            const avail = Math.max(0, b.allocated + b.carryForward - b.used - b.pending);
            return (
              <div key={b.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{b.leaveTypeName}</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{avail}d</div>
                <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
                  {b.used} used · {b.pending} pending
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
        {(['requests', 'holidays', 'policies'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
              tab === t ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'requests' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Category & Dates</th>
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {(data?.requests || []).map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{r.employeeName}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-800 dark:text-slate-200">{r.leaveTypeName}</div>
                    <div className="font-mono text-slate-400 tabular-nums">{r.startDate} to {r.endDate}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">{r.days}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-xs truncate">{r.reason}</td>
                  <td className="py-3 px-4 font-medium">
                    <span className={r.status === 'approved' ? 'text-emerald-600' : r.status === 'rejected' ? 'text-red-600' : 'text-amber-600'}>
                      {r.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    {(r.status === 'pending_manager' || r.status === 'pending_hr') && hasPermission('leaves', 'canApprove') && (
                      <>
                        <button type="button" onClick={() => decide(r.id, 'approve')} className="text-emerald-600 font-medium hover:underline cursor-pointer">Approve</button>
                        <button type="button" onClick={() => decide(r.id, 'reject')} className="text-red-600 font-medium hover:underline cursor-pointer">Reject</button>
                      </>
                    )}
                    {r.employeeId === user?.employeeId && (r.status === 'pending_manager' || r.status === 'pending_hr') && (
                      <button type="button" onClick={() => decide(r.id, 'cancel')} className="text-slate-500 hover:underline cursor-pointer">Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'holidays' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.holidays || []).map((h) => (
              <div key={h.id} className="p-4 flex items-center justify-between text-sm">
                <div className="flex items-center gap-3">
                  <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span className="font-medium text-slate-900 dark:text-white">{h.name}</span>
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">{h.date} · {h.type}</div>
              </div>
            ))}
          </div>
          {hasPermission('leaves', 'canEdit') && (
            <form onSubmit={addHoliday} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Add Holiday</h3>
              <input required placeholder="Holiday Name" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} className={INPUT_CLS} />
              <input required type="date" value={holidayForm.date} onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })} className={INPUT_CLS} />
              <select value={holidayForm.type} onChange={(e) => setHolidayForm({ ...holidayForm, type: e.target.value })} className={INPUT_CLS}>
                <option value="national">National</option>
                <option value="regional">Regional</option>
                <option value="optional">Optional</option>
              </select>
              <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Save Holiday</button>
            </form>
          )}
        </div>
      )}

      {tab === 'policies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.leaveTypes || []).map((lt) => (
              <div key={lt.id} className="p-4 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium text-slate-900 dark:text-white">{lt.name} <span className="font-mono text-xs text-slate-400">{lt.code}</span></div>
                  <div className="text-xs text-slate-500">{lt.isPaid ? 'Paid' : 'Unpaid'} · Accrual: {lt.accrualType} · Carry-forward max {lt.carryForwardMax}d</div>
                </div>
                <div className="font-mono text-sm font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">{lt.annualQuota}d / yr</div>
              </div>
            ))}
          </div>
          {hasPermission('leaves', 'canEdit') && (
            <form onSubmit={addPolicy} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Add Leave Category</h3>
              <input required placeholder="Category Name" value={policyForm.name} onChange={(e) => setPolicyForm({ ...policyForm, name: e.target.value })} className={INPUT_CLS} />
              <input required placeholder="Code (e.g. PAT)" value={policyForm.code} onChange={(e) => setPolicyForm({ ...policyForm, code: e.target.value })} className={INPUT_CLS} />
              <input required type="number" placeholder="Annual Quota" value={policyForm.annualQuota} onChange={(e) => setPolicyForm({ ...policyForm, annualQuota: Number(e.target.value) })} className={INPUT_CLS} />
              <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Save Policy</button>
            </form>
          )}
        </div>
      )}

      {showApply && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={applyLeave} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">Apply for Leave</h3>
              <button type="button" onClick={() => setShowApply(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <select required value={form.leaveTypeId} onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })} className={INPUT_CLS}>
              <option value="">Select leave type</option>
              {(data?.leaveTypes || []).map((lt) => <option key={lt.id} value={lt.id}>{lt.name} ({lt.code})</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input required type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={INPUT_CLS} />
              <input required type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className={INPUT_CLS} />
            </div>
            <input required type="number" step="0.5" min="0.5" value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })} placeholder="Days" className={INPUT_CLS} />
            <textarea required rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason for leave..." className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowApply(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Submit Application</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ================= EXPENSES & REIMBURSEMENTS =================
interface ExpenseRow {
  id: number;
  employeeName: string;
  category: string;
  title: string;
  description: string;
  amount: number;
  currency: string;
  expenseDate: string;
  status: string;
  rejectionReason: string | null;
}

export const ExpensesModule: React.FC = () => {
  const { apiFetch, hasPermission } = useAuth();
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ category: 'Travel', title: '', description: '', amount: '', expenseDate: new Date().toISOString().slice(0, 10) });

  const load = async () => {
    const res = await apiFetch<ExpenseRow[]>('/api/expenses');
    setRows(res);
  };

  useEffect(() => {
    load();
  }, []);

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({ ...form, amount: Number(form.amount) }),
    });
    setShowAdd(false);
    setForm({ category: 'Travel', title: '', description: '', amount: '', expenseDate: new Date().toISOString().slice(0, 10) });
    load();
  };

  const act = async (id: number, action: string) => {
    await apiFetch(`/api/expenses/${id}/decision`, { method: 'POST', body: JSON.stringify({ action }) });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Expenses & Reimbursements</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Claim submissions, manager sign-off, finance verification, and reimbursement payout tracking
          </p>
        </div>
        <button type="button" onClick={() => setShowAdd(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">
          <Receipt className="w-3.5 h-3.5" />
          <span>Submit Expense Claim</span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[760px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
              <th className="py-3 px-4">Claim</th>
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4 text-right">Amount</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Workflow</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="py-3 px-4">
                  <div className="font-medium text-slate-900 dark:text-white">{r.title}</div>
                  <div className="text-slate-500">{r.category} · {r.description}</div>
                </td>
                <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{r.employeeName}</td>
                <td className="py-3 px-4 font-mono tabular-nums text-slate-500">{r.expenseDate}</td>
                <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  ₹{r.amount.toLocaleString('en-IN')}
                </td>
                <td className="py-3 px-4 font-medium">
                  <span className={r.status === 'reimbursed' ? 'text-emerald-600' : r.status === 'rejected' ? 'text-red-600' : 'text-indigo-600 dark:text-indigo-400'}>
                    {r.status.replace('_', ' ')}
                  </span>
                </td>
                <td className="py-3 px-4 text-right space-x-2">
                  {hasPermission('expenses', 'canApprove') && r.status === 'submitted' && (
                    <>
                      <button type="button" onClick={() => act(r.id, 'manager_approve')} className="text-indigo-600 font-medium hover:underline cursor-pointer">Mgr Approve</button>
                      <button type="button" onClick={() => act(r.id, 'reject')} className="text-red-600 font-medium hover:underline cursor-pointer">Reject</button>
                    </>
                  )}
                  {hasPermission('expenses', 'canApprove') && r.status === 'manager_approved' && (
                    <button type="button" onClick={() => act(r.id, 'finance_approve')} className="text-violet-600 font-medium hover:underline cursor-pointer">Finance Approve</button>
                  )}
                  {hasPermission('expenses', 'canApprove') && r.status === 'finance_approved' && (
                    <button type="button" onClick={() => act(r.id, 'reimburse')} className="text-emerald-600 font-medium hover:underline cursor-pointer">Mark Reimbursed</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={submitExpense} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">New Expense Claim</h3>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={INPUT_CLS}>
              {['Travel', 'Meals', 'Equipment', 'Software', 'Client', 'Other'].map((c) => <option key={c}>{c}</option>)}
            </select>
            <input required placeholder="Expense Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={INPUT_CLS} />
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" step="0.01" placeholder="Amount (INR)" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={INPUT_CLS} />
              <input required type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} className={INPUT_CLS} />
            </div>
            <textarea required rows={3} placeholder="Business justification & receipt notes" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Submit Claim</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ================= PRIVATE DOCUMENT MANAGEMENT =================
interface DocRow {
  id: number;
  category: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  visibility: string;
  downloadCount: number;
  uploadedBy: string;
  createdAt: string;
}

export const DocumentsModule: React.FC = () => {
  const { apiFetch, apiDownload } = useAuth();
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Identity');
  const [visibility, setVisibility] = useState('private');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<DocRow[]>('/api/documents');
    setDocs(res);
  };

  useEffect(() => {
    load();
  }, []);

  const uploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', title || file.name);
      fd.append('category', category);
      fd.append('visibility', visibility);
      await apiFetch('/api/documents/upload', { method: 'POST', body: fd });
      setFile(null);
      setTitle('');
      setMsg('Document uploaded to private path-confined storage.');
      load();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Document Vault</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Private encrypted storage for KYC, PAN, Offer Letters, Agreements, Bank verification, and Company Policies with download audit tracking
        </p>
      </div>

      <form onSubmit={uploadDoc} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Document Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. PAN Card / Offer Letter" className={INPUT_CLS} />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={INPUT_CLS}>
            {['Identity', 'PAN', 'Address', 'Education', 'Agreement', 'Offer Letter', 'Experience', 'Bank', 'Salary', 'Company Policy', 'Receipt', 'Other'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Visibility</label>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value)} className={INPUT_CLS}>
            <option value="private">Private (Owner + HR)</option>
            <option value="hr_only">HR Only</option>
            <option value="company">Company Policy</option>
          </select>
        </div>
        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">File (Camera / PDF / Image, max 10MB)</label>
          <input
            type="file"
            required
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.docx,.xlsx"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
          />
        </div>
        <div className="md:col-span-2">
          <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload</span>
          </button>
        </div>
      </form>

      {msg && <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {docs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No documents uploaded yet. Upload your first KYC or policy document above.</div>
        ) : (
          docs.map((d) => (
            <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">{d.title}</div>
                  <div className="text-xs text-slate-500">
                    {d.category} · {d.visibility} · {(d.fileSize / 1024).toFixed(1)} KB · {d.downloadCount} download(s) · Uploaded by {d.uploadedBy}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => apiDownload(`/api/documents/${d.id}/download`, d.fileName)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
