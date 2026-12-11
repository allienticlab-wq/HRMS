import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import {
  announcements,
  auditLogs,
  branches,
  departments,
  designations,
  employees,
  holidays,
  leaveTypes,
  onboardingRecords,
  rolePermissions,
  shifts,
  supportTickets,
  systemSettings,
  tasks,
  zohoIntegration,
  zohoSyncLogs,
} from './schema.ts';
import { buildDefaultPermissions } from '../lib/rbac.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      console.error('Seed check error:', err);
      throw err;
    });
  }
  return seedPromise;
}

async function purgeLegacyDemoDataOnce(): Promise<void> {
  const [alreadyPurged] = await db
    .select({ key: systemSettings.key })
    .from(systemSettings)
    .where(eq(systemSettings.key, 'demo_data_purged_v1'))
    .limit(1);

  if (alreadyPurged) return;

  await db.transaction(async (tx) => {
    await tx
      .delete(onboardingRecords)
      .where(inArray(onboardingRecords.inviteEmail, ['devika.menon@example.in', 'sanjay.verma@example.in']));

    await tx
      .delete(tasks)
      .where(inArray(tasks.projectName, ['Payroll & Compliance FY26', 'December Onboarding Wave', 'People Operations Q4']));

    await tx
      .delete(announcements)
      .where(
        inArray(announcements.title, [
          'Welcome to Allientic HRMS on hr.xperiserv.in',
          'Year-End Holiday & Earned Leave Carry-Forward Notice',
        ])
      );

    await tx.delete(supportTickets).where(eq(supportTickets.ticketNumber, 'TKT-2026-101'));

    // Remove only the seeded demo employees (never touch employees linked to real user accounts)
    await tx
      .delete(employees)
      .where(
        and(
          inArray(employees.workEmail, [
            'priya.sharma@xperiserv.in',
            'ananya.iyer@xperiserv.in',
            'vikram.nair@xperiserv.in',
            'rohan.mehta@xperiserv.in',
            'meenakshi.s@xperiserv.in',
            'arjun.kulkarni@xperiserv.in',
            'karthik.reddy@xperiserv.in',
            'neha.deshmukh@xperiserv.in',
          ]),
          isNull(employees.userId)
        )
      );

    await tx
      .delete(holidays)
      .where(
        and(
          eq(holidays.year, 2026),
          inArray(holidays.name, [
            'Republic Day',
            'Holi',
            'Independence Day',
            'Gandhi Jayanti',
            'Karnataka Rajyotsava',
            'Diwali',
            'Christmas Day',
          ])
        )
      );

    await tx
      .delete(designations)
      .where(inArray(designations.code, ['VP-HR', 'DIR-FIN', 'ENG-MGR', 'PRIN-ARCH', 'SR-SWE', 'HR-SPEC', 'IT-ADMIN', 'RES-ENG']));

    await tx.delete(departments).where(inArray(departments.code, ['ENG', 'HR', 'FIN', 'LAB', 'SEC']));
    await tx.delete(branches).where(inArray(branches.code, ['BLR-HQ', 'HYD-LAB', 'BOM-FIN']));
    await tx.delete(shifts).where(inArray(shifts.code, ['GEN-IST', 'FLEX-ENG', 'SUP-EU']));
    await tx.delete(zohoSyncLogs).where(eq(zohoSyncLogs.triggeredBy, 'System Initialization'));
    await tx.delete(auditLogs).where(eq(auditLogs.resourceId, 'seed-v1'));

    // Clean legacy seeded company profile if it still holds demo CIN/GSTIN/address
    const [profileRow] = await tx
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'company_profile'))
      .limit(1);

    if (profileRow) {
      const val = (profileRow.value || {}) as Record<string, unknown>;
      if (
        val.cin === 'U72900KA2021PTC148290' ||
        val.gstin === '29AABCA8412K1Z5' ||
        val.companyName === 'Allientic Lab Technologies Pvt. Ltd.'
      ) {
        await tx
          .update(systemSettings)
          .set({
            value: {
              ...val,
              companyName: 'Allientic Lab Technologies',
              cin: val.cin === 'U72900KA2021PTC148290' ? '' : (val.cin ?? ''),
              gstin: val.gstin === '29AABCA8412K1Z5' ? '' : (val.gstin ?? ''),
              address:
                val.address === '4th Floor, Tower B, RMZ Ecoworld, Outer Ring Road, Bengaluru, Karnataka 560103'
                  ? ''
                  : (val.address ?? ''),
            },
            updatedAt: new Date(),
          })
          .where(eq(systemSettings.key, 'company_profile'));
      }
    }

    await tx
      .insert(systemSettings)
      .values({
        key: 'demo_data_purged_v1',
        value: { purgedAt: new Date().toISOString() },
        isSecret: false,
      })
      .onConflictDoNothing();
  });
}

