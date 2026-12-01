import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { systemSettings } from '../db/schema.ts';
import { decryptSensitive, encryptSensitive } from '../lib/crypto.ts';

export type CpaasProvider = 'twilio' | 'msg91' | 'gupshup' | 'vonage' | 'custom_webhook';
export type CpaasChannelMode = 'sms' | 'whatsapp' | 'both';

export interface CpaasRuntimeConfig {
  configured: boolean;
  source: 'database' | 'environment' | 'none';
  provider: CpaasProvider;
  channelMode: CpaasChannelMode;
  accountSid: string; // Account SID / App ID / API Key ID
  authToken: string;  // Auth Token / API Secret (encrypted in DB)
  senderId: string;   // SMS Sender ID or From Phone Number
  whatsappFrom: string; // WhatsApp registered sender number
  templateId: string; // DLT / Approved OTP Template ID
  customUrl: string;  // HTTPS webhook URL when provider === 'custom_webhook'
}

export interface CpaasPublicStatus {
  configured: boolean;
  source: 'database' | 'environment' | 'none';
  provider: CpaasProvider;
  channelMode: CpaasChannelMode;
  accountSid: string;
  hasAuthToken: boolean;
  senderId: string;
  whatsappFrom: string;
  templateId: string;
  customUrl: string;
  supportsSms: boolean;
  supportsWhatsapp: boolean;
}

const VALID_PROVIDERS: CpaasProvider[] = ['twilio', 'msg91', 'gupshup', 'vonage', 'custom_webhook'];
const VALID_CHANNELS: CpaasChannelMode[] = ['sms', 'whatsapp', 'both'];

// SSRF protection: allow only public HTTPS endpoints, block loopback, private, and link-local ranges
export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    // Block IPv4 private / link-local / metadata ranges
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (a === 10) return false;
      if (a === 127) return false;
      if (a === 0) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
      if (a === 100 && b >= 64 && b <= 127) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function getDbCpaasRow(): Promise<Record<string, unknown> | null> {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'cpaas_config'))
      .limit(1);
    return (row?.value as Record<string, unknown>) || null;
  } catch {
    return null;
  }
}

export async function getCpaasRuntimeConfig(): Promise<CpaasRuntimeConfig> {
  const dbCfg = await getDbCpaasRow();
  if (dbCfg && typeof dbCfg.provider === 'string' && VALID_PROVIDERS.includes(dbCfg.provider as CpaasProvider)) {
    let authToken = '';
    if (typeof dbCfg.authTokenEnc === 'string' && dbCfg.authTokenEnc) {
      try {
        authToken = decryptSensitive(dbCfg.authTokenEnc);
      } catch {
        authToken = '';
      }
    }
    const provider = dbCfg.provider as CpaasProvider;
    const channelMode = VALID_CHANNELS.includes(dbCfg.channelMode as CpaasChannelMode)
      ? (dbCfg.channelMode as CpaasChannelMode)
      : 'sms';
    const accountSid = String(dbCfg.accountSid || '').trim();
    const senderId = String(dbCfg.senderId || '').trim();
    const whatsappFrom = String(dbCfg.whatsappFrom || '').trim();
    const templateId = String(dbCfg.templateId || '').trim();
    const customUrl = String(dbCfg.customUrl || '').trim();

    const configured =
      provider === 'custom_webhook'
        ? Boolean(isSafePublicHttpsUrl(customUrl) && authToken)
        : Boolean(authToken && (accountSid || senderId));

    return {
      configured,
      source: configured ? 'database' : 'none',
      provider,
      channelMode,
      accountSid,
      authToken,
      senderId,
      whatsappFrom,
      templateId,
      customUrl,
    };
  }

  const envProvider = (process.env.CPAAS_PROVIDER?.trim().toLowerCase() || 'twilio') as CpaasProvider;
  const provider: CpaasProvider = VALID_PROVIDERS.includes(envProvider) ? envProvider : 'twilio';
  const envChannel = (process.env.CPAAS_CHANNEL?.trim().toLowerCase() || 'sms') as CpaasChannelMode;
  const channelMode: CpaasChannelMode = VALID_CHANNELS.includes(envChannel) ? envChannel : 'sms';
  const accountSid = process.env.CPAAS_ACCOUNT_SID?.trim() || '';
  const authToken = process.env.CPAAS_AUTH_TOKEN?.trim() || '';
  const senderId = process.env.CPAAS_SENDER_ID?.trim() || '';
  const whatsappFrom = process.env.CPAAS_WHATSAPP_FROM?.trim() || '';
  const templateId = process.env.CPAAS_TEMPLATE_ID?.trim() || '';
  const customUrl = process.env.CPAAS_CUSTOM_URL?.trim() || '';

  const configured =
    provider === 'custom_webhook'
      ? Boolean(isSafePublicHttpsUrl(customUrl) && authToken)
      : Boolean(process.env.CPAAS_PROVIDER && authToken && (accountSid || senderId));

  return {
    configured,
    source: configured ? 'environment' : 'none',
    provider,
    channelMode,
    accountSid,
    authToken,
    senderId,
    whatsappFrom,
    templateId,
    customUrl,
  };
}

