import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { employees, notifications, systemSettings } from '../db/schema.ts';
import { BatchEmailResult, sendBatchTransactionalEmails, sendTransactionalEmail } from './mailer.ts';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.length > 0 && !trimmed.includes('://')) return `https://${trimmed}`;
  return 'https://hr.xperiserv.in';
}

interface BrandEmailContext {
  brandName: string;
  companyName: string;
  portalUrl: string;
  accentColor: string;
}

async function getBrandEmailContext(): Promise<BrandEmailContext> {
  let brandName = 'Allientic HRMS';
  let companyName = 'Allientic Lab Technologies';
  let portalUrl = sanitizeHttpUrl(process.env.PRIMARY_DOMAIN || process.env.APP_URL || 'https://hr.xperiserv.in');
  let accentColor = '#4f46e5';

  try {
    const [wl] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'whitelabel_config'))
      .limit(1);
    const val = (wl?.value || {}) as Record<string, unknown>;
    if (typeof val.brandName === 'string' && val.brandName.trim()) brandName = val.brandName.trim();
    if (typeof val.companyName === 'string' && val.companyName.trim()) companyName = val.companyName.trim();
    if (typeof val.primaryDomain === 'string' && val.primaryDomain.trim()) {
      portalUrl = sanitizeHttpUrl(val.primaryDomain);
    }
    if (typeof val.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.primaryColor.trim())) {
      accentColor = val.primaryColor.trim();
    }
  } catch {
    // Use defaults
  }

  return { brandName, companyName, portalUrl, accentColor };
}

function wrapBrandedEmailHtml(params: {
  brand: BrandEmailContext;
  eyebrow: string;
  heading: string;
  greeting: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaHref: string;
  officeEmail: string;
}): string {
  const { brand, eyebrow, heading, greeting, bodyHtml, ctaLabel, ctaHref, officeEmail } = params;
  return `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:22px 28px;background:#0f172a;color:#ffffff;">
                <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;font-weight:600;">${escapeHtml(brand.companyName)}</div>
                <div style="font-size:18px;font-weight:700;margin-top:4px;">${escapeHtml(brand.brandName)}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:${brand.accentColor};font-weight:700;margin-bottom:6px;">${escapeHtml(eyebrow)}</div>
                <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#0f172a;">${escapeHtml(heading)}</h1>
                <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(greeting)}</p>
                ${bodyHtml}
                <div style="margin:24px 0 16px;">
                  <a href="${escapeHtml(ctaHref)}" style="display:inline-block;padding:11px 20px;background:${brand.accentColor};color:#ffffff;text-decoration:none;border-radius:10px;font-size:13px;font-weight:600;">${escapeHtml(ctaLabel)}</a>
                </div>
                <p style="margin:18px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11px;line-height:1.6;color:#64748b;">
                  Sent exclusively to your assigned corporate / office email ID (<strong>${escapeHtml(officeEmail)}</strong>). Personal email IDs are kept separate from official HRMS communications.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface OfficeChangeItem {
  label: string;
  value: string;
}

export interface OfficeEmailNotifyResult {
  delivered: boolean;
  status: 'sent' | 'smtp_not_configured' | 'failed' | 'no_office_email';
  detail: string;
  recipient: string | null;
}

/**
 * Sends an official HRMS change notification strictly to the employee's assigned Corporate / Office Email ID (`workEmail`)
 * and records an in-app notification when the employee has a linked user account.
 */
export async function notifyEmployeeOfficeChange(params: {
  employee: {
    id: number;
    userId?: number | null;
    firstName: string;
    lastName: string;
    employeeCode?: string | null;
    workEmail: string | null | undefined;
  };
  title: string;
  summary: string;
  changes?: OfficeChangeItem[];
  eyebrow?: string;
  inAppType?: 'info' | 'action' | 'alert' | 'success';
  actionPath?: string;
}): Promise<OfficeEmailNotifyResult> {
  const officeEmail = (params.employee.workEmail || '').trim().toLowerCase();
  const fullName = `${params.employee.firstName} ${params.employee.lastName}`.trim();

  // Always record in-app notification if linked to a portal user
  if (params.employee.userId) {
    try {
      await db.insert(notifications).values({
        userId: params.employee.userId,
        title: params.title,
        message: params.summary,
        type: params.inAppType || 'info',
        link: params.actionPath || '/employee',
      });
    } catch {
      // Non-blocking
    }
  }

  if (!officeEmail || !officeEmail.includes('@')) {
    return {
      delivered: false,
      status: 'no_office_email',
      detail: 'No Corporate / Office Email ID assigned for this employee.',
      recipient: null,
    };
  }

  const brand = await getBrandEmailContext();
  const ctaHref = `${brand.portalUrl}${params.actionPath || '/employee'}`;
  const changes = params.changes || [];

  const changesHtml =
    changes.length > 0
      ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0;border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;overflow:hidden;font-size:13px;">
          ${changes
            .map(
              (c, idx) => `<tr>
                <td style="padding:10px 14px;background:#f8fafc;color:#475569;font-weight:600;width:40%;${idx > 0 ? 'border-top:1px solid #e2e8f0;' : ''}">${escapeHtml(c.label)}</td>
                <td style="padding:10px 14px;background:#ffffff;color:#0f172a;${idx > 0 ? 'border-top:1px solid #e2e8f0;' : ''}">${escapeHtml(c.value)}</td>
              </tr>`
            )
            .join('')}
        </table>`
      : '';

  const bodyHtml = `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(params.summary)}</p>${changesHtml}`;

  const html = wrapBrandedEmailHtml({
    brand,
    eyebrow: params.eyebrow || 'HRMS Official Update',
    heading: params.title,
    greeting: `Hello ${fullName}${params.employee.employeeCode ? ` (${params.employee.employeeCode})` : ''},`,
    bodyHtml,
    ctaLabel: 'Open Employee Portal',
    ctaHref,
    officeEmail,
  });

  const textLines = [
    `Hello ${fullName}${params.employee.employeeCode ? ` (${params.employee.employeeCode})` : ''},`,
    '',
    params.summary,
    ...(changes.length > 0 ? ['', ...changes.map((c) => `- ${c.label}: ${c.value}`)] : []),
    '',
    `Open Employee Portal: ${ctaHref}`,
    '',
    `Sent to your assigned corporate / office email ID (${officeEmail}).`,
    `— ${brand.companyName} (${brand.brandName})`,
  ];

  const delivery = await sendTransactionalEmail({
    to: officeEmail,
    subject: `[${brand.brandName}] ${params.title}`,
    text: textLines.join('\n'),
    html,
  });

  return {
    ...delivery,
    recipient: officeEmail,
  };
}

