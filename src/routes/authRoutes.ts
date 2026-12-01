import crypto from 'crypto';
import { Router } from 'express';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  employees,
  loginHistory,
  notifications,
  otpChallenges,
  rolePermissions,
  sessions,
  systemSettings,
  users,
} from '../db/schema.ts';
import {
  decryptSensitive,
  encryptSensitive,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  verifyPassword,
  verifyTotpCode,
} from '../lib/crypto.ts';
import { isAdminPortalRole, RoleCode } from '../lib/rbac.ts';
import { AuthRequest, getClientIp, logAudit, requireAuth } from '../middleware/auth.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { getSmtpStatus, sendTransactionalEmail } from '../services/mailer.ts';
import { getWhitelabelConfig } from '../services/whitelabel.ts';

export const authRouter = Router();

const claimAdminSchema = z.object({
  email: z.string().email().max(160),
  fullName: z.string().min(2).max(120),
  password: z.string().min(10).max(128),
});

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
  mfaCode: z.string().max(10).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(10).max(128),
});

authRouter.get('/bootstrap-status', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const superAdmins = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.role, 'SUPER_ADMIN'));

    const hasLocalAdminPassword = superAdmins.some((u) => Boolean(u.passwordHash));
    const hasEnvPasscode = Boolean(process.env.SUPER_ADMIN_PASSCODE && process.env.SUPER_ADMIN_PASSCODE.trim().length > 0);

    const [maint] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'maintenance_mode'))
      .limit(1);

    const [whitelabel, smtpStatus] = await Promise.all([
      getWhitelabelConfig(),
      getSmtpStatus(),
    ]);

    return res.json({
      canClaimLocalAdmin: !hasLocalAdminPassword && !hasEnvPasscode,
      hasEnvPasscode,
      maintenanceMode: Boolean((maint?.value as Record<string, unknown> | undefined)?.enabled),
      whitelabel,
      otpChannels: {
        email: smtpStatus.configured,
      },
      companyProfile: {
        companyName: whitelabel.companyName,
        brandName: whitelabel.brandName,
        primaryDomain: whitelabel.primaryDomain,
        supportEmail: whitelabel.supportEmail,
      },
    });
  } catch (err) {
    console.error('Bootstrap status failed:', err);
    return res.status(500).json({ error: 'Unable to load workspace bootstrap status.' });
  }
});

