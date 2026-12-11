import { Router } from 'express';
import { and, count, desc, eq, gte, inArray, ne } from 'drizzle-orm';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  announcements,
  attendanceLogs,
  auditLogs,
  branches,
  departments,
  designations,
  documents,
  employees,
  expenses,
  holidays,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  offboardingRecords,
  onboardingRecords,
  payrollRecords,
  sessions,
  shifts,
  supportTickets,
  systemSettings,
  tasks,
  users,
  zohoIntegration,
} from '../db/schema.ts';
import { encryptSensitive, generateOpaqueToken, maskBankAccount, maskPan } from '../lib/crypto.ts';
import { AuthRequest, logAudit, requireAuth, requirePermission } from '../middleware/auth.ts';
import { isAdminPortalRole } from '../lib/rbac.ts';
import { sendTransactionalEmail } from '../services/mailer.ts';
import { getWhitelabelConfig } from '../services/whitelabel.ts';
import { notifyEmployeeOfficeChange, OfficeChangeItem } from '../services/hrNotifications.ts';

const ONBOARD_UPLOAD_ROOT = path.resolve(process.cwd(), 'storage', 'uploads');
fs.mkdirSync(ONBOARD_UPLOAD_ROOT, { recursive: true });

const ONBOARD_ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const onboardUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, ONBOARD_UPLOAD_ROOT),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
      cb(null, `onboard-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${safeExt}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ONBOARD_ALLOWED_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Allowed: PDF, PNG, JPG, WEBP, DOC, DOCX, TXT, CSV, XLSX.'));
    }
  },
});

const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{16,80}$/;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function resolvePublicBaseUrl(req: AuthRequest): Promise<string> {
  const whitelabel = await getWhitelabelConfig();
  const configured = (whitelabel.primaryDomain || process.env.PRIMARY_DOMAIN || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'hr.xperiserv.in';
  return `${proto}://${host}`;
}

async function dispatchOnboardingInviteEmail(params: {
  candidateName: string;
  inviteEmail: string;
  inviteUrl: string;
  dateOfJoining?: string;
}) {
  const brand = await getWhitelabelConfig();
  const safeName = escapeHtml(params.candidateName);
  const safeCompany = escapeHtml(brand.companyName || 'Allientic Lab Technologies');
  const safeBrand = escapeHtml(brand.brandName || 'Allientic HRMS');
  const safeUrl = escapeHtml(params.inviteUrl);
  const safeDoj = params.dateOfJoining ? escapeHtml(params.dateOfJoining) : '';

  const subject = `Action Required: Complete Your Onboarding — ${brand.companyName || 'Allientic Lab Technologies'}`;
  const text = [
    `Hello ${params.candidateName},`,
    '',
    `Welcome to ${brand.companyName || 'Allientic Lab Technologies'}!`,
    'Please complete your employee onboarding details (personal information, bank account & PAN setup, and KYC documents) using your secure link below:',
    '',
    params.inviteUrl,
    '',
    params.dateOfJoining ? `Expected Date of Joining: ${params.dateOfJoining}` : '',
    'You can save your progress as a draft and return to the same link anytime until you submit.',
    '',
    `Regards,`,
    `${brand.brandName || 'Allientic HRMS'} · ${brand.companyName || 'Allientic Lab Technologies'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
      <p style="font-size: 12px; font-weight: 600; color: #4f46e5; text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 8px;">${safeBrand}</p>
      <h2 style="font-size: 20px; margin: 0 0 12px; color: #0f172a;">Welcome to ${safeCompany}, ${safeName}!</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 16px;">
        Your onboarding workspace is ready. Please use the secure link below to submit your personal details, bank account &amp; PAN information, and required KYC documents.
      </p>
      ${safeDoj ? `<p style="font-size: 13px; color: #475569; margin: 0 0 18px;"><strong>Expected Date of Joining:</strong> ${safeDoj}</p>` : ''}
      <div style="margin: 24px 0;">
        <a href="${safeUrl}" style="display: inline-block; padding: 12px 22px; background: #4f46e5; color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600;">
          Complete Onboarding Form
        </a>
      </div>
      <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 0 0 8px;">
        Or copy and open this link in your browser:<br />
        <a href="${safeUrl}" style="color: #4f46e5; word-break: break-all;">${safeUrl}</a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 11px; color: #94a3b8; margin: 0;">
        This link is private and intended exclusively for ${escapeHtml(params.inviteEmail)}. All bank &amp; PAN details are encrypted with AES-256-GCM.
      </p>
    </div>
  `;

  return sendTransactionalEmail({
    to: params.inviteEmail,
    subject,
    text,
    html,
  });
}

function mergeEncryptedOnboardingDraft(
  existingRaw: Record<string, unknown>,
  incomingRaw: Record<string, unknown>
): Record<string, unknown> {
  const existingDraft = { ...(existingRaw || {}) };
  const incoming = { ...(incomingRaw || {}) };

  if (typeof incoming.panNumber === 'string' && incoming.panNumber.trim().length >= 5) {
    const normalizedPan = incoming.panNumber.trim().toUpperCase();
    existingDraft.panMasked = maskPan(normalizedPan);
    existingDraft.panEnc = encryptSensitive(normalizedPan);
  }
  delete incoming.panNumber;
  delete incoming.panEnc;

  if (typeof incoming.bankAccountNumber === 'string' && incoming.bankAccountNumber.trim().length >= 6) {
    const normalizedAcct = incoming.bankAccountNumber.trim().replace(/\s+/g, '');
    existingDraft.bankAccountMasked = maskBankAccount(normalizedAcct);
    existingDraft.bankAccountEnc = encryptSensitive(normalizedAcct);
  }
  delete incoming.bankAccountNumber;
  delete incoming.bankAccountEnc;
  delete incoming.confirmBankAccountNumber;
  delete incoming.hasEncryptedPan;
  delete incoming.hasEncryptedBank;

  if (typeof incoming.ifscCode === 'string' && incoming.ifscCode.trim()) {
    incoming.ifscCode = incoming.ifscCode.trim().toUpperCase();
  }

  return { ...existingDraft, ...incoming };
}

export const coreHrRouter = Router();

const createEmployeeSchema = z.object({
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  workEmail: z.string().email().max(160),
  personalEmail: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(32).optional(),
  dateOfBirth: z.string().max(20).optional(),
  gender: z.string().max(30).optional(),
  departmentId: z.number().int().nullable().optional(),
  designationId: z.number().int().nullable().optional(),
  branchId: z.number().int().nullable().optional(),
  shiftId: z.number().int().nullable().optional(),
  managerId: z.number().int().nullable().optional(),
  employmentType: z.string().max(40).default('Full-Time'),
  status: z.enum(['active', 'inactive', 'onboarding', 'offboarding']).default('active'),
  dateOfJoining: z.string().min(8).max(20),
  panNumber: z.string().max(20).optional(),
  bankName: z.string().max(100).optional(),
  bankAccountNumber: z.string().max(40).optional(),
  ifscCode: z.string().max(20).optional(),
  annualCtc: z.number().int().nonnegative().nullable().optional(),
  currentAddress: z.string().max(300).optional(),
  emergencyContactName: z.string().max(100).optional(),
  emergencyContactPhone: z.string().max(32).optional(),
  educationSummary: z.string().max(200).optional(),
});

async function generateEmployeeCode(): Promise<string> {
  const [fmtRow] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'employee_id_format'))
    .limit(1);
  const cfg = (fmtRow?.value || {}) as { prefix?: string; includeYear?: boolean; padding?: number; separator?: string };
  const prefix = cfg.prefix || 'ALT';
  const sep = cfg.separator || '-';
  const padding = cfg.padding || 3;
  const year = new Date().getFullYear();
  const [{ value: empCount }] = await db.select({ value: count() }).from(employees);
  const seq = String(empCount + 1).padStart(padding, '0');
  return cfg.includeYear === false ? `${prefix}${sep}${seq}` : `${prefix}${sep}${year}${sep}${seq}`;
}

