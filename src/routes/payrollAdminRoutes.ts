import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  attendanceLogs,
  auditLogs,
  departments,
  employees,
  expenses,
  leaveRequests,
  offboardingRecords,
  onboardingRecords,
  payrollRecords,
  performanceReviews,
  rolePermissions,
  systemSettings,
  users,
  zohoIntegration,
  zohoSyncLogs,
} from '../db/schema.ts';
import { generateOpaqueToken, hashPassword } from '../lib/crypto.ts';
import { AuthRequest, logAudit, requireAuth, requirePermission } from '../middleware/auth.ts';
import { ROLES, RoleCode } from '../lib/rbac.ts';
import {
  buildZohoAuthUrl,
  exchangeZohoAuthCode,
  getZohoConfigRow,
  getZohoEnvConfig,
  isAllowedZohoOrigin,
  runZohoSync,
} from '../services/zohoPayroll.ts';
import { getSmtpStatus, saveSmtpConfig, sendTransactionalEmail } from '../services/mailer.ts';
import { getCpaasStatus, saveCpaasConfig, sendCpaasMessage } from '../services/cpaas.ts';
import { getWhitelabelConfig, saveWhitelabelConfig } from '../services/whitelabel.ts';
import { openApiSpec } from '../services/openapi.ts';

export const payrollAdminRouter = Router();

// Temporary in-memory OAuth CSRF state map (expires in 10 minutes)
const zohoStateMap = new Map<string, { redirectUri: string; expiresAt: number }>();

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return 'No records found\n';
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return lines.join('\n') + '\n';
}

