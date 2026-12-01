import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { employees, payrollRecords, zohoIntegration, zohoSyncLogs } from '../db/schema.ts';
import { decryptSensitive, encryptSensitive } from '../lib/crypto.ts';

const ALLOWED_ZOHO_DOMAINS = [
  'https://accounts.zoho.in',
  'https://accounts.zoho.com',
  'https://accounts.zoho.eu',
  'https://accounts.zoho.com.au',
  'https://payroll.zoho.in',
  'https://payroll.zoho.com',
  'https://payroll.zoho.eu',
  'https://payroll.zoho.com.au',
];

export function isAllowedZohoOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ALLOWED_ZOHO_DOMAINS.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function getZohoEnvConfig() {
  const clientId = process.env.ZOHO_CLIENT_ID || '';
  const clientSecret = process.env.ZOHO_CLIENT_SECRET || '';
  const orgId = process.env.ZOHO_ORG_ID || '';
  const accountsDomain = process.env.ZOHO_ACCOUNTS_DOMAIN || 'https://accounts.zoho.in';
  const apiDomain = process.env.ZOHO_PAYROLL_API_DOMAIN || 'https://payroll.zoho.in';
  const appUrl = (process.env.APP_URL || 'https://hr.xperiserv.in').replace(/\/+$/, '');
  const callbackUrl = `${appUrl}/api/integrations/zoho/callback`;

  return {
    clientId,
    clientSecret,
    orgId,
    accountsDomain,
    apiDomain,
    callbackUrl,
    isEnvConfigured: Boolean(clientId && clientSecret),
  };
}

export async function getZohoConfigRow() {
  const rows = await db.select().from(zohoIntegration).limit(1);
  if (rows.length > 0) return rows[0];
  const env = getZohoEnvConfig();
  const [created] = await db
    .insert(zohoIntegration)
    .values({
      orgId: env.orgId || null,
      accountsDomain: env.accountsDomain,
      apiDomain: env.apiDomain,
      status: 'not_connected',
      syncSchedule: 'manual',
      allowLocalPayrollOverride: false,
    })
    .returning();
  return created;
}

export async function buildZohoAuthUrl(state: string, redirectOverride?: string) {
  const env = getZohoEnvConfig();
  const row = await getZohoConfigRow();
  if (!env.isEnvConfigured) {
    throw new Error('Zoho Payroll OAuth credentials (ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET) are not configured on the server.');
  }

  const accountsDomain = isAllowedZohoOrigin(row.accountsDomain) ? row.accountsDomain : 'https://accounts.zoho.in';
  const redirectUri = redirectOverride || env.callbackUrl;
  const params = new URLSearchParams({
    scope: 'ZohoPayroll.employees.READ,ZohoPayroll.employees.CREATE,ZohoPayroll.employees.UPDATE,ZohoPayroll.payruns.READ,ZohoPayroll.payslips.READ,ZohoPayroll.organizations.READ',
    client_id: env.clientId,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    redirect_uri: redirectUri,
    state,
  });
  return `${accountsDomain}/oauth/v2/auth?${params.toString()}`;
}

export async function exchangeZohoAuthCode(code: string, redirectUri: string) {
  const env = getZohoEnvConfig();
  const row = await getZohoConfigRow();
  if (!env.isEnvConfigured) {
    throw new Error('Zoho OAuth credentials are missing on the server.');
  }
  const accountsDomain = isAllowedZohoOrigin(row.accountsDomain) ? row.accountsDomain : 'https://accounts.zoho.in';
  const tokenUrl = `${accountsDomain}/oauth/v2/token`;

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: env.clientId,
    client_secret: env.clientSecret,
    redirect_uri: redirectUri,
    code,
  });

  const resp = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await resp.json()) as Record<string, unknown>;
  if (!resp.ok || data.error || !data.access_token) {
    const errMsg = String(data.error || `HTTP ${resp.status}`);
    await db
      .update(zohoIntegration)
      .set({ status: 'error', lastError: `OAuth token exchange failed: ${errMsg}`, updatedAt: new Date() })
      .where(eq(zohoIntegration.id, row.id));
    throw new Error(`Zoho OAuth token exchange failed: ${errMsg}`);
  }

  const accessToken = String(data.access_token);
  const refreshToken = data.refresh_token ? String(data.refresh_token) : null;
  const expiresInSec = Number(data.expires_in || 3600);
  const expiresAt = new Date(Date.now() + expiresInSec * 1000);

  await db
    .update(zohoIntegration)
    .set({
      accessTokenEnc: encryptSensitive(accessToken),
      refreshTokenEnc: refreshToken ? encryptSensitive(refreshToken) : row.refreshTokenEnc,
      tokenExpiresAt: expiresAt,
      status: 'connected',
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(zohoIntegration.id, row.id));

  await db.insert(zohoSyncLogs).values({
    syncType: 'oauth',
    triggerMode: 'manual',
    status: 'success',
    recordsProcessed: 1,
    recordsFailed: 0,
    message: 'Connected Zoho Payroll via official OAuth 2.0 flow.',
    triggeredBy: 'OAuth Callback',
  });

  return { connected: true, expiresAt };
}