// 1. Admin & HR Executive Dashboard
coreHrRouter.get('/dashboard/admin', requireAuth, async (req: AuthRequest, res) => {
  try {
    const allEmps = await db.select().from(employees);
    const allDepts = await db.select().from(departments);
    const allOnboarding = await db.select().from(onboardingRecords);
    const allLeaves = await db.select().from(leaveRequests);
    const allExpenses = await db.select().from(expenses);
    const today = new Date().toISOString().slice(0, 10);
    const todayAttendance = await db.select().from(attendanceLogs).where(eq(attendanceLogs.date, today));
    const recentAudits = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10);
    const recentAnnouncements = await db.select().from(announcements).orderBy(desc(announcements.pinned), desc(announcements.createdAt)).limit(5);
    const [zoho] = await db.select().from(zohoIntegration).limit(1);
    const allPayroll = await db.select().from(payrollRecords);

    const activeEmps = allEmps.filter((e) => e.status === 'active');
    const inactiveEmps = allEmps.filter((e) => e.status === 'inactive' || e.status === 'offboarding');
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400 * 1000).toISOString().slice(0, 10);
    const newJoiners = allEmps.filter((e) => e.dateOfJoining >= thirtyDaysAgo);
    const pendingOnboarding = allOnboarding.filter((o) => o.status !== 'completed');
    const onLeaveToday = allLeaves.filter(
      (l) => l.status === 'approved' && l.startDate <= today && l.endDate >= today
    );
    const pendingLeaveApprovals = allLeaves.filter((l) => l.status === 'pending_manager' || l.status === 'pending_hr');
    const pendingExpenseApprovals = allExpenses.filter((e) => e.status === 'submitted' || e.status === 'manager_approved');

    // Department breakdown
    const deptStats = allDepts.map((d) => ({
      id: d.id,
      name: d.name,
      code: d.code,
      count: allEmps.filter((e) => e.departmentId === d.id).length,
      active: allEmps.filter((e) => e.departmentId === d.id && e.status === 'active').length,
    }));

    // Upcoming birthdays & work anniversaries in next 30 days
    const nowMonthDay = today.slice(5);
    const upcomingBirthdays = allEmps
      .filter((e) => e.dateOfBirth && e.status === 'active')
      .map((e) => ({
        id: e.id,
        name: `${e.firstName} ${e.lastName}`,
        date: e.dateOfBirth!,
        monthDay: e.dateOfBirth!.slice(5),
        avatarUrl: e.avatarUrl,
      }))
      .sort((a, b) => (a.monthDay >= nowMonthDay ? 0 : 1) - (b.monthDay >= nowMonthDay ? 0 : 1) || a.monthDay.localeCompare(b.monthDay))
      .slice(0, 5);

    const upcomingAnniversaries = allEmps
      .filter((e) => e.dateOfJoining && e.status === 'active')
      .map((e) => ({
        id: e.id,
        name: `${e.firstName} ${e.lastName}`,
        dateOfJoining: e.dateOfJoining,
        years: Math.max(1, new Date().getFullYear() - Number(e.dateOfJoining.slice(0, 4))),
        monthDay: e.dateOfJoining.slice(5),
        avatarUrl: e.avatarUrl,
      }))
      .sort((a, b) => (a.monthDay >= nowMonthDay ? 0 : 1) - (b.monthDay >= nowMonthDay ? 0 : 1) || a.monthDay.localeCompare(b.monthDay))
      .slice(0, 5);

    // Last 7 days attendance overview
    const sevenDaysAgo = new Date(Date.now() - 6 * 86400 * 1000).toISOString().slice(0, 10);
    const recentAttendance = await db
      .select()
      .from(attendanceLogs)
      .where(gte(attendanceLogs.date, sevenDaysAgo));

    const attendanceTrend = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.now() - (6 - i) * 86400 * 1000).toISOString().slice(0, 10);
      const dayLogs = recentAttendance.filter((a) => a.date === d);
      return {
        date: d.slice(5),
        present: dayLogs.filter((a) => a.status === 'present').length,
        late: dayLogs.filter((a) => a.status === 'late').length,
        totalLogged: dayLogs.length,
      };
    });

    return res.json({
      metrics: {
        totalEmployees: allEmps.length,
        activeEmployees: activeEmps.length,
        inactiveEmployees: inactiveEmps.length,
        newJoiners: newJoiners.length,
        pendingOnboarding: pendingOnboarding.length,
        onLeaveToday: onLeaveToday.length,
        checkedInToday: todayAttendance.length,
        pendingApprovals: pendingLeaveApprovals.length + pendingExpenseApprovals.length + pendingOnboarding.filter((o) => o.status === 'submitted').length,
      },
      payrollOverview: {
        zohoStatus: zoho?.status || 'not_connected',
        lastSyncAt: zoho?.lastSyncAt || null,
        mappedEmployees: allEmps.filter((e) => Boolean(e.zohoEmployeeId)).length,
        totalEmployees: allEmps.length,
        syncedRecords: allPayroll.filter((p) => p.source === 'zoho_payroll').length,
        stagingRecords: allPayroll.filter((p) => p.source === 'local_staging').length,
      },
      deptStats,
      attendanceTrend,
      upcomingBirthdays,
      upcomingAnniversaries,
      announcements: recentAnnouncements,
      recentActivities: recentAudits,
      pendingSummary: {
        leaves: pendingLeaveApprovals.length,
        expenses: pendingExpenseApprovals.length,
        onboarding: pendingOnboarding.length,
      },
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    return res.status(500).json({ error: 'Failed to load executive dashboard.' });
  }
});

// 2. Employee Self-Service Dashboard
coreHrRouter.get('/dashboard/employee', requireAuth, async (req: AuthRequest, res) => {
  try {
    const empId = req.authUser!.employeeId;
    const today = new Date().toISOString().slice(0, 10);

    const upcomingHolidays = await db
      .select()
      .from(holidays)
      .where(gte(holidays.date, today))
      .orderBy(holidays.date)
      .limit(6);

    const latestAnnouncements = await db
      .select()
      .from(announcements)
      .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
      .limit(5);

    if (!empId) {
      return res.json({
        todayAttendance: null,
        leaveBalances: [],
        recentLeaves: [],
        assignedTasks: [],
        recentPayslips: [],
        openTickets: [],
        upcomingHolidays,
        announcements: latestAnnouncements,
      });
    }

    const [todayAttendance] = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.employeeId, empId), eq(attendanceLogs.date, today)))
      .limit(1);

    const balances = await db
      .select({
        id: leaveBalances.id,
        allocated: leaveBalances.allocated,
        used: leaveBalances.used,
        pending: leaveBalances.pending,
        carryForward: leaveBalances.carryForward,
        leaveTypeName: leaveTypes.name,
        leaveTypeCode: leaveTypes.code,
      })
      .from(leaveBalances)
      .innerJoin(leaveTypes, eq(leaveBalances.leaveTypeId, leaveTypes.id))
      .where(eq(leaveBalances.employeeId, empId));

    const recentLeaves = await db
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.employeeId, empId))
      .orderBy(desc(leaveRequests.createdAt))
      .limit(5);

    const assignedTasks = await db
      .select()
      .from(tasks)
      .where(eq(tasks.assigneeEmployeeId, empId))
      .orderBy(desc(tasks.createdAt))
      .limit(6);

    const recentPayslips = await db
      .select()
      .from(payrollRecords)
      .where(eq(payrollRecords.employeeId, empId))
      .orderBy(desc(payrollRecords.year), desc(payrollRecords.month))
      .limit(6);

    const openTickets = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.employeeId, empId))
      .orderBy(desc(supportTickets.createdAt))
      .limit(5);

    return res.json({
      todayAttendance: todayAttendance || null,
      leaveBalances: balances,
      recentLeaves,
      assignedTasks,
      recentPayslips,
      openTickets,
      upcomingHolidays,
      announcements: latestAnnouncements,
    });
  } catch (err) {
    console.error('Employee dashboard error:', err);
    return res.status(500).json({ error: 'Failed to load self-service dashboard.' });
  }
});

