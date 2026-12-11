import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileCheck2,
  FileUp,
  Landmark,
  Lock,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export interface WizardUploadedDoc {
  slotId: string;
  documentId: number;
  title: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
}

export interface WizardOnboardingRecord {
  id?: number;
  inviteEmail: string;
  candidateName: string;
  departmentId?: number | null;
  designationId?: number | null;
  currentStep: number;
  status: string;
  emailVerified?: boolean;
  offerLetterStatus?: string;
  agreementStatus?: string;
  draftData: Record<string, unknown>;
  checklist: Array<{ id: string; label: string; done: boolean }>;
}

interface WizardOrgOptions {
  departments: Array<{ id: number; name: string }>;
  designations: Array<{ id: number; title: string }>;
}

interface OnboardingWizardProps {
  initialRecord?: WizardOnboardingRecord | null;
  org: WizardOrgOptions;
  inviteToken?: string;
  embedded?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

interface DocumentSlot {
  id: string;
  label: string;
  category: string;
  description: string;
  required: boolean;
}

const DOCUMENT_SLOTS: DocumentSlot[] = [
  {
    id: 'gov_id',
    label: 'Government Photo ID',
    category: 'KYC',
    description: 'Aadhaar Card, Passport, or Driving License (PDF, PNG, or JPG)',
    required: true,
  },
  {
    id: 'pan_card',
    label: 'PAN Card Copy',
    category: 'Tax',
    description: 'Clear front scan of Permanent Account Number card for payroll tax compliance',
    required: true,
  },
  {
    id: 'bank_proof',
    label: 'Cancelled Cheque / Bank Passbook',
    category: 'Bank',
    description: 'Used to verify account holder name, account number, and IFSC before Zoho Payroll sync',
    required: true,
  },
  {
    id: 'signed_offer',
    label: 'Signed Offer Letter & Employment Agreement',
    category: 'Contract',
    description: 'Countersigned copy of the offer letter and NDA/employment agreement',
    required: true,
  },
  {
    id: 'education_cert',
    label: 'Educational / Experience Certificates',
    category: 'Education',
    description: 'Highest degree certificate or previous relieving letter (optional)',
    required: false,
  },
];

const WIZARD_STEPS = [
  { id: 1, title: 'Personal Info', subtitle: 'Identity & contact validation', icon: UserCheck },
  { id: 2, title: 'Bank & Tax Setup', subtitle: 'Encrypted salary account & PAN', icon: Landmark },
  { id: 3, title: 'Documents', subtitle: 'KYC & contract submission', icon: FileUp },
  { id: 4, title: 'Review & Submit', subtitle: 'Verify & finalize dossier', icon: ShieldCheck },
] as const;

const COMMON_BANKS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India (SBI)',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'IDFC FIRST Bank',
  'Yes Bank',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[\d\s\-()]{10,16}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

function maskAcctPreview(val: string): string {
  const clean = val.replace(/\s+/g, '');
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function maskPanPreview(val: string): string {
  const clean = val.trim().toUpperCase();
  if (clean.length !== 10) return clean;
  return `${clean.slice(0, 2)}XXXXX${clean.slice(7)}`;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isAtLeast18(dob: string): boolean {
  if (!dob) return false;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return false;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age >= 18 && age <= 90;
}

const INPUT_BASE =
  'w-full h-10 rounded-lg border bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-colors';

function inputCls(hasError?: boolean): string {
  return `${INPUT_BASE} ${
    hasError
      ? 'border-red-400 dark:border-red-500/80 focus:ring-red-500'
      : 'border-slate-200 dark:border-slate-700'
  }`;
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  initialRecord,
  org,
  inviteToken,
  embedded = false,
  onClose,
  onSaved,
}) => {
  const { apiFetch, apiDownload, user } = useAuth();
  const isCandidateMode = Boolean(inviteToken);
  const existingDraft = (initialRecord?.draftData || {}) as Record<string, unknown>;

  const [recordId, setRecordId] = useState<number | undefined>(initialRecord?.id);
  const [step, setStep] = useState<number>(() => {
    const s = initialRecord?.currentStep || 1;
    return Math.max(1, Math.min(4, s));
  });

  // Step 1: Personal Info & Contact
  const [personal, setPersonal] = useState({
    candidateName: initialRecord?.candidateName || '',
    inviteEmail: initialRecord?.inviteEmail || '',
    personalEmail: String(existingDraft.personalEmail || initialRecord?.inviteEmail || ''),
    workEmail: String(existingDraft.workEmail || ''),
    phone: String(existingDraft.phone || ''),
    dateOfBirth: String(existingDraft.dateOfBirth || ''),
    bloodGroup: String(existingDraft.bloodGroup || ''),
    departmentId: initialRecord?.departmentId ? String(initialRecord.departmentId) : '',
    designationId: initialRecord?.designationId ? String(initialRecord.designationId) : '',
    dateOfJoining: String(existingDraft.dateOfJoining || new Date().toISOString().slice(0, 10)),
    address: String(existingDraft.address || ''),
    emergencyContactName: String(existingDraft.emergencyContactName || ''),
    emergencyContactRelation: String(existingDraft.emergencyContactRelation || ''),
    emergencyContactPhone: String(existingDraft.emergencyContactPhone || ''),
    education: String(existingDraft.education || ''),
  });

  // Step 2: Bank Account & PAN Tax Setup
  const hasSavedBank = Boolean(existingDraft.hasEncryptedBank && existingDraft.bankAccountMasked);
  const hasSavedPan = Boolean(existingDraft.hasEncryptedPan && existingDraft.panMasked);

  const [bank, setBank] = useState({
    accountHolderName: String(existingDraft.accountHolderName || initialRecord?.candidateName || ''),
    bankName: String(existingDraft.bankName || ''),
    accountType: String(existingDraft.accountType || 'Salary'),
    bankAccountNumber: '',
    confirmBankAccountNumber: '',
    ifscCode: String(existingDraft.ifscCode || ''),
    branchName: String(existingDraft.branchName || ''),
    panNumber: '',
  });

  // Step 3: Documents & Checklist
  const [uploadedDocs, setUploadedDocs] = useState<WizardUploadedDoc[]>(() =>
    Array.isArray(existingDraft.uploadedDocs)
      ? (existingDraft.uploadedDocs as WizardUploadedDoc[])
      : []
  );
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Array<{ id: string; label: string; done: boolean }>>(() =>
    initialRecord?.checklist && initialRecord.checklist.length > 0
      ? initialRecord.checklist
      : [
          { id: 'personal', label: 'Validate personal info & emergency contacts', done: false },
          { id: 'bank', label: 'Complete bank account & PAN tax setup', done: false },
          { id: 'kyc', label: 'Upload Government ID, PAN & Cancelled Cheque', done: false },
          { id: 'offer', label: 'Sign Offer Letter & Employment Agreement', done: false },
          { id: 'it', label: 'IT workstation & SSO provisioning', done: false },
        ]
  );

  // Step 4: Declaration & State
  const [declarationAccepted, setDeclarationAccepted] = useState(
    Boolean(existingDraft.declarationAccepted)
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isCompleted = initialRecord?.status === 'completed';

  // ---- Step Validation Helpers ----
  const validateStep1 = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (personal.candidateName.trim().length < 2) {
      errs.candidateName = 'Enter the employee full legal name (minimum 2 characters).';
    }
    if (!EMAIL_RE.test(personal.inviteEmail.trim())) {
      errs.inviteEmail = 'Enter a valid email address.';
    }
    if (!PHONE_RE.test(personal.phone.trim()) || personal.phone.replace(/\D/g, '').length < 10) {
      errs.phone = 'Enter a valid 10-digit mobile number (e.g. +91 9876543210).';
    }
    if (!isAtLeast18(personal.dateOfBirth)) {
      errs.dateOfBirth = 'Enter a valid date of birth (employee must be at least 18 years old).';
    }
    if (!personal.dateOfJoining) {
      errs.dateOfJoining = 'Select the expected date of joining.';
    }
    if (personal.address.trim().length < 8) {
      errs.address = 'Enter a complete residential address (at least 8 characters).';
    }
    if (personal.emergencyContactName.trim().length < 2) {
      errs.emergencyContactName = 'Emergency contact name is required.';
    }
    if (!PHONE_RE.test(personal.emergencyContactPhone.trim()) || personal.emergencyContactPhone.replace(/\D/g, '').length < 10) {
      errs.emergencyContactPhone = 'Enter a valid 10-digit emergency contact number.';
    }
    return errs;
  };

  const validateStep2 = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (bank.accountHolderName.trim().length < 2) {
      errs.accountHolderName = 'Account holder name is required (as printed on bank passbook).';
    }
    if (bank.bankName.trim().length < 2) {
      errs.bankName = 'Enter or select the bank name.';
    }

    const acct = bank.bankAccountNumber.replace(/\s+/g, '');
    const confirmAcct = bank.confirmBankAccountNumber.replace(/\s+/g, '');
    if (!hasSavedBank || acct.length > 0 || confirmAcct.length > 0) {
      if (!/^\d{9,18}$/.test(acct)) {
        errs.bankAccountNumber = 'Bank account number must be 9 to 18 numeric digits.';
      }
      if (acct !== confirmAcct) {
        errs.confirmBankAccountNumber = 'Account numbers do not match.';
      }
    }

    const ifsc = bank.ifscCode.trim().toUpperCase();
    if (!IFSC_RE.test(ifsc)) {
      errs.ifscCode = 'Enter a valid 11-character IFSC code (e.g. HDFC0001234).';
    }

    const pan = bank.panNumber.trim().toUpperCase();
    if (!hasSavedPan || pan.length > 0) {
      if (!PAN_RE.test(pan)) {
        errs.panNumber = 'Enter a valid 10-character Indian PAN (e.g. ABCDE1234F).';
      }
    }
    return errs;
  };

  const validateStep3 = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    const missingRequired = DOCUMENT_SLOTS.filter(
      (slot) => slot.required && !uploadedDocs.some((d) => d.slotId === slot.id)
    );
    if (missingRequired.length > 0) {
      errs.documents = `Please upload required documents: ${missingRequired.map((s) => s.label).join(', ')}.`;
    }
    return errs;
  };

