import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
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
  performanceReviews,
  rolePermissions,
  shifts,
  supportTickets,
  systemSettings,
  tasks,
  trainingRecords,
  users,
  zohoIntegration,
  zohoSyncLogs,
} from './schema.ts';
import { buildDefaultPermissions } from '../lib/rbac.ts';
import { encryptSensitive, generateOpaqueToken, maskBankAccount, maskPan } from '../lib/crypto.ts';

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

async function runSeed(): Promise<void> {
  // 1. Always ensure RBAC permissions exist
  const [{ value: permCount }] = await db.select({ value: count() }).from(rolePermissions);
  if (permCount === 0) {
    const defaults = buildDefaultPermissions();
    await db.insert(rolePermissions).values(defaults).onConflictDoNothing();
  }

  // 2. Always ensure Zoho integration config row exists (honestly NOT connected until configured)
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

  // 3. Always ensure baseline system settings exist
  const [{ value: settingsCount }] = await db.select({ value: count() }).from(systemSettings);
  if (settingsCount === 0) {
    const defaultSettings = [
      {
        key: 'company_profile',
        value: {
          companyName: 'Allientic Lab Technologies Pvt. Ltd.',
          brandName: 'Allientic HRMS',
          primaryDomain: 'https://hr.xperiserv.in',
          cin: 'U72900KA2021PTC148290',
          gstin: '29AABCA8412K1Z5',
          supportEmail: 'hr@xperiserv.in',
          website: 'https://hr.xperiserv.in',
          address: '4th Floor, Tower B, RMZ Ecoworld, Outer Ring Road, Bengaluru, Karnataka 560103',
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

  // 4. Check if organization & demo seed data already exists
  const [{ value: deptCount }] = await db.select({ value: count() }).from(departments);
  if (deptCount > 0) return;

  // Seed Departments
  const seededDepts = await db
    .insert(departments)
    .values([
      { name: 'Platform Engineering', code: 'ENG', description: 'Core product engineering, cloud infrastructure, and R&D systems', headName: 'Vikram Nair' },
      { name: 'People Operations', code: 'HR', description: 'Talent acquisition, onboarding, employee relations, and compliance', headName: 'Priya Sharma' },
      { name: 'Finance & Payroll', code: 'FIN', description: 'Corporate finance, Zoho Payroll administration, and reimbursements', headName: 'Ananya Iyer' },
      { name: 'Applied Research Labs', code: 'LAB', description: 'Embedded systems, hardware prototyping, and scientific validation', headName: 'Rohan Mehta' },
      { name: 'IT & Security', code: 'SEC', description: 'Identity governance, endpoint security, and DPDP data protection', headName: 'Karthik Reddy' },
    ])
    .returning();

  const deptByCode = Object.fromEntries(seededDepts.map((d) => [d.code, d.id]));

  // Seed Designations
  const seededDesigs = await db
    .insert(designations)
    .values([
      { title: 'VP of People Operations', code: 'VP-HR', level: 'L7', departmentId: deptByCode.HR },
      { title: 'Director of Finance', code: 'DIR-FIN', level: 'L7', departmentId: deptByCode.FIN },
      { title: 'Engineering Manager', code: 'ENG-MGR', level: 'L6', departmentId: deptByCode.ENG },
      { title: 'Principal Systems Architect', code: 'PRIN-ARCH', level: 'L6', departmentId: deptByCode.LAB },
      { title: 'Senior Full-Stack Engineer', code: 'SR-SWE', level: 'L5', departmentId: deptByCode.ENG },
      { title: 'HR Operations Specialist', code: 'HR-SPEC', level: 'L4', departmentId: deptByCode.HR },
      { title: 'Security & IT Administrator', code: 'IT-ADMIN', level: 'L5', departmentId: deptByCode.SEC },
      { title: 'Research Engineer', code: 'RES-ENG', level: 'L4', departmentId: deptByCode.LAB },
    ])
    .returning();

  const desigByCode = Object.fromEntries(seededDesigs.map((d) => [d.code, d.id]));

  // Seed Branches
  const seededBranches = await db
    .insert(branches)
    .values([
      {
        name: 'Bengaluru Headquarters',
        code: 'BLR-HQ',
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        address: '4th Floor, Tower B, RMZ Ecoworld, Outer Ring Road, Bengaluru 560103',
        timezone: 'Asia/Kolkata',
        isHeadquarters: true,
      },
      {
        name: 'Hyderabad R&D Center',
        code: 'HYD-LAB',
        city: 'Hyderabad',
        state: 'Telangana',
        country: 'India',
        address: 'Plot 24, HITEC City Phase 2, Madhapur, Hyderabad 500081',
        timezone: 'Asia/Kolkata',
        isHeadquarters: false,
      },
      {
        name: 'Mumbai Corporate Office',
        code: 'BOM-FIN',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        address: 'Bandra Kurla Complex, G Block, Mumbai 400051',
        timezone: 'Asia/Kolkata',
        isHeadquarters: false,
      },
    ])
    .returning();

  const branchByCode = Object.fromEntries(seededBranches.map((b) => [b.code, b.id]));

  // Seed Shifts
  const seededShifts = await db
    .insert(shifts)
    .values([
      { name: 'General Day Shift', code: 'GEN-IST', startTime: '09:30', endTime: '18:30', graceMinutes: 15, minHours: 8, weeklyOffDays: ['Saturday', 'Sunday'], isNightShift: false },
      { name: 'Flexible Engineering Shift', code: 'FLEX-ENG', startTime: '10:30', endTime: '19:30', graceMinutes: 30, minHours: 8, weeklyOffDays: ['Saturday', 'Sunday'], isNightShift: false },
      { name: 'Global Support Shift', code: 'SUP-EU', startTime: '13:30', endTime: '22:30', graceMinutes: 15, minHours: 8, weeklyOffDays: ['Saturday', 'Sunday'], isNightShift: false },
    ])
    .returning();

  const shiftByCode = Object.fromEntries(seededShifts.map((s) => [s.code, s.id]));

  // Seed Leave Types
  const seededLeaveTypes = await db
    .insert(leaveTypes)
    .values([
      { name: 'Casual Leave', code: 'CL', annualQuota: 12, carryForwardMax: 0, isPaid: true, requiresDocument: false, accrualType: 'annual' },
      { name: 'Sick Leave', code: 'SL', annualQuota: 10, carryForwardMax: 0, isPaid: true, requiresDocument: true, accrualType: 'annual' },
      { name: 'Earned Leave', code: 'EL', annualQuota: 18, carryForwardMax: 30, isPaid: true, requiresDocument: false, accrualType: 'monthly' },
      { name: 'Compensatory Off', code: 'COMP', annualQuota: 6, carryForwardMax: 2, isPaid: true, requiresDocument: false, accrualType: 'earned' },
      { name: 'Unpaid Leave (LOP)', code: 'LWP', annualQuota: 30, carryForwardMax: 0, isPaid: false, requiresDocument: false, accrualType: 'annual' },
    ])
    .returning();

  // Seed Employees (with realistic demo profiles and generated executive portraits)
  const seededEmployees = await db
    .insert(employees)
    .values([
      {
        employeeCode: 'ALT-2023-001',
        firstName: 'Priya',
        lastName: 'Sharma',
        workEmail: 'priya.sharma@xperiserv.in',
        personalEmail: 'priya.sharma.hr@example.in',
        phone: '+91 98450 11201',
        dateOfBirth: '1989-12-06',
        gender: 'Female',
        maritalStatus: 'Married',
        bloodGroup: 'O+',
        currentAddress: 'Indiranagar 100 Feet Road, Bengaluru 560038',
        emergencyContactName: 'Siddharth Sharma',
        emergencyContactRelation: 'Spouse',
        emergencyContactPhone: '+91 98450 11209',
        educationSummary: 'MBA Human Resources, XLRI Jamshedpur',
        departmentId: deptByCode.HR,
        designationId: desigByCode['VP-HR'],
        branchId: branchByCode['BLR-HQ'],
        shiftId: shiftByCode['GEN-IST'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2023-01-16',
        panMasked: maskPan('ABCPS4210K'),
        panEnc: encryptSensitive('ABCPS4210K'),
        bankName: 'HDFC Bank',
        bankAccountMasked: maskBankAccount('50100428910421'),
        bankAccountEnc: encryptSensitive('50100428910421'),
        ifscCode: 'HDFC0000184',
        annualCtc: 3800000,
        avatarUrl: '/src/assets/images/avatar_priya_sharma_1795933790584.jpg',
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2023-002',
        firstName: 'Ananya',
        lastName: 'Iyer',
        workEmail: 'ananya.iyer@xperiserv.in',
        personalEmail: 'ananya.iyer.ca@example.in',
        phone: '+91 98201 44812',
        dateOfBirth: '1987-12-14',
        gender: 'Female',
        maritalStatus: 'Married',
        bloodGroup: 'A+',
        currentAddress: 'Pali Hill, Bandra West, Mumbai 400050',
        emergencyContactName: 'Rajesh Iyer',
        emergencyContactRelation: 'Spouse',
        emergencyContactPhone: '+91 98201 44819',
        educationSummary: 'Chartered Accountant (ICAI), B.Com Hons',
        departmentId: deptByCode.FIN,
        designationId: desigByCode['DIR-FIN'],
        branchId: branchByCode['BOM-FIN'],
        shiftId: shiftByCode['GEN-IST'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2023-03-01',
        panMasked: maskPan('ADEPI9034M'),
        panEnc: encryptSensitive('ADEPI9034M'),
        bankName: 'ICICI Bank',
        bankAccountMasked: maskBankAccount('00040155289012'),
        bankAccountEnc: encryptSensitive('00040155289012'),
        ifscCode: 'ICIC0000004',
        annualCtc: 4200000,
        avatarUrl: '/src/assets/images/avatar_ananya_iyer_1795933792314.jpg',
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2024-003',
        firstName: 'Vikram',
        lastName: 'Nair',
        workEmail: 'vikram.nair@xperiserv.in',
        personalEmail: 'vikram.nair.dev@example.in',
        phone: '+91 99001 77320',
        dateOfBirth: '1991-06-22',
        gender: 'Male',
        maritalStatus: 'Single',
        bloodGroup: 'B+',
        currentAddress: 'Koramangala 4th Block, Bengaluru 560034',
        emergencyContactName: 'Meera Nair',
        emergencyContactRelation: 'Mother',
        emergencyContactPhone: '+91 99001 77325',
        educationSummary: 'B.Tech Computer Science, NIT Surathkal',
        departmentId: deptByCode.ENG,
        designationId: desigByCode['ENG-MGR'],
        branchId: branchByCode['BLR-HQ'],
        shiftId: shiftByCode['FLEX-ENG'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2024-12-02',
        panMasked: maskPan('BCRPN7120F'),
        panEnc: encryptSensitive('BCRPN7120F'),
        bankName: 'HDFC Bank',
        bankAccountMasked: maskBankAccount('50100991234008'),
        bankAccountEnc: encryptSensitive('50100991234008'),
        ifscCode: 'HDFC0000053',
        annualCtc: 3400000,
        avatarUrl: '/src/assets/images/avatar_vikram_nair_1795933793905.jpg',
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2024-004',
        firstName: 'Rohan',
        lastName: 'Mehta',
        workEmail: 'rohan.mehta@xperiserv.in',
        personalEmail: 'rohan.mehta.labs@example.in',
        phone: '+91 97014 66210',
        dateOfBirth: '1990-08-19',
        gender: 'Male',
        maritalStatus: 'Married',
        bloodGroup: 'AB+',
        currentAddress: 'Jubilee Hills Road 36, Hyderabad 500033',
        emergencyContactName: 'Kavita Mehta',
        emergencyContactRelation: 'Spouse',
        emergencyContactPhone: '+91 97014 66219',
        educationSummary: 'M.Tech Embedded Systems, IIT Madras',
        departmentId: deptByCode.LAB,
        designationId: desigByCode['PRIN-ARCH'],
        branchId: branchByCode['HYD-LAB'],
        shiftId: shiftByCode['FLEX-ENG'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2024-02-12',
        panMasked: maskPan('CDRPM3391R'),
        panEnc: encryptSensitive('CDRPM3391R'),
        bankName: 'Axis Bank',
        bankAccountMasked: maskBankAccount('91801004229088'),
        bankAccountEnc: encryptSensitive('91801004229088'),
        ifscCode: 'UTIB0000008',
        annualCtc: 3600000,
        avatarUrl: '/src/assets/images/avatar_rohan_mehta_1795933791249.jpg',
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2025-005',
        firstName: 'Meenakshi',
        lastName: 'Subramanian',
        workEmail: 'meenakshi.s@xperiserv.in',
        phone: '+91 98860 31022',
        dateOfBirth: '1994-12-03',
        gender: 'Female',
        bloodGroup: 'O+',
        currentAddress: 'HSR Layout Sector 2, Bengaluru 560102',
        educationSummary: 'B.E. Information Science, RVCE Bengaluru',
        departmentId: deptByCode.ENG,
        designationId: desigByCode['SR-SWE'],
        branchId: branchByCode['BLR-HQ'],
        shiftId: shiftByCode['FLEX-ENG'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2025-05-19',
        panMasked: maskPan('EFGPS6192H'),
        panEnc: encryptSensitive('EFGPS6192H'),
        bankName: 'HDFC Bank',
        bankAccountMasked: maskBankAccount('50100662109844'),
        bankAccountEnc: encryptSensitive('50100662109844'),
        ifscCode: 'HDFC0000282',
        annualCtc: 2400000,
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2026-006',
        firstName: 'Arjun',
        lastName: 'Kulkarni',
        workEmail: 'arjun.kulkarni@xperiserv.in',
        phone: '+91 96112 88041',
        dateOfBirth: '1996-04-11',
        gender: 'Male',
        bloodGroup: 'A+',
        currentAddress: 'Whitefield Main Road, Bengaluru 560066',
        educationSummary: 'B.Tech Electronics & Comm, COEP Pune',
        departmentId: deptByCode.LAB,
        designationId: desigByCode['RES-ENG'],
        branchId: branchByCode['HYD-LAB'],
        shiftId: shiftByCode['GEN-IST'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2026-11-02',
        panMasked: maskPan('FGHPK1104D'),
        panEnc: encryptSensitive('FGHPK1104D'),
        bankName: 'Kotak Mahindra Bank',
        bankAccountMasked: maskBankAccount('781209881023'),
        bankAccountEnc: encryptSensitive('781209881023'),
        ifscCode: 'KKBK0000421',
        annualCtc: 1850000,
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2025-007',
        firstName: 'Karthik',
        lastName: 'Reddy',
        workEmail: 'karthik.reddy@xperiserv.in',
        phone: '+91 98490 55410',
        dateOfBirth: '1992-09-29',
        gender: 'Male',
        bloodGroup: 'B+',
        currentAddress: 'Gachibowli Financial District, Hyderabad 500032',
        educationSummary: 'M.Sc Information Security, IIIT Hyderabad',
        departmentId: deptByCode.SEC,
        designationId: desigByCode['IT-ADMIN'],
        branchId: branchByCode['HYD-LAB'],
        shiftId: shiftByCode['SUP-EU'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2025-12-08',
        panMasked: maskPan('GHJPR5420Q'),
        panEnc: encryptSensitive('GHJPR5420Q'),
        bankName: 'SBI',
        bankAccountMasked: maskBankAccount('304412990182'),
        bankAccountEnc: encryptSensitive('304412990182'),
        ifscCode: 'SBIN0020852',
        annualCtc: 2200000,
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
      {
        employeeCode: 'ALT-2026-008',
        firstName: 'Neha',
        lastName: 'Deshmukh',
        workEmail: 'neha.deshmukh@xperiserv.in',
        phone: '+91 98220 71904',
        dateOfBirth: '1995-02-17',
        gender: 'Female',
        bloodGroup: 'O-',
        currentAddress: 'Bellandur, Bengaluru 560103',
        educationSummary: 'PGDM Human Resources, Symbiosis Pune',
        departmentId: deptByCode.HR,
        designationId: desigByCode['HR-SPEC'],
        branchId: branchByCode['BLR-HQ'],
        shiftId: shiftByCode['GEN-IST'],
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: '2026-10-12',
        panMasked: maskPan('HIJPD9201L'),
        panEnc: encryptSensitive('HIJPD9201L'),
        bankName: 'ICICI Bank',
        bankAccountMasked: maskBankAccount('024101500912'),
        bankAccountEnc: encryptSensitive('024101500912'),
        ifscCode: 'ICIC0000241',
        annualCtc: 1450000,
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      },
    ])
    .returning();

  // Assign reporting managers cleanly
  const priya = seededEmployees[0];
  const vikram = seededEmployees[2];
  const rohan = seededEmployees[3];
  const meenakshi = seededEmployees[4];
  const arjun = seededEmployees[5];
  const neha = seededEmployees[7];

  await db.update(employees).set({ managerId: vikram.id }).where(eq(employees.id, meenakshi.id));
  await db.update(employees).set({ managerId: rohan.id }).where(eq(employees.id, arjun.id));
  await db.update(employees).set({ managerId: priya.id }).where(eq(employees.id, neha.id));

  // Seed Leave Balances for 2026
  const currentYear = 2026;
  const balanceRows = [];
  for (const emp of seededEmployees) {
    for (const lt of seededLeaveTypes) {
      balanceRows.push({
        employeeId: emp.id,
        leaveTypeId: lt.id,
        year: currentYear,
        allocated: lt.annualQuota,
        used: lt.code === 'CL' ? 3 : lt.code === 'SL' ? 1 : lt.code === 'EL' ? 4 : 0,
        pending: 0,
        carryForward: lt.code === 'EL' ? 4 : 0,
      });
    }
  }
  await db.insert(leaveBalances).values(balanceRows).onConflictDoNothing();

  // Seed Holidays for 2026
  await db.insert(holidays).values([
    { name: 'Republic Day', date: '2026-01-26', type: 'national', year: 2026 },
    { name: 'Holi', date: '2026-03-04', type: 'regional', year: 2026 },
    { name: 'Independence Day', date: '2026-08-15', type: 'national', year: 2026 },
    { name: 'Gandhi Jayanti', date: '2026-10-02', type: 'national', year: 2026 },
    { name: 'Karnataka Rajyotsava', date: '2026-11-01', type: 'regional', branchId: branchByCode['BLR-HQ'], year: 2026 },
    { name: 'Diwali', date: '2026-11-08', type: 'national', year: 2026 },
    { name: 'Christmas Day', date: '2026-12-25', type: 'national', year: 2026 },
  ]);

  // Seed Sample Onboarding Pipeline Records
  await db.insert(onboardingRecords).values([
    {
      inviteToken: generateOpaqueToken(16),
      inviteEmail: 'devika.menon@example.in',
      candidateName: 'Devika Menon',
      departmentId: deptByCode.ENG,
      designationId: desigByCode['SR-SWE'],
      managerId: vikram.id,
      currentStep: 4,
      status: 'submitted',
      emailVerified: true,
      offerLetterStatus: 'signed',
      agreementStatus: 'signed',
      draftData: {
        phone: '+91 98451 60211',
        city: 'Bengaluru',
        education: 'B.Tech CS, IIIT Bangalore',
        dateOfJoining: '2026-12-07',
        emergencyContactName: 'Suresh Menon',
        emergencyContactPhone: '+91 98451 60219',
      },
      checklist: [
        { id: 'email', label: 'Verify corporate invitation email', done: true },
        { id: 'kyc', label: 'Upload PAN & Government ID', done: true },
        { id: 'bank', label: 'Submit bank account & IFSC verification', done: true },
        { id: 'offer', label: 'Sign Offer Letter & Employment Agreement', done: true },
        { id: 'it', label: 'IT workstation & SSO provisioning', done: false },
      ],
    },
    {
      inviteToken: generateOpaqueToken(16),
      inviteEmail: 'sanjay.verma@example.in',
      candidateName: 'Sanjay Verma',
      departmentId: deptByCode.LAB,
      designationId: desigByCode['RES-ENG'],
      managerId: rohan.id,
      currentStep: 2,
      status: 'in_progress',
      emailVerified: true,
      offerLetterStatus: 'sent',
      agreementStatus: 'pending',
      draftData: {
        phone: '+91 97019 41288',
        city: 'Hyderabad',
        education: 'M.Tech Robotics, IIT Hyderabad',
        dateOfJoining: '2026-12-14',
      },
      checklist: [
        { id: 'email', label: 'Verify corporate invitation email', done: true },
        { id: 'kyc', label: 'Upload PAN & Government ID', done: false },
        { id: 'bank', label: 'Submit bank account & IFSC verification', done: false },
        { id: 'offer', label: 'Sign Offer Letter & Employment Agreement', done: false },
        { id: 'it', label: 'IT workstation & SSO provisioning', done: false },
      ],
    },
  ]);

  // Seed Leave Requests
  const clType = seededLeaveTypes.find((t) => t.code === 'CL')!;
  const elType = seededLeaveTypes.find((t) => t.code === 'EL')!;
  await db.insert(leaveRequests).values([
    {
      employeeId: meenakshi.id,
      leaveTypeId: elType.id,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      days: 3,
      reason: 'Family wedding travel to Chennai',
      status: 'pending_manager',
    },
    {
      employeeId: arjun.id,
      leaveTypeId: clType.id,
      startDate: '2026-12-03',
      endDate: '2026-12-04',
      days: 2,
      reason: 'Personal administrative work',
      status: 'pending_hr',
      managerApprovedBy: 'rohan.mehta@xperiserv.in',
      managerApprovedAt: new Date(),
    },
  ]);

  // Seed Expenses
  await db.insert(expenses).values([
    {
      employeeId: rohan.id,
      category: 'Equipment',
      title: 'Oscilloscope Differential Probe Kit',
      description: 'Lab hardware verification probe purchased for Bengaluru-Hyderabad bench validation.',
      amount: 14850,
      currency: 'INR',
      expenseDate: '2026-11-21',
      status: 'manager_approved',
      managerApprovedBy: 'vikram.nair@xperiserv.in',
    },
    {
      employeeId: meenakshi.id,
      category: 'Travel',
      title: 'Client Architecture Workshop — Mumbai Flight',
      description: 'Round-trip economy airfare and airport transit for BKC enterprise deployment.',
      amount: 11240,
      currency: 'INR',
      expenseDate: '2026-11-18',
      status: 'submitted',
    },
    {
      employeeId: priya.id,
      category: 'Software',
      title: 'Compliance Reference Subscription',
      description: 'Annual Indian Labour Law & DPDP Act regulatory digest.',
      amount: 6500,
      currency: 'INR',
      expenseDate: '2026-11-10',
      status: 'reimbursed',
      managerApprovedBy: 'priya.sharma@xperiserv.in',
      financeApprovedBy: 'ananya.iyer@xperiserv.in',
      reimbursedAt: new Date('2026-11-15T10:00:00Z'),
    },
  ]);

  // Seed Performance Reviews & Training
  await db.insert(performanceReviews).values([
    {
      employeeId: meenakshi.id,
      reviewerId: vikram.id,
      cycleName: 'Q4 2026 Performance Review',
      cycleType: 'quarterly',
      status: 'self_submitted',
      selfAssessment: 'Delivered multi-tenant telemetry pipeline ahead of schedule with 99.96% uptime and mentored two junior engineers.',
      kpis: [
        { name: 'Release Velocity', target: '95% sprint commitment', achieved: '97%', score: 4.6 },
        { name: 'Code Review SLA', target: '< 24h turnaround', achieved: '14h avg', score: 4.8 },
      ],
      okrs: [
        { objective: 'Reduce API p95 latency across lab ingestion nodes', keyResult: 'Bring p95 from 420ms under 150ms', progress: 88 },
      ],
      selfRating: 4.5,
      developmentPlan: 'Lead distributed architecture design review in Q1 2027.',
    },
    {
      employeeId: arjun.id,
      reviewerId: rohan.id,
      cycleName: 'Q4 2026 Probation Check-In',
      cycleType: 'quarterly',
      status: 'draft',
      kpis: [
        { name: 'Hardware Bench Qualification', target: 'Complete 3 test protocols', achieved: '2 completed', score: 4.2 },
      ],
      okrs: [
        { objective: 'Automate sensor calibration suite', keyResult: '100% reproducible calibration logs', progress: 65 },
      ],
      developmentPlan: 'Complete ISO/IEC 17025 lab QA orientation.',
    },
  ]);

  await db.insert(trainingRecords).values([
    {
      employeeId: meenakshi.id,
      programName: 'DPDP Act 2023 Engineering Privacy Standards',
      provider: 'Allientic Security Academy',
      category: 'Compliance',
      status: 'completed',
      completionDate: '2026-11-14',
      certificateId: 'ALT-DPDP-2026-019',
    },
    {
      employeeId: arjun.id,
      programName: 'Embedded Diagnostics & Safety Protocols',
      provider: 'Allientic Applied Labs',
      category: 'Technical',
      status: 'in_progress',
    },
  ]);

  // Seed Tasks & Projects
  await db.insert(tasks).values([
    {
      title: 'Finalize Q4 Statutory PF & TDS Reconciliation Export',
      description: 'Verify employee PAN mappings before triggering Zoho Payroll synchronization.',
      projectName: 'Payroll & Compliance FY26',
      assigneeEmployeeId: seededEmployees[1].id,
      departmentId: deptByCode.FIN,
      priority: 'high',
      status: 'in_progress',
      dueDate: '2026-12-05',
      comments: [{ author: 'Ananya Iyer', text: 'All 8 active employee PAN records encrypted and masked.', at: new Date().toISOString() }],
    },
    {
      title: 'Complete IT Laptop Provisioning for Devika Menon',
      description: 'Configure MDM encryption, corporate SSO, and VPN certificate before joining date.',
      projectName: 'December Onboarding Wave',
      assigneeEmployeeId: seededEmployees[6].id,
      departmentId: deptByCode.SEC,
      priority: 'high',
      status: 'todo',
      dueDate: '2026-12-04',
      comments: [],
    },
    {
      title: 'Publish Updated Hybrid Attendance Policy Addendum',
      description: 'Update Bengaluru and Hyderabad shift grace-period documentation.',
      projectName: 'People Operations Q4',
      assigneeEmployeeId: priya.id,
      departmentId: deptByCode.HR,
      priority: 'medium',
      status: 'in_review',
      dueDate: '2026-12-08',
      comments: [],
    },
  ]);

  // Seed Announcements
  await db.insert(announcements).values([
    {
      title: 'Welcome to Allientic HRMS on hr.xperiserv.in',
      content: 'All employee onboarding, attendance, leave requests, expense reimbursements, and Zoho Payroll records are now unified under https://hr.xperiserv.in. Please review your personal profile and verify your DPDP Act data consent.',
      category: 'company',
      pinned: true,
      publishedBy: 'Priya Sharma (VP of People Operations)',
    },
    {
      title: 'Year-End Holiday & Earned Leave Carry-Forward Notice',
      content: 'Up to 30 days of unused Earned Leave (EL) will automatically carry forward into 2027. Casual Leave balances reset on January 1, 2027. Submit pending December leave requests by December 15.',
      category: 'policy',
      pinned: false,
      publishedBy: 'People Operations Team',
    },
  ]);

  // Seed Support Ticket
  await db.insert(supportTickets).values([
    {
      ticketNumber: 'TKT-2026-101',
      employeeId: arjun.id,
      category: 'Documents',
      subject: 'Request for Employment Verification Letter',
      description: 'Need an official address and employment verification letter for Hyderabad residential lease registration.',
      priority: 'medium',
      status: 'open',
      messages: [
        {
          sender: 'Arjun Kulkarni',
          role: 'EMPLOYEE',
          text: 'Could HR please issue a digitally signed employment verification letter by Friday?',
          at: new Date().toISOString(),
        },
      ],
    },
  ]);

  // Seed an initial audit log and Zoho not-connected notice
  await db.insert(zohoSyncLogs).values([
    {
      syncType: 'full',
      triggerMode: 'manual',
      status: 'not_configured',
      recordsProcessed: 0,
      recordsFailed: 0,
      message: 'Zoho Payroll OAuth credentials have not been configured yet. Configure ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, and connect your Zoho Payroll organization to begin live synchronization.',
      triggeredBy: 'System Initialization',
    },
  ]);

  await db.insert(auditLogs).values([
    {
      userEmail: 'system@xperiserv.in',
      userRole: 'SUPER_ADMIN',
      action: 'SYSTEM_INITIALIZED',
      module: 'settings',
      resourceType: 'database',
      resourceId: 'seed-v1',
      details: { message: 'Allientic HRMS PostgreSQL database initialized with organization structure and default RBAC matrix.' },
    },
  ]);

  // Keep references to unused imports tidy
  void attendanceLogs;
  void documents;
  void offboardingRecords;
  void payrollRecords;
  void users;
}