// 3. Employees Directory CRUD
coreHrRouter.get('/employees', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const allDepts = await db.select().from(departments);
    const allDesigs = await db.select().from(designations);
    const allBranches = await db.select().from(branches);
    const allShifts = await db.select().from(shifts);

    const deptMap = Object.fromEntries(allDepts.map((d) => [d.id, d.name]));
    const desigMap = Object.fromEntries(allDesigs.map((d) => [d.id, d.title]));
    const branchMap = Object.fromEntries(allBranches.map((b) => [b.id, b.name]));
    const shiftMap = Object.fromEntries(allShifts.map((s) => [s.id, s.name]));

    let rows = await db.select().from(employees).orderBy(desc(employees.createdAt));

    // Scope EMPLOYEE role strictly to own record
    if (role === 'EMPLOYEE' && req.authUser!.employeeId) {
      rows = rows.filter((e) => e.id === req.authUser!.employeeId);
    } else if (role === 'MANAGER' && req.authUser!.employeeId) {
      rows = rows.filter((e) => e.id === req.authUser!.employeeId || e.managerId === req.authUser!.employeeId);
    }

    const sanitized = rows.map((e) => ({
      ...e,
      panEnc: undefined,
      bankAccountEnc: undefined,
      annualCtc: ['SUPER_ADMIN', 'HR_ADMIN', 'FINANCE_ADMIN', 'AUDITOR'].includes(role) || e.id === req.authUser!.employeeId ? e.annualCtc : null,
      departmentName: e.departmentId ? deptMap[e.departmentId] || null : null,
      designationTitle: e.designationId ? desigMap[e.designationId] || null : null,
      branchName: e.branchId ? branchMap[e.branchId] || null : null,
      shiftName: e.shiftId ? shiftMap[e.shiftId] || null : null,
    }));

    return res.json(sanitized);
  } catch (err) {
    console.error('List employees error:', err);
    return res.status(500).json({ error: 'Failed to load employees.' });
  }
});

coreHrRouter.post('/employees', requireAuth, requirePermission('employees', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid employee details.', details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const employeeCode = await generateEmployeeCode();
    const [created] = await db
      .insert(employees)
      .values({
        employeeCode,
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        workEmail: data.workEmail.toLowerCase().trim(),
        personalEmail: data.personalEmail ? data.personalEmail.toLowerCase().trim() : null,
        phone: data.phone || null,
        dateOfBirth: data.dateOfBirth || null,
        gender: data.gender || null,
        departmentId: data.departmentId ?? null,
        designationId: data.designationId ?? null,
        branchId: data.branchId ?? null,
        shiftId: data.shiftId ?? null,
        managerId: data.managerId ?? null,
        employmentType: data.employmentType,
        status: data.status,
        dateOfJoining: data.dateOfJoining,
        panMasked: data.panNumber ? maskPan(data.panNumber) : null,
        panEnc: data.panNumber ? encryptSensitive(data.panNumber.toUpperCase()) : null,
        bankName: data.bankName || null,
        bankAccountMasked: data.bankAccountNumber ? maskBankAccount(data.bankAccountNumber) : null,
        bankAccountEnc: data.bankAccountNumber ? encryptSensitive(data.bankAccountNumber) : null,
        ifscCode: data.ifscCode?.toUpperCase() || null,
        annualCtc: data.annualCtc ?? null,
        currentAddress: data.currentAddress || null,
        emergencyContactName: data.emergencyContactName || null,
        emergencyContactPhone: data.emergencyContactPhone || null,
        educationSummary: data.educationSummary || null,
      })
      .returning();

    // Auto-allocate leave balances for current year
    const allLeaveTypes = await db.select().from(leaveTypes);
    if (allLeaveTypes.length > 0) {
      await db
        .insert(leaveBalances)
        .values(
          allLeaveTypes.map((lt) => ({
            employeeId: created.id,
            leaveTypeId: lt.id,
            year: new Date().getFullYear(),
            allocated: lt.annualQuota,
            used: 0,
            pending: 0,
            carryForward: 0,
          }))
        )
        .onConflictDoNothing();
    }

    await logAudit({
      req,
      action: 'EMPLOYEE_CREATED',
      module: 'employees',
      resourceType: 'employee',
      resourceId: created.id,
      details: {
        employeeCode: created.employeeCode,
        workEmail: created.workEmail,
        personalEmail: created.personalEmail,
      },
    });

    const shouldNotify = (req.body as Record<string, unknown>)?.notifyByEmail !== false;
    const emailDelivery = shouldNotify
      ? await notifyEmployeeOfficeChange({
          employee: created,
          eyebrow: 'Corporate Email Assigned',
          title: 'Welcome to Allientic HRMS — Corporate Email Activated',
          summary:
            'Your employee profile has been created and your official Corporate / Office Email ID has been assigned in HRMS. All company announcements and official HR updates will be delivered to this office email ID.',
          changes: [
            { label: 'Employee ID', value: created.employeeCode },
            { label: 'Corporate / Office Email ID', value: created.workEmail },
            { label: 'Date of Joining', value: created.dateOfJoining },
            { label: 'Employment Type', value: created.employmentType },
          ],
          inAppType: 'success',
        })
      : null;

    return res.status(201).json({ ...created, panEnc: undefined, bankAccountEnc: undefined, emailDelivery });
  } catch (err: unknown) {
    console.error('Create employee error:', err);
    return res.status(400).json({ error: 'Unable to create employee. Ensure Corporate / Office Email ID is unique.' });
  }
});

