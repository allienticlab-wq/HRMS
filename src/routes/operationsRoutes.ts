import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  announcements,
  attendanceLogs,
  documents,
  employees,
  expenses,
  holidays,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  notifications,
  performanceReviews,
  shifts,
  supportTickets,
  tasks,
  trainingRecords,
} from '../db/schema.ts';
import { AuthRequest, logAudit, requireAuth, requirePermission } from '../middleware/auth.ts';
import { isAdminPortalRole } from '../lib/rbac.ts';
import {
  broadcastAnnouncementToOfficeEmails,
  broadcastHolidayToOfficeEmails,
  notifyEmployeeOfficeChange,
} from '../services/hrNotifications.ts';

export const operationsRouter = Router();

// Secure private storage directory outside dist/ and public/
const UPLOAD_ROOT = path.resolve(process.cwd(), 'storage', 'uploads');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_ROOT),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${safeExt}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Allowed: PDF, PNG, JPG, WEBP, TXT, CSV, DOCX, XLSX.'));
    }
  },
});

// ================= ATTENDANCE =================
operationsRouter.get('/attendance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    let rows = await db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.date), desc(attendanceLogs.createdAt)).limit(200);
    if (role === 'EMPLOYEE' && req.authUser!.employeeId) {
      rows = rows.filter((r) => r.employeeId === req.authUser!.employeeId);
    }
    const allEmps = await db.select().from(employees);
    const empMap = Object.fromEntries(allEmps.map((e) => [e.id, `${e.firstName} ${e.lastName} (${e.employeeCode})`]));
    return res.json(rows.map((r) => ({ ...r, employeeName: empMap[r.employeeId] || `Employee #${r.employeeId}` })));
  } catch {
    return res.status(500).json({ error: 'Failed to fetch attendance logs.' });
  }
});

operationsRouter.post('/attendance/check-in', requireAuth, async (req: AuthRequest, res) => {
  try {
    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(400).json({ error: 'No linked employee record for attendance.' });

    const today = new Date().toISOString().slice(0, 10);
    const existing = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.employeeId, empId), eq(attendanceLogs.date, today)))
      .limit(1);

    if (existing.length > 0) {
      return res.status(409).json({ error: 'Already checked in for today.', record: existing[0] });
    }

    const [emp] = await db.select().from(employees).where(eq(employees.id, empId)).limit(1);
    const [shift] = emp?.shiftId
      ? await db.select().from(shifts).where(eq(shifts.id, emp.shiftId)).limit(1)
      : [];

    const now = new Date();
    let lateMinutes = 0;
    if (shift) {
      const [sh, sm] = shift.startTime.split(':').map(Number);
      const shiftStart = new Date(now);
      shiftStart.setHours(sh, sm + shift.graceMinutes, 0, 0);
      if (now > shiftStart) {
        lateMinutes = Math.round((now.getTime() - shiftStart.getTime()) / 60000);
      }
    }

    const { locationConsent, lat, lng, address, notes } = req.body as {
      locationConsent?: boolean;
      lat?: number;
      lng?: number;
      address?: string;
      notes?: string;
    };

    const [created] = await db
      .insert(attendanceLogs)
      .values({
        employeeId: empId,
        date: today,
        shiftId: shift?.id ?? null,
        checkInAt: now,
        lateMinutes,
        status: lateMinutes > 0 ? 'late' : 'present',
        locationConsent: Boolean(locationConsent),
        checkInLat: locationConsent && typeof lat === 'number' ? lat : null,
        checkInLng: locationConsent && typeof lng === 'number' ? lng : null,
        checkInAddress: locationConsent && typeof address === 'string' ? address.slice(0, 200) : null,
        notes: typeof notes === 'string' ? notes.slice(0, 300) : null,
      })
      .returning();

    await logAudit({ req, action: 'ATTENDANCE_CHECK_IN', module: 'attendance', resourceId: created.id });
    return res.status(201).json(created);
  } catch (err) {
    console.error('Check-in error:', err);
    return res.status(500).json({ error: 'Check-in failed.' });
  }
});