// ================= PAYROLL & ZOHO PAYROLL INTEGRATION =================
payrollAdminRouter.get('/payroll/records', requireAuth, async (req: AuthRequest, res) => {
  try {
    const role = req.authUser!.role;
    const empId = req.authUser!.employeeId;
    let rows = await db.select().from(payrollRecords).orderBy(desc(payrollRecords.year), desc(payrollRecords.month));
    if (role === 'EMPLOYEE' && empId) {
      rows = rows.filter((r) => r.employeeId === empId);
    }
    const allEmps = await db.select().from(employees);
    const empMap = Object.fromEntries(allEmps.map((e) => [e.id, `${e.firstName} ${e.lastName} (${e.employeeCode})`]));
    const zohoRow = await getZohoConfigRow();
    return res.json({
      primaryEngine: 'Zoho Payroll',
      zohoStatus: zohoRow.status,
      allowLocalPayrollOverride: zohoRow.allowLocalPayrollOverride,
      records: rows.map((r) => ({ ...r, employeeName: empMap[r.employeeId] || `Employee #${r.employeeId}` })),
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load payroll records.' });
  }
});

payrollAdminRouter.post('/payroll/staging', requireAuth, requirePermission('payroll', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const zohoRow = await getZohoConfigRow();
    if (!zohoRow.allowLocalPayrollOverride) {
      return res.status(403).json({
        error:
          'Zoho Payroll is enforced as the primary payroll engine. Enable "Allow Local Staging Records" in Super Admin Payroll Settings only if explicitly approved.',
      });
    }

    const schema = z.object({
      employeeId: z.number().int(),
      payPeriod: z.string().regex(/^\d{4}-\d{2}$/),
      grossSalary: z.number().int().positive(),
      deductions: z.number().int().nonnegative().default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid staging salary details.' });

    const [year, month] = parsed.data.payPeriod.split('-').map(Number);
    const netSalary = Math.max(0, parsed.data.grossSalary - parsed.data.deductions);

    const [created] = await db
      .insert(payrollRecords)
      .values({
        employeeId: parsed.data.employeeId,
        payPeriod: parsed.data.payPeriod,
        year,
        month,
        grossSalary: parsed.data.grossSalary,
        deductions: parsed.data.deductions,
        netSalary,
        source: 'local_staging',
        status: 'pending_zoho_sync',
      })
      .returning();

    await logAudit({ req, action: 'PAYROLL_STAGING_CREATED', module: 'payroll', resourceId: created.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: 'Failed to create staging record.' });
  }
});

payrollAdminRouter.get('/integrations/zoho/status', requireAuth, requirePermission('zoho_payroll', 'canView'), async (_req, res) => {
  try {
    const row = await getZohoConfigRow();
    const env = getZohoEnvConfig();
    const logs = await db.select().from(zohoSyncLogs).orderBy(desc(zohoSyncLogs.createdAt)).limit(25);
    const allEmps = await db.select().from(employees);

    return res.json({
      status: row.status,
      isEnvConfigured: env.isEnvConfigured,
      orgId: row.orgId || env.orgId || '',
      accountsDomain: row.accountsDomain,
      apiDomain: row.apiDomain,
      callbackUrl: env.callbackUrl,
      syncSchedule: row.syncSchedule,
      allowLocalPayrollOverride: row.allowLocalPayrollOverride,
      lastSyncAt: row.lastSyncAt,
      lastError: row.lastError,
      departmentMappings: row.departmentMappings,
      designationMappings: row.designationMappings,
      mappedEmployeeCount: allEmps.filter((e) => Boolean(e.zohoEmployeeId)).length,
      totalEmployeeCount: allEmps.length,
      logs,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load Zoho Payroll integration status.' });
  }
});

payrollAdminRouter.put('/integrations/zoho/config', requireAuth, requirePermission('zoho_payroll', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const row = await getZohoConfigRow();
    const body = req.body as Record<string, unknown>;
    const updates: Record<string, unknown> = { updatedAt: new Date() };

    if (typeof body.orgId === 'string') updates.orgId = body.orgId.trim() || null;
    if (typeof body.accountsDomain === 'string' && isAllowedZohoOrigin(body.accountsDomain)) {
      updates.accountsDomain = body.accountsDomain;
    }
    if (typeof body.apiDomain === 'string' && isAllowedZohoOrigin(body.apiDomain)) {
      updates.apiDomain = body.apiDomain;
    }
    if (typeof body.syncSchedule === 'string' && ['manual', 'hourly', 'daily', 'weekly'].includes(body.syncSchedule)) {
      updates.syncSchedule = body.syncSchedule;
    }
    if (typeof body.allowLocalPayrollOverride === 'boolean') {
      updates.allowLocalPayrollOverride = body.allowLocalPayrollOverride;
    }
    if (body.departmentMappings && typeof body.departmentMappings === 'object') {
      updates.departmentMappings = body.departmentMappings;
    }
    if (body.designationMappings && typeof body.designationMappings === 'object') {
      updates.designationMappings = body.designationMappings;
    }

    const [updated] = await db.update(zohoIntegration).set(updates).where(eq(zohoIntegration.id, row.id)).returning();
    await logAudit({ req, action: 'ZOHO_CONFIG_UPDATED', module: 'zoho_payroll', details: { syncSchedule: updated.syncSchedule, allowLocalPayrollOverride: updated.allowLocalPayrollOverride } });
    return res.json({ ...updated, accessTokenEnc: undefined, refreshTokenEnc: undefined });
  } catch {
    return res.status(500).json({ error: 'Failed to update Zoho configuration.' });
  }
});

payrollAdminRouter.get('/integrations/zoho/auth-url', requireAuth, requirePermission('zoho_payroll', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const env = getZohoEnvConfig();
    if (!env.isEnvConfigured) {
      return res.status(400).json({
        error: 'Zoho OAuth credentials (ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET) are not set in server environment secrets.',
        callbackUrl: env.callbackUrl,
      });
    }
    const state = generateOpaqueToken(16);
    const redirectUri = env.callbackUrl;
    zohoStateMap.set(state, { redirectUri, expiresAt: Date.now() + 10 * 60 * 1000 });
    const url = await buildZohoAuthUrl(state, redirectUri);
    await logAudit({ req, action: 'ZOHO_OAUTH_INITIATED', module: 'zoho_payroll' });
    return res.json({ url, callbackUrl: redirectUri });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to construct Zoho OAuth URL.' });
  }
});

const zohoCallbackHandler = async (req: any, res: any) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const errorParam = String(req.query.error || '');

  if (errorParam || !code) {
    return res.status(400).send(`
      <html><body>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'ZOHO_OAUTH_ERROR', error: ${JSON.stringify(errorParam || 'Authorization cancelled')} }, '*');
            window.close();
          }
        </script>
        <p>Zoho Payroll authorization was not completed. You may close this window.</p>
      </body></html>
    `);
  }

  const saved = zohoStateMap.get(state);
  zohoStateMap.delete(state);
  if (!saved || saved.expiresAt < Date.now()) {
    return res.status(400).send('<p>Invalid or expired OAuth state. Please restart Zoho authorization from Allientic HRMS.</p>');
  }

  try {
    await exchangeZohoAuthCode(code, saved.redirectUri);
    return res.send(`
      <html><body>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'ZOHO_OAUTH_SUCCESS' }, '*');
            window.close();
          } else {
            window.location.href = '/admin';
          }
        </script>
        <p>Zoho Payroll connected successfully. This window will close automatically.</p>
      </body></html>
    `);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Token exchange failed';
    return res.status(500).send(`
      <html><body>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'ZOHO_OAUTH_ERROR', error: ${JSON.stringify(msg)} }, '*');
            window.close();
          }
        </script>
        <p>Zoho Payroll connection failed: ${msg.replace(/</g, '&lt;')}</p>
      </body></html>
    `);
  }
};

payrollAdminRouter.get('/integrations/zoho/callback', zohoCallbackHandler);
payrollAdminRouter.get('/integrations/zoho/callback/', zohoCallbackHandler);

payrollAdminRouter.post('/integrations/zoho/sync', requireAuth, requirePermission('zoho_payroll', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const syncType = String(req.body?.syncType || 'full');
    const result = await runZohoSync(syncType, req.authUser!.email, 'manual');
    await logAudit({ req, action: 'ZOHO_SYNC_TRIGGERED', module: 'zoho_payroll', details: { syncType, status: result.status } });
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'Zoho synchronization encountered an error.' });
  }
});