coreHrRouter.put('/employees/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid employee ID.' });
    }

    const isSelf = req.authUser!.employeeId === id;
    const isAdmin = isAdminPortalRole(req.authUser!.role);

    if (!isSelf && !isAdmin) {
      return res.status(403).json({ error: 'You may only edit your own profile.' });
    }

    const [existing] = await db.select().from(employees).where(eq(employees.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Employee not found.' });

    const body = req.body as Record<string, unknown>;
    const updates: Record<string, unknown> = { updatedAt: new Date() };

    // Fields any employee can update on their own profile (personal email stays separate from corporate email)
    const selfFields = [
      'phone',
      'currentAddress',
      'permanentAddress',
      'emergencyContactName',
      'emergencyContactRelation',
      'emergencyContactPhone',
      'bloodGroup',
      'maritalStatus',
      'educationSummary',
    ];
    for (const f of selfFields) {
      if (body[f] !== undefined) updates[f] = body[f];
    }

    if (body.personalEmail !== undefined) {
      const rawPersonal = typeof body.personalEmail === 'string' ? body.personalEmail.trim().toLowerCase() : '';
      if (rawPersonal === '') {
        updates.personalEmail = null;
      } else {
        const emailCheck = z.string().email().max(160).safeParse(rawPersonal);
        if (!emailCheck.success) {
          return res.status(400).json({ error: 'Enter a valid Personal Email ID.' });
        }
        updates.personalEmail = rawPersonal;
      }
    }

    if (body.dpdpConsentGiven === true) {
      updates.dpdpConsentGiven = true;
      updates.dpdpConsentAt = new Date();
    }

    let nextWorkEmail: string | null = null;

    // Admin-only fields (including assigning/updating Corporate / Office Email ID)
    if (isAdmin) {
      const adminFields = [
        'firstName',
        'lastName',
        'departmentId',
        'designationId',
        'branchId',
        'shiftId',
        'managerId',
        'employmentType',
        'status',
        'annualCtc',
        'bankName',
        'ifscCode',
        'zohoEmployeeId',
      ];
      for (const f of adminFields) {
        if (body[f] !== undefined) updates[f] = body[f];
      }

      if (typeof body.workEmail === 'string') {
        const normalizedWork = body.workEmail.trim().toLowerCase();
        const emailCheck = z.string().email().max(160).safeParse(normalizedWork);
        if (!emailCheck.success) {
          return res.status(400).json({ error: 'Enter a valid Corporate / Office Email ID.' });
        }
        if (normalizedWork !== existing.workEmail.toLowerCase()) {
          const [dupEmp] = await db
            .select({ id: employees.id })
            .from(employees)
            .where(and(eq(employees.workEmail, normalizedWork), ne(employees.id, id)))
            .limit(1);
          if (dupEmp) {
            return res.status(409).json({ error: 'That Corporate / Office Email ID is already assigned to another employee.' });
          }
          if (existing.userId) {
            const [dupUser] = await db
              .select({ id: users.id })
              .from(users)
              .where(and(eq(users.email, normalizedWork), ne(users.id, existing.userId)))
              .limit(1);
            if (dupUser) {
              return res.status(409).json({ error: 'That Corporate / Office Email ID is already linked to another portal login account.' });
            }
          }
          updates.workEmail = normalizedWork;
          nextWorkEmail = normalizedWork;
        }
      }

      if (typeof body.panNumber === 'string' && body.panNumber.trim().length >= 5) {
        updates.panMasked = maskPan(body.panNumber);
        updates.panEnc = encryptSensitive(body.panNumber.toUpperCase());
      }
      if (typeof body.bankAccountNumber === 'string' && body.bankAccountNumber.trim().length >= 6) {
        updates.bankAccountMasked = maskBankAccount(body.bankAccountNumber);
        updates.bankAccountEnc = encryptSensitive(body.bankAccountNumber);
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(employees).set(updates).where(eq(employees.id, id)).returning();
      // Keep linked portal login account synced when Corporate / Office Email ID is reassigned
      if (row && nextWorkEmail && existing.userId) {
        await tx
          .update(users)
          .set({ email: nextWorkEmail, updatedAt: new Date() })
          .where(eq(users.id, existing.userId));
      }
      return row;
    });

    if (!updated) return res.status(404).json({ error: 'Employee not found.' });

    await logAudit({
      req,
      action: 'EMPLOYEE_UPDATED',
      module: 'employees',
      resourceType: 'employee',
      resourceId: id,
      details: {
        updatedFields: Object.keys(updates),
        ...(nextWorkEmail ? { previousWorkEmail: existing.workEmail, workEmail: nextWorkEmail } : {}),
      },
    });

    // Notify the employee's Corporate / Office Email ID when Admin/HR updates official employment details
    let emailDelivery = null;
    if (isAdmin && body.notifyByEmail !== false) {
      const changes: OfficeChangeItem[] = [];
      if (nextWorkEmail) {
        changes.push({ label: 'Corporate / Office Email ID', value: `${existing.workEmail} → ${updated.workEmail}` });
      }
      if (updates.departmentId !== undefined && updates.departmentId !== existing.departmentId) {
        const [dept] = updated.departmentId
          ? await db.select({ name: departments.name }).from(departments).where(eq(departments.id, updated.departmentId)).limit(1)
          : [];
        changes.push({ label: 'Department', value: dept?.name || 'Unassigned' });
      }
      if (updates.designationId !== undefined && updates.designationId !== existing.designationId) {
        const [desig] = updated.designationId
          ? await db.select({ title: designations.title }).from(designations).where(eq(designations.id, updated.designationId)).limit(1)
          : [];
        changes.push({ label: 'Designation', value: desig?.title || 'Unassigned' });
      }
      if (updates.branchId !== undefined && updates.branchId !== existing.branchId) {
        const [br] = updated.branchId
          ? await db.select({ name: branches.name }).from(branches).where(eq(branches.id, updated.branchId)).limit(1)
          : [];
        changes.push({ label: 'Branch / Location', value: br?.name || 'Unassigned' });
      }
      if (updates.shiftId !== undefined && updates.shiftId !== existing.shiftId) {
        const [sh] = updated.shiftId
          ? await db.select({ name: shifts.name, startTime: shifts.startTime, endTime: shifts.endTime }).from(shifts).where(eq(shifts.id, updated.shiftId)).limit(1)
          : [];
        changes.push({ label: 'Shift Schedule', value: sh ? `${sh.name} (${sh.startTime}–${sh.endTime})` : 'Unassigned' });
      }
      if (updates.employmentType !== undefined && updates.employmentType !== existing.employmentType) {
        changes.push({ label: 'Employment Type', value: String(updated.employmentType) });
      }
      if (updates.status !== undefined && updates.status !== existing.status) {
        changes.push({ label: 'Employment Status', value: String(updated.status).toUpperCase() });
      }
      if (updates.annualCtc !== undefined && updates.annualCtc !== existing.annualCtc) {
        changes.push({ label: 'Compensation', value: 'Updated in HRMS (view details in Employee Portal)' });
      }
      if (updates.bankName !== undefined || updates.bankAccountMasked !== undefined || updates.ifscCode !== undefined) {
        changes.push({ label: 'Payroll Bank Details', value: 'Updated by HR (masked in Employee Portal)' });
      }

      if (changes.length > 0) {
        emailDelivery = await notifyEmployeeOfficeChange({
          employee: updated,
          eyebrow: nextWorkEmail ? 'Corporate Email & Profile Update' : 'Employee Profile Update',
          title: nextWorkEmail
            ? 'Your Corporate / Office Email ID & HRMS Profile Were Updated'
            : 'Updates Made to Your HRMS Employee Profile',
          summary: `HR (${req.authUser!.fullName}) has updated your official employment record in Allientic HRMS. Please review the changes below.`,
          changes,
          inAppType: 'info',
        });
      }
    }

    return res.json({ ...updated, panEnc: undefined, bankAccountEnc: undefined, emailDelivery });
  } catch (err) {
    console.error('Update employee error:', err);
    return res.status(500).json({ error: 'Failed to update employee profile.' });
  }
});