operationsRouter.post('/attendance/check-out', requireAuth, async (req: AuthRequest, res) => {
  try {
    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(400).json({ error: 'No linked employee record.' });
    const today = new Date().toISOString().slice(0, 10);

    const [existing] = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.employeeId, empId), eq(attendanceLogs.date, today)))
      .limit(1);

    if (!existing || !existing.checkInAt) {
      return res.status(400).json({ error: 'Check in first before checking out.' });
    }

    const now = new Date();
    const workMinutes = Math.max(1, Math.round((now.getTime() - new Date(existing.checkInAt).getTime()) / 60000));
    const standardMinutes = 480;
    const overtimeMinutes = Math.max(0, workMinutes - 540);
    const earlyDepartureMinutes = Math.max(0, standardMinutes - workMinutes);

    const [updated] = await db
      .update(attendanceLogs)
      .set({
        checkOutAt: now,
        workMinutes,
        overtimeMinutes,
        earlyDepartureMinutes,
      })
      .where(eq(attendanceLogs.id, existing.id))
      .returning();

    await logAudit({ req, action: 'ATTENDANCE_CHECK_OUT', module: 'attendance', resourceId: updated.id });
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: 'Check-out failed.' });
  }
});

operationsRouter.post('/attendance/:id/correction', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 4) return res.status(400).json({ error: 'Provide a clear correction reason.' });
    const [updated] = await db
      .update(attendanceLogs)
      .set({ correctionRequested: true, correctionReason: reason, correctionStatus: 'pending' })
      .where(eq(attendanceLogs.id, id))
      .returning();
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: 'Failed to submit attendance correction.' });
  }
});

operationsRouter.post('/attendance/:id/approve-correction', requireAuth, requirePermission('attendance', 'canApprove'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const [updated] = await db
      .update(attendanceLogs)
      .set({
        correctionStatus: decision,
        approvedBy: req.authUser!.email,
        status: decision === 'approved' ? 'present' : undefined,
      })
      .where(eq(attendanceLogs.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Attendance log not found.' });

    await logAudit({ req, action: `ATTENDANCE_CORRECTION_${decision.toUpperCase()}`, module: 'attendance', resourceId: id });

    const [emp] = await db.select().from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    const emailDelivery = emp
      ? await notifyEmployeeOfficeChange({
          employee: emp,
          eyebrow: 'Attendance Update',
          title: `Attendance Correction ${decision === 'approved' ? 'Approved' : 'Rejected'} (${updated.date})`,
          summary: `Your attendance regularization request for ${updated.date} was ${decision} by ${req.authUser!.fullName}.`,
          changes: [
            { label: 'Date', value: updated.date },
            { label: 'Decision', value: decision.toUpperCase() },
            { label: 'Reviewed By', value: req.authUser!.fullName },
          ],
          inAppType: decision === 'approved' ? 'success' : 'alert',
        })
      : null;

    return res.json({ ...updated, emailDelivery });
  } catch {
    return res.status(500).json({ error: 'Failed to process correction.' });
  }
});

// ================= LEAVES & HOLIDAYS =================
operationsRouter.get('/leaves/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const empId = req.authUser!.employeeId;

    const [typesList, holidayList, allEmps] = await Promise.all([
      db.select().from(leaveTypes).orderBy(leaveTypes.name),
      db.select().from(holidays).orderBy(holidays.date),
      db.select().from(employees),
    ]);

    const empMap = Object.fromEntries(allEmps.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
    const typeMap = Object.fromEntries(typesList.map((t) => [t.id, t.name]));

    let requests = await db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt));
    if (role === 'EMPLOYEE' && empId) {
      requests = requests.filter((r) => r.employeeId === empId);
    }

    const balances = empId
      ? await db
          .select({
            id: leaveBalances.id,
            leaveTypeId: leaveBalances.leaveTypeId,
            allocated: leaveBalances.allocated,
            used: leaveBalances.used,
            pending: leaveBalances.pending,
            carryForward: leaveBalances.carryForward,
            leaveTypeName: leaveTypes.name,
            leaveTypeCode: leaveTypes.code,
          })
          .from(leaveBalances)
          .innerJoin(leaveTypes, eq(leaveBalances.leaveTypeId, leaveTypes.id))
          .where(eq(leaveBalances.employeeId, empId))
      : [];

    return res.json({
      leaveTypes: typesList,
      holidays: holidayList,
      balances,
      requests: requests.map((r) => ({
        ...r,
        employeeName: empMap[r.employeeId] || `Employee #${r.employeeId}`,
        leaveTypeName: typeMap[r.leaveTypeId] || 'Leave',
      })),
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load leave overview.' });
  }
});

