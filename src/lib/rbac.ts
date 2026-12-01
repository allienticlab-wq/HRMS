export const ROLES = [
  'SUPER_ADMIN',
  'HR_ADMIN',
  'HR_EXECUTIVE',
  'FINANCE_ADMIN',
  'DEPT_HEAD',
  'MANAGER',
  'EMPLOYEE',
  'AUDITOR',
  'IT_ADMIN',
] as const;

export type RoleCode = (typeof ROLES)[number];

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Super Administrator',
  HR_ADMIN: 'HR Administrator',
  HR_EXECUTIVE: 'HR Executive',
  FINANCE_ADMIN: 'Finance Administrator',
  DEPT_HEAD: 'Department Head',
  MANAGER: 'Manager',
  EMPLOYEE: 'Employee',
  AUDITOR: 'Auditor',
  IT_ADMIN: 'IT Administrator',
};

export const MODULES = [
  'employees',
  'onboarding',
  'offboarding',
  'organization',
  'attendance',
  'leaves',
  'payroll',
  'zoho_payroll',
  'expenses',
  'documents',
  'performance',
  'tasks',
  'communication',
  'tickets',
  'reports',
  'users_roles',
  'audit_logs',
  'settings',
] as const;

export type ModuleCode = (typeof MODULES)[number];

export type PermissionAction =
  | 'canView'
  | 'canCreate'
  | 'canEdit'
  | 'canApprove'
  | 'canReject'
  | 'canDelete'
  | 'canDownload'
  | 'canExport';

export interface PermissionMatrixEntry {
  role: RoleCode;
  module: ModuleCode;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canReject: boolean;
  canDelete: boolean;
  canDownload: boolean;
  canExport: boolean;
}

export function buildDefaultPermissions(): PermissionMatrixEntry[] {
  const entries: PermissionMatrixEntry[] = [];

  for (const role of ROLES) {
    for (const module of MODULES) {
      const base: PermissionMatrixEntry = {
        role,
        module,
        canView: false,
        canCreate: false,
        canEdit: false,
        canApprove: false,
        canReject: false,
        canDelete: false,
        canDownload: false,
        canExport: false,
      };

      if (role === 'SUPER_ADMIN') {
        entries.push({
          ...base,
          canView: true,
          canCreate: true,
          canEdit: true,
          canApprove: true,
          canReject: true,
          canDelete: true,
          canDownload: true,
          canExport: true,
        });
        continue;
      }

      if (role === 'HR_ADMIN') {
        const isHrDomain = !['settings'].includes(module);
        entries.push({
          ...base,
          canView: true,
          canCreate: isHrDomain && module !== 'audit_logs',
          canEdit: isHrDomain && module !== 'audit_logs',
          canApprove: ['onboarding', 'offboarding', 'attendance', 'leaves', 'performance', 'tickets'].includes(module),
          canReject: ['onboarding', 'offboarding', 'attendance', 'leaves', 'tickets'].includes(module),
          canDelete: ['employees', 'onboarding', 'organization', 'documents', 'communication', 'tasks'].includes(module),
          canDownload: true,
          canExport: true,
        });
        continue;
      }

      if (role === 'HR_EXECUTIVE') {
        const execModules = ['employees', 'onboarding', 'offboarding', 'organization', 'attendance', 'leaves', 'documents', 'communication', 'tickets', 'tasks', 'performance'];
        entries.push({
          ...base,
          canView: execModules.includes(module) || module === 'reports',
          canCreate: execModules.includes(module),
          canEdit: ['employees', 'onboarding', 'attendance', 'documents', 'tickets', 'tasks'].includes(module),
          canApprove: ['onboarding', 'attendance'].includes(module),
          canReject: ['onboarding'].includes(module),
          canDownload: ['documents', 'reports'].includes(module),
          canExport: module === 'reports',
        });
        continue;
      }

      if (role === 'FINANCE_ADMIN') {
        const finModules = ['payroll', 'zoho_payroll', 'expenses', 'reports', 'employees', 'documents', 'tickets'];
        entries.push({
          ...base,
          canView: finModules.includes(module) || module === 'audit_logs',
          canCreate: ['payroll', 'expenses', 'zoho_payroll'].includes(module),
          canEdit: ['payroll', 'expenses', 'zoho_payroll'].includes(module),
          canApprove: ['expenses', 'payroll'].includes(module),
          canReject: ['expenses', 'payroll'].includes(module),
          canDownload: ['payroll', 'expenses', 'documents', 'reports'].includes(module),
          canExport: ['payroll', 'expenses', 'reports'].includes(module),
        });
        continue;
      }

      if (role === 'DEPT_HEAD' || role === 'MANAGER') {
        const mgrModules = ['employees', 'onboarding', 'offboarding', 'attendance', 'leaves', 'expenses', 'performance', 'tasks', 'communication', 'tickets', 'documents', 'reports'];
        entries.push({
          ...base,
          canView: mgrModules.includes(module),
          canCreate: ['tasks', 'performance', 'leaves', 'expenses', 'tickets', 'communication', 'attendance'].includes(module),
          canEdit: ['tasks', 'performance'].includes(module),
          canApprove: ['onboarding', 'offboarding', 'attendance', 'leaves', 'expenses', 'performance'].includes(module),
          canReject: ['onboarding', 'offboarding', 'attendance', 'leaves', 'expenses'].includes(module),
          canDownload: ['documents', 'reports'].includes(module),
          canExport: role === 'DEPT_HEAD' && module === 'reports',
        });
        continue;
      }

      if (role === 'AUDITOR') {
        entries.push({
          ...base,
          canView: true,
          canDownload: ['documents', 'reports', 'audit_logs', 'payroll'].includes(module),
          canExport: ['reports', 'audit_logs', 'payroll', 'expenses', 'attendance', 'leaves'].includes(module),
        });
        continue;
      }

      if (role === 'IT_ADMIN') {
        const itModules = ['users_roles', 'settings', 'audit_logs', 'tickets', 'offboarding', 'onboarding', 'employees', 'zoho_payroll'];
        entries.push({
          ...base,
          canView: itModules.includes(module),
          canCreate: ['users_roles', 'tickets'].includes(module),
          canEdit: ['users_roles', 'settings', 'offboarding', 'tickets', 'zoho_payroll'].includes(module),
          canApprove: ['offboarding'].includes(module),
          canExport: ['audit_logs'].includes(module),
        });
        continue;
      }

      // EMPLOYEE self-service permissions (scoped strictly to own records in backend handlers)
      const selfModules = ['attendance', 'leaves', 'payroll', 'expenses', 'documents', 'performance', 'tasks', 'communication', 'tickets', 'offboarding'];
      entries.push({
        ...base,
        canView: selfModules.includes(module),
        canCreate: ['attendance', 'leaves', 'expenses', 'documents', 'tickets', 'offboarding', 'tasks'].includes(module),
        canEdit: ['performance', 'tasks'].includes(module),
        canDownload: ['payroll', 'documents'].includes(module),
      });
    }
  }

  return entries;
}

export function isAdminPortalRole(role: string): boolean {
  return ['SUPER_ADMIN', 'HR_ADMIN', 'HR_EXECUTIVE', 'FINANCE_ADMIN', 'AUDITOR', 'IT_ADMIN'].includes(role);
}

export function isManagerPortalRole(role: string): boolean {
  return ['SUPER_ADMIN', 'HR_ADMIN', 'DEPT_HEAD', 'MANAGER'].includes(role);
}