/**
 * Broadcasts an announcement strictly to active employees' assigned Corporate / Office Email IDs (`workEmail`)
 * and inserts in-app notifications for linked user accounts.
 */
export async function broadcastAnnouncementToOfficeEmails(params: {
  title: string;
  content: string;
  category: string;
  departmentId?: number | null;
  publishedBy: string;
  pinned?: boolean;
}): Promise<BatchEmailResult> {
  const conditions = [eq(employees.status, 'active')];
  if (params.departmentId && Number.isInteger(params.departmentId)) {
    conditions.push(eq(employees.departmentId, params.departmentId));
  }

  const targetEmployees = await db
    .select({
      id: employees.id,
      userId: employees.userId,
      firstName: employees.firstName,
      lastName: employees.lastName,
      employeeCode: employees.employeeCode,
      workEmail: employees.workEmail,
    })
    .from(employees)
    .where(and(...conditions));

  // Insert in-app notifications for employees with portal accounts
  const userIds = Array.from(
    new Set(targetEmployees.map((e) => e.userId).filter((uid): uid is number => typeof uid === 'number' && uid > 0))
  );
  if (userIds.length > 0) {
    try {
      await db.insert(notifications).values(
        userIds.map((userId) => ({
          userId,
          title: `Announcement: ${params.title}`,
          message: params.content.slice(0, 220),
          type: params.pinned ? 'alert' : 'info',
          link: '/employee',
        }))
      );
    } catch {
      // Non-blocking
    }
  }

  const brand = await getBrandEmailContext();
  const ctaHref = `${brand.portalUrl}/employee`;
  const categoryLabel =
    params.category === 'policy'
      ? 'Policy Update'
      : params.category === 'hr'
      ? 'HR Notice'
      : params.category === 'department'
      ? 'Department Announcement'
      : 'Company Announcement';

  const formattedParagraphs = params.content
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.65;color:#334155;">${escapeHtml(line)}</p>`)
    .join('');

  const messages = targetEmployees
    .filter((emp) => typeof emp.workEmail === 'string' && emp.workEmail.includes('@'))
    .map((emp) => {
      const officeEmail = emp.workEmail.trim().toLowerCase();
      const fullName = `${emp.firstName} ${emp.lastName}`.trim();
      const bodyHtml = `${formattedParagraphs}
        <div style="margin-top:16px;padding:12px 14px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0;font-size:12px;color:#475569;">
          <strong>Published by:</strong> ${escapeHtml(params.publishedBy)}
        </div>`;

      const html = wrapBrandedEmailHtml({
        brand,
        eyebrow: `${categoryLabel}${params.pinned ? ' · Pinned' : ''}`,
        heading: params.title,
        greeting: `Hello ${fullName},`,
        bodyHtml,
        ctaLabel: 'View in HRMS Portal',
        ctaHref,
        officeEmail,
      });

      const text = [
        `[${categoryLabel}] ${params.title}`,
        '',
        `Hello ${fullName},`,
        '',
        params.content,
        '',
        `Published by: ${params.publishedBy}`,
        `View in HRMS Portal: ${ctaHref}`,
        '',
        `Sent to your assigned corporate / office email ID (${officeEmail}).`,
        `— ${brand.companyName}`,
      ].join('\n');

      return {
        to: officeEmail,
        subject: `[${brand.brandName}] ${categoryLabel}: ${params.title}`,
        text,
        html,
      };
    });

  return sendBatchTransactionalEmails(messages);
}

/**
 * Broadcasts a newly added company holiday to active employees' Corporate / Office Email IDs (`workEmail`).
 */
export async function broadcastHolidayToOfficeEmails(params: {
  name: string;
  date: string;
  type: string;
  publishedBy: string;
}): Promise<BatchEmailResult> {
  return broadcastAnnouncementToOfficeEmails({
    title: `Holiday Added: ${params.name} (${params.date})`,
    content: `A new ${params.type} holiday "${params.name}" has been added to the company holiday calendar for ${params.date}.`,
    category: 'hr',
    publishedBy: params.publishedBy,
  });
}