operationsRouter.post('/leaves/types', requireAuth, requirePermission('leaves', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2).max(12),
      annualQuota: z.number().min(0).max(120),
      carryForwardMax: z.number().min(0).max(60).default(0),
      isPaid: z.boolean().default(true),
      accrualType: z.enum(['annual', 'monthly', 'earned']).default('annual'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid leave category details.' });
    const [created] = await db.insert(leaveTypes).values({ ...parsed.data, code: parsed.data.code.toUpperCase() }).returning();
    await logAudit({ req, action: 'LEAVE_TYPE_CREATED', module: 'leaves', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(400).json({ error: 'Leave category name or code already exists.' });
  }
});

operationsRouter.post('/leaves/requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(400).json({ error: 'No linked employee record.' });

    const schema = z.object({
      leaveTypeId: z.number().int(),
      startDate: z.string().min(8),
      endDate: z.string().min(8),
      days: z.number().positive().max(60),
      reason: z.string().min(4).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide valid dates, days, and reason.' });

    const [created] = await db
      .insert(leaveRequests)
      .values({
        employeeId: empId,
        leaveTypeId: parsed.data.leaveTypeId,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        days: parsed.data.days,
        reason: parsed.data.reason,
        status: 'pending_manager',
      })
      .returning();

    await db
      .update(leaveBalances)
      .set({ pending: sql`${leaveBalances.pending} + ${parsed.data.days}`, updatedAt: new Date() })
      .where(and(eq(leaveBalances.employeeId, empId), eq(leaveBalances.leaveTypeId, parsed.data.leaveTypeId)));

    await logAudit({ req, action: 'LEAVE_APPLIED', module: 'leaves', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to submit leave application.' });
  }
});

operationsRouter.post('/leaves/requests/:id/decision', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { decision, rejectionReason } = req.body as { decision: 'approve' | 'reject' | 'cancel'; rejectionReason?: string };
    const [lr] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
    if (!lr) return res.status(404).json({ error: 'Leave request not found.' });

    const role = req.authUser!.role;
    if (decision === 'cancel') {
      if (lr.employeeId !== req.authUser!.employeeId && !isAdminPortalRole(role)) {
        return res.status(403).json({ error: 'Not authorized to cancel this request.' });
      }
      const [updated] = await db.update(leaveRequests).set({ status: 'cancelled' }).where(eq(leaveRequests.id, id)).returning();
      return res.json(updated);
    }

    if (!['SUPER_ADMIN', 'HR_ADMIN', 'HR_EXECUTIVE', 'DEPT_HEAD', 'MANAGER'].includes(role)) {
      return res.status(403).json({ error: 'Not authorized to approve or reject leave requests.' });
    }

    const [targetEmp] = await db.select().from(employees).where(eq(employees.id, lr.employeeId)).limit(1);
    const [lt] = await db.select().from(leaveTypes).where(eq(leaveTypes.id, lr.leaveTypeId)).limit(1);
    const leaveLabel = lt?.name || 'Leave';

    if (decision === 'reject') {
      const [updated] = await db
        .update(leaveRequests)
        .set({ status: 'rejected', rejectionReason: rejectionReason || 'Declined by approver' })
        .where(eq(leaveRequests.id, id))
        .returning();
      await db
        .update(leaveBalances)
        .set({ pending: sql`GREATEST(0, ${leaveBalances.pending} - ${lr.days})` })
        .where(and(eq(leaveBalances.employeeId, lr.employeeId), eq(leaveBalances.leaveTypeId, lr.leaveTypeId)));
      await logAudit({ req, action: 'LEAVE_REJECTED', module: 'leaves', resourceId: id });

      const emailDelivery = targetEmp
        ? await notifyEmployeeOfficeChange({
            employee: targetEmp,
            eyebrow: 'Leave Request Update',
            title: `${leaveLabel} Request Rejected (${lr.startDate} to ${lr.endDate})`,
            summary: `Your ${leaveLabel} request was declined by ${req.authUser!.fullName}.`,
            changes: [
              { label: 'Leave Type', value: leaveLabel },
              { label: 'Dates', value: `${lr.startDate} to ${lr.endDate} (${lr.days} day(s))` },
              { label: 'Status', value: 'REJECTED' },
              ...(updated.rejectionReason ? [{ label: 'Remarks', value: updated.rejectionReason }] : []),
            ],
            inAppType: 'alert',
          })
        : null;

      return res.json({ ...updated, emailDelivery });
    }

    // Multi-level approval: Manager moves pending_manager -> pending_hr; HR/Super Admin approves directly
    const isFinalHrApprover = ['SUPER_ADMIN', 'HR_ADMIN'].includes(role) || lr.status === 'pending_hr';
    const nextStatus = isFinalHrApprover ? 'approved' : 'pending_hr';

    const [updated] = await db
      .update(leaveRequests)
      .set({
        status: nextStatus,
        managerApprovedBy: lr.managerApprovedBy || req.authUser!.email,
        managerApprovedAt: lr.managerApprovedAt || new Date(),
        hrApprovedBy: isFinalHrApprover ? req.authUser!.email : lr.hrApprovedBy,
        hrApprovedAt: isFinalHrApprover ? new Date() : lr.hrApprovedAt,
      })
      .where(eq(leaveRequests.id, id))
      .returning();

    if (nextStatus === 'approved') {
      await db
        .update(leaveBalances)
        .set({
          used: sql`${leaveBalances.used} + ${lr.days}`,
          pending: sql`GREATEST(0, ${leaveBalances.pending} - ${lr.days})`,
          updatedAt: new Date(),
        })
        .where(and(eq(leaveBalances.employeeId, lr.employeeId), eq(leaveBalances.leaveTypeId, lr.leaveTypeId)));
    }

    await logAudit({ req, action: `LEAVE_${nextStatus.toUpperCase()}`, module: 'leaves', resourceId: id });

    const emailDelivery = targetEmp
      ? await notifyEmployeeOfficeChange({
          employee: targetEmp,
          eyebrow: 'Leave Request Update',
          title:
            nextStatus === 'approved'
              ? `${leaveLabel} Request Approved (${lr.startDate} to ${lr.endDate})`
              : `${leaveLabel} Approved by Manager — Pending HR Review`,
          summary:
            nextStatus === 'approved'
              ? `Your ${leaveLabel} request has been approved by ${req.authUser!.fullName}.`
              : `Your ${leaveLabel} request has been approved by ${req.authUser!.fullName} and forwarded to HR for final approval.`,
          changes: [
            { label: 'Leave Type', value: leaveLabel },
            { label: 'Dates', value: `${lr.startDate} to ${lr.endDate} (${lr.days} day(s))` },
            { label: 'Status', value: nextStatus.replace('_', ' ').toUpperCase() },
          ],
          inAppType: nextStatus === 'approved' ? 'success' : 'info',
        })
      : null;

    return res.json({ ...updated, emailDelivery });
  } catch {
    return res.status(500).json({ error: 'Failed to process leave decision.' });
  }
});

operationsRouter.post('/leaves/holidays', requireAuth, requirePermission('leaves', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      date: z.string().min(8),
      type: z.enum(['national', 'regional', 'optional']).default('national'),
      sendEmail: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Holiday name and date required.' });
    const year = Number(parsed.data.date.slice(0, 4)) || new Date().getFullYear();
    const [created] = await db
      .insert(holidays)
      .values({ name: parsed.data.name, date: parsed.data.date, type: parsed.data.type, year })
      .returning();

    const emailDelivery = parsed.data.sendEmail
      ? await broadcastHolidayToOfficeEmails({
          name: created.name,
          date: created.date,
          type: created.type,
          publishedBy: `${req.authUser!.fullName} (${req.authUser!.role})`,
        })
      : null;

    return res.status(201).json({ ...created, emailDelivery });
  } catch {
    return res.status(500).json({ error: 'Failed to add holiday.' });
  }
});

