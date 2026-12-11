import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { OnboardingWizard, WizardOnboardingRecord } from './OnboardingWizard';
import { ThemeToggleSwitch } from './ThemeToggleSwitch';
import { WhitelabelBrand } from '../context/AuthContext';

interface PublicInvitePayload {
  record: WizardOnboardingRecord;
  org: {
    departments: Array<{ id: number; name: string }>;
    designations: Array<{ id: number; title: string }>;
  };
  whitelabel: WhitelabelBrand;
  locked: boolean;
}

export const PublicOnboardingPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicInvitePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const loadInvite = async () => {
    if (!token) {
      setError('Missing onboarding invitation token.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/onboarding/invite/${encodeURIComponent(token)}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((body as { error?: string }).error || 'This onboarding link is invalid or expired.');
      }
      const payload = body as PublicInvitePayload;
      setData(payload);
      if (payload.whitelabel?.primaryColor) {
        document.documentElement.style.setProperty('--brand-primary', payload.whitelabel.primaryColor);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load onboarding form.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvite();
  }, [token]);

  const brandName = data?.whitelabel?.brandName || 'Allientic HRMS';
  const companyName = data?.whitelabel?.companyName || 'Allientic Lab Technologies';
  const logoUrl = data?.whitelabel?.logoUrl || '/icon.svg';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Brand Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img src={logoUrl} alt={brandName} className="w-8 h-8 rounded-lg object-contain shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">{brandName}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {companyName} · Candidate Self-Onboarding
              </div>
            </div>
          </div>
          <ThemeToggleSwitch />
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center text-sm text-slate-500">
            Verifying your private onboarding link...
          </div>
        ) : error || !data ? (
          <div className="max-w-lg mx-auto rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">Onboarding Link Unavailable</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {error || 'This onboarding invitation link could not be found. Please contact HR for a fresh link.'}
            </p>
          </div>
        ) : submittedMessage || data.locked ? (
          <div className="max-w-xl mx-auto rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-8 text-center space-y-4 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                {data.record.status === 'completed'
                  ? 'Onboarding Completed'
                  : 'Onboarding Dossier Submitted'}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {submittedMessage ||
                  `Thank you, ${data.record.candidateName}. Your onboarding submission is currently marked as "${data.record.status.replace('_', ' ')}".`}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Your personal, PAN, and banking records are encrypted with AES-256-GCM and securely queued for HR.</span>
            </div>
            {data.record.status === 'submitted' && !submittedMessage && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Need to make a correction before HR approves? Contact {data.whitelabel.supportEmail || 'hr@xperiserv.in'}.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {draftNotice && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
                <span>{draftNotice}</span>
                <button
                  type="button"
                  onClick={() => setDraftNotice(null)}
                  className="text-xs font-medium underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            <OnboardingWizard
              initialRecord={data.record}
              org={data.org}
              inviteToken={token}
              embedded
              onClose={() => undefined}
              onSaved={(msg) => {
                if (msg.toLowerCase().includes('draft saved')) {
                  setDraftNotice(msg);
                } else {
                  setSubmittedMessage(msg);
                }
              }}
            />
          </div>
        )}
      </main>

      <footer className="py-5 text-center text-xs text-slate-400 dark:text-slate-500">
        {companyName} · Secure Onboarding Portal
      </footer>
    </div>
  );
};