payrollAdminRouter.post('/integrations/zoho/disconnect', requireAuth, requirePermission('zoho_payroll', 'canDelete'), async (req: AuthRequest, res) => {
  try {
    const row = await getZohoConfigRow();
    await db
      .update(zohoIntegration)
      .set({ accessTokenEnc: null, refreshTokenEnc: null, tokenExpiresAt: null, status: 'not_connected', lastError: null, updatedAt: new Date() })
      .where(eq(zohoIntegration.id, row.id));
    await logAudit({ req, action: 'ZOHO_DISCONNECTED', module: 'zoho_payroll' });
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to disconnect Zoho Payroll.' });
  }
});

// ================= ADVANCED REPORTING & CSV EXPORTS =================
payrollAdminRouter.get('/reports/:type/export', requireAuth, requirePermission('reports', 'canExport'), async (req: AuthRequest, res) => {
  try {
    const type = String(req.params.type);
    let rows: Array<Record<string, unknown>> = [];

    if (type === 'directory') {
      const emps = await db.select().from(employees).orderBy(employees.employeeCode);
      rows = emps.map((e) => ({
        EmployeeCode: e.employeeCode,
        Name: `${e.firstName} ${e.lastName}`,
        WorkEmail: e.workEmail,
        Phone: e.phone || '',
        EmploymentType: e.employmentType,
        Status: e.status,
        DateOfJoining: e.dateOfJoining,
        ZohoEmployeeId: e.zohoEmployeeId || 'Unmapped',
      }));
    } else if (type === 'departments') {
      const depts = await db.select().from(departments);
      const emps = await db.select().from(employees);
      rows = depts.map((d) => ({
        DepartmentCode: d.code,
        DepartmentName: d.name,
        Head: d.headName || '',
        Headcount: emps.filter((e) => e.departmentId === d.id).length,
      }));
    } else if (type === 'attendance') {
      const logs = await db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.date));
      rows = logs.map((l) => ({
        EmployeeId: l.employeeId,
        Date: l.date,
        CheckIn: l.checkInAt ? new Date(l.checkInAt).toISOString() : '',
        CheckOut: l.checkOutAt ? new Date(l.checkOutAt).toISOString() : '',
        WorkMinutes: l.workMinutes,
        LateMinutes: l.lateMinutes,
        OvertimeMinutes: l.overtimeMinutes,
        Status: l.status,
      }));
    } else if (type === 'leaves') {
      const lr = await db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt));
      rows = lr.map((l) => ({
        RequestId: l.id,
        EmployeeId: l.employeeId,
        StartDate: l.startDate,
        EndDate: l.endDate,
        Days: l.days,
        Status: l.status,
        Reason: l.reason,
      }));
    } else if (type === 'payroll') {
      const pr = await db.select().from(payrollRecords).orderBy(desc(payrollRecords.year), desc(payrollRecords.month));
      rows = pr.map((p) => ({
        PayPeriod: p.payPeriod,
        EmployeeId: p.employeeId,
        GrossSalary: p.grossSalary,
        Deductions: p.deductions,
        NetSalary: p.netSalary,
        Currency: p.currency,
        Source: p.source,
        Status: p.status,
      }));
    } else if (type === 'expenses') {
      const ex = await db.select().from(expenses).orderBy(desc(expenses.createdAt));
      rows = ex.map((e) => ({
        ExpenseId: e.id,
        EmployeeId: e.employeeId,
        Category: e.category,
        Title: e.title,
        Amount: e.amount,
        Currency: e.currency,
        Date: e.expenseDate,
        Status: e.status,
      }));
    } else if (type === 'onboarding') {
      const ob = await db.select().from(onboardingRecords).orderBy(desc(onboardingRecords.createdAt));
      rows = ob.map((o) => ({
        Candidate: o.candidateName,
        Email: o.inviteEmail,
        Status: o.status,
        OfferLetter: o.offerLetterStatus,
        Agreement: o.agreementStatus,
        HRVerifiedBy: o.hrVerifiedBy || '',
      }));
    } else if (type === 'offboarding') {
      const off = await db.select().from(offboardingRecords).orderBy(desc(offboardingRecords.createdAt));
      rows = off.map((o) => ({
        EmployeeId: o.employeeId,
        ResignationDate: o.resignationDate,
        LastWorkingDay: o.lastWorkingDay,
        Status: o.status,
        AssetsReturned: o.assetsReturned,
        AccessRevoked: o.accessRevoked,
        Settlement: o.finalSettlementStatus,
      }));
    } else if (type === 'performance') {
      const perf = await db.select().from(performanceReviews).orderBy(desc(performanceReviews.createdAt));
      rows = perf.map((p) => ({
        Cycle: p.cycleName,
        Type: p.cycleType,
        EmployeeId: p.employeeId,
        Status: p.status,
        SelfRating: p.selfRating ?? '',
        ManagerRating: p.managerRating ?? '',
        FinalRating: p.finalRating ?? '',
      }));
    } else if (type === 'audit') {
      const al = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(500);
      rows = al.map((a) => ({
        Timestamp: new Date(a.createdAt).toISOString(),
        UserEmail: a.userEmail,
        Role: a.userRole,
        Action: a.action,
        Module: a.module,
        ResourceId: a.resourceId || '',
        IP: a.ipAddress || '',
      }));
    } else {
      return res.status(400).json({ error: 'Unknown report type.' });
    }

    await logAudit({ req, action: 'REPORT_EXPORTED', module: 'reports', details: { type, rowCount: rows.length } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="allientic-${type}-report.csv"`);
    return res.send(toCsv(rows));
  } catch {
    return res.status(500).json({ error: 'Failed to generate CSV report.' });
  }
});

// ================= USER MANAGEMENT, RBAC MATRIX, AUDIT LOGS & SUPER ADMIN SETTINGS =================
payrollAdminRouter.get('/admin/users', requireAuth, requirePermission('users_roles', 'canView'), async (_req, res) => {
  try {
    const rows = await db.select().from(users).orderBy(desc(users.createdAt));
    return res.json(
      rows.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        status: u.status,
        mfaEnabled: u.mfaEnabled,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      }))
    );
  } catch {
    return res.status(500).json({ error: 'Failed to load user accounts.' });
  }
});

payrollAdminRouter.post('/admin/users', requireAuth, requirePermission('users_roles', 'canCreate'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      email: z.string().email(),
      fullName: z.string().min(2),
      role: z.enum(ROLES),
      password: z.string().min(10).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Valid email, name, and role are required (password >= 10 chars if provided).' });

    const [created] = await db
      .insert(users)
      .values({
        uid: `local:${generateOpaqueToken(12)}`,
        email: parsed.data.email.toLowerCase().trim(),
        fullName: parsed.data.fullName.trim(),
        role: parsed.data.role,
        passwordHash: parsed.data.password ? hashPassword(parsed.data.password) : null,
        status: 'active',
      })
      .returning();

    await logAudit({ req, action: 'USER_CREATED', module: 'users_roles', resourceId: created.id, details: { email: created.email, role: created.role } });
    return res.status(201).json({ id: created.id, email: created.email, fullName: created.fullName, role: created.role, status: created.status });
  } catch {
    return res.status(400).json({ error: 'User with that email already exists.' });
  }
});

payrollAdminRouter.put('/admin/users/:id', requireAuth, requirePermission('users_roles', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { role, status } = req.body as { role?: RoleCode; status?: string };
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (role && ROLES.includes(role)) updates.role = role;
    if (status && ['active', 'inactive', 'suspended'].includes(status)) updates.status = status;

    const [updated] = await db.update(users).set(updates).where(eq(users.id, id)).returning();
    if (!updated) return res.status(404).json({ error: 'User not found.' });
    await logAudit({ req, action: 'USER_UPDATED', module: 'users_roles', resourceId: id, details: updates });
    return res.json({ id: updated.id, email: updated.email, fullName: updated.fullName, role: updated.role, status: updated.status });
  } catch {
    return res.status(500).json({ error: 'Failed to update user.' });
  }
});

payrollAdminRouter.get('/admin/roles/permissions', requireAuth, requirePermission('users_roles', 'canView'), async (_req, res) => {
  try {
    const rows = await db.select().from(rolePermissions).orderBy(rolePermissions.role, rolePermissions.module);
    return res.json(rows);
  } catch {
    return res.status(500).json({ error: 'Failed to load RBAC matrix.' });
  }
});

payrollAdminRouter.put('/admin/roles/permissions', requireAuth, requirePermission('users_roles', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      role: z.enum(ROLES),
      module: z.string().min(2),
      canView: z.boolean(),
      canCreate: z.boolean(),
      canEdit: z.boolean(),
      canApprove: z.boolean(),
      canReject: z.boolean(),
      canDelete: z.boolean(),
      canDownload: z.boolean(),
      canExport: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid permission payload.' });

    const [updated] = await db
      .update(rolePermissions)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(rolePermissions.role, parsed.data.role), eq(rolePermissions.module, parsed.data.module)))
      .returning();

    await logAudit({ req, action: 'RBAC_PERMISSION_UPDATED', module: 'users_roles', details: parsed.data });
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: 'Failed to update RBAC permission.' });
  }
});

payrollAdminRouter.get('/admin/audit-logs', requireAuth, requirePermission('audit_logs', 'canView'), async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    return res.json(rows);
  } catch {
    return res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

payrollAdminRouter.get('/admin/settings', requireAuth, requirePermission('settings', 'canView'), async (_req, res) => {
  try {
    const [rows, smtpStatus, cpaasStatus, whitelabel] = await Promise.all([
      db.select().from(systemSettings),
      getSmtpStatus(),
      getCpaasStatus(),
      getWhitelabelConfig(),
    ]);
    // Never expose encrypted secret setting rows directly
    const safeRows = rows.filter((r) => !r.isSecret);
    const map = Object.fromEntries(safeRows.map((r) => [r.key, r.value]));
    return res.json({
      settings: map,
      smtpStatus,
      cpaasStatus,
      whitelabel,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load system settings.' });
  }
});

payrollAdminRouter.put('/admin/settings/:key', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const key = String(req.params.key).replace(/[^a-z0-9_]/gi, '');
    if (['smtp_config', 'cpaas_config'].includes(key)) {
      return res.status(400).json({ error: 'Use the dedicated encrypted integration endpoint for credentials.' });
    }
    const value = (req.body?.value || {}) as Record<string, unknown>;
    const [saved] = await db
      .insert(systemSettings)
      .values({ key, value, updatedBy: req.authUser!.email, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value, updatedBy: req.authUser!.email, updatedAt: new Date() },
      })
      .returning();

    await logAudit({ req, action: 'SETTING_UPDATED', module: 'settings', resourceId: key });
    return res.json(saved);
  } catch {
    return res.status(500).json({ error: 'Failed to save system setting.' });
  }
});

// ================= SMTP INTEGRATION =================
payrollAdminRouter.get('/admin/integrations/smtp', requireAuth, requirePermission('settings', 'canView'), async (_req, res) => {
  try {
    return res.json(await getSmtpStatus());
  } catch {
    return res.status(500).json({ error: 'Failed to load SMTP configuration.' });
  }
});

payrollAdminRouter.put('/admin/integrations/smtp', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      host: z.string().min(2).max(200),
      port: z.coerce.number().int().min(1).max(65535),
      secure: z.boolean().default(false),
      username: z.string().min(1).max(200),
      password: z.string().max(256).optional(),
      fromName: z.string().min(1).max(120).default('Allientic HRMS'),
      fromEmail: z.string().email().max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Provide a valid SMTP host, port, username, and From email address.' });
    }
    const status = await saveSmtpConfig(parsed.data, req.authUser!.email);
    await logAudit({ req, action: 'SMTP_CONFIG_UPDATED', module: 'settings', details: { host: status.host, port: status.port } });
    return res.json(status);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save SMTP configuration.' });
  }
});

payrollAdminRouter.post('/admin/integrations/smtp/test', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  const to = String(req.body?.to || req.authUser!.email).trim();
  const whitelabel = await getWhitelabelConfig();
  const result = await sendTransactionalEmail({
    to,
    subject: `${whitelabel.brandName} — SMTP Verification`,
    text: `This is a live SMTP verification email from ${whitelabel.brandName} (${whitelabel.primaryDomain}).`,
  });
  await logAudit({ req, action: 'SMTP_TEST_SENT', module: 'settings', details: { to, status: result.status } });
  return res.json(result);
});

payrollAdminRouter.post('/admin/settings/test-email', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  const to = String(req.body?.to || req.authUser!.email).trim();
  const whitelabel = await getWhitelabelConfig();
  const result = await sendTransactionalEmail({
    to,
    subject: `${whitelabel.brandName} — SMTP Configuration Test`,
    text: `This is a verification email from ${whitelabel.brandName} (${whitelabel.primaryDomain}).`,
  });
  return res.json(result);
});

// ================= CPAAS INTEGRATION (SMS & WHATSAPP OTP) =================
payrollAdminRouter.get('/admin/integrations/cpaas', requireAuth, requirePermission('settings', 'canView'), async (_req, res) => {
  try {
    return res.json(await getCpaasStatus());
  } catch {
    return res.status(500).json({ error: 'Failed to load CPaaS configuration.' });
  }
});

payrollAdminRouter.put('/admin/integrations/cpaas', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      provider: z.enum(['twilio', 'msg91', 'gupshup', 'vonage', 'custom_webhook']),
      channelMode: z.enum(['sms', 'whatsapp', 'both']).default('sms'),
      accountSid: z.string().max(200).optional(),
      authToken: z.string().max(256).optional(),
      senderId: z.string().max(64).optional(),
      whatsappFrom: z.string().max(64).optional(),
      templateId: z.string().max(120).optional(),
      customUrl: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid CPaaS configuration fields.' });
    }
    const status = await saveCpaasConfig(parsed.data, req.authUser!.email);
    await logAudit({ req, action: 'CPAAS_CONFIG_UPDATED', module: 'settings', details: { provider: status.provider, channelMode: status.channelMode } });
    return res.json(status);
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save CPaaS configuration.' });
  }
});

payrollAdminRouter.post('/admin/integrations/cpaas/test', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  const to = String(req.body?.to || '').trim();
  const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'sms';
  if (!to) return res.status(400).json({ error: 'Enter a recipient mobile number with country code (e.g. +919876543210).' });
  const whitelabel = await getWhitelabelConfig();
  const result = await sendCpaasMessage({
    to,
    channel,
    message: `${whitelabel.brandName}: This is a live CPaaS ${channel.toUpperCase()} test message from ${whitelabel.primaryDomain}.`,
    otpCode: '000000',
  });
  await logAudit({ req, action: 'CPAAS_TEST_SENT', module: 'settings', details: { channel, status: result.status } });
  return res.json(result);
});

// ================= WHITELABEL BRANDING =================
payrollAdminRouter.get('/admin/whitelabel', requireAuth, requirePermission('settings', 'canView'), async (_req, res) => {
  try {
    return res.json(await getWhitelabelConfig());
  } catch {
    return res.status(500).json({ error: 'Failed to load Whitelabel configuration.' });
  }
});

payrollAdminRouter.put('/admin/whitelabel', requireAuth, requirePermission('settings', 'canEdit'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      brandName: z.string().min(2).max(80).optional(),
      companyName: z.string().min(2).max(140).optional(),
      primaryDomain: z.string().min(4).max(200).optional(),
      supportEmail: z.string().email().max(120).optional(),
      logoUrl: z.string().max(500).optional(),
      faviconUrl: z.string().max(500).optional(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a valid 6-digit hex color like #4f46e5.').optional(),
      loginHeadline: z.string().min(2).max(120).optional(),
      loginSubtitle: z.string().min(2).max(260).optional(),
      footerText: z.string().max(160).optional(),
      hidePoweredBy: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid Whitelabel settings. Ensure hex color (#RRGGBB) and valid URLs.' });
    }
    const saved = await saveWhitelabelConfig(parsed.data, req.authUser!.email);
    await logAudit({ req, action: 'WHITELABEL_UPDATED', module: 'settings', details: { brandName: saved.brandName, primaryColor: saved.primaryColor } });
    return res.json(saved);
  } catch {
    return res.status(500).json({ error: 'Failed to save Whitelabel settings.' });
  }
});

payrollAdminRouter.get('/openapi.json', (_req, res) => {
  return res.json(openApiSpec);
});