// ================= EXPENSES & REIMBURSEMENTS =================
operationsRouter.get('/expenses', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(expenses).orderBy(desc(expenses.createdAt));
    if (req.authUser!.role === 'EMPLOYEE' && req.authUser!.employeeId) {
      rows = rows.filter((e) => e.employeeId === req.authUser!.employeeId);
    }
    const allEmps = await db.select().from(employees);
    const empMap = Object.fromEntries(allEmps.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
    return res.json(rows.map((r) => ({ ...r, employeeName: empMap[r.employeeId] || `Employee #${r.employeeId}` })));
  } catch {
    return res.status(500).json({ error: 'Failed to fetch expenses.' });
  }
});

operationsRouter.post('/expenses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(400).json({ error: 'No linked employee record.' });
    const schema = z.object({
      category: z.string().min(2),
      title: z.string().min(3),
      description: z.string().min(4),
      amount: z.number().positive(),
      expenseDate: z.string().min(8),
      receiptDocumentId: z.number().int().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter valid expense title, amount, date, and description.' });

    const [created] = await db
      .insert(expenses)
      .values({ ...parsed.data, employeeId: empId, status: 'submitted' })
      .returning();
    await logAudit({ req, action: 'EXPENSE_SUBMITTED', module: 'expenses', resourceId: created.id, details: { amount: created.amount } });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to submit expense.' });
  }
});