coreHrRouter.delete('/employees/:id', requireAuth, requirePermission('employees', 'canDelete'), async (req: AuthRequest, res) => {
  try {
    if (!isAdminPortalRole(req.authUser!.role)) {
      return res.status(403).json({ error: 'Only Admin portal roles can delete employees.' });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid employee ID.' });
    }

    const [target] = await db.select().from(employees).where(eq(employees.id, id)).limit(1);
    if (!target) {
      return res.status(404).json({ error: 'Employee not found.' });
    }

    // Prevent deleting your own active admin record
    if (req.authUser!.employeeId === target.id || (target.userId && target.userId === req.authUser!.id)) {
      return res.status(400).json({ error: 'You cannot delete your own active account.' });
    }

    const removeAccount = req.query.removeAccount !== 'false';

    // Protect SUPER_ADMIN accounts from deletion by non-SUPER_ADMINs or removing the last SUPER_ADMIN
    if (target.userId) {
      const [linkedUser] = await db.select().from(users).where(eq(users.id, target.userId)).limit(1);
      if (linkedUser?.role === 'SUPER_ADMIN') {
        if (req.authUser!.role !== 'SUPER_ADMIN') {
          return res.status(403).json({ error: 'Only a Super Administrator can remove another Super Administrator.' });
        }
        const [{ value: activeSuperAdmins }] = await db
          .select({ value: count() })
          .from(users)
          .where(and(eq(users.role, 'SUPER_ADMIN'), eq(users.status, 'active')));
        if (activeSuperAdmins <= 1) {
          return res.status(400).json({ error: 'Cannot remove the sole remaining active Super Administrator.' });
        }
      }
    }

    await db.transaction(async (tx) => {
      // Unlink direct reports before deleting manager profile
      await tx.update(employees).set({ managerId: null, updatedAt: new Date() }).where(eq(employees.managerId, id));

      // Delete employee record (cascades attendance, leave balances/requests, payroll, expenses, reviews, tickets, offboarding)
      await tx.delete(employees).where(eq(employees.id, id));

      // Revoke sessions and remove or deactivate linked login account
      if (target.userId) {
        await tx.delete(sessions).where(eq(sessions.userId, target.userId));
        if (removeAccount) {
          await tx.delete(users).where(eq(users.id, target.userId));
        } else {
          await tx
            .update(users)
            .set({ status: 'inactive', updatedAt: new Date() })
            .where(eq(users.id, target.userId));
        }
      }
    });

    await logAudit({
      req,
      action: 'EMPLOYEE_DELETED',
      module: 'employees',
      resourceType: 'employee',
      resourceId: id,
      details: {
        employeeCode: target.employeeCode,
        fullName: `${target.firstName} ${target.lastName}`,
        workEmail: target.workEmail,
        accountRemoved: Boolean(target.userId && removeAccount),
      },
    });

    return res.json({
      deleted: true,
      id,
      employeeCode: target.employeeCode,
      fullName: `${target.firstName} ${target.lastName}`,
      accountRemoved: Boolean(target.userId && removeAccount),
    });
  } catch (err) {
    console.error('Delete employee error:', err);
    return res.status(500).json({ error: 'Failed to delete employee record.' });
  }
});

// 4. Organization: Departments, Designations, Branches, Shifts
coreHrRouter.get('/organization', requireAuth, async (_req, res) => {
  try {
    const [deptList, desigList, branchList, shiftList] = await Promise.all([
      db.select().from(departments).orderBy(departments.name),
      db.select().from(designations).orderBy(designations.title),
      db.select().from(branches).orderBy(branches.name),
      db.select().from(shifts).orderBy(shifts.name),
    ]);
    return res.json({ departments: deptList, designations: desigList, branches: branchList, shifts: shiftList });
  } catch {
    return res.status(500).json({ error: 'Failed to load organization structure.' });
  }
});

coreHrRouter.post('/organization/departments', requireAuth, requirePermission('organization', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ name: z.string().min(2), code: z.string().min(2).max(16), description: z.string().optional(), headName: z.string().optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Name and code are required.' });
    const [created] = await db.insert(departments).values({ ...parsed.data, code: parsed.data.code.toUpperCase() }).returning();
    await logAudit({ req, action: 'DEPARTMENT_CREATED', module: 'organization', resourceId: created.id, details: parsed.data });
    return res.status(201).json(created);
  } catch {
    return res.status(400).json({ error: 'Department name or code already exists.' });
  }
});

coreHrRouter.post('/organization/designations', requireAuth, requirePermission('organization', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ title: z.string().min(2), code: z.string().min(2).max(16), level: z.string().default('L4'), departmentId: z.number().int().nullable().optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Title and code are required.' });
    const [created] = await db.insert(designations).values({ ...parsed.data, code: parsed.data.code.toUpperCase() }).returning();
    await logAudit({ req, action: 'DESIGNATION_CREATED', module: 'organization', resourceId: created.id, details: parsed.data });
    return res.status(201).json(created);
  } catch {
    return res.status(400).json({ error: 'Designation title or code already exists.' });
  }
});

coreHrRouter.post('/organization/branches', requireAuth, requirePermission('organization', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2).max(16),
      city: z.string().min(2),
      state: z.string().min(2),
      country: z.string().default('India'),
      address: z.string().optional(),
      isHeadquarters: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Branch name, code, city, and state are required.' });
    const [created] = await db.insert(branches).values({ ...parsed.data, code: parsed.data.code.toUpperCase() }).returning();
    await logAudit({ req, action: 'BRANCH_CREATED', module: 'organization', resourceId: created.id, details: parsed.data });
    return res.status(201).json(created);
  } catch {
    return res.status(400).json({ error: 'Branch name or code already exists.' });
  }
});

coreHrRouter.post('/organization/shifts', requireAuth, requirePermission('organization', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2).max(16),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
      graceMinutes: z.number().int().min(0).max(120).default(15),
      minHours: z.number().min(1).max(16).default(8),
      weeklyOffDays: z.array(z.string()).default(['Saturday', 'Sunday']),
      isNightShift: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Valid shift name, code, and HH:mm times required.' });
    const [created] = await db.insert(shifts).values({ ...parsed.data, code: parsed.data.code.toUpperCase() }).returning();
    await logAudit({ req, action: 'SHIFT_CREATED', module: 'organization', resourceId: created.id, details: parsed.data });
    return res.status(201).json(created);
  } catch {
    return res.status(400).json({ error: 'Shift name or code already exists.' });
  }
});

// 5. Onboarding Workflow (Admin + Step-by-Step Onboarding Wizard Drafts)
function sanitizeOnboardingRecord<T extends { draftData: Record<string, unknown> }>(rec: T): T {
  const draft = { ...(rec.draftData || {}) };
  const hasEncryptedPan = Boolean(draft.panEnc);
  const hasEncryptedBank = Boolean(draft.bankAccountEnc);
  delete draft.panEnc;
  delete draft.bankAccountEnc;
  delete draft.panNumber;
  delete draft.bankAccountNumber;
  return {
    ...rec,
    draftData: {
      ...draft,
      hasEncryptedPan,
      hasEncryptedBank,
    },
  };
}

coreHrRouter.get('/onboarding', requireAuth, requirePermission('onboarding', 'canView'), async (_req, res) => {
  try {
    const rows = await db.select().from(onboardingRecords).orderBy(desc(onboardingRecords.createdAt));
    return res.json(rows.map((r) => sanitizeOnboardingRecord(r)));
  } catch {
    return res.status(500).json({ error: 'Failed to load onboarding pipeline.' });
  }
});

coreHrRouter.post('/onboarding', requireAuth, requirePermission('onboarding', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      candidateName: z.string().min(2).max(140),
      inviteEmail: z.string().email().max(160),
      departmentId: z.number().int().nullable().optional(),
      designationId: z.number().int().nullable().optional(),
      managerId: z.number().int().nullable().optional(),
      dateOfJoining: z.string().optional(),
      draftData: z.record(z.string(), z.unknown()).optional(),
      sendEmail: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Candidate name and valid email are required.' });

    const inviteToken = generateOpaqueToken(18);
    const initialDraft: Record<string, unknown> = {
      ...(parsed.data.draftData || {}),
      dateOfJoining: parsed.data.dateOfJoining || new Date().toISOString().slice(0, 10),
    };

    const [created] = await db
      .insert(onboardingRecords)
      .values({
        inviteToken,
        inviteEmail: parsed.data.inviteEmail.toLowerCase().trim(),
        candidateName: parsed.data.candidateName.trim(),
        departmentId: parsed.data.departmentId ?? null,
        designationId: parsed.data.designationId ?? null,
        managerId: parsed.data.managerId ?? null,
        status: parsed.data.sendEmail ? 'invited' : 'in_progress',
        currentStep: 1,
        draftData: initialDraft,
        checklist: [
          { id: 'personal', label: 'Validate personal info & emergency contacts', done: false },
          { id: 'bank', label: 'Complete bank account & PAN tax setup', done: false },
          { id: 'kyc', label: 'Upload Government ID, PAN & Cancelled Cheque', done: false },
          { id: 'offer', label: 'Sign Offer Letter & Employment Agreement', done: false },
          { id: 'it', label: 'IT workstation & SSO provisioning', done: false },
        ],
      })
      .returning();

    const baseUrl = await resolvePublicBaseUrl(req);
    const inviteUrl = `${baseUrl}/onboard/${created.inviteToken}`;

    let emailDelivery: { delivered: boolean; status: string; detail: string } = {
      delivered: false,
      status: 'skipped',
      detail: 'Email dispatch skipped.',
    };

    if (parsed.data.sendEmail) {
      emailDelivery = await dispatchOnboardingInviteEmail({
        candidateName: created.candidateName,
        inviteEmail: created.inviteEmail,
        inviteUrl,
        dateOfJoining: String(initialDraft.dateOfJoining || ''),
      });
    }

    await logAudit({
      req,
      action: 'ONBOARDING_INVITED',
      module: 'onboarding',
      resourceId: created.id,
      details: {
        candidateName: created.candidateName,
        inviteEmail: created.inviteEmail,
        emailStatus: emailDelivery.status,
      },
    });

    return res.status(201).json({
      ...sanitizeOnboardingRecord(created),
      inviteUrl,
      emailDelivery,
    });
  } catch (err) {
    console.error('Create onboarding error:', err);
    return res.status(500).json({ error: 'Failed to create onboarding record.' });
  }
});