export async function getCpaasStatus(): Promise<CpaasPublicStatus> {
  const cfg = await getCpaasRuntimeConfig();
  return {
    configured: cfg.configured,
    source: cfg.source,
    provider: cfg.provider,
    channelMode: cfg.channelMode,
    accountSid: cfg.accountSid,
    hasAuthToken: Boolean(cfg.authToken),
    senderId: cfg.senderId,
    whatsappFrom: cfg.whatsappFrom,
    templateId: cfg.templateId,
    customUrl: cfg.customUrl,
    supportsSms: cfg.configured && (cfg.channelMode === 'sms' || cfg.channelMode === 'both'),
    supportsWhatsapp: cfg.configured && (cfg.channelMode === 'whatsapp' || cfg.channelMode === 'both'),
  };
}

export async function saveCpaasConfig(
  input: {
    provider: CpaasProvider;
    channelMode: CpaasChannelMode;
    accountSid?: string;
    authToken?: string;
    senderId?: string;
    whatsappFrom?: string;
    templateId?: string;
    customUrl?: string;
  },
  updatedBy: string
): Promise<CpaasPublicStatus> {
  if (!VALID_PROVIDERS.includes(input.provider)) {
    throw new Error('Unsupported CPaaS provider.');
  }
  if (!VALID_CHANNELS.includes(input.channelMode)) {
    throw new Error('Invalid CPaaS channel mode.');
  }
  if (input.provider === 'custom_webhook' && input.customUrl && !isSafePublicHttpsUrl(input.customUrl)) {
    throw new Error('Custom CPaaS webhook URL must be a valid public HTTPS URL.');
  }

  const existing = await getDbCpaasRow();
  let authTokenEnc = typeof existing?.authTokenEnc === 'string' ? existing.authTokenEnc : '';
  if (input.authToken && input.authToken.trim().length > 0) {
    authTokenEnc = encryptSensitive(input.authToken.trim());
  }

  const value: Record<string, unknown> = {
    provider: input.provider,
    channelMode: input.channelMode,
    accountSid: (input.accountSid || '').trim(),
    authTokenEnc,
    senderId: (input.senderId || '').trim(),
    whatsappFrom: (input.whatsappFrom || '').trim(),
    templateId: (input.templateId || '').trim(),
    customUrl: (input.customUrl || '').trim(),
  };

  await db
    .insert(systemSettings)
    .values({
      key: 'cpaas_config',
      value,
      isSecret: true,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, isSecret: true, updatedBy, updatedAt: new Date() },
    });

  return getCpaasStatus();
}

