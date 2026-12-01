import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { systemSettings } from '../db/schema.ts';

export interface WhitelabelConfig {
  brandName: string;
  companyName: string;
  primaryDomain: string;
  supportEmail: string;
  logoUrl: string;
  faviconUrl: string;
  primaryColor: string;
  loginHeadline: string;
  loginSubtitle: string;
  footerText: string;
  hidePoweredBy: boolean;
}

export const DEFAULT_WHITELABEL: WhitelabelConfig = {
  brandName: 'Allientic HRMS',
  companyName: 'Allientic Lab Technologies Pvt. Ltd.',
  primaryDomain: 'https://hr.xperiserv.in',
  supportEmail: 'hr@xperiserv.in',
  logoUrl: '/icon.svg',
  faviconUrl: '/icon.svg',
  primaryColor: '#4f46e5',
  loginHeadline: 'Unified Workforce Platform',
  loginSubtitle: 'Secure Admin & Employee Self-Service portal with OTP authentication and Zoho Payroll sync.',
  footerText: 'Allientic Lab Technologies Pvt. Ltd.',
  hidePoweredBy: true,
};

function sanitizeSafeAssetUrl(url: unknown, fallback: string): string {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  // Allow root-relative asset paths (e.g., /icon.svg, /src/assets/...)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // invalid URL
  }
  return fallback;
}

function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

function sanitizeText(val: unknown, fallback: string, maxLen = 200): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

export function normalizeWhitelabel(raw?: Record<string, unknown> | null): WhitelabelConfig {
  if (!raw) return { ...DEFAULT_WHITELABEL };
  return {
    brandName: sanitizeText(raw.brandName, DEFAULT_WHITELABEL.brandName, 80),
    companyName: sanitizeText(raw.companyName, DEFAULT_WHITELABEL.companyName, 140),
    primaryDomain: sanitizeSafeAssetUrl(raw.primaryDomain, DEFAULT_WHITELABEL.primaryDomain),
    supportEmail: sanitizeText(raw.supportEmail, DEFAULT_WHITELABEL.supportEmail, 120),
    logoUrl: sanitizeSafeAssetUrl(raw.logoUrl, DEFAULT_WHITELABEL.logoUrl),
    faviconUrl: sanitizeSafeAssetUrl(raw.faviconUrl, DEFAULT_WHITELABEL.faviconUrl),
    primaryColor: sanitizeHexColor(raw.primaryColor, DEFAULT_WHITELABEL.primaryColor),
    loginHeadline: sanitizeText(raw.loginHeadline, DEFAULT_WHITELABEL.loginHeadline, 120),
    loginSubtitle: sanitizeText(raw.loginSubtitle, DEFAULT_WHITELABEL.loginSubtitle, 260),
    footerText: sanitizeText(raw.footerText, DEFAULT_WHITELABEL.footerText, 160),
    hidePoweredBy: typeof raw.hidePoweredBy === 'boolean' ? raw.hidePoweredBy : DEFAULT_WHITELABEL.hidePoweredBy,
  };
}

export async function getWhitelabelConfig(): Promise<WhitelabelConfig> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'whitelabel_config'))
      .limit(1);
    if (row?.value) {
      return normalizeWhitelabel(row.value as Record<string, unknown>);
    }
    // Fallback to legacy company_profile if whitelabel_config not saved yet
    const [company] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'company_profile'))
      .limit(1);
    if (company?.value) {
      return normalizeWhitelabel(company.value as Record<string, unknown>);
    }
  } catch {
    // fallback
  }
  return { ...DEFAULT_WHITELABEL };
}

export async function saveWhitelabelConfig(
  input: Partial<WhitelabelConfig>,
  updatedBy: string
): Promise<WhitelabelConfig> {
  const current = await getWhitelabelConfig();
  const merged = normalizeWhitelabel({ ...current, ...input });

  await db
    .insert(systemSettings)
    .values({
      key: 'whitelabel_config',
      value: merged as unknown as Record<string, unknown>,
      isSecret: false,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        value: merged as unknown as Record<string, unknown>,
        isSecret: false,
        updatedBy,
        updatedAt: new Date(),
      },
    });

  return merged;
}