authRouter.post('/claim-admin', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    if (process.env.SUPER_ADMIN_PASSCODE && process.env.SUPER_ADMIN_PASSCODE.trim().length > 0) {
      return res.status(403).json({ error: 'Super Admin access is configured via server environment passcode.' });
    }

    const existingLocalAdmins = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.role, 'SUPER_ADMIN'));

    if (existingLocalAdmins.some((u) => Boolean(u.passwordHash))) {
      return res.status(409).json({ error: 'Super Admin local credentials have already been claimed.' });
    }

    const parsed = claimAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email, full name, and password (minimum 10 characters) are required.' });
    }

    const normalizedEmail = parsed.data.email.toLowerCase().trim();
    const passwordHash = hashPassword(parsed.data.password);

    const existing = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    let adminUser;

    if (existing.length > 0) {
      const [updated] = await db
        .update(users)
        .set({
          fullName: parsed.data.fullName.trim(),
          passwordHash,
          role: 'SUPER_ADMIN',
          status: 'active',
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing[0].id))
        .returning();
      adminUser = updated;
    } else {
      const [created] = await db
        .insert(users)
        .values({
          uid: `local:${generateOpaqueToken(12)}`,
          email: normalizedEmail,
          fullName: parsed.data.fullName.trim(),
          passwordHash,
          role: 'SUPER_ADMIN',
          status: 'active',
        })
        .returning();
      adminUser = created;
    }

    // Ensure linked employee profile exists
    const empCheck = await db.select().from(employees).where(eq(employees.userId, adminUser.id)).limit(1);
    if (empCheck.length === 0) {
      const parts = adminUser.fullName.split(/\s+/);
      await db
        .insert(employees)
        .values({
          userId: adminUser.id,
          employeeCode: `ALT-2026-${String(100 + adminUser.id).padStart(3, '0')}`,
          firstName: parts[0] || 'Admin',
          lastName: parts.slice(1).join(' ') || 'Administrator',
          workEmail: normalizedEmail,
          employmentType: 'Full-Time',
          status: 'active',
          dateOfJoining: new Date().toISOString().slice(0, 10),
          dpdpConsentGiven: true,
          dpdpConsentAt: new Date(),
        })
        .onConflictDoNothing();
    }

    const rawToken = `ahs_${generateOpaqueToken(32)}`;
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await db.insert(sessions).values({
      userId: adminUser.id,
      tokenHash: hashToken(rawToken),
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'unknown',
      expiresAt,
    });

    await logAudit({
      userId: adminUser.id,
      userEmail: adminUser.email,
      userRole: adminUser.role,
      action: 'SUPER_ADMIN_CLAIMED',
      module: 'users_roles',
      resourceType: 'user',
      resourceId: adminUser.id,
    });

    return res.status(201).json({
      token: rawToken,
      expiresAt,
      user: {
        id: adminUser.id,
        email: adminUser.email,
        fullName: adminUser.fullName,
        role: adminUser.role,
      },
    });
  } catch (err) {
    console.error('Claim admin error:', err);
    return res.status(500).json({ error: 'Failed to claim Super Admin account.' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid email and password.' });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const ipAddress = getClientIp(req);
    const userAgent = req.headers['user-agent'] || 'unknown';

    // Support server-configured SUPER_ADMIN_PASSCODE override if explicitly set
    const envPasscode = process.env.SUPER_ADMIN_PASSCODE;
    let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user && envPasscode && parsed.data.password === envPasscode) {
      const [created] = await db
        .insert(users)
        .values({
          uid: `local:${generateOpaqueToken(12)}`,
          email,
          fullName: email.split('@')[0],
          role: 'SUPER_ADMIN',
          status: 'active',
        })
        .returning();
      user = created;
    }

    if (!user) {
      await db.insert(loginHistory).values({ email, ipAddress, userAgent, status: 'failed', reason: 'Unknown account' });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.status !== 'active') {
      await db.insert(loginHistory).values({ userId: user.id, email, ipAddress, userAgent, status: 'failed', reason: 'Inactive account' });
      return res.status(403).json({ error: 'This account is inactive. Contact HR or IT Administration.' });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await db.insert(loginHistory).values({ userId: user.id, email, ipAddress, userAgent, status: 'locked', reason: 'Account temporarily locked' });
      return res.status(423).json({ error: 'Account temporarily locked due to repeated failed attempts. Try again in 15 minutes.' });
    }

    const validEnvOverride =
      user.role === 'SUPER_ADMIN' && Boolean(envPasscode) && parsed.data.password === envPasscode;
    const validHash = user.passwordHash ? verifyPassword(parsed.data.password, user.passwordHash) : false;

    if (!validEnvOverride && !validHash) {
      const attempts = user.failedLoginAttempts + 1;
      const lockedUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await db
        .update(users)
        .set({ failedLoginAttempts: attempts, lockedUntil, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      await db.insert(loginHistory).values({ userId: user.id, email, ipAddress, userAgent, status: 'failed', reason: 'Invalid password' });
      return res.status(401).json({
        error: lockedUntil
          ? 'Account locked for 15 minutes after 5 failed sign-in attempts.'
          : 'Invalid email or password.',
      });
    }

    // Check MFA if enabled
    if (user.mfaEnabled && user.mfaSecretEnc) {
      if (!parsed.data.mfaCode) {
        return res.status(200).json({ mfaRequired: true });
      }
      const secret = decryptSensitive(user.mfaSecretEnc);
      if (!verifyTotpCode(secret, parsed.data.mfaCode)) {
        await db.insert(loginHistory).values({ userId: user.id, email, ipAddress, userAgent, status: 'mfa_failed', reason: 'Invalid TOTP code' });
        return res.status(401).json({ error: 'Invalid 6-digit MFA authenticator code.' });
      }
    }

    // Check maintenance mode
    const [maint] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'maintenance_mode')).limit(1);
    if ((maint?.value as Record<string, unknown> | undefined)?.enabled && user.role !== 'SUPER_ADMIN') {
      return res.status(503).json({ error: 'System is in maintenance mode. Only Super Administrators may sign in.' });
    }

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const rawToken = `ahs_${generateOpaqueToken(32)}`;
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await db.insert(sessions).values({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      ipAddress,
      userAgent,
      expiresAt,
    });

    await db.insert(loginHistory).values({ userId: user.id, email, ipAddress, userAgent, status: 'success', reason: 'Password sign-in' });
    await logAudit({
      userId: user.id,
      userEmail: user.email,
      userRole: user.role,
      action: 'LOGIN_SUCCESS',
      module: 'users_roles',
      details: { method: 'password', mfaUsed: user.mfaEnabled },
    });

    return res.json({
      token: rawToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        mfaEnabled: user.mfaEnabled,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Sign-in failed due to an internal error.' });
  }
});

// ================= EMAIL-ONLY OTP LOGIN (VIA SMTP) =================
const otpRequestSchema = z.object({
  identifier: z.string().email('Enter a valid work email address.').max(160),
  portal: z.enum(['admin', 'employee']).default('employee'),
});

const otpVerifySchema = z.object({
  challengeId: z.string().min(12).max(128),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit OTP code.'),
  portal: z.enum(['admin', 'employee']).default('employee'),
});

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.length <= 2 ? local[0] || '*' : `${local.slice(0, 2)}***`;
  return `${visible}@${domain}`;
}

