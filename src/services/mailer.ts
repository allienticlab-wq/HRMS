import nodemailer from 'nodemailer';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { systemSettings } from '../db/schema.ts';
import { decryptSensitive, encryptSensitive } from '../lib/crypto.ts';

export interface SmtpRuntimeConfig {
  configured: boolean;
  source: 'database' | 'environment' | 'none';
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
}

export interface SmtpPublicStatus {
  configured: boolean;
  source: 'database' | 'environment' | 'none';
  host: string;
  port: number;
  secure: boolean;
  username: string;
  hasPassword: boolean;
  fromName: string;
  fromEmail: string;
}

async function getDbSmtpRow(): Promise<Record<string, unknown> | null> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'smtp_config'))
      .limit(1);
    return (row?.value as Record<string, unknown>) || null;
  } catch {
    return null;
  }
}

export async function getSmtpRuntimeConfig(): Promise<SmtpRuntimeConfig> {
  const dbCfg = await getDbSmtpRow();
  if (dbCfg && typeof dbCfg.host === 'string' && dbCfg.host.trim() && typeof dbCfg.username === 'string' && dbCfg.username.trim()) {
    let password = '';
    if (typeof dbCfg.passwordEnc === 'string' && dbCfg.passwordEnc) {
      try {
        password = decryptSensitive(dbCfg.passwordEnc);
      } catch {
        password = '';
      }
    }
    const configured = Boolean(dbCfg.host.trim() && dbCfg.username.trim() && password);
    return {
      configured,
      source: configured ? 'database' : 'none',
      host: dbCfg.host.trim(),
      port: Number(dbCfg.port || 587),
      secure: Boolean(dbCfg.secure),
      username: dbCfg.username.trim(),
      password,
      fromName: String(dbCfg.fromName || 'Allientic HRMS'),
      fromEmail: String(dbCfg.fromEmail || dbCfg.username.trim() || 'hr@xperiserv.in'),
    };
  }

  const envHost = process.env.SMTP_HOST?.trim() || '';
  const envUser = process.env.SMTP_USER?.trim() || '';
  const envPass = process.env.SMTP_PASS || '';
  const envFrom = process.env.SMTP_FROM?.trim() || 'Allientic HRMS <hr@xperiserv.in>';
  const fromMatch = envFrom.match(/^(.*)<([^>]+)>$/);
  const fromName = fromMatch ? fromMatch[1].trim() : 'Allientic HRMS';
  const fromEmail = fromMatch ? fromMatch[2].trim() : envFrom;

  const configured = Boolean(envHost && envUser && envPass);
  return {
    configured,
    source: configured ? 'environment' : 'none',
    host: envHost,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    username: envUser,
    password: envPass,
    fromName,
    fromEmail,
  };
}

export async function getSmtpStatus(): Promise<SmtpPublicStatus> {
  const cfg = await getSmtpRuntimeConfig();
  return {
    configured: cfg.configured,
    source: cfg.source,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    username: cfg.username,
    hasPassword: Boolean(cfg.password),
    fromName: cfg.fromName,
    fromEmail: cfg.fromEmail,
  };
}

export async function saveSmtpConfig(
  input: {
    host: string;
    port: number;
    secure: boolean;
    username: string;
    password?: string;
    fromName: string;
    fromEmail: string;
  },
  updatedBy: string
): Promise<SmtpPublicStatus> {
  const existing = await getDbSmtpRow();
  let passwordEnc = typeof existing?.passwordEnc === 'string' ? existing.passwordEnc : '';
  if (input.password && input.password.trim().length > 0) {
    passwordEnc = encryptSensitive(input.password.trim());
  }

  const value: Record<string, unknown> = {
    host: input.host.trim(),
    port: Math.max(1, Math.min(65535, Number(input.port) || 587)),
    secure: Boolean(input.secure),
    username: input.username.trim(),
    passwordEnc,
    fromName: input.fromName.trim() || 'Allientic HRMS',
    fromEmail: input.fromEmail.trim() || input.username.trim(),
  };

  await db
    .insert(systemSettings)
    .values({
      key: 'smtp_config',
      value,
      isSecret: true,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, isSecret: true, updatedBy, updatedAt: new Date() },
    });

  return getSmtpStatus();
}

function sanitizeEmailHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<{ delivered: boolean; status: 'sent' | 'smtp_not_configured' | 'failed'; detail: string }> {
  const smtp = await getSmtpRuntimeConfig();
  if (!smtp.configured) {
    return {
      delivered: false,
      status: 'smtp_not_configured',
      detail: 'SMTP is not configured. Configure SMTP in Admin → Integrations & Whitelabel or server secrets.',
    };
  }

  const safeTo = sanitizeEmailHeader(params.to);
  const safeSubject = sanitizeEmailHeader(params.subject);

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.username,
        pass: smtp.password,
      },
    });

    await transporter.sendMail({
      from: `${sanitizeEmailHeader(smtp.fromName)} <${sanitizeEmailHeader(smtp.fromEmail)}>`,
      to: safeTo,
      subject: safeSubject,
      text: params.text,
      ...(params.html ? { html: params.html } : {}),
    });

    return { delivered: true, status: 'sent', detail: `Email delivered to ${safeTo} via ${smtp.host}` };
  } catch (err: unknown) {
    return {
      delivered: false,
      status: 'failed',
      detail: err instanceof Error ? err.message : 'SMTP delivery failed',
    };
  }
}

export interface BatchEmailResult {
  attempted: number;
  sent: number;
  failed: number;
  status: 'sent' | 'partial' | 'smtp_not_configured' | 'no_recipients' | 'failed';
  detail: string;
}

export async function sendBatchTransactionalEmails(
  messages: Array<{ to: string; subject: string; text: string; html?: string }>
): Promise<BatchEmailResult> {
  const seen = new Set<string>();
  const uniqueMessages = messages.filter((m) => {
    const normalized = sanitizeEmailHeader(m.to).toLowerCase();
    if (!normalized || !normalized.includes('@') || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });

  if (uniqueMessages.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      failed: 0,
      status: 'no_recipients',
      detail: 'No active employees with assigned Corporate / Office Email IDs were found.',
    };
  }

  const smtp = await getSmtpRuntimeConfig();
  if (!smtp.configured) {
    return {
      attempted: uniqueMessages.length,
      sent: 0,
      failed: 0,
      status: 'smtp_not_configured',
      detail: 'SMTP is not configured. Configure SMTP in Admin → Integrations & Whitelabel to deliver emails to employee office mail IDs.',
    };
  }

  const transporter = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.username,
      pass: smtp.password,
    },
  });

  const fromHeader = `${sanitizeEmailHeader(smtp.fromName)} <${sanitizeEmailHeader(smtp.fromEmail)}>`;
  let sent = 0;
  let failed = 0;
  let lastError = '';

  try {
    for (const msg of uniqueMessages) {
      try {
        await transporter.sendMail({
          from: fromHeader,
          to: sanitizeEmailHeader(msg.to),
          subject: sanitizeEmailHeader(msg.subject),
          text: msg.text,
          ...(msg.html ? { html: msg.html } : {}),
        });
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        lastError = err instanceof Error ? err.message : 'SMTP delivery error';
      }
    }
  } finally {
    transporter.close();
  }

  if (sent === uniqueMessages.length) {
    return {
      attempted: uniqueMessages.length,
      sent,
      failed: 0,
      status: 'sent',
      detail: `Delivered to ${sent} employee office email ID(s) via ${smtp.host}.`,
    };
  }
  if (sent > 0) {
    return {
      attempted: uniqueMessages.length,
      sent,
      failed,
      status: 'partial',
      detail: `Delivered to ${sent} of ${uniqueMessages.length} office email ID(s) (${failed} failed${lastError ? `: ${lastError}` : ''}).`,
    };
  }
  return {
    attempted: uniqueMessages.length,
    sent: 0,
    failed,
    status: 'failed',
    detail: lastError || 'Failed to deliver emails via SMTP.',
  };
}