async function runSeed(): Promise<void> {
  // 1. Always ensure RBAC permissions exist
  const [{ value: permCount }] = await db.select({ value: count() }).from(rolePermissions);
  if (permCount === 0) {
    const defaults = buildDefaultPermissions();
    await db.insert(rolePermissions).values(defaults).onConflictDoNothing();
  }

  // 2. Always ensure Zoho integration config row exists (not connected until configured)
  const [{ value: zohoCount }] = await db.select({ value: count() }).from(zohoIntegration);
  if (zohoCount === 0) {
    await db.insert(zohoIntegration).values({
      accountsDomain: process.env.ZOHO_ACCOUNTS_DOMAIN || 'https://accounts.zoho.in',
      apiDomain: process.env.ZOHO_PAYROLL_API_DOMAIN || 'https://payroll.zoho.in',
      orgId: process.env.ZOHO_ORG_ID || null,
      status: 'not_connected',
      syncSchedule: 'manual',
      allowLocalPayrollOverride: false,
      lastError: null,
      departmentMappings: {},
      designationMappings: {},
    });
  }

  // 3. Always ensure baseline system settings exist (no demo data)
  const [{ value: settingsCount }] = await db.select({ value: count() }).from(systemSettings);
  if (settingsCount === 0) {
    const defaultSettings = [
      {
        key: 'company_profile',
        value: {
          companyName: 'Allientic Lab Technologies',
          brandName: 'Allientic HRMS',
          primaryDomain: 'https://hr.xperiserv.in',
          cin: '',
          gstin: '',
          supportEmail: 'hr@xperiserv.in',
          website: 'https://hr.xperiserv.in',
          address: '',
        },
        isSecret: false,
      },
      {
        key: 'employee_id_format',
        value: {
          prefix: 'ALT',
          includeYear: true,
          padding: 3,
          separator: '-',
          example: 'ALT-2026-001',
        },
        isSecret: false,
      },
      {
        key: 'attendance_policy',
        value: {
          graceMinutes: 15,
          halfDayThresholdHours: 4.5,
          fullDayThresholdHours: 8,
          overtimeThresholdHours: 9,
          requireLocationConsent: true,
          allowSelfCorrection: true,
        },
        isSecret: false,
      },
      {
        key: 'security_policy',
        value: {
          sessionTimeoutHours: 12,
          maxFailedLoginAttempts: 5,
          lockoutDurationMinutes: 15,
          enforceMfaForAdmins: false,
          passwordMinLength: 10,
          dataRetentionDays: 2555,
          dpdpComplianceNotice:
            'Personal data is processed strictly for employment, statutory payroll, and HR administration in compliance with the Digital Personal Data Protection Act, 2023 (India).',
        },
        isSecret: false,
      },
      {
        key: 'notification_settings',
        value: {
          inAppEnabled: true,
          emailEnabled: false,
          leaveApprovalAlerts: true,
          onboardingAlerts: true,
          zohoSyncFailureAlerts: true,
        },
        isSecret: false,
      },
      {
        key: 'maintenance_mode',
        value: {
          enabled: false,
          message: 'Scheduled maintenance in progress. Only Super Administrators may sign in.',
        },
        isSecret: false,
      },
      {
        key: 'branding',
        value: {
          primaryAccent: '#4F46E5',
          secondaryAccent: '#7C3AED',
          defaultTheme: 'light',
          logoUrl: '/icon.svg',
        },
        isSecret: false,
      },
    ];
    await db.insert(systemSettings).values(defaultSettings).onConflictDoNothing();
  }

  // 4. Ensure baseline leave policy categories exist so Leave Management is ready out of the box
  const [{ value: leaveTypeCount }] = await db.select({ value: count() }).from(leaveTypes);
  if (leaveTypeCount === 0) {
    await db
      .insert(leaveTypes)
      .values([
        { name: 'Casual Leave', code: 'CL', annualQuota: 12, carryForwardMax: 0, isPaid: true, requiresDocument: false, accrualType: 'annual' },
        { name: 'Sick Leave', code: 'SL', annualQuota: 10, carryForwardMax: 0, isPaid: true, requiresDocument: true, accrualType: 'annual' },
        { name: 'Earned Leave', code: 'EL', annualQuota: 18, carryForwardMax: 30, isPaid: true, requiresDocument: false, accrualType: 'monthly' },
        { name: 'Compensatory Off', code: 'COMP', annualQuota: 6, carryForwardMax: 2, isPaid: true, requiresDocument: false, accrualType: 'earned' },
        { name: 'Unpaid Leave (LOP)', code: 'LWP', annualQuota: 30, carryForwardMax: 0, isPaid: false, requiresDocument: false, accrualType: 'annual' },
      ])
      .onConflictDoNothing();
  }

  // 5. Automatically purge any legacy demo data from existing deployments (runs strictly once)
  await purgeLegacyDemoDataOnce();
}
