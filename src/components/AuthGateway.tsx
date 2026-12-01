import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggleSwitch } from './ThemeToggleSwitch';

type PortalType = 'admin' | 'employee';
type AuthTab = 'otp' | 'password' | 'claim';

export const AuthGateway: React.FC<{ portal: PortalType }> = ({ portal }) => {
  const {
    whitelabel,
    otpChannels,
    canClaimLocalAdmin,
    maintenanceMode,
    signInWithGoogle,
    signInWithPassword,
    requestOtp,
    verifyOtp,
    claimLocalAdmin,
  } = useAuth();

  const isAdmin = portal === 'admin';
  const [authTab, setAuthTab] = useState<AuthTab>('otp');

  // Email OTP state
  const [otpEmail, setOtpEmail] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [maskedDest, setMaskedDest] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Password / First-run Admin Claim state
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanDomain = whitelabel.primaryDomain.replace(/^https?:\/\//, '');
  const portalRouteLabel = isAdmin ? `${cleanDomain}/admin` : `${cleanDomain}/employee`;
  const portalHeadline = isAdmin ? 'Admin Control Portal' : whitelabel.loginHeadline;
  const portalSubtitle = isAdmin
    ? 'Manage employees, attendance, leaves, Zoho Payroll, SMTP, CPaaS OTP gateways, and Whitelabel branding.'
    : whitelabel.loginSubtitle;

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const res = await requestOtp(otpEmail, portal);
      setChallengeId(res.challengeId);
      setMaskedDest(res.maskedDestination);
      setInfoMsg(res.message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to dispatch Email OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId) return;
    setError(null);
    setSubmitting(true);
    try {
      await verifyOtp(challengeId, otpCode.trim(), portal);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google Sign-In did not complete.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (authTab === 'claim') {
        await claimLocalAdmin(email, fullName, password);
      } else {
        const res = await signInWithPassword(email, password, mfaRequired ? mfaCode : undefined);
        if (res.mfaRequired) {
          setMfaRequired(true);
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const emailOtpReady = otpChannels.email;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 2-Portal Top Bar */}
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <img
              src={whitelabel.logoUrl || '/icon.svg'}
              alt={whitelabel.brandName}
              className="w-7 h-7 rounded-md object-contain"
            />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              {whitelabel.brandName}
            </span>
          </Link>

          <nav className="flex items-center gap-2 text-sm font-medium">
            <Link
              to="/admin"
              className={`px-3.5 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                isAdmin
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Admin Portal
            </Link>
            <Link
              to="/employee"
              className={`px-3.5 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                !isAdmin
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Employee Portal
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggleSwitch showLabel />
          </div>
        </div>
      </header>

      {/* Balanced 2-Column Split */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        {/* Left Visual Anchor */}
        <section className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 min-h-[380px] flex flex-col justify-between">
          <img
            src="/src/assets/images/allientic_hq_hero_1795933780229.jpg"
            alt={`${whitelabel.companyName} headquarters`}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-slate-950/25" />

          <div className="relative z-10 p-8 flex items-center justify-between gap-4">
            <div className="text-xs font-medium text-slate-200 flex items-center gap-2">
              <span>{whitelabel.companyName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{portalRouteLabel}</span>
            </div>
            <PWAInstallButton compact />
          </div>

          <div className="relative z-10 p-8 lg:p-10 max-w-2xl">
            <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight">
              {portalHeadline}
            </h1>
            <p className="mt-3 text-sm lg:text-base text-slate-200 leading-relaxed">
              {portalSubtitle}
            </p>
            <div className="mt-6 pt-6 border-t border-white/15 grid grid-cols-3 gap-6 text-white">
              <div>
                <div className="font-mono text-base font-semibold">Email OTP</div>
                <div className="text-xs text-slate-300 mt-0.5">Verified via SMTP</div>
              </div>
              <div>
                <div className="font-mono text-base font-semibold">Zoho Sync</div>
                <div className="text-xs text-slate-300 mt-0.5">Official Payroll OAuth</div>
              </div>
              <div>
                <div className="font-mono text-base font-semibold">Whitelabel</div>
                <div className="text-xs text-slate-300 mt-0.5">Custom brand & domain</div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Sign-In Panel */}
        <section className="lg:col-span-5 flex flex-col justify-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 lg:p-10">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                {isAdmin ? 'Admin Portal Sign-In' : 'Employee Portal Sign-In'}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Sign in with a one-time passcode or corporate credentials
              </p>
            </div>
            <ShieldCheck className="w-6 h-6 text-[var(--brand-primary)] shrink-0" />
          </div>

          {maintenanceMode && (
            <div className="mt-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-300">
              Maintenance mode is currently active. Only Super Administrators can sign in.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-3 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {infoMsg && (
            <div className="mt-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {infoMsg}
            </div>
          )}

          {/* Auth Method Selector: OTP Login (Default) vs Password / SSO vs First-Run Admin Setup */}
          <div className="mt-6 flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setAuthTab('otp');
                setError(null);
                setInfoMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                authTab === 'otp'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              OTP Login
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('password');
                setError(null);
                setInfoMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                authTab === 'password'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Password / SSO
            </button>
            {canClaimLocalAdmin && isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setAuthTab('claim');
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  authTab === 'claim'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Admin Setup
              </button>
            )}
          </div>

          {/* EMAIL-ONLY OTP LOGIN FLOW (VIA SMTP) */}
          {authTab === 'otp' && (
            <div className="mt-5 space-y-4">
              {!challengeId ? (
                <form onSubmit={handleRequestOtp} className="space-y-4">
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                      <Mail className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span>Email OTP Verification (SMTP)</span>
                    </div>
                    <span
                      className={`text-[11px] font-semibold ${
                        emailOtpReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {emailOtpReady ? 'Ready' : 'SMTP Setup Required'}
                    </span>
                  </div>

                  {!emailOtpReady && (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
                      SMTP is not configured yet. Sign in to the Admin Portal using Password / SSO to configure SMTP for Email OTP delivery.
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Work Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={otpEmail}
                      onChange={(e) => setOtpEmail(e.target.value)}
                      placeholder="name@xperiserv.in"
                      className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 rounded-lg bg-[var(--brand-primary)] hover:opacity-95 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                  >
                    <span>{submitting ? 'Sending Email OTP...' : 'Send 6-Digit Email OTP'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Enter the 6-digit verification code sent to{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">{maskedDest}</span>.
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      6-Digit Email OTP
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        autoFocus
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full h-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 font-mono text-base tracking-[0.25em] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || otpCode.length !== 6}
                    className="w-full h-11 rounded-lg bg-[var(--brand-primary)] hover:opacity-95 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                  >
                    <span>{submitting ? 'Verifying OTP...' : 'Verify Email OTP & Sign In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setChallengeId(null);
                        setOtpCode('');
                        setError(null);
                        setInfoMsg(null);
                      }}
                      className="text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Change email
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={(e) => handleRequestOtp(e as unknown as React.FormEvent)}
                      className="text-[var(--brand-primary)] font-medium hover:underline cursor-pointer"
                    >
                      Resend OTP
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* PASSWORD / GOOGLE SSO / FIRST-RUN ADMIN CLAIM */}
          {authTab !== 'otp' && (
            <div className="mt-5 space-y-4">
              {authTab === 'password' && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={submitting}
                    className="w-full h-10 rounded-lg bg-[var(--brand-primary)] hover:opacity-95 disabled:opacity-60 text-white text-xs font-medium flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                  >
                    <span>Continue with Corporate Google Account</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex items-center gap-3 text-[11px] text-slate-400">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                    <span>or email & password</span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                  </div>
                </>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                {authTab === 'claim' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Super Admin Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Administrator Name"
                      className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@xperiserv.in"
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {authTab === 'claim' ? 'Create Strong Password (min 10 characters)' : 'Password'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={authTab === 'claim' ? 10 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  />
                </div>

                {mfaRequired && authTab === 'password' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      6-Digit Authenticator MFA Code
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      className="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-10 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {submitting
                      ? 'Verifying...'
                      : authTab === 'claim'
                      ? 'Initialize Super Admin Account'
                      : mfaRequired
                      ? 'Verify MFA & Sign In'
                      : 'Sign In with Password'}
                  </span>
                </button>
              </form>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{whitelabel.footerText}</span>
            <Link to="/api-docs" className="text-[var(--brand-primary)] hover:underline font-medium">
              OpenAPI Reference
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
};