operationsRouter.post('/expenses/:id/decision', requireAuth, requirePermission('expenses', 'canApprove'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { action, rejectionReason } = req.body as { action: 'manager_approve' | 'finance_approve' | 'reimburse' | 'reject'; rejectionReason?: string };
    const updates: Record<string, unknown> = {};
    if (action === 'manager_approve') {
      updates.status = 'manager_approved';
      updates.managerApprovedBy = req.authUser!.email;
    } else if (action === 'finance_approve') {
      updates.status = 'finance_approved';
      updates.financeApprovedBy = req.authUser!.email;
    } else if (action === 'reimburse') {
      updates.status = 'reimbursed';
      updates.financeApprovedBy = req.authUser!.email;
      updates.reimbursedAt = new Date();
    } else if (action === 'reject') {
      updates.status = 'rejected';
      updates.rejectionReason = rejectionReason || 'Rejected during review';
    } else {
      return res.status(400).json({ error: 'Invalid expense action.' });
    }
    const [updated] = await db.update(expenses).set(updates).where(eq(expenses.id, id)).returning();
    if (!updated) return res.status(404).json({ error: 'Expense claim not found.' });
    await logAudit({ req, action: `EXPENSE_${action.toUpperCase()}`, module: 'expenses', resourceId: id });

    const [emp] = await db.select().from(employees).where(eq(employees.id, updated.employeeId)).limit(1);
    const statusLabel = updated.status.replace(/_/g, ' ').toUpperCase();
    const emailDelivery = emp
      ? await notifyEmployeeOfficeChange({
          employee: emp,
          eyebrow: 'Expense Reimbursement Update',
          title: `Expense Claim ${statusLabel}: ${updated.title}`,
          summary: `Your expense claim "${updated.title}" has been updated to ${statusLabel} by ${req.authUser!.fullName}.`,
          changes: [
            { label: 'Claim Title', value: updated.title },
            { label: 'Amount', value: `${updated.currency} ${updated.amount}` },
            { label: 'Status', value: statusLabel },
            ...(updated.rejectionReason ? [{ label: 'Remarks', value: updated.rejectionReason }] : []),
          ],
          inAppType: action === 'reject' ? 'alert' : 'success',
        })
      : null;

    return res.json({ ...updated, emailDelivery });
  } catch {
    return res.status(500).json({ error: 'Failed to update expense.' });
  }
});

// ================= PRIVATE DOCUMENT MANAGEMENT =================
operationsRouter.get('/documents', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const empId = req.authUser!.employeeId;
    let rows = await db.select().from(documents).orderBy(desc(documents.createdAt));
    if (role === 'EMPLOYEE') {
      rows = rows.filter((d) => d.visibility === 'company' || d.employeeId === empId);
    }
    return res.json(rows.map((d) => ({ ...d, storedPath: undefined })));
  } catch {
    return res.status(500).json({ error: 'Failed to fetch documents.' });
  }
});

operationsRouter.post('/documents/upload', requireAuth, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Please select a valid file (max 10 MB).' });
    const title = String(req.body?.title || req.file.originalname).slice(0, 160);
    const category = String(req.body?.category || 'Other').slice(0, 60);
    const visibility = ['private', 'hr_only', 'company'].includes(String(req.body?.visibility))
      ? String(req.body.visibility)
      : 'private';
    const targetEmpId =
      isAdminPortalRole(req.authUser!.role) && req.body?.employeeId
        ? Number(req.body.employeeId)
        : req.authUser!.employeeId;

    const [created] = await db
      .insert(documents)
      .values({
        employeeId: targetEmpId || null,
        category,
        title,
        fileName: req.file.originalname,
        storedPath: req.file.filename,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        visibility,
        isEncrypted: true,
        uploadedBy: req.authUser!.email,
      })
      .returning();

    await logAudit({ req, action: 'DOCUMENT_UPLOADED', module: 'documents', resourceId: created.id, details: { category, fileName: created.fileName } });
    return res.status(201).json({ ...created, storedPath: undefined });
  } catch (err) {
    console.error('Upload error:', err);
    return res.status(500).json({ error: 'Document upload failed.' });
  }
});