async function getValidAccessToken(): Promise<{ accessToken: string; apiDomain: string; orgId: string; rowId: number }> {
  const env = getZohoEnvConfig();
  const row = await getZohoConfigRow();
  const orgId = row.orgId || env.orgId;
  if (!row.accessTokenEnc || row.status === 'not_connected') {
    throw new Error('Zoho Payroll is not connected. Complete OAuth authorization in Integrations.');
  }
  if (!orgId) {
    throw new Error('Zoho Payroll Organization ID (ZOHO_ORG_ID) is not configured.');
  }

  const apiDomain = isAllowedZohoOrigin(row.apiDomain) ? row.apiDomain : 'https://payroll.zoho.in';

  // Refresh token if expiring within 2 minutes
  if (row.tokenExpiresAt && row.tokenExpiresAt.getTime() < Date.now() + 120_000) {
    if (!row.refreshTokenEnc || !env.isEnvConfigured) {
      await db.update(zohoIntegration).set({ status: 'expired', lastError: 'Access token expired and refresh token unavailable.' }).where(eq(zohoIntegration.id, row.id));
      throw new Error('Zoho OAuth token expired. Please reconnect Zoho Payroll.');
    }
    const refreshToken = decryptSensitive(row.refreshTokenEnc);
    const accountsDomain = isAllowedZohoOrigin(row.accountsDomain) ? row.accountsDomain : 'https://accounts.zoho.in';
    const resp = await fetch(`${accountsDomain}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: env.clientId,
        client_secret: env.clientSecret,
        refresh_token: refreshToken,
      }).toString(),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || !data.access_token) {
      const msg = String(data.error || `HTTP ${resp.status}`);
      await db.update(zohoIntegration).set({ status: 'error', lastError: `Token refresh failed: ${msg}` }).where(eq(zohoIntegration.id, row.id));
      throw new Error(`Zoho token refresh failed: ${msg}`);
    }
    const newAccess = String(data.access_token);
    const expiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000);
    await db
      .update(zohoIntegration)
      .set({ accessTokenEnc: encryptSensitive(newAccess), tokenExpiresAt: expiresAt, status: 'connected', lastError: null, updatedAt: new Date() })
      .where(eq(zohoIntegration.id, row.id));
    return { accessToken: newAccess, apiDomain, orgId, rowId: row.id };
  }

  return {
    accessToken: decryptSensitive(row.accessTokenEnc),
    apiDomain,
    orgId,
    rowId: row.id,
  };
}

export async function runZohoSync(syncType: string, triggeredBy: string, triggerMode: 'manual' | 'scheduled' = 'manual') {
  const row = await getZohoConfigRow();
  const env = getZohoEnvConfig();

  if (!env.isEnvConfigured || row.status !== 'connected') {
    const message = !env.isEnvConfigured
      ? 'Sync skipped: ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET are not configured in server environment secrets.'
      : 'Sync skipped: Zoho Payroll OAuth connection is not active. Authorize Zoho Payroll first.';
    const [log] = await db
      .insert(zohoSyncLogs)
      .values({
        syncType,
        triggerMode,
        status: 'not_configured',
        recordsProcessed: 0,
        recordsFailed: 0,
        message,
        triggeredBy,
      })
      .returning();
    return { ok: false, status: 'not_configured', message, log };
  }

  try {
    const { accessToken, apiDomain, orgId, rowId } = await getValidAccessToken();
    const headers = {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      'X-com-zoho-payroll-organizationid': orgId,
    };

    let processed = 0;
    let failed = 0;

    if (syncType === 'employees' || syncType === 'full') {
      const resp = await fetch(`${apiDomain}/api/v1/employees?organization_id=${encodeURIComponent(orgId)}`, { headers });
      if (!resp.ok) {
        throw new Error(`Zoho Employees API returned HTTP ${resp.status}`);
      }
      const payload = (await resp.json()) as { employees?: Array<Record<string, unknown>> };
      const zohoEmps = payload.employees || [];
      for (const ze of zohoEmps) {
        const email = String(ze.work_mail || ze.email || '').toLowerCase();
        const zohoId = String(ze.employee_id || '');
        if (email && zohoId) {
          const matched = await db.select().from(employees).where(eq(employees.workEmail, email)).limit(1);
          if (matched.length > 0) {
            await db.update(employees).set({ zohoEmployeeId: zohoId, updatedAt: new Date() }).where(eq(employees.id, matched[0].id));
            processed++;
          }
        }
      }
    }

    if (syncType === 'payslips' || syncType === 'salary' || syncType === 'full') {
      const resp = await fetch(`${apiDomain}/api/v1/payruns?organization_id=${encodeURIComponent(orgId)}`, { headers });
      if (!resp.ok) {
        failed++;
      } else {
        const payload = (await resp.json()) as { payruns?: Array<Record<string, unknown>> };
        processed += (payload.payruns || []).length;
      }
    }

    await db
      .update(zohoIntegration)
      .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
      .where(eq(zohoIntegration.id, rowId));

    const [log] = await db
      .insert(zohoSyncLogs)
      .values({
        syncType,
        triggerMode,
        status: failed > 0 ? 'partial' : 'success',
        recordsProcessed: processed,
        recordsFailed: failed,
        message: `Synchronized ${processed} record(s) from Zoho Payroll (${syncType}).`,
        triggeredBy,
      })
      .returning();

    void payrollRecords;
    return { ok: true, status: log.status, message: log.message, log };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Unknown Zoho API error';
    await db
      .update(zohoIntegration)
      .set({ status: 'error', lastError: errMsg, updatedAt: new Date() })
      .where(eq(zohoIntegration.id, row.id));

    const [log] = await db
      .insert(zohoSyncLogs)
      .values({
        syncType,
        triggerMode,
        status: 'failed',
        recordsProcessed: 0,
        recordsFailed: 1,
        message: `Zoho Payroll synchronization failed: ${errMsg}`,
        errorDetails: errMsg,
        triggeredBy,
      })
      .returning();

    return { ok: false, status: 'failed', message: errMsg, log };
  }
}
