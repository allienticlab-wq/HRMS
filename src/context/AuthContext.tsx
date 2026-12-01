import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut, User as FirebaseUser } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { RoleCode } from '../lib/rbac';

export interface WhitelabelBrand {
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

export interface OtpChannelsStatus {
  email: boolean;
}

const DEFAULT_BRAND: WhitelabelBrand = {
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

export interface AuthUser {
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

export interface EmployeeProfile {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  personalEmail: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  currentAddress: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  educationSummary: string | null;
  departmentId: number | null;
  designationId: number | null;
  branchId: number | null;
  shiftId: number | null;
  employmentType: string;
  status: string;
  dateOfJoining: string;
  panMasked: string | null;
  bankName: string | null;
  bankAccountMasked: string | null;
  ifscCode: string | null;
  zohoEmployeeId: string | null;
  annualCtc: number | null;
  avatarUrl: string | null;
  dpdpConsentGiven: boolean;
}

export interface PermissionRow {
  role: string;
  module: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canReject: boolean;
  canDelete: boolean;
  canDownload: boolean;
  canExport: boolean;
}

export interface LoginHistoryRow {
  id: number;
  email: string;
  ipAddress: string | null;
  userAgent: string | null;
  status: string;
  reason: string | null;
  createdAt: string;
}

export interface SessionRow {
  id: number;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface OtpRequestResult {
  ok: boolean;
  challengeId: string;
  channel: 'email';
  maskedDestination: string;
  expiresInSeconds: number;
  message: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  employee: EmployeeProfile | null;
  permissions: PermissionRow[];
  unreadNotifications: number;
  recentLogins: LoginHistoryRow[];
  activeSessions: SessionRow[];
  whitelabel: WhitelabelBrand;
  otpChannels: OtpChannelsStatus;
  canClaimLocalAdmin: boolean;
  maintenanceMode: boolean;
  loading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithPassword: (email: string, password: string, mfaCode?: string) => Promise<{ mfaRequired?: boolean }>;
  requestOtp: (email: string, portal: 'admin' | 'employee') => Promise<OtpRequestResult>;
  verifyOtp: (challengeId: string, code: string, portal: 'admin' | 'employee') => Promise<void>;
  claimLocalAdmin: (email: string, fullName: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  apiDownload: (url: string, filename: string) => Promise<void>;
  hasPermission: (module: string, action: keyof Omit<PermissionRow, 'role' | 'module'>) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [employee, setEmployee] = useState<EmployeeProfile | null>(null);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [recentLogins, setRecentLogins] = useState<LoginHistoryRow[]>([]);
  const [activeSessions, setActiveSessions] = useState<SessionRow[]>([]);
  const [whitelabel, setWhitelabel] = useState<WhitelabelBrand>(DEFAULT_BRAND);
  const [otpChannels, setOtpChannels] = useState<OtpChannelsStatus>({ email: false });
  const [canClaimLocalAdmin, setCanClaimLocalAdmin] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem('allientic_theme');
        if (stored === 'dark' || stored === 'light') {
          return stored;
        }
      } catch {
        // ignore storage access issues
      }
      if (document.documentElement.classList.contains('dark')) {
        return 'dark';
      }
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    }
    return 'light';
  });

  // Tokens stored strictly in memory — NEVER localStorage or sessionStorage
  const sessionTokenRef = useRef<string | null>(null);
  const firebaseUserRef = useRef<FirebaseUser | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.colorScheme = theme;
    try {
      window.localStorage.setItem('allientic_theme', theme);
    } catch {
      // ignore storage access issues
    }
    const themeMeta = document.querySelector<HTMLMetaElement>("meta[name='theme-color']");
    if (themeMeta) {
      themeMeta.content = theme === 'dark' ? '#0f172a' : '#ffffff';
    }
  }, [theme]);

  // Apply active Whitelabel brand tokens dynamically to document title, favicon, and CSS variable
  useEffect(() => {
    document.title = whitelabel.brandName;
    if (/^#[0-9a-fA-F]{6}$/.test(whitelabel.primaryColor)) {
      document.documentElement.style.setProperty('--brand-primary', whitelabel.primaryColor);
    }
    if (whitelabel.faviconUrl) {
      let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = whitelabel.faviconUrl;
    }
  }, [whitelabel]);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/bootstrap-status');
      if (!res.ok) return;
      const data = await res.json();
      if (data.whitelabel) {
        setWhitelabel({ ...DEFAULT_BRAND, ...data.whitelabel });
      }
      if (data.otpChannels) {
        setOtpChannels(data.otpChannels);
      }
      setCanClaimLocalAdmin(Boolean(data.canClaimLocalAdmin));
      setMaintenanceMode(Boolean(data.maintenanceMode));
    } catch {
      // keep defaults
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const getBearerToken = useCallback(async (): Promise<string | null> => {
    if (sessionTokenRef.current) {
      return sessionTokenRef.current;
    }
    if (firebaseUserRef.current) {
      return firebaseUserRef.current.getIdToken();
    }
    return null;
  }, []);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, init: RequestInit = {}): Promise<T> => {
      const token = await getBearerToken();
      const headers = new Headers(init.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, { ...init, headers });
      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json') ? await res.json() : await res.text();
      if (!res.ok) {
        const msg =
          typeof payload === 'object' && payload && 'error' in payload
            ? String((payload as { error: unknown }).error)
            : `Request failed with status ${res.status}`;
        throw new Error(msg);
      }
      return payload as T;
    },
    [getBearerToken]
  );

  const apiDownload = useCallback(
    async (url: string, filename: string): Promise<void> => {
      const token = await getBearerToken();
      const headers = new Headers();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch(url, { headers });
      if (!res.ok) {
        let msg = `Download failed (${res.status})`;
        try {
          const data = await res.json();
          if (data?.error) msg = data.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    },
    [getBearerToken]
  );

  const refreshProfile = useCallback(async () => {
    const token = await getBearerToken();
    if (!token) {
      setUser(null);
      setEmployee(null);
      setPermissions([]);
      return;
    }
    const data = await apiFetch<{
      user: AuthUser;
      employee: EmployeeProfile | null;
      permissions: PermissionRow[];
      unreadNotifications: number;
      recentLogins: LoginHistoryRow[];
      activeSessions: SessionRow[];
    }>('/api/auth/me');

    setUser(data.user);
    setEmployee(data.employee);
    setPermissions(data.permissions || []);
    setUnreadNotifications(data.unreadNotifications || 0);
    setRecentLogins(data.recentLogins || []);
    setActiveSessions(data.activeSessions || []);
  }, [apiFetch, getBearerToken]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      firebaseUserRef.current = fbUser;
      if (fbUser && !sessionTokenRef.current) {
        try {
          await refreshProfile();
        } catch (err) {
          console.error('Failed to sync Firebase profile:', err);
          setUser(null);
        }
      } else if (!fbUser && !sessionTokenRef.current) {
        setUser(null);
        setEmployee(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [refreshProfile]);

  const signInWithGoogle = useCallback(async () => {
    sessionTokenRef.current = null;
    const cred = await signInWithPopup(auth, googleAuthProvider);
    firebaseUserRef.current = cred.user;
    await refreshProfile();
  }, [refreshProfile]);

  const signInWithPassword = useCallback(
    async (email: string, password: string, mfaCode?: string) => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, mfaCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Sign-in failed.');
      }
      if (data.mfaRequired) {
        return { mfaRequired: true };
      }
      sessionTokenRef.current = data.token;
      await refreshProfile();
      return { mfaRequired: false };
    },
    [refreshProfile]
  );

  const requestOtp = useCallback(
    async (email: string, portal: 'admin' | 'employee') => {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, portal }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send Email OTP.');
      }
      return data as OtpRequestResult;
    },
    []
  );

  const verifyOtp = useCallback(
    async (challengeId: string, code: string, portal: 'admin' | 'employee') => {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, code, portal }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'OTP verification failed.');
      }
      sessionTokenRef.current = data.token;
      await refreshProfile();
    },
    [refreshProfile]
  );

  const claimLocalAdmin = useCallback(
    async (email: string, fullName: string, password: string) => {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, fullName, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to claim Super Admin access.');
      }
      sessionTokenRef.current = data.token;
      await refreshProfile();
      await refreshBootstrap();
    },
    [refreshBootstrap, refreshProfile]
  );

  const signOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    sessionTokenRef.current = null;
    if (firebaseUserRef.current) {
      await firebaseSignOut(auth);
      firebaseUserRef.current = null;
    }
    setUser(null);
    setEmployee(null);
    setPermissions([]);
  }, [apiFetch]);

  const hasPermission = useCallback(
    (module: string, action: keyof Omit<PermissionRow, 'role' | 'module'>) => {
      if (!user) return false;
      if (user.role === 'SUPER_ADMIN') return true;
      const row = permissions.find((p) => p.module === module);
      return Boolean(row?.[action]);
    },
    [permissions, user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        employee,
        permissions,
        unreadNotifications,
        recentLogins,
        activeSessions,
        whitelabel,
        otpChannels,
        canClaimLocalAdmin,
        maintenanceMode,
        loading,
        theme,
        toggleTheme,
        signInWithGoogle,
        signInWithPassword,
        requestOtp,
        verifyOtp,
        claimLocalAdmin,
        signOut,
        refreshProfile,
        refreshBootstrap,
        apiFetch,
        apiDownload,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