operationsRouter.get('/documents/:id/download', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const role = req.authUser!.role;
    const isOwner = doc.employeeId && doc.employeeId === req.authUser!.employeeId;
    if (doc.visibility !== 'company' && !isOwner && !isAdminPortalRole(role)) {
      return res.status(403).json({ error: 'You do not have permission to download this private document.' });
    }

    // Strict path confinement check
    const resolved = path.resolve(UPLOAD_ROOT, path.basename(doc.storedPath));
    if (!resolved.startsWith(UPLOAD_ROOT + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Stored document file is unavailable.' });
    }

    await db
      .update(documents)
      .set({ downloadCount: sql`${documents.downloadCount} + 1` })
      .where(eq(documents.id, id));
    await logAudit({ req, action: 'DOCUMENT_DOWNLOADED', module: 'documents', resourceId: id });

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${doc.fileName.replace(/["\r\n]/g, '')}"`);
    return fs.createReadStream(resolved).pipe(res);
  } catch {
    return res.status(500).json({ error: 'Document download failed.' });
  }
});

// ================= PERFORMANCE & TRAINING =================
operationsRouter.get('/performance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const empId = req.authUser!.employeeId;
    let reviews = await db.select().from(performanceReviews).orderBy(desc(performanceReviews.createdAt));
    let trainings = await db.select().from(trainingRecords).orderBy(desc(trainingRecords.createdAt));
    if (role === 'EMPLOYEE' && empId) {
      reviews = reviews.filter((r) => r.employeeId === empId);
      trainings = trainings.filter((t) => t.employeeId === empId);
    }
    const allEmps = await db.select().from(employees);
    const empMap = Object.fromEntries(allEmps.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
    return res.json({
      reviews: reviews.map((r) => ({ ...r, employeeName: empMap[r.employeeId] || `Employee #${r.employeeId}` })),
      trainings: trainings.map((t) => ({ ...t, employeeName: empMap[t.employeeId] || `Employee #${t.employeeId}` })),
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load performance & training records.' });
  }
});

operationsRouter.post('/performance/reviews', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int(),
      cycleName: z.string().min(2),
      cycleType: z.enum(['quarterly', 'annual']).default('quarterly'),
      selfAssessment: z.string().optional(),
      managerFeedback: z.string().optional(),
      selfRating: z.number().min(1).max(5).nullable().optional(),
      managerRating: z.number().min(1).max(5).nullable().optional(),
      developmentPlan: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid review details.' });
    const [created] = await db
      .insert(performanceReviews)
      .values({
        ...parsed.data,
        reviewerId: req.authUser!.employeeId,
        status: parsed.data.managerFeedback ? 'manager_reviewed' : 'draft',
      })
      .returning();
    await logAudit({ req, action: 'PERFORMANCE_REVIEW_CREATED', module: 'performance', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to create review.' });
  }
});

operationsRouter.put('/performance/reviews/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, unknown>;
    const [updated] = await db
      .update(performanceReviews)
      .set({
        selfAssessment: typeof body.selfAssessment === 'string' ? body.selfAssessment : undefined,
        managerFeedback: typeof body.managerFeedback === 'string' ? body.managerFeedback : undefined,
        selfRating: typeof body.selfRating === 'number' ? body.selfRating : undefined,
        managerRating: typeof body.managerRating === 'number' ? body.managerRating : undefined,
        finalRating: typeof body.finalRating === 'number' ? body.finalRating : undefined,
        developmentPlan: typeof body.developmentPlan === 'string' ? body.developmentPlan : undefined,
        status: typeof body.status === 'string' ? body.status : undefined,
        updatedAt: new Date(),
      })
      .where(eq(performanceReviews.id, id))
      .returning();
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: 'Failed to update review.' });
  }
});