coreHrRouter.post('/onboarding/:id/resend-invite', requireAuth, requirePermission('onboarding', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid onboarding ID.' });

    const [rec] = await db.select().from(onboardingRecords).where(eq(onboardingRecords.id, id)).limit(1);
    if (!rec) return res.status(404).json({ error: 'Onboarding record not found.' });

    const baseUrl = await resolvePublicBaseUrl(req);
    const inviteUrl = `${baseUrl}/onboard/${rec.inviteToken}`;
    const draft = (rec.draftData || {}) as Record<string, unknown>;

    const emailDelivery = await dispatchOnboardingInviteEmail({
      candidateName: rec.candidateName,
      inviteEmail: rec.inviteEmail,
      inviteUrl,
      dateOfJoining: typeof draft.dateOfJoining === 'string' ? draft.dateOfJoining : undefined,
    });

    await logAudit({
      req,
      action: 'ONBOARDING_INVITE_RESENT',
      module: 'onboarding',
      resourceId: rec.id,
      details: { inviteEmail: rec.inviteEmail, emailStatus: emailDelivery.status },
    });

    return res.json({ inviteUrl, emailDelivery });
  } catch (err) {
    console.error('Resend onboarding invite error:', err);
    return res.status(500).json({ error: 'Failed to resend onboarding invitation.' });
  }
});

// Public token-gated candidate self-onboarding routes (no login required, protected by unguessable 144-bit token)
coreHrRouter.get('/onboarding/invite/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!INVITE_TOKEN_RE.test(token)) {
      return res.status(404).json({ error: 'Invalid or expired onboarding link.' });
    }

    const [rec] = await db
      .select()
      .from(onboardingRecords)
      .where(eq(onboardingRecords.inviteToken, token))
      .limit(1);

    if (!rec) {
      return res.status(404).json({ error: 'This onboarding link is invalid or no longer active.' });
    }

    // Mark email verified on first visit from the invite link
    let activeRec = rec;
    if (!rec.emailVerified) {
      const [updated] = await db
        .update(onboardingRecords)
        .set({
          emailVerified: true,
          status: rec.status === 'invited' ? 'in_progress' : rec.status,
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, rec.id))
        .returning();
      if (updated) activeRec = updated;
    }

    const [deptList, desigList, whitelabel] = await Promise.all([
      db.select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name),
      db.select({ id: designations.id, title: designations.title }).from(designations).orderBy(designations.title),
      getWhitelabelConfig(),
    ]);

    const locked = ['submitted', 'hr_verified', 'manager_approved', 'completed'].includes(activeRec.status);

    return res.json({
      record: sanitizeOnboardingRecord(activeRec),
      org: { departments: deptList, designations: desigList },
      whitelabel,
      locked,
    });
  } catch (err) {
    console.error('Load public onboarding invite error:', err);
    return res.status(500).json({ error: 'Unable to load onboarding invitation.' });
  }
});

coreHrRouter.post('/onboarding/invite/:token/save', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!INVITE_TOKEN_RE.test(token)) {
      return res.status(404).json({ error: 'Invalid or expired onboarding link.' });
    }

    const [rec] = await db
      .select()
      .from(onboardingRecords)
      .where(eq(onboardingRecords.inviteToken, token))
      .limit(1);

    if (!rec) {
      return res.status(404).json({ error: 'Onboarding invitation not found.' });
    }

    if (['hr_verified', 'manager_approved', 'completed'].includes(rec.status)) {
      return res.status(409).json({ error: 'This onboarding submission has already been verified and locked by HR.' });
    }

    const schema = z.object({
      action: z.enum(['save_draft', 'submit']),
      draftData: z.record(z.string(), z.unknown()).optional(),
      currentStep: z.number().int().min(1).max(4).optional(),
      checklist: z.array(z.object({ id: z.string(), label: z.string(), done: z.boolean() })).optional(),
      candidateName: z.string().min(2).max(140).optional(),
      departmentId: z.number().int().nullable().optional(),
      designationId: z.number().int().nullable().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid onboarding submission payload.' });
    }

    const { action, draftData, currentStep, checklist, candidateName, departmentId, designationId } = parsed.data;
    const mergedDraft = mergeEncryptedOnboardingDraft(rec.draftData || {}, draftData || {});
    const nextChecklist = checklist || rec.checklist;

    const metaPatch: Record<string, unknown> = {};
    if (candidateName && candidateName.trim().length >= 2) metaPatch.candidateName = candidateName.trim();
    if (departmentId !== undefined) metaPatch.departmentId = departmentId;
    if (designationId !== undefined) metaPatch.designationId = designationId;

    if (action === 'save_draft') {
      const [updated] = await db
        .update(onboardingRecords)
        .set({
          ...metaPatch,
          emailVerified: true,
          draftData: mergedDraft,
          currentStep: currentStep ?? rec.currentStep,
          checklist: nextChecklist,
          status: rec.status === 'invited' ? 'in_progress' : rec.status,
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, rec.id))
        .returning();

      return res.json(sanitizeOnboardingRecord(updated));
    }

    // action === 'submit'
    const [updated] = await db
      .update(onboardingRecords)
      .set({
        ...metaPatch,
        emailVerified: true,
        draftData: mergedDraft,
        checklist: nextChecklist,
        offerLetterStatus: 'signed',
        agreementStatus: 'signed',
        status: 'submitted',
        currentStep: 4,
        updatedAt: new Date(),
      })
      .where(eq(onboardingRecords.id, rec.id))
      .returning();

    await logAudit({
      userEmail: rec.inviteEmail,
      userRole: 'EMPLOYEE',
      action: 'ONBOARDING_CANDIDATE_SUBMITTED',
      module: 'onboarding',
      resourceType: 'onboarding',
      resourceId: rec.id,
      details: { candidateName: updated.candidateName, inviteEmail: updated.inviteEmail },
    });

    return res.json(sanitizeOnboardingRecord(updated));
  } catch (err) {
    console.error('Public onboarding save error:', err);
    return res.status(500).json({ error: 'Failed to save onboarding details.' });
  }
});

