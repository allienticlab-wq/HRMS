import { Request, Response, NextFunction } from 'express';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { auditLogs, employees, rolePermissions, sessions, users } from '../db/schema.ts';
import { hashToken } from '../lib/crypto.ts';
import { ModuleCode, PermissionAction, RoleCode } from '../lib/rbac.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: RoleCode;
  status: string;
  mfaEnabled: boolean;
  avatarUrl: string | null;
  employeeId: number | null;
  authMethod: 'firebase' | 'session';
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export async function logAudit(params: {
  req?: AuthRequest;
  userId?: number | null;
  userEmail?: string;
  userRole?: string;
  action: string;
  module: string;
  resourceType?: string;
  resourceId?: string | number;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId ?? params.req?.authUser?.id ?? null,
      userEmail: params.userEmail ?? params.req?.authUser?.email ?? 'anonymous',
      userRole: params.userRole ?? params.req?.authUser?.role ?? 'ANONYMOUS',
      action: params.action,
      module: params.module,
      resourceType: params.resourceType ?? null,
      resourceId: params.resourceId !== undefined ? String(params.resourceId) : null,
      details: params.details ?? {},
      ipAddress: params.req ? getClientIp(params.req) : null,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function syncFirebaseUserToDb(uid: string, email: string, name?: string, picture?: string) {
  const normalizedEmail = email.toLowerCase().trim();
  const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existingByUid.length > 0) {
    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail,
        avatarUrl: existingByUid[0].avatarUrl || picture || null,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, existingByUid[0].id))
      .returning();
    return updated;
  }

  const existingByEmail = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (existingByEmail.length > 0) {
    const [updated] = await db
      .update(users)
      .set({
        uid,
        avatarUrl: existingByEmail[0].avatarUrl || picture || null,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, existingByEmail[0].id))
      .returning();
    return updated;
  }

  // Determine initial role: first user or primary workspace owner becomes SUPER_ADMIN
  const [{ value: userTotal }] = await db.select({ value: count() }).from(users);
  const initialRole: RoleCode =
    userTotal === 0 || normalizedEmail === 'swayamsiddhantn@gmail.com' ? 'SUPER_ADMIN' : 'EMPLOYEE';

  const [created] = await db
    .insert(users)
    .values({
      uid,
      email: normalizedEmail,
      fullName: name || normalizedEmail.split('@')[0],
      role: initialRole,
      avatarUrl: picture || null,
      status: 'active',
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        uid,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      },
    })
    .returning();

  // Auto-link to existing employee record if workEmail matches, or create an employee profile for the Super Admin
  const matchedEmp = await db.select().from(employees).where(eq(employees.workEmail, normalizedEmail)).limit(1);
  if (matchedEmp.length > 0 && !matchedEmp[0].userId) {
    await db.update(employees).set({ userId: created.id }).where(eq(employees.id, matchedEmp[0].id));
  } else if (matchedEmp.length === 0) {
    const empCode = `ALT-2026-${String(100 + created.id).padStart(3, '0')}`;
    const parts = (created.fullName || 'Workspace User').trim().split(/\s+/);
    const firstName = parts[0] || 'Workspace';
    const lastName = parts.slice(1).join(' ') || 'User';
    await db
      .insert(employees)
      .values({
        userId: created.id,
        employeeCode: empCode,
        firstName,
        lastName,
        workEmail: normalizedEmail,
        employmentType: 'Full-Time',
        status: 'active',
        dateOfJoining: new Date().toISOString().slice(0, 10),
        avatarUrl: created.avatarUrl,
        dpdpConsentGiven: true,
        dpdpConsentAt: new Date(),
      })
      .onConflictDoNothing();
  }

  return created;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Authentication token required.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty token.' });
  }

  try {
    // 1. Check local enterprise session token first (prefixed with ahs_)
    if (token.startsWith('ahs_')) {
      const tokenHash = hashToken(token);
      const found = await db
        .select({
          session: sessions,
          user: users,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(
          and(
            eq(sessions.tokenHash, tokenHash),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date())
          )
        )
        .limit(1);

      if (found.length === 0) {
        return res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
      }

      const u = found[0].user;
      if (u.status !== 'active') {
        return res.status(403).json({ error: 'Account is suspended or inactive.' });
      }

      const emp = await db.select({ id: employees.id }).from(employees).where(eq(employees.userId, u.id)).limit(1);
      req.authUser = {
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        role: u.role as RoleCode,
        status: u.status,
        mfaEnabled: u.mfaEnabled,
        avatarUrl: u.avatarUrl,
        employeeId: emp[0]?.id ?? null,
        authMethod: 'session',
      };
      return next();
    }

    // 2. Verify Firebase Auth ID Token
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      return res.status(401).json({ error: 'Authenticated account must include an email address.' });
    }

    const dbUser = await syncFirebaseUserToDb(decoded.uid, decoded.email, decoded.name, decoded.picture);
    if (dbUser.status !== 'active') {
      return res.status(403).json({ error: 'Account is suspended or inactive.' });
    }

    const emp = await db.select({ id: employees.id }).from(employees).where(eq(employees.userId, dbUser.id)).limit(1);
    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      role: dbUser.role as RoleCode,
      status: dbUser.status,
      mfaEnabled: dbUser.mfaEnabled,
      avatarUrl: dbUser.avatarUrl,
      employeeId: emp[0]?.id ?? null,
      authMethod: 'firebase',
    };
    return next();
  } catch (error) {
    console.error('Authentication verification failed:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired credentials.' });
  }
};

export async function checkRolePermission(
  role: RoleCode,
  module: ModuleCode,
  action: PermissionAction
): Promise<boolean> {
  if (role === 'SUPER_ADMIN') return true;
  const rows = await db
    .select()
    .from(rolePermissions)
    .where(and(eq(rolePermissions.role, role), eq(rolePermissions.module, module)))
    .limit(1);

  if (rows.length === 0) return false;
  return Boolean(rows[0][action]);
}

export function requirePermission(module: ModuleCode, action: PermissionAction) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const allowed = await checkRolePermission(req.authUser.role, module, action);
      if (!allowed) {
        await logAudit({
          req,
          action: 'ACCESS_DENIED',
          module,
          details: { requiredAction: action, role: req.authUser.role },
        });
        return res.status(403).json({
          error: `Insufficient permissions: ${req.authUser.role} cannot perform ${action} on ${module}.`,
        });
      }
      return next();
    } catch (err) {
      console.error('Permission check failed:', err);
      return res.status(500).json({ error: 'Authorization check failed.' });
    }
  };
}