operationsRouter.post('/performance/training', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.number().int().optional(),
      programName: z.string().min(2),
      provider: z.string().min(2),
      category: z.string().min(2),
      status: z.enum(['enrolled', 'in_progress', 'completed', 'certified']).default('enrolled'),
      certificateId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Program name, provider, and category are required.' });
    const targetEmpId = parsed.data.employeeId || req.authUser!.employeeId;
    if (!targetEmpId) return res.status(400).json({ error: 'Employee ID is required.' });
    const [created] = await db.insert(trainingRecords).values({ ...parsed.data, employeeId: targetEmpId }).returning();
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to add training record.' });
  }
});

// ================= TASKS & PROJECTS =================
operationsRouter.get('/tasks', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(tasks).orderBy(desc(tasks.createdAt));
    if (req.authUser!.role === 'EMPLOYEE' && req.authUser!.employeeId) {
      rows = rows.filter((t) => t.assigneeEmployeeId === req.authUser!.employeeId);
    }
    const allEmps = await db.select().from(employees);
    const empMap = Object.fromEntries(allEmps.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
    return res.json(
      rows.map((t) => ({
        ...t,
        assigneeName: t.assigneeEmployeeId ? empMap[t.assigneeEmployeeId] || 'Unassigned' : 'Unassigned',
      }))
    );
  } catch {
    return res.status(500).json({ error: 'Failed to load tasks.' });
  }
});

operationsRouter.post('/tasks', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(2),
      description: z.string().optional(),
      projectName: z.string().default('General Operations'),
      assigneeEmployeeId: z.number().int().nullable().optional(),
      departmentId: z.number().int().nullable().optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      dueDate: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Task title is required.' });
    const [created] = await db
      .insert(tasks)
      .values({ ...parsed.data, createdByUserId: req.authUser!.id })
      .returning();
    await logAudit({ req, action: 'TASK_CREATED', module: 'tasks', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to create task.' });
  }
});

operationsRouter.put('/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { status, priority, commentText } = req.body as { status?: string; priority?: string; commentText?: string };
    const [existing] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });

    const nextComments = commentText
      ? [...(existing.comments || []), { author: req.authUser!.fullName, text: commentText, at: new Date().toISOString() }]
      : existing.comments;

    const [updated] = await db
      .update(tasks)
      .set({
        status: status || existing.status,
        priority: priority || existing.priority,
        comments: nextComments,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, id))
      .returning();
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: 'Failed to update task.' });
  }
});

// ================= COMMUNICATION, ANNOUNCEMENTS, TICKETS & NOTIFICATIONS =================
operationsRouter.get('/announcements', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(announcements).orderBy(desc(announcements.pinned), desc(announcements.createdAt));
    return res.json(rows);
  } catch {
    return res.status(500).json({ error: 'Failed to load announcements.' });
  }
});

operationsRouter.post('/announcements', requireAuth, requirePermission('communication', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(3).max(200),
      content: z.string().min(5).max(5000),
      category: z.enum(['company', 'department', 'policy', 'hr']).default('company'),
      departmentId: z.number().int().nullable().optional(),
      pinned: z.boolean().default(false),
      sendEmail: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Title and content are required.' });

    const publishedBy = `${req.authUser!.fullName} (${req.authUser!.role})`;
    const targetDeptId = parsed.data.category === 'department' ? (parsed.data.departmentId ?? null) : null;

    const [created] = await db
      .insert(announcements)
      .values({
        title: parsed.data.title.trim(),
        content: parsed.data.content.trim(),
        category: parsed.data.category,
        departmentId: targetDeptId,
        pinned: parsed.data.pinned,
        publishedBy,
      })
      .returning();

    const emailDelivery = parsed.data.sendEmail
      ? await broadcastAnnouncementToOfficeEmails({
          title: created.title,
          content: created.content,
          category: created.category,
          departmentId: created.departmentId,
          publishedBy: created.publishedBy,
          pinned: created.pinned,
        })
      : null;

    await logAudit({
      req,
      action: 'ANNOUNCEMENT_PUBLISHED',
      module: 'communication',
      resourceId: created.id,
      details: {
        category: created.category,
        departmentId: created.departmentId,
        emailSentCount: emailDelivery?.sent ?? 0,
        emailStatus: emailDelivery?.status ?? 'skipped',
      },
    });
    return res.status(201).json({ ...created, emailDelivery });
  } catch (err) {
    console.error('Publish announcement error:', err);
    return res.status(500).json({ error: 'Failed to publish announcement.' });
  }
});

