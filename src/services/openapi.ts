export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Allientic HRMS API',
    version: '1.0.0',
    description:
      'Enterprise HRMS, Employee Onboarding, Attendance, Leave, Zoho Payroll Integration, Document Vault, RBAC, and Audit API for Allientic Lab Technologies.',
    contact: {
      name: 'Allientic Lab Technologies IT & HR Engineering',
      url: 'https://hr.xperiserv.in',
      email: 'hr@xperiserv.in',
    },
  },
  servers: [
    {
      url: 'https://hr.xperiserv.in/api',
      description: 'Production Single-Domain API',
    },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Firebase ID Token or Allientic Session Token',
      },
    },
  },
  security: [{ BearerAuth: [] }],
  paths: {
    '/health': {
      get: { summary: 'System health check', tags: ['System'], responses: { '200': { description: 'OK' } } },
    },
    '/auth/me': {
      get: { summary: 'Get authenticated user profile, employee record, and RBAC permissions', tags: ['Authentication'], responses: { '200': { description: 'Authenticated user context' } } },
    },
    '/auth/otp/request': {
      post: { summary: 'Send a 6-digit login OTP to work email via SMTP for Admin or Employee portal', tags: ['Authentication'], responses: { '200': { description: 'Email OTP challenge issued' }, '503': { description: 'SMTP server not configured' } } },
    },
    '/auth/otp/verify': {
      post: { summary: 'Verify 6-digit OTP challenge and issue a server-verified session token', tags: ['Authentication'], responses: { '200': { description: 'Session bearer token' }, '401': { description: 'Invalid or expired OTP' } } },
    },
    '/auth/login': {
      post: { summary: 'Sign in with corporate email, password, and optional TOTP MFA code', tags: ['Authentication'], responses: { '200': { description: 'Session bearer token' }, '401': { description: 'Invalid credentials' } } },
    },
    '/auth/claim-admin': {
      post: { summary: 'First-run Super Admin password setup (locks automatically once claimed)', tags: ['Authentication'], responses: { '201': { description: 'Admin account claimed' } } },
    },
    '/auth/mfa/setup': {
      post: { summary: 'Generate encrypted RFC 6238 TOTP MFA secret', tags: ['Security & MFA'], responses: { '200': { description: 'TOTP provisioning URI' } } },
    },
    '/auth/mfa/verify': {
      post: { summary: 'Verify 6-digit TOTP code and enable MFA', tags: ['Security & MFA'], responses: { '200': { description: 'MFA enabled' } } },
    },
    '/dashboard/admin': {
      get: { summary: 'Admin Portal executive metrics, attendance overview, birthdays, anniversaries', tags: ['Dashboards'], responses: { '200': { description: 'Dashboard summary' } } },
    },
    '/employees': {
      get: { summary: 'List employees with department, designation, branch, shift, and search filters', tags: ['Employees'], responses: { '200': { description: 'Employee array' } } },
      post: { summary: 'Create employee with encrypted PAN/bank fields and auto Employee ID generation', tags: ['Employees'], responses: { '201': { description: 'Created employee' } } },
    },
    '/onboarding': {
      get: { summary: 'List employee onboarding workflows', tags: ['Onboarding'], responses: { '200': { description: 'Onboarding records' } } },
      post: { summary: 'Send onboarding invitation and create workflow', tags: ['Onboarding'], responses: { '201': { description: 'Created onboarding record' } } },
    },
    '/onboarding/{id}/advance': {
      post: { summary: 'Save draft, verify HR, approve manager, or complete onboarding with Employee ID generation', tags: ['Onboarding'], responses: { '200': { description: 'Updated workflow' } } },
    },
    '/offboarding': {
      get: { summary: 'List employee resignations and offboarding clearances', tags: ['Offboarding'], responses: { '200': { description: 'Offboarding list' } } },
      post: { summary: 'Submit resignation / initiate offboarding', tags: ['Offboarding'], responses: { '201': { description: 'Created offboarding record' } } },
    },
    '/attendance/check-in': {
      post: { summary: 'Record attendance check-in with shift grace evaluation and optional consented geolocation', tags: ['Attendance'], responses: { '201': { description: 'Attendance log created' } } },
    },
    '/attendance/check-out': {
      post: { summary: 'Record check-out and compute working/overtime/early-departure minutes', tags: ['Attendance'], responses: { '200': { description: 'Updated attendance log' } } },
    },
    '/leaves/requests': {
      get: { summary: 'List leave requests scoped by role (self or organization)', tags: ['Leaves'], responses: { '200': { description: 'Leave requests' } } },
      post: { summary: 'Apply for leave with balance validation', tags: ['Leaves'], responses: { '201': { description: 'Leave request created' } } },
    },
    '/leaves/requests/{id}/decision': {
      post: { summary: 'Approval, rejection, or cancellation of leave requests', tags: ['Leaves'], responses: { '200': { description: 'Decision recorded' } } },
    },
    '/integrations/zoho/status': {
      get: { summary: 'Get Zoho Payroll OAuth connection status, mappings, and sync logs', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Zoho status' } } },
    },
    '/integrations/zoho/auth-url': {
      get: { summary: 'Generate official Zoho Payroll OAuth 2.0 authorization URL', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'OAuth URL' } } },
    },
    '/integrations/zoho/sync': {
      post: { summary: 'Trigger live Zoho Payroll synchronization for employees, departments, or payslips', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Sync log result' } } },
    },
    '/admin/integrations/smtp': {
      get: { summary: 'Get SMTP email & OTP delivery configuration status (secrets masked)', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'SMTP status' } } },
      put: { summary: 'Save encrypted SMTP host, port, credentials, and sender address', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Saved SMTP status' } } },
    },
    '/admin/integrations/smtp/test': {
      post: { summary: 'Send a live test email through configured SMTP server', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Delivery status' } } },
    },
    '/admin/integrations/cpaas': {
      get: { summary: 'Get CPaaS SMS & WhatsApp OTP gateway configuration (tokens masked)', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'CPaaS status' } } },
      put: { summary: 'Save encrypted CPaaS provider credentials (Twilio, MSG91, Gupshup, Vonage, or HTTPS Webhook)', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Saved CPaaS status' } } },
    },
    '/admin/integrations/cpaas/test': {
      post: { summary: 'Send a live test SMS or WhatsApp message via CPaaS gateway', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Delivery status' } } },
    },
    '/admin/whitelabel': {
      get: { summary: 'Get active Whitelabel branding (name, logo, favicon, accent color, login copy)', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Whitelabel config' } } },
      put: { summary: 'Update Whitelabel branding across Admin and Employee portals', tags: ['Integrations (SMTP / Zoho / CPaaS / Whitelabel)'], responses: { '200': { description: 'Saved Whitelabel config' } } },
    },
    '/expenses': {
      get: { summary: 'List expense claims and reimbursement tracking', tags: ['Expenses'], responses: { '200': { description: 'Expenses list' } } },
      post: { summary: 'Submit expense claim with optional receipt upload', tags: ['Expenses'], responses: { '201': { description: 'Expense created' } } },
    },
    '/documents/upload': {
      post: { summary: 'Upload private document to encrypted path-confined storage', tags: ['Documents'], responses: { '201': { description: 'Document stored' } } },
    },
    '/documents/{id}/download': {
      get: { summary: 'Permission-checked document download with download counter and audit trail', tags: ['Documents'], responses: { '200': { description: 'Binary file stream' } } },
    },
    '/performance/reviews': {
      get: { summary: 'List quarterly and annual performance reviews with KPIs and OKRs', tags: ['Performance'], responses: { '200': { description: 'Reviews' } } },
      post: { summary: 'Create or update performance review', tags: ['Performance'], responses: { '201': { description: 'Review saved' } } },
    },
    '/tasks': {
      get: { summary: 'List tasks and project assignments', tags: ['Tasks'], responses: { '200': { description: 'Tasks' } } },
      post: { summary: 'Create task with assignee, department, deadline, and priority', tags: ['Tasks'], responses: { '201': { description: 'Task created' } } },
    },
    '/tickets': {
      get: { summary: 'List HR & IT internal support tickets', tags: ['Support Tickets'], responses: { '200': { description: 'Tickets' } } },
      post: { summary: 'Create support ticket', tags: ['Support Tickets'], responses: { '201': { description: 'Ticket created' } } },
    },
    '/reports/{type}/export': {
      get: { summary: 'Download CSV report for directory, attendance, leaves, payroll, expenses, onboarding, offboarding, performance, or audit', tags: ['Reports'], responses: { '200': { description: 'text/csv download' } } },
    },
    '/admin/roles/permissions': {
      get: { summary: 'Get granular RBAC permission matrix', tags: ['RBAC & Admin'], responses: { '200': { description: 'Permission matrix' } } },
      put: { summary: 'Update granular permission flags for a role and module', tags: ['RBAC & Admin'], responses: { '200': { description: 'Updated permission' } } },
    },
    '/admin/audit-logs': {
      get: { summary: 'Query immutable security and HR audit trail', tags: ['RBAC & Admin'], responses: { '200': { description: 'Audit logs' } } },
    },
  },
};