export async function sendCpaasMessage(params: {
  to: string;
  channel: 'sms' | 'whatsapp';
  message: string;
  otpCode?: string;
}): Promise<{ delivered: boolean; status: 'sent' | 'cpaas_not_configured' | 'failed'; detail: string }> {
  const cfg = await getCpaasRuntimeConfig();
  if (!cfg.configured) {
    return {
      delivered: false,
      status: 'cpaas_not_configured',
      detail: 'CPaaS gateway is not configured. Configure CPaaS in Admin → Integrations & Whitelabel.',
    };
  }

  if (params.channel === 'sms' && cfg.channelMode === 'whatsapp') {
    return { delivered: false, status: 'failed', detail: 'SMS channel is disabled in CPaaS settings.' };
  }
  if (params.channel === 'whatsapp' && cfg.channelMode === 'sms') {
    return { delivered: false, status: 'failed', detail: 'WhatsApp channel is disabled in CPaaS settings.' };
  }

  const normalizedPhone = params.to.replace(/[^\d+]/g, '');
  if (normalizedPhone.length < 10) {
    return { delivered: false, status: 'failed', detail: 'Recipient phone number must include country code and digits.' };
  }

  try {
    if (cfg.provider === 'twilio') {
      const from =
        params.channel === 'whatsapp'
          ? cfg.whatsappFrom.startsWith('whatsapp:')
            ? cfg.whatsappFrom
            : `whatsapp:${cfg.whatsappFrom || cfg.senderId}`
          : cfg.senderId;
      const to = params.channel === 'whatsapp' ? `whatsapp:${normalizedPhone}` : normalizedPhone;
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages.json`;
      const body = new URLSearchParams({ To: to, From: from, Body: params.message });
      const auth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!res.ok) {
        const errText = await res.text();
        return { delivered: false, status: 'failed', detail: `Twilio error (${res.status}): ${errText.slice(0, 180)}` };
      }
      return { delivered: true, status: 'sent', detail: `Dispatched via Twilio (${params.channel.toUpperCase()})` };
    }

    if (cfg.provider === 'msg91') {
      const cleanMobile = normalizedPhone.replace(/^\+/, '');
      const res = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: {
          authkey: cfg.authToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: cfg.templateId,
          sender: cfg.senderId,
          short_url: '0',
          recipients: [{ mobiles: cleanMobile, otp: params.otpCode || '', message: params.message }],
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        return { delivered: false, status: 'failed', detail: `MSG91 error (${res.status}): ${errText.slice(0, 180)}` };
      }
      return { delivered: true, status: 'sent', detail: `Dispatched via MSG91 (${params.channel.toUpperCase()})` };
    }

    if (cfg.provider === 'gupshup') {
      const form = new URLSearchParams({
        channel: params.channel === 'whatsapp' ? 'whatsapp' : 'sms',
        source: params.channel === 'whatsapp' ? cfg.whatsappFrom || cfg.senderId : cfg.senderId,
        destination: normalizedPhone.replace(/^\+/, ''),
        'src.name': cfg.accountSid || 'AllienticHRMS',
        message: JSON.stringify({ type: 'text', text: params.message }),
      });
      const res = await fetch('https://api.gupshup.io/wa/api/v1/msg', {
        method: 'POST',
        headers: { apikey: cfg.authToken, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (!res.ok) {
        const errText = await res.text();
        return { delivered: false, status: 'failed', detail: `Gupshup error (${res.status}): ${errText.slice(0, 180)}` };
      }
      return { delivered: true, status: 'sent', detail: `Dispatched via Gupshup (${params.channel.toUpperCase()})` };
    }

    if (cfg.provider === 'vonage') {
      const res = await fetch('https://rest.nexmo.com/sms/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: cfg.accountSid,
          api_secret: cfg.authToken,
          from: cfg.senderId || 'Allientic',
          to: normalizedPhone.replace(/^\+/, ''),
          text: params.message,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        return { delivered: false, status: 'failed', detail: `Vonage error (${res.status}): ${errText.slice(0, 180)}` };
      }
      return { delivered: true, status: 'sent', detail: `Dispatched via Vonage (${params.channel.toUpperCase()})` };
    }

    // Custom HTTPS Webhook (strict SSRF guard verified)
    if (!isSafePublicHttpsUrl(cfg.customUrl)) {
      return { delivered: false, status: 'failed', detail: 'Custom CPaaS webhook URL failed HTTPS security validation.' };
    }

    const res = await fetch(cfg.customUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: normalizedPhone,
        channel: params.channel,
        senderId: cfg.senderId,
        templateId: cfg.templateId,
        message: params.message,
        otp: params.otpCode,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return { delivered: false, status: 'failed', detail: `CPaaS webhook error (${res.status}): ${errText.slice(0, 180)}` };
    }
    return { delivered: true, status: 'sent', detail: `Dispatched via custom CPaaS gateway (${params.channel.toUpperCase()})` };
  } catch (err: unknown) {
    return {
      delivered: false,
      status: 'failed',
      detail: err instanceof Error ? err.message : 'CPaaS delivery request failed',
    };
  }
}