operationsRouter.post('/announcements/:id/notify', requireAuth, requirePermission('communication', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid announcement ID.' });

    const [ann] = await db.select().from(announcements).where(eq(announcements.id, id)).limit(1);
    if (!ann) return res.status(404).json({ error: 'Announcement not found.' });

    const emailDelivery = await broadcastAnnouncementToOfficeEmails({
      title: ann.title,
      content: ann.content,
      category: ann.category,
      departmentId: ann.departmentId,
      publishedBy: ann.publishedBy,
      pinned: ann.pinned,
    });

    await logAudit({
      req,
      action: 'ANNOUNCEMENT_EMAILED',
      module: 'communication',
      resourceId: ann.id,
      details: { emailSentCount: emailDelivery.sent, emailStatus: emailDelivery.status },
    });

    return res.json({ announcementId: ann.id, emailDelivery });
  } catch (err) {
    console.error('Announcement email broadcast error:', err);
    return res.status(500).json({ error: 'Failed to email announcement to employees.' });
  }
});

operationsRouter.get('/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt));
    if (req.authUser!.role === 'EMPLOYEE' && req.authUser!.employeeId) {
      rows = rows.filter((t) => t.employeeId === req.authUser!.employeeId);
    }
    const empIds = Array.from(new Set(rows.map((r) => r.employeeId)));
    const empRows = empIds.length ? await db.select().from(employees).where(inArray(employees.id, empIds)) : [];
    const empMap = Object.fromEntries(empRows.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
    return res.json(rows.map((t) => ({ ...t, employeeName: empMap[t.employeeId] || `Employee #${t.employeeId}` })));
  } catch {
    return res.status(500).json({ error: 'Failed to load tickets.' });
  }
});

operationsRouter.post('/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const empId = req.authUser!.employeeId;
    if (!empId) return res.status(400).json({ error: 'No linked employee record.' });
    const schema = z.object({
      category: z.string().min(2),
      subject: z.string().min(3),
      description: z.string().min(5),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Category, subject, and description are required.' });

    const ticketNumber = `TKT-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
    const [created] = await db
      .insert(supportTickets)
      .values({
        ticketNumber,
        employeeId: empId,
        ...parsed.data,
        messages: [{ sender: req.authUser!.fullName, role: req.authUser!.role, text: parsed.data.description, at: new Date().toISOString() }],
      })
      .returning();

    await logAudit({ req, action: 'TICKET_CREATED', module: 'tickets', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to create ticket.' });
  }
});

operationsRouter.post('/tickets/:id/reply', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { message, status } = req.body as { message?: string; status?: string };
    const [existing] = await db.select().from(supportTickets).where(eq(supportTickets.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Ticket not found.' });

    const messages = message
      ? [...(existing.messages || []), { sender: req.authUser!.fullName, role: req.authUser!.role, text: message, at: new Date().toISOString() }]
      : existing.messages;

    const [updated] = await db
      .update(supportTickets)
      .set({
        messages,
        status: status || existing.status,
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, id))
      .returning();

    // Notify employee's Corporate / Office Email ID when HR/Admin updates or replies to their ticket
    let emailDelivery = null;
    if (req.authUser!.employeeId !== existing.employeeId) {
      const [emp] = await db.select().from(employees).where(eq(employees.id, existing.employeeId)).limit(1);
      if (emp) {
        emailDelivery = await notifyEmployeeOfficeChange({
          employee: emp,
          eyebrow: 'HR / IT Support Ticket Update',
          title: `Ticket ${updated.ticketNumber}: ${updated.subject}`,
          summary: message
            ? `${req.authUser!.fullName} replied to your support ticket: "${message.slice(0, 240)}"`
            : `Your support ticket status was updated to ${updated.status.replace('_', ' ').toUpperCase()} by ${req.authUser!.fullName}.`,
          changes: [
            { label: 'Ticket Number', value: updated.ticketNumber },
            { label: 'Status', value: updated.status.replace('_', ' ').toUpperCase() },
            { label: 'Updated By', value: req.authUser!.fullName },
          ],
          inAppType: updated.status === 'resolved' ? 'success' : 'info',
        });
      }
    }

    return res.json({ ...updated, emailDelivery });
  } catch {
    return res.status(500).json({ error: 'Failed to update ticket.' });
  }
});

operationsRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
    return res.json(rows);
  } catch {
    return res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

operationsRouter.post('/notifications/mark-read', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, req.authUser!.id));
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});