coreHrRouter.post('/onboarding/invite/:token/upload', (req, res) => {
  onboardUpload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr instanceof Error ? uploadErr.message : 'File upload failed.' });
    }
    try {
      const token = String(req.params.token || '').trim();
      if (!INVITE_TOKEN_RE.test(token)) {
        if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: 'Invalid or expired onboarding link.' });
      }

      const [rec] = await db
        .select()
        .from(onboardingRecords)
        .where(eq(onboardingRecords.inviteToken, token))
        .limit(1);

      if (!rec || ['hr_verified', 'manager_approved', 'completed'].includes(rec.status)) {
        if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(rec ? 409 : 404).json({
          error: rec ? 'Onboarding dossier is already locked.' : 'Onboarding invitation not found.',
        });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'No file provided.' });
      }

      const resolvedPath = path.resolve(req.file.path);
      if (!resolvedPath.startsWith(ONBOARD_UPLOAD_ROOT + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload storage path.' });
      }

      const title = String(req.body?.title || req.file.originalname).trim().slice(0, 180);
      const category = String(req.body?.category || 'KYC').trim().slice(0, 60);

      const [created] = await db
        .insert(documents)
        .values({
          employeeId: rec.employeeId ?? null,
          title,
          category,
          fileName: req.file.originalname.slice(0, 200),
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          storedPath: req.file.filename,
          visibility: 'hr_only',
          isEncrypted: true,
          uploadedBy: rec.inviteEmail,
        })
        .returning();

      return res.status(201).json({
        id: created.id,
        fileName: created.fileName,
        fileSize: created.fileSize,
      });
    } catch (err) {
      console.error('Public onboarding upload error:', err);
      return res.status(500).json({ error: 'Failed to store uploaded document.' });
    }
  });
});

coreHrRouter.post('/onboarding/:id/advance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [rec] = await db.select().from(onboardingRecords).where(eq(onboardingRecords.id, id)).limit(1);
    if (!rec) return res.status(404).json({ error: 'Onboarding record not found.' });

    const { action, draftData, currentStep, checklist, candidateName, departmentId, designationId, workEmail: explicitWorkEmail } = req.body as {
      action: 'save_draft' | 'verify_email' | 'submit' | 'hr_verify' | 'manager_approve' | 'complete';
      draftData?: Record<string, unknown>;
      currentStep?: number;
      checklist?: Array<{ id: string; label: string; done: boolean }>;
      candidateName?: string;
      departmentId?: number | null;
      designationId?: number | null;
      workEmail?: string;
    };

    const isAdmin = isAdminPortalRole(req.authUser!.role);
    if (['hr_verify', 'manager_approve', 'complete'].includes(action) && !isAdmin) {
      return res.status(403).json({ error: 'Only Admin/HR roles may verify, approve, or complete onboarding.' });
    }

    // Merge draft securely: encrypt PAN & bank account numbers immediately so plaintext is never stored in JSONB
    const existingDraft = { ...(rec.draftData || {}) };
    const incoming = { ...(draftData || {}) };

    if (typeof incoming.panNumber === 'string' && incoming.panNumber.trim().length >= 5) {
      const normalizedPan = incoming.panNumber.trim().toUpperCase();
      existingDraft.panMasked = maskPan(normalizedPan);
      existingDraft.panEnc = encryptSensitive(normalizedPan);
    }
    delete incoming.panNumber;
    delete incoming.panEnc;

    if (typeof incoming.bankAccountNumber === 'string' && incoming.bankAccountNumber.trim().length >= 6) {
      const normalizedAcct = incoming.bankAccountNumber.trim().replace(/\s+/g, '');
      existingDraft.bankAccountMasked = maskBankAccount(normalizedAcct);
      existingDraft.bankAccountEnc = encryptSensitive(normalizedAcct);
    }
    delete incoming.bankAccountNumber;
    delete incoming.bankAccountEnc;
    delete incoming.confirmBankAccountNumber;
    delete incoming.hasEncryptedPan;
    delete incoming.hasEncryptedBank;

    if (typeof incoming.ifscCode === 'string' && incoming.ifscCode.trim()) {
      incoming.ifscCode = incoming.ifscCode.trim().toUpperCase();
    }

    const mergedDraft: Record<string, unknown> = { ...existingDraft, ...incoming };
    const nextChecklist = checklist || rec.checklist;

    const metaPatch: Record<string, unknown> = {};
    if (typeof candidateName === 'string' && candidateName.trim().length >= 2) {
      metaPatch.candidateName = candidateName.trim();
    }
    if (departmentId !== undefined) metaPatch.departmentId = departmentId;
    if (designationId !== undefined) metaPatch.designationId = designationId;

    if (action === 'save_draft') {
      const [updated] = await db
        .update(onboardingRecords)
        .set({
          ...metaPatch,
          draftData: mergedDraft,
          currentStep: typeof currentStep === 'number' ? Math.max(1, Math.min(4, currentStep)) : rec.currentStep,
          checklist: nextChecklist,
          status: rec.status === 'invited' ? 'in_progress' : rec.status,
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, id))
        .returning();
      return res.json(sanitizeOnboardingRecord(updated));
    }

    if (action === 'verify_email') {
      const [updated] = await db
        .update(onboardingRecords)
        .set({ emailVerified: true, status: 'in_progress', updatedAt: new Date() })
        .where(eq(onboardingRecords.id, id))
        .returning();
      return res.json(sanitizeOnboardingRecord(updated));
    }

    if (action === 'submit') {
      const [updated] = await db
        .update(onboardingRecords)
        .set({
          ...metaPatch,
          draftData: mergedDraft,
          checklist: nextChecklist,
          offerLetterStatus: 'signed',
          agreementStatus: 'signed',
          status: 'submitted',
          currentStep: 4,
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, id))
        .returning();
      await logAudit({ req, action: 'ONBOARDING_SUBMITTED', module: 'onboarding', resourceId: id });
      return res.json(sanitizeOnboardingRecord(updated));
    }

    if (action === 'hr_verify') {
      const [updated] = await db
        .update(onboardingRecords)
        .set({
          status: 'hr_verified',
          hrVerifiedBy: req.authUser!.email,
          hrVerifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, id))
        .returning();
      await logAudit({ req, action: 'ONBOARDING_HR_VERIFIED', module: 'onboarding', resourceId: id });
      return res.json(sanitizeOnboardingRecord(updated));
    }

    if (action === 'manager_approve') {
      const [updated] = await db
        .update(onboardingRecords)
        .set({
          status: 'manager_approved',
          managerApprovedBy: req.authUser!.email,
          managerApprovedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, id))
        .returning();
      await logAudit({ req, action: 'ONBOARDING_MANAGER_APPROVED', module: 'onboarding', resourceId: id });
      return res.json(sanitizeOnboardingRecord(updated));
    }

    if (action === 'complete') {
      const employeeCode = await generateEmployeeCode();
      const finalName = (metaPatch.candidateName as string) || rec.candidateName;
      const nameParts = finalName.trim().split(/\s+/);
      const firstName = nameParts[0] || finalName;
      const lastName = nameParts.slice(1).join(' ') || 'Employee';
      const baseLocal = `${firstName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${lastName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      const requestedCorpEmail =
        typeof explicitWorkEmail === 'string' && explicitWorkEmail.trim()
          ? explicitWorkEmail.toLowerCase().trim()
          : typeof mergedDraft.workEmail === 'string' && mergedDraft.workEmail.trim()
          ? mergedDraft.workEmail.toLowerCase().trim()
          : `${baseLocal}.${id}@xperiserv.in`;

      const corpEmailCheck = z.string().email().max(160).safeParse(requestedCorpEmail);
      if (!corpEmailCheck.success) {
        return res.status(400).json({ error: 'Provide a valid Corporate / Office Email ID to assign to this employee.' });
      }
      const workEmail = requestedCorpEmail;

      const [existingCorpEmp] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.workEmail, workEmail))
        .limit(1);
      if (existingCorpEmp) {
        return res.status(409).json({
          error: `Corporate / Office Email ID (${workEmail}) is already assigned to another employee. Choose a different corporate email ID.`,
        });
      }

      const personalEmail =
        typeof mergedDraft.personalEmail === 'string' && mergedDraft.personalEmail.trim()
          ? mergedDraft.personalEmail.toLowerCase().trim()
          : rec.inviteEmail.toLowerCase().trim();

      mergedDraft.workEmail = workEmail;

      const panEnc = typeof mergedDraft.panEnc === 'string' ? mergedDraft.panEnc : null;
      const panMasked = typeof mergedDraft.panMasked === 'string' ? mergedDraft.panMasked : null;
      const bankAccountEnc = typeof mergedDraft.bankAccountEnc === 'string' ? mergedDraft.bankAccountEnc : null;
      const bankAccountMasked = typeof mergedDraft.bankAccountMasked === 'string' ? mergedDraft.bankAccountMasked : null;

      const [newEmp] = await db
        .insert(employees)
        .values({
          employeeCode,
          firstName,
          lastName,
          workEmail,
          personalEmail,
          phone: typeof mergedDraft.phone === 'string' ? mergedDraft.phone : null,
          dateOfBirth: typeof mergedDraft.dateOfBirth === 'string' ? mergedDraft.dateOfBirth : null,
          bloodGroup: typeof mergedDraft.bloodGroup === 'string' ? mergedDraft.bloodGroup : null,
          currentAddress: typeof mergedDraft.address === 'string' ? mergedDraft.address : null,
          emergencyContactName: typeof mergedDraft.emergencyContactName === 'string' ? mergedDraft.emergencyContactName : null,
          emergencyContactRelation: typeof mergedDraft.emergencyContactRelation === 'string' ? mergedDraft.emergencyContactRelation : null,
          emergencyContactPhone: typeof mergedDraft.emergencyContactPhone === 'string' ? mergedDraft.emergencyContactPhone : null,
          educationSummary: typeof mergedDraft.education === 'string' ? mergedDraft.education : null,
          departmentId: (metaPatch.departmentId as number | null | undefined) ?? rec.departmentId,
          designationId: (metaPatch.designationId as number | null | undefined) ?? rec.designationId,
          managerId: rec.managerId,
          dateOfJoining: typeof mergedDraft.dateOfJoining === 'string' ? mergedDraft.dateOfJoining : new Date().toISOString().slice(0, 10),
          panMasked,
          panEnc,
          bankName: typeof mergedDraft.bankName === 'string' ? mergedDraft.bankName : null,
          bankAccountMasked,
          bankAccountEnc,
          ifscCode: typeof mergedDraft.ifscCode === 'string' ? mergedDraft.ifscCode.toUpperCase() : null,
          status: 'active',
          dpdpConsentGiven: true,
          dpdpConsentAt: new Date(),
        })
        .returning();

      const [updated] = await db
        .update(onboardingRecords)
        .set({
          ...metaPatch,
          draftData: mergedDraft,
          employeeId: newEmp?.id ?? rec.employeeId,
          status: 'completed',
          currentStep: 4,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(onboardingRecords.id, id))
        .returning();

      await logAudit({
        req,
        action: 'ONBOARDING_COMPLETED',
        module: 'onboarding',
        resourceId: id,
        details: { generatedEmployeeCode: employeeCode, workEmail, personalEmail },
      });

      const emailDelivery = newEmp
        ? await notifyEmployeeOfficeChange({
            employee: newEmp,
            eyebrow: 'Onboarding Complete',
            title: 'Your Corporate Email & Employee ID Are Ready',
            summary:
              'Your onboarding with Allientic Lab Technologies is complete. Your official Corporate / Office Email ID has been assigned in HRMS—all company announcements and HR updates will be delivered to this address.',
            changes: [
              { label: 'Employee ID', value: newEmp.employeeCode },
              { label: 'Corporate / Office Email ID', value: newEmp.workEmail },
              { label: 'Date of Joining', value: newEmp.dateOfJoining },
            ],
            inAppType: 'success',
          })
        : null;

      return res.json({ onboarding: sanitizeOnboardingRecord(updated), employee: newEmp || null, emailDelivery });
    }

    return res.status(400).json({ error: 'Unsupported onboarding action.' });
  } catch (err) {
    console.error('Onboarding advance error:', err);
    return res.status(500).json({ error: 'Failed to update onboarding workflow.' });
  }
});

// 6. Offboarding Workflow
coreHrRouter.get('/offboarding', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(offboardingRecords).orderBy(desc(offboardingRecords.createdAt));
    if (req.authUser!.role === 'EMPLOYEE' && req.authUser!.employeeId) {
      rows = rows.filter((r) => r.employeeId === req.authUser!.employeeId);
    }
    const empIds = Array.from(new Set(rows.map((r) => r.employeeId)));
    const empRows = empIds.length ? await db.select().from(employees).where(inArray(employees.id, empIds)) : [];
    const empMap = Object.fromEntries(empRows.map((e) => [e.id, `${e.firstName} ${e.lastName} (${e.employeeCode})`]));
    return res.json(rows.map((r) => ({ ...r, employeeName: empMap[r.employeeId] || `Employee #${r.employeeId}` })));
  } catch {
    return res.status(500).json({ error: 'Failed to load offboarding records.' });
  }
});