authRouter.post('/otp/request', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rawBody = req.body || {};
    const parsed = otpRequestSchema.safeParse({
      identifier: rawBody.email ?? rawBody.identifier,
      portal: rawBody.portal,
    });
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid work email address for Email OTP login.' });
    }

    const { portal } = parsed.data;
    const normalizedEmail = parsed.data.identifier.toLowerCase().trim();
    const ipAddress = getClientIp(req);
    const userAgent = req.headers['user-agent'] || 'unknown';

    // Verify SMTP is configured before issuing challenge
    const smtp = await getSmtpStatus();
    if (!smtp.configured) {
      return res.status(503).json({
        error: 'Email OTP requires SMTP to be configured. Sign in as Admin and configure SMTP in Integrations & Whitelabel.',
      });
    }

    // Resolve user strictly by work email
    let [targetUser] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (!targetUser) {
      const [targetEmp] = await db.select().from(employees).where(eq(employees.workEmail, normalizedEmail)).limit(1);
      if (targetEmp?.userId) {
        [targetUser] = await db.select().from(users).where(eq(users.id, targetEmp.userId)).limit(1);
      }
    }

    if (!targetUser) {
      await db.insert(loginHistory).values({
        email: normalizedEmail,
        ipAddress,
        userAgent,
        status: 'failed',
        reason: 'Email OTP requested for unknown account',
      });
      return res.status(404).json({ error: 'No active account matches that work email address.' });
    }

    if (targetUser.status !== 'active') {
      return res.status(403).json({ error: 'This account is inactive. Contact your administrator.' });
    }

    if (targetUser.lockedUntil && targetUser.lockedUntil > new Date()) {
      return res.status(423).json({ error: 'Account temporarily locked. Please try again later.' });
    }

    if (portal === 'admin' && !isAdminPortalRole(targetUser.role as RoleCode)) {
      return res.status(403).json({ error: 'This account does not have Admin Portal access. Use the Employee Portal instead.' });
    }

    const [maint] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'maintenance_mode')).limit(1);
    if ((maint?.value as Record<string, unknown> | undefined)?.enabled && targetUser.role !== 'SUPER_ADMIN') {
      return res.status(503).json({ error: 'System is in maintenance mode. Only Super Administrators may sign in.' });
    }

    const destination = targetUser.email;
    const maskedDestination = maskEmail(destination);

    const whitelabel = await getWhitelabelConfig();
    const otpCode = String(crypto.randomInt(100000, 1000000));
    const challengeId = `otp_${generateOpaqueToken(20)}`;
    const codeHash = hashToken(`${challengeId}:${otpCode}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.insert(otpChallenges).values({
      challengeId,
      userId: targetUser.id,
      identifier: destination.toLowerCase(),
      channel: 'email',
      portal,
      codeHash,
      attempts: 0,
      maxAttempts: 5,
      ipAddress,
      expiresAt,
    });

    const portalLabel = portal === 'admin' ? 'Admin Portal' : 'Employee Portal';
    const messageBody = `Your ${whitelabel.brandName} ${portalLabel} verification code is ${otpCode}. It expires in 10 minutes. Do not share this code with anyone.`;

    const dispatchResult = await sendTransactionalEmail({
      to: destination,
      subject: `${otpCode} is your ${whitelabel.brandName} login OTP`,
      text: `${messageBody}\n\n${whitelabel.companyName} (${whitelabel.primaryDomain})`,
    });

    if (!dispatchResult.delivered) {
      await db.delete(otpChallenges).where(eq(otpChallenges.challengeId, challengeId));
      return res.status(502).json({
        error: `Unable to send Email OTP via SMTP: ${dispatchResult.detail}`,
      });
    }

    await logAudit({
      userId: targetUser.id,
      userEmail: targetUser.email,
      userRole: targetUser.role,
      action: 'OTP_SENT',
      module: 'users_roles',
      details: { channel: 'email', portal },
    });

    return res.json({
      ok: true,
      challengeId,
      channel: 'email',
      maskedDestination,
      expiresInSeconds: 600,
      message: `A 6-digit OTP has been sent to ${maskedDestination}.`,
    });
  } catch (err) {
    console.error('OTP request error:', err);
    return res.status(500).json({ error: 'Unable to send Email OTP at this time.' });
  }
});

authRouter.post('/otp/verify', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = otpVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid 6-digit numeric OTP code.' });
    }

    const { challengeId, code, portal } = parsed.data;
    const ipAddress = getClientIp(req);
    const userAgent = req.headers['user-agent'] || 'unknown';

    const [challenge] = await db
      .select()
      .from(otpChallenges)
      .where(eq(otpChallenges.challengeId, challengeId))
      .limit(1);

    if (!challenge || challenge.consumedAt) {
      return res.status(401).json({ error: 'This OTP challenge is invalid or has already been used. Request a new OTP.' });
    }

    if (challenge.expiresAt < new Date()) {
      return res.status(401).json({ error: 'This OTP has expired. Request a new code.' });
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      return res.status(429).json({ error: 'Maximum OTP verification attempts exceeded. Request a new code.' });
    }

    const expectedHash = Buffer.from(challenge.codeHash, 'hex');
    const providedHash = Buffer.from(hashToken(`${challengeId}:${code}`), 'hex');
    const matches =
      expectedHash.length === providedHash.length && crypto.timingSafeEqual(expectedHash, providedHash);

    const [user] = await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1);
    if (!user || user.status !== 'active') {
      return res.status(403).json({ error: 'Account is inactive or unavailable.' });
    }

    if (!matches) {
      const nextAttempts = challenge.attempts + 1;
      await db
        .update(otpChallenges)
        .set({ attempts: nextAttempts })
        .where(eq(otpChallenges.id, challenge.id));
      await db.insert(loginHistory).values({
        userId: user.id,
        email: user.email,
        ipAddress,
        userAgent,
        status: 'failed',
        reason: `Invalid OTP (${challenge.channel})`,
      });
      const remaining = Math.max(0, challenge.maxAttempts - nextAttempts);
      return res.status(401).json({
        error: remaining > 0 ? `Incorrect OTP code. ${remaining} attempt(s) remaining.` : 'Too many invalid attempts. Request a new OTP.',
      });
    }

    if (portal === 'admin' && !isAdminPortalRole(user.role as RoleCode)) {
      return res.status(403).json({ error: 'This account does not have Admin Portal access.' });
    }

    // Atomically mark OTP challenge consumed
    await db
      .update(otpChallenges)
      .set({ consumedAt: new Date() })
      .where(eq(otpChallenges.id, challenge.id));

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const rawToken = `ahs_${generateOpaqueToken(32)}`;
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await db.insert(sessions).values({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      ipAddress,
      userAgent,
      expiresAt,
    });

    await db.insert(loginHistory).values({
      userId: user.id,
      email: user.email,
      ipAddress,
      userAgent,
      status: 'success',
      reason: `OTP login (${challenge.channel})`,
    });

    await logAudit({
      userId: user.id,
      userEmail: user.email,
      userRole: user.role,
      action: 'LOGIN_OTP_SUCCESS',
      module: 'users_roles',
      details: { channel: challenge.channel, portal },
    });

    return res.json({
      token: rawToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        mfaEnabled: user.mfaEnabled,
      },
    });
  } catch (err) {
    console.error('OTP verify error:', err);
    return res.status(500).json({ error: 'OTP verification failed due to an internal error.' });
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.slice('Bearer '.length).trim();
    if (token.startsWith('ahs_')) {
      await db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.tokenHash, hashToken(token)));
    }
    await logAudit({ req, action: 'LOGOUT', module: 'users_roles' });
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to revoke session.' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const authUser = req.authUser!;
    const [emp] = authUser.employeeId
      ? await db.select().from(employees).where(eq(employees.id, authUser.employeeId)).limit(1)
      : [];

    const perms = await db.select().from(rolePermissions).where(eq(rolePermissions.role, authUser.role));
    const [{ value: unreadNotifications }] = await db
      .select({ value: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, authUser.id), eq(notifications.isRead, false)));

    const recentLogins = await db
      .select()
      .from(loginHistory)
      .where(eq(loginHistory.email, authUser.email))
      .orderBy(desc(loginHistory.createdAt))
      .limit(10);

    const activeSessions = await db
      .select({
        id: sessions.id,
        ipAddress: sessions.ipAddress,
        userAgent: sessions.userAgent,
        expiresAt: sessions.expiresAt,
        createdAt: sessions.createdAt,
      })
      .from(sessions)
      .where(and(eq(sessions.userId, authUser.id), isNull(sessions.revokedAt)))
      .orderBy(desc(sessions.createdAt))
      .limit(10);

    return res.json({
      user: authUser,
      employee: emp
        ? {
            ...emp,
            panEnc: undefined,
            bankAccountEnc: undefined,
          }
        : null,
      permissions: perms,
      unreadNotifications,
      recentLogins,
      activeSessions,
    });
  } catch (err) {
    console.error('Fetch /me error:', err);
    return res.status(500).json({ error: 'Failed to load profile context.' });
  }
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'New password must be at least 10 characters.' });
    }
    const [dbUser] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
    if (!dbUser) return res.status(404).json({ error: 'User not found.' });

    if (dbUser.passwordHash && parsed.data.currentPassword) {
      if (!verifyPassword(parsed.data.currentPassword, dbUser.passwordHash)) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword), updatedAt: new Date() })
      .where(eq(users.id, dbUser.id));

    await logAudit({ req, action: 'PASSWORD_CHANGED', module: 'users_roles', resourceId: dbUser.id });
    return res.json({ ok: true, message: 'Password updated successfully.' });
  } catch {
    return res.status(500).json({ error: 'Failed to change password.' });
  }
});

authRouter.post('/mfa/setup', requireAuth, async (req: AuthRequest, res) => {
  try {
    const secret = generateTotpSecret();
    await db
      .update(users)
      .set({ mfaSecretEnc: encryptSensitive(secret), updatedAt: new Date() })
      .where(eq(users.id, req.authUser!.id));

    const issuer = encodeURIComponent('Allientic HRMS');
    const account = encodeURIComponent(req.authUser!.email);
    const otpauthUrl = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;

    return res.json({ secret, otpauthUrl });
  } catch {
    return res.status(500).json({ error: 'Failed to initialize MFA secret.' });
  }
});

authRouter.post('/mfa/verify', requireAuth, async (req: AuthRequest, res) => {
  try {
    const code = String(req.body?.code || '');
    const [dbUser] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
    if (!dbUser || !dbUser.mfaSecretEnc) {
      return res.status(400).json({ error: 'Initialize MFA setup first.' });
    }
    const secret = decryptSensitive(dbUser.mfaSecretEnc);
    if (!verifyTotpCode(secret, code)) {
      return res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    }
    await db.update(users).set({ mfaEnabled: true, updatedAt: new Date() }).where(eq(users.id, dbUser.id));
    await logAudit({ req, action: 'MFA_ENABLED', module: 'users_roles', resourceId: dbUser.id });
    return res.json({ ok: true, mfaEnabled: true });
  } catch {
    return res.status(500).json({ error: 'MFA verification failed.' });
  }
});

authRouter.post('/mfa/disable', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(users)
      .set({ mfaEnabled: false, mfaSecretEnc: null, updatedAt: new Date() })
      .where(eq(users.id, req.authUser!.id));
    await logAudit({ req, action: 'MFA_DISABLED', module: 'users_roles', resourceId: req.authUser!.id });
    return res.json({ ok: true, mfaEnabled: false });
  } catch {
    return res.status(500).json({ error: 'Failed to disable MFA.' });
  }
});

authRouter.delete('/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.id, id), eq(sessions.userId, req.authUser!.id)));
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to revoke session.' });
  }
});
