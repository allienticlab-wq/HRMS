import React, { useEffect, useState } from 'react';
import { Award, CheckSquare, LifeBuoy, Mail, Megaphone, MessageSquare, Plus, Send, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const INPUT_CLS =
  'w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

// ================= PERFORMANCE & TRAINING =================
interface PerfData {
  reviews: Array<{
    id: number;
    employeeId: number;
    employeeName: string;
    cycleName: string;
    cycleType: string;
    status: string;
    selfAssessment: string | null;
    managerFeedback: string | null;
    kpis: Array<{ name: string; target: string; achieved: string; score: number }>;
    okrs: Array<{ objective: string; keyResult: string; progress: number }>;
    selfRating: number | null;
    managerRating: number | null;
    developmentPlan: string | null;
  }>;
  trainings: Array<{
    id: number;
    employeeName: string;
    programName: string;
    provider: string;
    category: string;
    status: string;
    completionDate: string | null;
    certificateId: string | null;
  }>;
}

export const PerformanceModule: React.FC = () => {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<PerfData>({ reviews: [], trainings: [] });
  const [tab, setTab] = useState<'reviews' | 'training'>('reviews');
  const [editing, setEditing] = useState<PerfData['reviews'][number] | null>(null);
  const [trainingForm, setTrainingForm] = useState({ programName: '', provider: '', category: 'Technical', certificateId: '' });

  const load = async () => {
    const res = await apiFetch<PerfData>('/api/performance');
    setData(res);
  };

  useEffect(() => {
    load();
  }, []);

  const saveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    await apiFetch(`/api/performance/reviews/${editing.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        selfAssessment: editing.selfAssessment,
        managerFeedback: editing.managerFeedback,
        selfRating: editing.selfRating ? Number(editing.selfRating) : undefined,
        managerRating: editing.managerRating ? Number(editing.managerRating) : undefined,
        developmentPlan: editing.developmentPlan,
        status: editing.managerFeedback ? 'manager_reviewed' : 'self_submitted',
      }),
    });
    setEditing(null);
    load();
  };

  const addTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/performance/training', { method: 'POST', body: JSON.stringify(trainingForm) });
    setTrainingForm({ programName: '', provider: '', category: 'Technical', certificateId: '' });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Performance & Learning</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Quarterly and annual appraisals, OKRs, KPI tracking, development plans, and certification records
        </p>
      </div>

      <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
        <button type="button" onClick={() => setTab('reviews')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'reviews' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
          Appraisals & OKRs
        </button>
        <button type="button" onClick={() => setTab('training')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'training' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
          Training & Certifications
        </button>
      </div>

      {tab === 'reviews' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.reviews.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">{r.cycleName}</h3>
                  <div className="text-xs text-slate-500">{r.employeeName} · {r.cycleType} · {r.status.replace('_', ' ')}</div>
                </div>
                <button type="button" onClick={() => setEditing(r)} className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer">
                  Update Review
                </button>
              </div>
              {r.okrs?.map((o, i) => (
                <div key={i} className="text-xs">
                  <div className="flex justify-between text-slate-700 dark:text-slate-300">
                    <span>{o.objective}</span>
                    <span className="font-mono tabular-nums">{o.progress}%</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${Math.min(100, o.progress)}%` }} />
                  </div>
                </div>
              ))}
              {r.selfAssessment && <p className="text-xs text-slate-600 dark:text-slate-400">Self: {r.selfAssessment}</p>}
              {r.managerFeedback && <p className="text-xs text-slate-700 dark:text-slate-300">Manager: {r.managerFeedback}</p>}
              <div className="text-xs font-mono text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                Self Rating: {r.selfRating ?? '—'}/5 · Manager Rating: {r.managerRating ?? '—'}/5
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'training' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {data.trainings.map((t) => (
              <div key={t.id} className="p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Award className="w-5 h-5 text-violet-600 dark:text-violet-400 shrink-0" />
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{t.programName}</div>
                    <div className="text-xs text-slate-500">{t.employeeName} · {t.provider} · {t.category}</div>
                  </div>
                </div>
                <div className="text-xs font-mono text-slate-500 text-right">
                  <div>{t.status}</div>
                  {t.certificateId && <div className="text-[11px]">{t.certificateId}</div>}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={addTraining} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Log Training / Certification</h3>
            <input required placeholder="Program Name" value={trainingForm.programName} onChange={(e) => setTrainingForm({ ...trainingForm, programName: e.target.value })} className={INPUT_CLS} />
            <input required placeholder="Provider / Platform" value={trainingForm.provider} onChange={(e) => setTrainingForm({ ...trainingForm, provider: e.target.value })} className={INPUT_CLS} />
            <select value={trainingForm.category} onChange={(e) => setTrainingForm({ ...trainingForm, category: e.target.value })} className={INPUT_CLS}>
              {['Technical', 'Compliance', 'Leadership', 'Security', 'Operations'].map((c) => <option key={c}>{c}</option>)}
            </select>
            <input placeholder="Certificate ID (optional)" value={trainingForm.certificateId} onChange={(e) => setTrainingForm({ ...trainingForm, certificateId: e.target.value })} className={INPUT_CLS} />
            <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Save Record</button>
          </form>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={saveReview} className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{editing.cycleName} — {editing.employeeName}</h3>
              <button type="button" onClick={() => setEditing(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Self Assessment</label>
              <textarea rows={3} value={editing.selfAssessment || ''} onChange={(e) => setEditing({ ...editing, selfAssessment: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Manager Feedback</label>
              <textarea rows={3} value={editing.managerFeedback || ''} onChange={(e) => setEditing({ ...editing, managerFeedback: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Self Rating (1-5)</label>
                <input type="number" step="0.1" min="1" max="5" value={editing.selfRating ?? ''} onChange={(e) => setEditing({ ...editing, selfRating: Number(e.target.value) })} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Manager Rating (1-5)</label>
                <input type="number" step="0.1" min="1" max="5" value={editing.managerRating ?? ''} onChange={(e) => setEditing({ ...editing, managerRating: Number(e.target.value) })} className={INPUT_CLS} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Save Review</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ================= TASKS & PROJECTS =================
interface TaskRow {
  id: number;
  title: string;
  description: string | null;
  projectName: string;
  assigneeName: string;
  priority: string;
  status: string;
  dueDate: string | null;
  comments: Array<{ author: string; text: string; at: string }>;
}

export const TasksModule: React.FC = () => {
  const { apiFetch } = useAuth();
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', projectName: 'General Operations', priority: 'medium', dueDate: '' });
  const [commentMap, setCommentMap] = useState<Record<number, string>>({});

  const load = async () => {
    const res = await apiFetch<TaskRow[]>('/api/tasks');
    setTasks(res);
  };

  useEffect(() => {
    load();
  }, []);

  const createTask = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/tasks', { method: 'POST', body: JSON.stringify(form) });
    setShowAdd(false);
    setForm({ title: '', description: '', projectName: 'General Operations', priority: 'medium', dueDate: '' });
    load();
  };

  const updateTask = async (id: number, payload: Record<string, unknown>) => {
    await apiFetch(`/api/tasks/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    setCommentMap((prev) => ({ ...prev, [id]: '' }));
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Tasks & Projects</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Assign deliverables, track priorities and deadlines, and collaborate via inline task comments
          </p>
        </div>
        <button type="button" onClick={() => setShowAdd(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">
          <Plus className="w-3.5 h-3.5" />
          <span>New Task</span>
        </button>
      </div>

      <div className="space-y-3">
        {tasks.map((t) => (
          <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="font-semibold text-slate-900 dark:text-white text-sm">{t.title}</h3>
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {t.projectName} · Assignee: {t.assigneeName} · Priority: {t.priority} {t.dueDate ? `· Due ${t.dueDate}` : ''}
                </div>
              </div>
              <select
                value={t.status}
                onChange={(e) => updateTask(t.id, { status: e.target.value })}
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="in_review">In Review</option>
                <option value="done">Done</option>
              </select>
            </div>
            {t.description && <p className="text-xs text-slate-600 dark:text-slate-300">{t.description}</p>}

            {(t.comments || []).length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                {t.comments.map((c, idx) => (
                  <div key={idx} className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{c.author}:</span> {c.text}
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <input
                value={commentMap[t.id] || ''}
                onChange={(e) => setCommentMap({ ...commentMap, [t.id]: e.target.value })}
                placeholder="Add a comment..."
                className="flex-1 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs"
              />
              <button
                type="button"
                onClick={() => commentMap[t.id]?.trim() && updateTask(t.id, { commentText: commentMap[t.id].trim() })}
                className="px-3 h-9 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Post</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={createTask} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">Create Task</h3>
            <input required placeholder="Task Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={INPUT_CLS} />
            <input placeholder="Project Name" value={form.projectName} onChange={(e) => setForm({ ...form, projectName: e.target.value })} className={INPUT_CLS} />
            <div className="grid grid-cols-2 gap-2">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={INPUT_CLS}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={INPUT_CLS} />
            </div>
            <textarea rows={3} placeholder="Details..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Create</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ================= INTERNAL COMMUNICATION & HR SUPPORT TICKETS =================
interface AnnouncementRow {
  id: number;
  title: string;
  content: string;
  category: string;
  pinned: boolean;
  publishedBy: string;
  createdAt: string;
}

interface TicketRow {
  id: number;
  ticketNumber: string;
  employeeName: string;
  category: string;
  subject: string;
  description: string;
  priority: string;
  status: string;
  messages: Array<{ sender: string; role: string; text: string; at: string }>;
}

export const CommunicationModule: React.FC = () => {
  const { apiFetch, hasPermission } = useAuth();
  const [tab, setTab] = useState<'announcements' | 'tickets'>('announcements');
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [annForm, setAnnForm] = useState({
    title: '',
    content: '',
    category: 'company',
    departmentId: '',
    pinned: false,
    sendEmail: true,
  });
  const [tktForm, setTktForm] = useState({ category: 'HR Policy', subject: '', description: '', priority: 'medium' });
  const [replyText, setReplyText] = useState<Record<number, string>>({});
  const [publishing, setPublishing] = useState(false);
  const [broadcastingId, setBroadcastingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    const [a, t] = await Promise.all([apiFetch<AnnouncementRow[]>('/api/announcements'), apiFetch<TicketRow[]>('/api/tickets')]);
    setAnnouncements(a);
    setTickets(t);
    if (hasPermission('communication', 'canCreate')) {
      try {
        const org = await apiFetch<{ departments: Array<{ id: number; name: string }> }>('/api/organization');
        setDepartments(org.departments || []);
      } catch {
        // Optional department filter
      }
    }
  };

  useEffect(() => {
    load();
  }, []);

  const publishAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    setNotice(null);
    try {
      const res = await apiFetch<{
        emailDelivery?: { attempted: number; sent: number; failed: number; status: string; detail: string } | null;
      }>('/api/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: annForm.title,
          content: annForm.content,
          category: annForm.category,
          departmentId: annForm.category === 'department' && annForm.departmentId ? Number(annForm.departmentId) : null,
          pinned: annForm.pinned,
          sendEmail: annForm.sendEmail,
        }),
      });
      setAnnForm({ title: '', content: '', category: 'company', departmentId: '', pinned: false, sendEmail: true });
      if (annForm.sendEmail && res.emailDelivery) {
        setNotice(`Announcement published. ${res.emailDelivery.detail}`);
      } else {
        setNotice('Announcement published to HRMS portal.');
      }
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to publish announcement.');
    } finally {
      setPublishing(false);
    }
  };

  const emailExistingAnnouncement = async (id: number) => {
    setBroadcastingId(id);
    setNotice(null);
    try {
      const res = await apiFetch<{
        emailDelivery: { attempted: number; sent: number; failed: number; status: string; detail: string };
      }>(`/api/announcements/${id}/notify`, { method: 'POST' });
      setNotice(res.emailDelivery.detail);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Failed to send announcement emails.');
    } finally {
      setBroadcastingId(null);
    }
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/tickets', { method: 'POST', body: JSON.stringify(tktForm) });
    setTktForm({ category: 'HR Policy', subject: '', description: '', priority: 'medium' });
    load();
  };

  const replyTicket = async (id: number, status?: string) => {
    const message = replyText[id]?.trim();
    if (!message && !status) return;
    await apiFetch(`/api/tickets/${id}/reply`, { method: 'POST', body: JSON.stringify({ message, status }) });
    setReplyText((prev) => ({ ...prev, [id]: '' }));
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Communication & HR Helpdesk</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Company announcements, policy updates emailed to employee Corporate / Office Mail IDs, and internal HR/IT support tickets
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-2.5 text-xs text-indigo-800 dark:text-indigo-200 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
        <button type="button" onClick={() => setTab('announcements')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'announcements' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
          Announcements
        </button>
        <button type="button" onClick={() => setTab('tickets')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'tickets' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}>
          Support Tickets ({tickets.length})
        </button>
      </div>

      {tab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-3">
            {announcements.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                No announcements published yet.
              </div>
            ) : (
              announcements.map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Megaphone className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span className="capitalize">{a.category}</span>
                      {a.pinned && <span>· Pinned</span>}
                      <span>· {a.publishedBy}</span>
                    </div>
                    {hasPermission('communication', 'canCreate') && (
                      <button
                        type="button"
                        disabled={broadcastingId === a.id}
                        onClick={() => emailExistingAnnouncement(a.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/40 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 cursor-pointer disabled:opacity-50"
                      >
                        <Mail className="w-3 h-3" />
                        <span>{broadcastingId === a.id ? 'Emailing...' : 'Email Office IDs'}</span>
                      </button>
                    )}
                  </div>
                  <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900 dark:text-white">{a.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">{a.content}</p>
                </div>
              ))
            )}
          </div>

          {hasPermission('communication', 'canCreate') && (
            <form onSubmit={publishAnn} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Publish Announcement</h3>
              <input required placeholder="Title" value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} className={INPUT_CLS} />
              <select value={annForm.category} onChange={(e) => setAnnForm({ ...annForm, category: e.target.value })} className={INPUT_CLS}>
                <option value="company">Company-Wide</option>
                <option value="department">Department Specific</option>
                <option value="policy">Policy Update</option>
                <option value="hr">HR Notice</option>
              </select>
              {annForm.category === 'department' && departments.length > 0 && (
                <select value={annForm.departmentId} onChange={(e) => setAnnForm({ ...annForm, departmentId: e.target.value })} className={INPUT_CLS}>
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              )}
              <textarea required rows={4} placeholder="Announcement details..." value={annForm.content} onChange={(e) => setAnnForm({ ...annForm, content: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input type="checkbox" checked={annForm.pinned} onChange={(e) => setAnnForm({ ...annForm, pinned: e.target.checked })} />
                <span>Pin to top of dashboard</span>
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={annForm.sendEmail} onChange={(e) => setAnnForm({ ...annForm, sendEmail: e.target.checked })} className="mt-0.5" />
                <span>Email to employees&apos; Corporate / Office Email IDs (never personal email)</span>
              </label>
              <button type="submit" disabled={publishing} className="w-full h-10 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60">
                <Mail className="w-3.5 h-3.5" />
                <span>{publishing ? 'Publishing & Sending...' : annForm.sendEmail ? 'Publish & Email Staff' : 'Publish Only'}</span>
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            {tickets.map((t) => (
              <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <LifeBuoy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span className="font-mono text-xs text-slate-500">{t.ticketNumber}</span>
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">{t.subject}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {t.employeeName} · {t.category} · <span className="font-medium text-indigo-600 dark:text-indigo-400">{t.status}</span>
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                  {(t.messages || []).map((m, i) => (
                    <div key={i} className="text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{m.sender}</span> <span className="text-slate-400">({m.role}):</span> {m.text}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <input
                    value={replyText[t.id] || ''}
                    onChange={(e) => setReplyText({ ...replyText, [t.id]: e.target.value })}
                    placeholder="Write a reply..."
                    className="flex-1 min-w-[200px] h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs"
                  />
                  <button type="button" onClick={() => replyTicket(t.id)} className="px-3 h-9 rounded-lg bg-indigo-600 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
                    <Send className="w-3 h-3" />
                    <span>Reply</span>
                  </button>
                  {t.status !== 'resolved' && hasPermission('tickets', 'canEdit') && (
                    <button type="button" onClick={() => replyTicket(t.id, 'resolved')} className="px-3 h-9 rounded-lg border border-emerald-300 text-emerald-700 dark:text-emerald-400 text-xs font-medium cursor-pointer">
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={createTicket} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Open HR / IT Support Ticket</h3>
            <select value={tktForm.category} onChange={(e) => setTktForm({ ...tktForm, category: e.target.value })} className={INPUT_CLS}>
              {['HR Policy', 'Payroll', 'Leave', 'Documents', 'IT Access', 'General'].map((c) => <option key={c}>{c}</option>)}
            </select>
            <input required placeholder="Subject" value={tktForm.subject} onChange={(e) => setTktForm({ ...tktForm, subject: e.target.value })} className={INPUT_CLS} />
            <select value={tktForm.priority} onChange={(e) => setTktForm({ ...tktForm, priority: e.target.value })} className={INPUT_CLS}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <textarea required rows={3} placeholder="Describe how HR or IT can help..." value={tktForm.description} onChange={(e) => setTktForm({ ...tktForm, description: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
            <button type="submit" className="w-full h-10 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer">Create Ticket</button>
          </form>
        </div>
      )}
    </div>
  );
};