coreHrRouter.post('/offboarding', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int().optional(),
      resignationDate: z.string().min(8),
      lastWorkingDay: z.string().min(8),
      reason: z.string().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Resignation date, last working day, and reason are required.' });

    const targetEmployeeId = isAdminPortalRole(req.authUser!.role)
      ? parsed.data.employeeId || req.authUser!.employeeId
      : req.authUser!.employeeId;

    if (!targetEmployeeId) return res.status(400).json({ error: 'No linked employee record found.' });

    const [created] = await db
      .insert(offboardingRecords)
      .values({
        employeeId: targetEmployeeId,
        resignationDate: parsed.data.resignationDate,
        lastWorkingDay: parsed.data.lastWorkingDay,
        reason: parsed.data.reason,
        status: 'submitted',
      })
      .returning();

    await db.update(employees).set({ status: 'offboarding', updatedAt: new Date() }).where(eq(employees.id, targetEmployeeId));
    await logAudit({ req, action: 'OFFBOARDING_SUBMITTED', module: 'offboarding', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to submit offboarding request.' });
  }
});

coreHrRouter.put('/offboarding/:id', requireAuth, requirePermission('offboarding', 'canApprove'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, unknown>;
    const updates: Record<string, unknown> = { updatedAt: new Date() };

    if (typeof body.status === 'string') {
      updates.status = body.status;
      if (body.status === 'manager_approved') updates.managerApprovedBy = req.authUser!.email;
      if (body.status === 'hr_approved') updates.hrApprovedBy = req.authUser!.email;
    }
    if (typeof body.exitInterviewNotes === 'string') updates.exitInterviewNotes = body.exitInterviewNotes;
    if (typeof body.assetsReturned === 'boolean') updates.assetsReturned = body.assetsReturned;
    if (typeof body.accessRevoked === 'boolean') updates.accessRevoked = body.accessRevoked;
    if (typeof body.handoverCompleted === 'boolean') updates.handoverCompleted = body.handoverCompleted;
    if (typeof body.finalSettlementStatus === 'string') updates.finalSettlementStatus = body.finalSettlementStatus;

    const [updated] = await db.update(offboardingRecords).set(updates).where(eq(offboardingRecords.id, id)).returning();
    if (!updated) return res.status(404).json({ error: 'Offboarding record not found.' });

    if (updated.status === 'completed') {
      await db.update(employees).set({ status: 'inactive', updatedAt: new Date() }).where(eq(employees.id, updated.employeeId));
    }

    await logAudit({ req, action: 'OFFBOARDING_UPDATED', module: 'offboarding', resourceId: id, details: updates });
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: 'Failed to update offboarding clearance.' });
  }
});