  const requiredDocsDoneCount = useMemo(
    () => DOCUMENT_SLOTS.filter((s) => s.required && uploadedDocs.some((d) => d.slotId === s.id)).length,
    [uploadedDocs]
  );
  const requiredDocsTotal = useMemo(() => DOCUMENT_SLOTS.filter((s) => s.required).length, []);

  // Build synchronized draft payload
  const buildDraftPayload = () => {
    const syncedChecklist = checklist.map((item) => {
      if (item.id === 'personal' && Object.keys(validateStep1()).length === 0) return { ...item, done: true };
      if (item.id === 'bank' && Object.keys(validateStep2()).length === 0) return { ...item, done: true };
      if (item.id === 'kyc' && ['gov_id', 'pan_card', 'bank_proof'].every((s) => uploadedDocs.some((d) => d.slotId === s))) {
        return { ...item, done: true };
      }
      if (item.id === 'offer' && uploadedDocs.some((d) => d.slotId === 'signed_offer')) {
        return { ...item, done: true };
      }
      return item;
    });

    const draftData: Record<string, unknown> = {
      personalEmail: personal.personalEmail.trim() || personal.inviteEmail.trim(),
      ...(personal.workEmail.trim() ? { workEmail: personal.workEmail.trim().toLowerCase() } : {}),
      phone: personal.phone.trim(),
      dateOfBirth: personal.dateOfBirth,
      bloodGroup: personal.bloodGroup,
      dateOfJoining: personal.dateOfJoining,
      address: personal.address.trim(),
      emergencyContactName: personal.emergencyContactName.trim(),
      emergencyContactRelation: personal.emergencyContactRelation.trim(),
      emergencyContactPhone: personal.emergencyContactPhone.trim(),
      education: personal.education.trim(),
      accountHolderName: bank.accountHolderName.trim(),
      bankName: bank.bankName.trim(),
      accountType: bank.accountType,
      ifscCode: bank.ifscCode.trim().toUpperCase(),
      branchName: bank.branchName.trim(),
      uploadedDocs,
      declarationAccepted,
    };

    if (bank.bankAccountNumber.trim()) {
      draftData.bankAccountNumber = bank.bankAccountNumber.trim();
    }
    if (bank.panNumber.trim()) {
      draftData.panNumber = bank.panNumber.trim().toUpperCase();
    }

    return {
      candidateName: personal.candidateName.trim(),
      departmentId: personal.departmentId ? Number(personal.departmentId) : null,
      designationId: personal.designationId ? Number(personal.designationId) : null,
      draftData,
      checklist: syncedChecklist,
    };
  };

  // Ensure an onboarding record exists in PostgreSQL before saving/uploading (Admin wizard mode)
  const ensureRecordExists = async (): Promise<number> => {
    if (recordId) return recordId;
    if (personal.candidateName.trim().length < 2 || !EMAIL_RE.test(personal.inviteEmail.trim())) {
      throw new Error('Enter a valid employee name and email in Step 1 first.');
    }
    const created = await apiFetch<{ id: number }>('/api/onboarding', {
      method: 'POST',
      body: JSON.stringify({
        candidateName: personal.candidateName.trim(),
        inviteEmail: personal.inviteEmail.trim(),
        departmentId: personal.departmentId ? Number(personal.departmentId) : null,
        designationId: personal.designationId ? Number(personal.designationId) : null,
        dateOfJoining: personal.dateOfJoining,
        sendEmail: false,
      }),
    });
    setRecordId(created.id);
    return created.id;
  };

  const publicFetchJson = async <T,>(url: string, init: RequestInit): Promise<T> => {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
    }
    return data as T;
  };

  const handleSaveDraft = async (nextStep?: number, closeAfter = false) => {
    setBannerError(null);
    setSaving(true);
    try {
      const payload = buildDraftPayload();
      setChecklist(payload.checklist);

      if (inviteToken) {
        await publicFetchJson(`/api/onboarding/invite/${encodeURIComponent(inviteToken)}/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save_draft',
            currentStep: nextStep ?? step,
            ...payload,
          }),
        });
      } else {
        const id = await ensureRecordExists();
        await apiFetch(`/api/onboarding/${id}/advance`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_draft',
            currentStep: nextStep ?? step,
            ...payload,
          }),
        });
      }

      if (closeAfter) {
        onSaved('Onboarding draft saved. You can resume anytime from the same link.');
      }
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Unable to save draft.');
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const handleNext = async () => {
    setBannerError(null);
    let stepErrors: Record<string, string> = {};
    if (step === 1) stepErrors = validateStep1();
    if (step === 2) stepErrors = validateStep2();
    if (step === 3) stepErrors = validateStep3();

    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      setBannerError('Please fix the highlighted validation fields before proceeding to the next step.');
      return;
    }

    setErrors({});
    if (step === 1 && !bank.accountHolderName.trim()) {
      setBank((prev) => ({ ...prev, accountHolderName: personal.candidateName.trim() }));
    }

    const targetStep = Math.min(4, step + 1);
    try {
      await handleSaveDraft(targetStep, false);
      setStep(targetStep);
    } catch {
      // bannerError already set
    }
  };

  const handleUploadFile = async (slot: DocumentSlot, file: File) => {
    setBannerError(null);
    if (file.size > 10 * 1024 * 1024) {
      setBannerError(`"${file.name}" exceeds the 10 MB upload limit.`);
      return;
    }
    setUploadingSlot(slot.id);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', `${personal.candidateName || 'Candidate'} — ${slot.label}`);
      fd.append('category', slot.category);
      fd.append('visibility', 'hr_only');

      const uploaded = inviteToken
        ? await publicFetchJson<{ id: number; fileName: string; fileSize: number }>(
            `/api/onboarding/invite/${encodeURIComponent(inviteToken)}/upload`,
            { method: 'POST', body: fd }
          )
        : await apiFetch<{ id: number; fileName: string; fileSize: number }>('/api/documents/upload', {
            method: 'POST',
            body: fd,
          });

      const docEntry: WizardUploadedDoc = {
        slotId: slot.id,
        documentId: uploaded.id,
        title: slot.label,
        fileName: uploaded.fileName || file.name,
        fileSize: uploaded.fileSize || file.size,
        uploadedAt: new Date().toISOString(),
      };

      setUploadedDocs((prev) => [...prev.filter((d) => d.slotId !== slot.id), docEntry]);
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy.documents;
        return copy;
      });
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const removeUploadedDoc = (slotId: string) => {
    setUploadedDocs((prev) => prev.filter((d) => d.slotId !== slotId));
  };

  const handleFinalSubmit = async (completeImmediately = false) => {
    setBannerError(null);
    const e1 = validateStep1();
    if (Object.keys(e1).length > 0) {
      setErrors(e1);
      setStep(1);
      setBannerError('Please complete all required Personal Info fields in Step 1.');
      return;
    }
    const e2 = validateStep2();
    if (Object.keys(e2).length > 0) {
      setErrors(e2);
      setStep(2);
      setBannerError('Please fix Bank Account & PAN validation errors in Step 2.');
      return;
    }
    const e3 = validateStep3();
    if (Object.keys(e3).length > 0) {
      setErrors(e3);
      setStep(3);
      setBannerError(e3.documents);
      return;
    }
    if (!declarationAccepted) {
      setErrors({ declaration: 'Confirm the accuracy & DPDP Act 2023 declaration before submitting.' });
      setBannerError('Please accept the verification declaration to submit.');
      return;
    }

    setSaving(true);
    try {
      const payload = buildDraftPayload();
      if (inviteToken) {
        await publicFetchJson(`/api/onboarding/invite/${encodeURIComponent(inviteToken)}/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'submit',
            currentStep: 4,
            ...payload,
          }),
        });
        onSaved(
          `Thank you, ${personal.candidateName}! Your onboarding details and documents have been submitted to HR for verification.`
        );
      } else {
        if (completeImmediately && personal.workEmail.trim() && !EMAIL_RE.test(personal.workEmail.trim())) {
          setErrors({ workEmail: 'Enter a valid Corporate / Office Email ID before completing onboarding.' });
          setBannerError('Please enter a valid Corporate / Office Email ID.');
          setSaving(false);
          return;
        }
        const id = await ensureRecordExists();
        const res = await apiFetch<{
          employee?: { employeeCode: string; workEmail: string } | null;
          emailDelivery?: { delivered: boolean; detail: string } | null;
        }>(`/api/onboarding/${id}/advance`, {
          method: 'POST',
          body: JSON.stringify({
            action: completeImmediately ? 'complete' : 'submit',
            currentStep: 4,
            ...(completeImmediately && personal.workEmail.trim()
              ? { workEmail: personal.workEmail.trim().toLowerCase() }
              : {}),
            ...payload,
          }),
        });
        const mailNote = res.emailDelivery?.delivered
          ? ` Welcome notice emailed to ${res.employee?.workEmail || personal.workEmail}.`
          : '';
        onSaved(
          completeImmediately
            ? `Onboarding completed for ${personal.candidateName} — Employee ID ${res.employee?.employeeCode || ''} issued with Corporate Email ${res.employee?.workEmail || ''}.${mailNote}`
            : `Onboarding dossier submitted for ${personal.candidateName} and queued for HR verification.`
        );
      }
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSaving(false);
    }
  };

  const deptLabel = org.departments.find((d) => String(d.id) === personal.departmentId)?.name || 'Unassigned';
  const desigLabel = org.designations.find((d) => String(d.id) === personal.designationId)?.title || 'Unassigned';
  const displayBankMask = bank.bankAccountNumber
    ? maskAcctPreview(bank.bankAccountNumber)
    : String(existingDraft.bankAccountMasked || '—');
  const displayPanMask = bank.panNumber
    ? maskPanPreview(bank.panNumber)
    : String(existingDraft.panMasked || '—');
  const isAdmin = !isCandidateMode && Boolean(user && ['SUPER_ADMIN', 'HR_ADMIN', 'FINANCE_ADMIN'].includes(user.role));

  return (
    <div
      className={
        embedded
          ? 'w-full'
          : 'fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6'
      }
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : 'true'}
      aria-labelledby="onboarding-wizard-title"
    >
      <div
        className={
          embedded
            ? 'w-full flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden'
            : 'w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden'
        }
      >
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-950/60">
          <div>
            <h2 id="onboarding-wizard-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {isCandidateMode
                ? `Welcome, ${personal.candidateName || 'Candidate'}`
                : recordId
                ? `Onboarding Wizard — ${personal.candidateName || 'Candidate'}`
                : 'New Employee Onboarding Wizard'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Step {step} of 4 · All bank & PAN credentials are AES-256-GCM encrypted before saving
            </p>
          </div>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close onboarding wizard"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Interactive 4-Step Progress Stepper */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <ol className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {WIZARD_STEPS.map((s) => {
              const Icon = s.icon;
              const isCurrent = step === s.id;
              const isDone = step > s.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (s.id < step) {
                        setErrors({});
                        setBannerError(null);
                        setStep(s.id);
                      }
                    }}
                    disabled={s.id > step}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left transition-all ${
                      isCurrent
                        ? 'border-[var(--brand-primary)] bg-indigo-50/70 dark:bg-indigo-950/40'
                        : isDone
                        ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20 cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-800 opacity-60 cursor-not-allowed'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-semibold ${
                        isCurrent
                          ? 'bg-[var(--brand-primary)] text-white'
                          : isDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isDone ? <Check className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{s.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{s.subtitle}</div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {bannerError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{bannerError}</span>
            </div>
          )}

          {/* ================= STEP 1: PERSONAL INFO VALIDATION ================= */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Personal Information & Contact Validation
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  All identity fields are validated before issuing corporate email and Employee ID.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Legal Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={personal.candidateName}
                    onChange={(e) => setPersonal({ ...personal, candidateName: e.target.value })}
                    placeholder="e.g. Aarav Kulkarni"
                    className={inputCls(Boolean(errors.candidateName))}
                  />
                  {errors.candidateName && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.candidateName}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Personal / Invitation Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={personal.inviteEmail}
                    disabled={Boolean(recordId)}
                    onChange={(e) => setPersonal({ ...personal, inviteEmail: e.target.value, personalEmail: e.target.value })}
                    placeholder="candidate@gmail.com"
                    className={`${inputCls(Boolean(errors.inviteEmail))} disabled:opacity-65`}
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Personal email for onboarding only. HR will assign a separate Corporate / Office Email ID.
                  </p>
                  {errors.inviteEmail && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.inviteEmail}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Mobile Phone Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    value={personal.phone}
                    onChange={(e) => setPersonal({ ...personal, phone: e.target.value })}
                    placeholder="+91 9876543210"
                    className={inputCls(Boolean(errors.phone))}
                  />
                  {errors.phone && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.phone}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date of Birth <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={personal.dateOfBirth}
                    onChange={(e) => setPersonal({ ...personal, dateOfBirth: e.target.value })}
                    className={inputCls(Boolean(errors.dateOfBirth))}
                  />
                  {errors.dateOfBirth && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.dateOfBirth}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Department
                  </label>
                  <select
                    value={personal.departmentId}
                    onChange={(e) => setPersonal({ ...personal, departmentId: e.target.value })}
                    className={inputCls()}
                  >
                    <option value="">Select department</option>
                    {org.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Designation
                  </label>
                  <select
                    value={personal.designationId}
                    onChange={(e) => setPersonal({ ...personal, designationId: e.target.value })}
                    className={inputCls()}
                  >
                    <option value="">Select designation</option>
                    {org.designations.map((d) => (
                      <option key={d.id} value={d.id}>{d.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Expected Date of Joining <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={personal.dateOfJoining}
                    onChange={(e) => setPersonal({ ...personal, dateOfJoining: e.target.value })}
                    className={inputCls(Boolean(errors.dateOfJoining))}
                  />
                  {errors.dateOfJoining && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.dateOfJoining}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Blood Group & Highest Education
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={personal.bloodGroup}
                      onChange={(e) => setPersonal({ ...personal, bloodGroup: e.target.value })}
                      className={inputCls()}
                    >
                      <option value="">Blood</option>
                      {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                        <option key={bg} value={bg}>{bg}</option>
                      ))}
                    </select>
                    <input
                      value={personal.education}
                      onChange={(e) => setPersonal({ ...personal, education: e.target.value })}
                      placeholder="e.g. B.Tech CSE"
                      className={`${inputCls()} col-span-2`}
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Current Residential Address <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={personal.address}
                    onChange={(e) => setPersonal({ ...personal, address: e.target.value })}
                    placeholder="Flat / Street, Locality, City, State, PIN Code"
                    className={inputCls(Boolean(errors.address))}
                  />
                  {errors.address && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.address}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Emergency Contact Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={personal.emergencyContactName}
                    onChange={(e) => setPersonal({ ...personal, emergencyContactName: e.target.value })}
                    placeholder="Spouse / Parent / Guardian Name"
                    className={inputCls(Boolean(errors.emergencyContactName))}
                  />
                  {errors.emergencyContactName && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.emergencyContactName}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Emergency Contact Phone <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    value={personal.emergencyContactPhone}
                    onChange={(e) => setPersonal({ ...personal, emergencyContactPhone: e.target.value })}
                    placeholder="+91 98..."
                    className={inputCls(Boolean(errors.emergencyContactPhone))}
                  />
                  {errors.emergencyContactPhone && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.emergencyContactPhone}</p>}
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 2: BANK ACCOUNT & TAX SETUP ================= */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Bank Account & PAN Tax Setup
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Salary disbursement details for Zoho Payroll sync. Sensitive numbers are encrypted immediately on save.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <Lock className="w-3.5 h-3.5" />
                  <span>AES-256-GCM Encrypted</span>
                </div>
              </div>

              {(hasSavedBank || hasSavedPan) && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200">
                  Encrypted records already saved on this draft:{' '}
                  {hasSavedBank && <span className="font-mono font-semibold mr-3">Account: {String(existingDraft.bankAccountMasked)}</span>}
                  {hasSavedPan && <span className="font-mono font-semibold">PAN: {String(existingDraft.panMasked)}</span>}
                  . Leave those inputs blank to keep the existing encrypted values, or enter new values to replace them.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Holder Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={bank.accountHolderName}
                    onChange={(e) => setBank({ ...bank, accountHolderName: e.target.value })}
                    placeholder="Exact name as per bank records"
                    className={inputCls(Boolean(errors.accountHolderName))}
                  />
                  {errors.accountHolderName && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.accountHolderName}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Bank Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    list="common-indian-banks"
                    value={bank.bankName}
                    onChange={(e) => setBank({ ...bank, bankName: e.target.value })}
                    placeholder="e.g. HDFC Bank"
                    className={inputCls(Boolean(errors.bankName))}
                  />
                  <datalist id="common-indian-banks">
                    {COMMON_BANKS.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                  {errors.bankName && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.bankName}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Bank Account Number {!hasSavedBank && <span className="text-red-500">*</span>}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={bank.bankAccountNumber}
                    onChange={(e) => setBank({ ...bank, bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })}
                    placeholder={hasSavedBank ? 'Leave blank to keep saved account' : '9 to 18 digit account number'}
                    className={`${inputCls(Boolean(errors.bankAccountNumber))} font-mono`}
                  />
                  {errors.bankAccountNumber && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.bankAccountNumber}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Bank Account Number {!hasSavedBank && <span className="text-red-500">*</span>}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={bank.confirmBankAccountNumber}
                    onChange={(e) => setBank({ ...bank, confirmBankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })}
                    placeholder="Re-enter account number to confirm"
                    className={`${inputCls(Boolean(errors.confirmBankAccountNumber))} font-mono`}
                  />
                  {errors.confirmBankAccountNumber ? (
                    <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.confirmBankAccountNumber}</p>
                  ) : bank.bankAccountNumber && bank.bankAccountNumber === bank.confirmBankAccountNumber ? (
                    <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">Account numbers match ({maskAcctPreview(bank.bankAccountNumber)})</p>
                  ) : null}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      IFSC Code <span className="text-red-500">*</span>
                    </label>
                    {bank.ifscCode && (
                      <span className={`text-[10px] font-semibold ${IFSC_RE.test(bank.ifscCode.toUpperCase()) ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {IFSC_RE.test(bank.ifscCode.toUpperCase()) ? 'Valid IFSC' : 'Format: AAAA0XXXXXX'}
                      </span>
                    )}
                  </div>
                  <input
                    maxLength={11}
                    value={bank.ifscCode}
                    onChange={(e) => setBank({ ...bank, ifscCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    placeholder="HDFC0001234"
                    className={`${inputCls(Boolean(errors.ifscCode))} font-mono uppercase`}
                  />
                  {errors.ifscCode && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.ifscCode}</p>}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      PAN Number {!hasSavedPan && <span className="text-red-500">*</span>}
                    </label>
                    {bank.panNumber && (
                      <span className={`text-[10px] font-semibold ${PAN_RE.test(bank.panNumber.toUpperCase()) ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {PAN_RE.test(bank.panNumber.toUpperCase()) ? 'Valid PAN' : 'Format: ABCDE1234F'}
                      </span>
                    )}
                  </div>
                  <input
                    maxLength={10}
                    value={bank.panNumber}
                    onChange={(e) => setBank({ ...bank, panNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                    placeholder={hasSavedPan ? 'Leave blank to keep saved PAN' : 'ABCDE1234F'}
                    className={`${inputCls(Boolean(errors.panNumber))} font-mono uppercase`}
                  />
                  {errors.panNumber && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{errors.panNumber}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Account Type</label>
                  <select
                    value={bank.accountType}
                    onChange={(e) => setBank({ ...bank, accountType: e.target.value })}
                    className={inputCls()}
                  >
                    <option value="Salary">Salary Account</option>
                    <option value="Savings">Savings Account</option>
                    <option value="Current">Current Account</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Bank Branch City / Name</label>
                  <input
                    value={bank.branchName}
                    onChange={(e) => setBank({ ...bank, branchName: e.target.value })}
                    placeholder="e.g. Koramangala, Bengaluru"
                    className={inputCls()}
                  />
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 3: DOCUMENT SUBMISSION ================= */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Document Submission & Joining Checklist
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Upload KYC and onboarding documents directly into the private encrypted document vault (max 10 MB per file).
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                  Required uploaded: {requiredDocsDoneCount}/{requiredDocsTotal}
                </span>
              </div>

              <div className="space-y-3">
                {DOCUMENT_SLOTS.map((slot) => {
                  const uploaded = uploadedDocs.find((d) => d.slotId === slot.id);
                  const isUploading = uploadingSlot === slot.id;
                  return (
                    <div
                      key={slot.id}
                      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                        uploaded
                          ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            uploaded
                              ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {uploaded ? <FileCheck2 className="w-4 h-4" /> : <FileUp className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">{slot.label}</span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                slot.required
                                  ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {slot.required ? 'Required' : 'Optional'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{slot.description}</p>
                          {uploaded && (
                            <div className="mt-1.5 text-xs font-mono text-emerald-700 dark:text-emerald-300 truncate">
                              {uploaded.fileName} · {formatBytes(uploaded.fileSize)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {uploaded && (
                          <>
                            {!isCandidateMode && (
                              <button
                                type="button"
                                onClick={() => apiDownload(`/api/documents/${uploaded.documentId}/download`, uploaded.fileName)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeUploadedDoc(slot.id)}
                              aria-label={`Remove ${slot.label}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <label
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                            uploaded
                              ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                              : 'bg-[var(--brand-primary)] text-white hover:opacity-95'
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isUploading ? 'Uploading...' : uploaded ? 'Replace' : 'Upload File'}</span>
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                            disabled={isUploading}
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadFile(slot, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Interactive Checklist */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Joining Readiness Checklist</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {checklist.map((item, idx) => (
                    <label key={item.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.done}
                        onChange={(e) => {
                          const next = [...checklist];
                          next[idx] = { ...item, done: e.target.checked };
                          setChecklist(next);
                        }}
                      />
                      <span className={item.done ? 'line-through text-slate-400' : ''}>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 4: REVIEW & SUBMIT ================= */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Review Onboarding Dossier & Finalize
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Confirm personal details, encrypted salary account setup, and uploaded verification documents.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Personal Info Summary */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-semibold text-slate-900 dark:text-white">1. Personal Information</span>
                    <button type="button" onClick={() => setStep(1)} className="text-[var(--brand-primary)] font-medium hover:underline cursor-pointer">
                      Edit
                    </button>
                  </div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Full Name</span><span className="font-medium text-slate-900 dark:text-white">{personal.candidateName}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Email</span><span className="font-mono text-slate-800 dark:text-slate-200">{personal.inviteEmail}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Mobile</span><span className="font-mono text-slate-800 dark:text-slate-200">{personal.phone}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">DOB / Joining</span><span className="font-mono text-slate-800 dark:text-slate-200">{personal.dateOfBirth} · {personal.dateOfJoining}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Dept / Role</span><span className="text-slate-800 dark:text-slate-200">{deptLabel} · {desigLabel}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Emergency</span><span className="text-slate-800 dark:text-slate-200">{personal.emergencyContactName} ({personal.emergencyContactPhone})</span></div>
                </div>

                {/* Bank & Tax Summary */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-semibold text-slate-900 dark:text-white">2. Bank Account & Tax Setup</span>
                    <button type="button" onClick={() => setStep(2)} className="text-[var(--brand-primary)] font-medium hover:underline cursor-pointer">
                      Edit
                    </button>
                  </div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Account Holder</span><span className="font-medium text-slate-900 dark:text-white">{bank.accountHolderName}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Bank & Type</span><span className="text-slate-800 dark:text-slate-200">{bank.bankName} ({bank.accountType})</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Account Number</span><span className="font-mono font-semibold text-slate-900 dark:text-white">{displayBankMask}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">IFSC Code</span><span className="font-mono text-slate-800 dark:text-slate-200">{bank.ifscCode.toUpperCase()}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">PAN Number</span><span className="font-mono font-semibold text-slate-900 dark:text-white">{displayPanMask}</span></div>
                </div>
              </div>

              {/* Documents Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    3. Submitted Documents ({uploadedDocs.length} attached)
                  </span>
                  <button type="button" onClick={() => setStep(3)} className="text-[var(--brand-primary)] font-medium hover:underline cursor-pointer">
                    Edit
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DOCUMENT_SLOTS.map((slot) => {
                    const doc = uploadedDocs.find((d) => d.slotId === slot.id);
                    return (
                      <div key={slot.id} className="flex items-center gap-2">
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${doc ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-700'}`} />
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          {slot.label}: <span className="font-mono text-slate-500">{doc ? doc.fileName : 'Not attached'}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* HR Corporate / Office Email Assignment (Admin only) */}
              {isAdmin && !isCompleted && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/50 dark:bg-indigo-950/25 p-4 space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Assign Corporate / Office Email ID (HRMS Official Mail)
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    The candidate&apos;s personal email (<span className="font-mono">{personal.inviteEmail}</span>) stays separate. Assign their company office email ID below—all announcements and official HRMS change alerts will be delivered here.
                  </p>
                  <input
                    type="email"
                    value={personal.workEmail}
                    onChange={(e) => {
                      setPersonal({ ...personal, workEmail: e.target.value });
                      setErrors((prev) => {
                        const copy = { ...prev };
                        delete copy.workEmail;
                        return copy;
                      });
                    }}
                    placeholder={
                      personal.candidateName.trim()
                        ? `${personal.candidateName.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.')}@xperiserv.in`
                        : 'employee@xperiserv.in'
                    }
                    className={`${inputCls(Boolean(errors.workEmail))} font-mono text-xs`}
                  />
                  {errors.workEmail && <p className="text-[11px] text-red-600 dark:text-red-400">{errors.workEmail}</p>}
                </div>
              )}

              {/* Declaration */}
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={declarationAccepted}
                  onChange={(e) => {
                    setDeclarationAccepted(e.target.checked);
                    setErrors((prev) => {
                      const copy = { ...prev };
                      delete copy.declaration;
                      return copy;
                    });
                  }}
                  className="mt-0.5"
                />
                <span>
                  I confirm that all personal details, bank account information, PAN number, and uploaded KYC documents are accurate and consent to encrypted storage and statutory payroll processing under the DPDP Act 2023.
                </span>
              </label>
              {errors.declaration && <p className="text-[11px] text-red-600 dark:text-red-400">{errors.declaration}</p>}
            </div>
          )}
        </div>

        {/* Sticky Wizard Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setErrors({});
                  setBannerError(null);
                  setStep((s) => Math.max(1, s - 1));
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            {!isCompleted && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveDraft(step, true).catch(() => undefined)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Draft'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 4 ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--brand-primary)] hover:opacity-95 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                <span>{saving ? 'Saving Step...' : `Continue to ${WIZARD_STEPS[step].title}`}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : !isCompleted ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleFinalSubmit(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--brand-primary)] hover:opacity-95 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{saving ? 'Submitting...' : 'Submit Onboarding Dossier'}</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleFinalSubmit(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Complete & Issue ID</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
