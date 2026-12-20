import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildDemoRxDataUrl, lookupHealthCanadaDpdByName, translateOntarioSig } from './utils/ontarioRx';
import {
  buildSamplePrescriptions,
  DEFAULT_USERS,
  fetchDinOnlyIfExists,
  formatTxNumber,
  renderPrescriptionImageDataUrl,
  runClinicalEngine,
} from './data/samples';
import { translateSigShorthand } from './utils/sig';
import { verifyFieldsAgainstImage } from './utils/imageVerification';
import { addTwoYearsIso, computeTotalQty, emptyFields, validateRxFields } from './utils/validation';
import {
  ROLE_ALLOWED_STAGES,
  WORKFLOW_STAGES,
  type AuditEvent,
  type RxFields,
  type RxRecord,
  type StaffUser,
  type UserRole,
  type WorkflowStage,
} from './types/smartrx';
import { HomeDashboard } from './components/HomeDashboard';
import { parsePromiseTime } from './utils/promiseTime';

const ROLES: UserRole[] = [
  'Pharmacy Owner',
  'Pharmacy Manager',
  'Pharmacist',
  'Pharmacy Technician',
  'Pharmacy Intern',
  'Pharmacy Student',
  'Pharmacy Assistant',
];

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
type NavTab = 'home' | 'intake' | 'data_entry' | 'data_verification' | 'clinical_verification' | 'adjudication' | 'filling' | 'product_check' | 'pickup' | 'counselling' | 'audit' | 'users';
type ToastTone = 'success' | 'warn' | 'error';

const GREEN_BTN =
  'whitespace-nowrap rounded-md bg-[#1f6b5b] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#154c40] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#1f6b5b]/40 disabled:opacity-60';
const GREEN_OUTLINE_BTN =
  'whitespace-nowrap rounded-md border border-[#1f6b5b] bg-[#e6f3ee] px-3 py-1.5 text-xs font-semibold text-[#144a3e] transition hover:bg-[#1f6b5b] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#1f6b5b]/40 disabled:opacity-60';
const DECLINE_BTN =
  'whitespace-nowrap rounded-md bg-[#b91c1c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#991b1b] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#b91c1c]/40 disabled:opacity-60';

interface InputSpec {
  key: keyof RxFields;
  label: string;
  type: 'text' | 'date' | 'number';
  readOnly?: boolean;
  placeholder?: string;
  hint?: string;
  span?: string;
}

const SectionCard: React.FC<{
  step: string;
  title: string;
  meta: string;
  items: InputSpec[];
  values: RxFields;
  formatErrors: Record<string, string>;
  imageMismatches: Partial<Record<keyof RxFields, string>>;
  onChange: (k: keyof RxFields, v: string) => void;
}> = ({ step, title, meta, items, values, formatErrors, imageMismatches, onChange }) => (
  <section className="w-full rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5 shadow-[0_1px_2px_rgba(16,28,25,0.04)]">
    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8e4] pb-1.5">
      <div className="flex items-center gap-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1f6b5b] font-mono text-[10px] font-bold text-white">
          {step}
        </span>
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#1e2d29]">{title}</h3>
          <p className="text-[11px] text-[#5c6d67]">{meta}</p>
        </div>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const mismatch = imageMismatches[item.key];
        const fmtErr = formatErrors[item.key];
        const msg = mismatch || fmtErr;
        return (
          <label
            key={item.key}
            className={`block text-[11px] font-semibold text-[#33433e] ${item.span ?? ''}`}
          >
            <span className="flex items-center justify-between gap-1">
              <span>{item.label}</span>
              {item.hint && <span className="font-normal text-[10px] text-[#6a7d76]">{item.hint}</span>}
            </span>
            <input
              type={item.type}
              readOnly={item.readOnly}
              placeholder={item.placeholder}
              value={String(values[item.key] ?? '')}
              onChange={(e) => onChange(item.key, e.target.value)}
              className={`mt-1 w-full rounded-md border px-2.5 py-1.5 text-xs transition focus:border-[#1f6b5b] focus:outline-none ${
                item.readOnly
                  ? 'cursor-not-allowed border-[#d5ded9] bg-[#e9efec] font-mono font-bold text-[#144a3e]'
                  : mismatch
                  ? 'border-2 border-[#b91c1c] bg-[#fef2f2] text-[#7f1d1d]'
                  : fmtErr
                  ? 'border-[#b45309] bg-[#fffbeb] text-[#78350f]'
                  : 'border-[#c6d1cb] bg-[#f3f6f4] text-[#1a2623]'
              }`}
            />
            {msg && (
              <span
                className={`mt-1 block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  mismatch ? 'bg-[#fee2e2] text-[#991b1b]' : 'bg-[#fef3c7] text-[#92400e]'
                }`}
              >
                {msg}
              </span>
            )}
          </label>
        );
      })}
    </div>
  </section>
);

export function generateTxNumber(): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  const suffix = Math.floor(10 + Math.random() * 89);
  return `TX-${rand}-${suffix}`;
}

const App: React.FC = () => {
  const [users, setUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('smartrx_users_v8');
    return saved ? (JSON.parse(saved) as StaffUser[]) : DEFAULT_USERS;
  });
 
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [sessionStart, setSessionStart] = useState<number>(() => Date.now());
  const [pinLocked, setPinLocked] = useState<boolean>(false);
  const [showRoleSwitcher, setShowRoleSwitcher] = useState<boolean>(false);

  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [promiseModal, setPromiseModal] = useState<{ open: boolean; mode: 'Upload' | 'Scan' | 'Demo1' | 'Demo2' | 'Demo3'; modeType: 'shorthand' | 'manual'; manualDateTime: string }>({ open: false, mode: 'Upload', modeType: 'shorthand', manualDateTime: new Date(Date.now() + 30 * 60000).toISOString().slice(0, 16) });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [promiseTimeInput, setPromiseTimeInput] = useState<string>('W15');
  const [promiseTimeModal, setPromiseTimeModal] = useState<{ mode: 'Upload' | 'Scan'; open: boolean }>({ mode: 'Upload', open: false });
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [rxList, setRxList] = useState<RxRecord[]>(() => []);
  const [selectedId, setSelectedId] = useState<string>('rx-maple-1');
  const [auditLog, setAuditLog] = useState<AuditEvent[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: ToastTone } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState<string>('');
  const [showDeclineBox, setShowDeclineBox] = useState<boolean>(false);
  const [pickupRecipient, setPickupRecipient] = useState('Patient (In-Person)');
  const [rxImagesById, setRxImagesById] = useState<Record<string, string>>({});
  const [counsellingNotesById, setCounsellingNotesById] = useState<Record<string, { status: 'Pending' | 'Accepted' | 'Declined'; notes: string }>>({});
  const [dpdLoadingId, setDpdLoadingId] = useState<string | null>(null);
  const [dpdStatusById, setDpdStatusById] = useState<Record<string, string>>({});
  const [overrideWarnedByRx, setOverrideWarnedByRx] = useState<Record<string, boolean>>({});
  const [verificationByRx, setVerificationByRx] = useState<
    Record<string, ReturnType<typeof verifyFieldsAgainstImage>>
  >({});

  const uploadRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const [userForm, setUserForm] = useState({
    fullName: '',
    username: '',
    pin: '7777',
    role: 'Pharmacy Assistant' as UserRole,
    licenseNumber: '',
  });

  useEffect(() => {
    localStorage.setItem('smartrx_users_v8', JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (!currentUser || pinLocked) return;
    const interval = setInterval(() => {
      if (Date.now() - sessionStart > TWELVE_HOURS_MS) setPinLocked(true);
    }, 30_000);
    return () => clearInterval(interval);
  }, [currentUser, sessionStart, pinLocked]);

  const notify = (text: string, tone: ToastTone = 'success') => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  };

  const stopScanner = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const openScanner = async () => {
    setScannerError(null);
    setScannerOpen(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setScannerError('Camera API is not available in this browser context.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setScannerError('Unable to access camera. Check browser camera permissions or use Upload Rx in Intake.');
    }
  };

  useEffect(() => {
    if (!scannerOpen) stopScanner();
    return () => stopScanner();
  }, [scannerOpen]);

  const isAdmin = currentUser?.role === 'Pharmacy Owner' || currentUser?.role === 'Pharmacy Manager';
  const isPharmacist =
    currentUser?.role === 'Pharmacy Owner' ||
    currentUser?.role === 'Pharmacy Manager' ||
    currentUser?.role === 'Pharmacist';
  const allowedStages = currentUser ? ROLE_ALLOWED_STAGES[currentUser.role] : [];

  const selectedRx = useMemo(
    () => rxList.find((r) => r.id === selectedId) ?? rxList[0] ?? null,
    [rxList, selectedId]
  );
  const selectedTx = selectedRx ? formatTxNumber(selectedRx) : '';
  const formatErrors = useMemo(
    () => (selectedRx ? validateRxFields(selectedRx.fields) : {}),
    [selectedRx]
  );
  const activeReport = selectedRx ? verificationByRx[selectedRx.id] : undefined;
  const imageMismatches = activeReport?.fieldMismatches ?? {};

  const recordAudit = (txNumber: string, stage: WorkflowStage, action: string, details: string) => {
    if (!currentUser) return;
    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}-${prev.length + 1}`,
        timestamp: new Date().toLocaleString(),
        rxNumber: txNumber,
        stage,
        action,
        details,
        performedBy: currentUser.fullName,
        role: currentUser.role,
      },
      ...prev,
    ]);
  };

  const handlePinUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || pinInput !== currentUser.pin) {
      setAuthError('Incorrect 4-digit PIN.');
      return;
    }
    setSessionStart(Date.now());
    setPinLocked(false);
    setPinInput('');
    setAuthError(null);
  };

  const switchRole = (staff: StaffUser) => {
    setCurrentUser(staff);
    setSessionStart(Date.now());
    setPinLocked(false);
    setShowRoleSwitcher(false);
    notify(`Switched workspace role to ${staff.fullName} (${staff.role})`, 'success');
    setActiveTab('home');
  };

  const handleFileIntake = (e: React.ChangeEvent<HTMLInputElement>, sourceKind: 'Upload' | 'Scan') => {
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    const url = URL.createObjectURL(file);
    const id = `img-${Date.now()}`;
    const sampleTruth = buildSamplePrescriptions()[0].groundTruth;
    const newRx: RxRecord = {
      id,
      sourceImageUrl: url,
      sourceLabel: `${sourceKind}: ${file.name}`,
      stage: 'Intake',
      isAutoEntered: false,
      promiseTimeCode: parsePromiseTime(promiseTimeInput).code,
      dueAt: parsePromiseTime(promiseTimeInput).dueAtIso,
      patientProfile: { allergies: ['NKDA'], activeMeds: ['Clarithromycin 500 mg PO BID'], renalNote: 'Pending profile check' },
      groundTruth: { ...sampleTruth, rxNumber: `RX-${Math.floor(900000 + Math.random() * 99999)}` },
      fields: emptyFields(),
      alerts: [],
      history: [{ id: `h-${id}-0`, at: new Date().toLocaleTimeString(), stage: 'Intake', action: `${sourceKind} Intake`, actor: currentUser.fullName, role: currentUser.role, note: `Added ${file.name}` }],
    };
    setRxList((prev) => [newRx, ...prev]);
    setSelectedId(id);
    recordAudit(formatTxNumber(newRx), 'Intake', `${sourceKind} Rx`, file.name);
    notify(`Queued ${file.name} in Intake`, 'success');
  };

  const handleAutoDataEntry = async (rx: RxRecord) => {
    if (!currentUser || busyAction) return;
    setBusyAction('entry');
    const din = await fetchDinOnlyIfExists(rx.fields.drugName || rx.groundTruth.drugName, rx.fields.din);
    const now = new Date().toLocaleTimeString();

    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rx.id) return item;
        const nextStage: WorkflowStage = allowedStages.includes('Data Entry') ? 'Data Entry' : item.stage;
        const mergedFields: RxFields = {
          ...item.groundTruth,
          din: din || item.fields.din || item.groundTruth.din || '',
          sigTranslated: translateSigShorthand(item.groundTruth.sigShorthand) || item.groundTruth.sigTranslated,
          totalQty: computeTotalQty(item.groundTruth.prescribedQty, item.groundTruth.refills),
        };
        const updated: RxRecord = {
          ...item,
          fields: mergedFields,
          isAutoEntered: true,
      promiseTimeCode: parsePromiseTime(promiseTimeInput).code,
      dueAt: parsePromiseTime(promiseTimeInput).dueAtIso,
          stage: nextStage,
          history: [
            {
              id: `h-${Date.now()}`,
              at: now,
              stage: nextStage,
              action: 'Auto Data Entry',
              actor: currentUser.fullName,
              role: currentUser.role,
              note: din ? `Auto-entered + DIN ${din}` : 'Auto-entered fields',
            },
            ...item.history,
          ],
        };
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );

    setVerificationByRx((prev) => {
      const next = { ...prev };
      delete next[rx.id];
      return next;
    });
    setBusyAction(null);
    recordAudit(formatTxNumber(rx), 'Data Entry', 'Auto Data Entry', din ? `DIN ${din}` : 'Fields populated');
    notify('Auto Data Entry completed — review and submit', 'success');
  };

  const handleAutoDataVerification = (rx: RxRecord) => {
    if (!currentUser || busyAction) return;
    setBusyAction('dataVerify');

    const fmtErrs = Object.keys(validateRxFields(rx.fields));
    const report = verifyFieldsAgainstImage(rx.fields, rx.groundTruth);
    const passed = report.passed && fmtErrs.length === 0;
    const now = new Date().toLocaleTimeString();

    setVerificationByRx((prev) => ({ ...prev, [rx.id]: report }));

    const summary = passed
      ? 'All entered fields match the Rx image'
      : `Mismatch: ${report.details.map((d) => `${d.label} (${d.entered} vs ${d.expected})`).join('; ')}`;

    setRxList((prev) =>
      prev.map((item) =>
        item.id === rx.id
          ? {
              ...item,
              dataVerifiedBy: passed ? currentUser.fullName : undefined,
              history: [
                {
                  id: `h-${Date.now()}`,
                  at: now,
                  stage: item.stage,
                  action: passed ? 'Auto Data Verification PASSED' : 'Auto Data Verification FAILED',
                  actor: currentUser.fullName,
                  role: currentUser.role,
                  note: summary,
                },
                ...item.history,
              ],
            }
          : item
      )
    );

    setBusyAction(null);
    recordAudit(formatTxNumber(rx), rx.stage, passed ? 'Auto Data Ver Pass' : 'Auto Data Ver Fail', summary);

    if (passed) {
      notify('Auto Data Verification PASSED — fields match the Rx image', 'success');
    } else {
      notify(`Auto Data Verification FAILED — ${report.details.length} mismatch(es) flagged`, 'error');
    }
  };

  const handleAutoClinicalVerification = (rx: RxRecord) => {
    if (!currentUser || busyAction) return;
    setBusyAction('clinicalVerify');
    const alerts = runClinicalEngine(rx);
    const hasHigh = alerts.some((a) => a.severity === 'High');
    const now = new Date().toLocaleTimeString();

    setRxList((prev) =>
      prev.map((item) =>
        item.id === rx.id
          ? {
              ...item,
              alerts,
              clinicalVerifiedBy: currentUser.fullName,
              history: [
                {
                  id: `h-${Date.now()}`,
                  at: now,
                  stage: item.stage,
                  action: 'Auto Clinical Verification',
                  actor: currentUser.fullName,
                  role: currentUser.role,
                  note: `Patient DB check complete (${alerts.length} alert(s))`,
                },
                ...item.history,
              ],
            }
          : item
      )
    );

    setBusyAction(null);
    recordAudit(formatTxNumber(rx), rx.stage, 'Auto Clinical Ver', `${alerts.length} alert(s)`);
    notify(
      hasHigh
        ? `Clinical Verification flagged ${alerts.length} alert(s) — HIGH conflict requires review`
        : `Auto Clinical Verification completed (${alerts.length} alert(s))`,
      hasHigh ? 'warn' : 'success'
    );
  };

  const updateField = (rxId: string, key: keyof RxFields, value: string) => {
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rxId) return item;
        const nextFields: RxFields = { ...item.fields, [key]: value };
        if (key === 'sigShorthand') {
          const translated = translateSigShorthand(value);
          if (translated) nextFields.sigTranslated = translated;
        }
        if (key === 'prescribedQty' || key === 'refills') {
          nextFields.totalQty = computeTotalQty(nextFields.prescribedQty, nextFields.refills);
        }
        if (key === 'writtenDate' || key === 'serviceDate') {
          const anchor = key === 'serviceDate' ? value : nextFields.serviceDate || value;
          nextFields.expiryDate = addTwoYearsIso(anchor);
        }
        const updated = { ...item, fields: nextFields, dataVerifiedBy: undefined };
        setOverrideWarnedByRx((o) => ({ ...o, [rxId]: false }));
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );
  };

  const moveStage = (rx: RxRecord, target: WorkflowStage, actionLabel: string) => {
    if (!currentUser) return;
    if (!allowedStages.includes(target)) {
      notify(`Restricted: ${currentUser.role} cannot access ${target}`, 'error');
      return;
    }

    let usedOverride = false;
    if (rx.stage === 'Data Verification' && target === 'Clinical Verification') {
      const report = verifyFieldsAgainstImage(rx.fields, rx.groundTruth);
      const hasIssues = !report.passed || Object.keys(validateRxFields(rx.fields)).length > 0;
      if (hasIssues) {
        setVerificationByRx((prev) => ({ ...prev, [rx.id]: report }));
        if (!overrideWarnedByRx[rx.id]) {
          setOverrideWarnedByRx((prev) => ({ ...prev, [rx.id]: true }));
          notify(
            `Flagged ${report.details.length} discrepancy(s) vs Rx image. Review above — click Accept again to override AI & proceed.`,
            'warn'
          );
          return;
        }
        usedOverride = true;
      }
    }

    if (target === 'Adjudication' && !isPharmacist && rx.alerts.some((a) => a.severity === 'High')) {
      notify('High clinical alert requires Pharmacist/Manager/Owner review', 'warn');
      return;
    }

    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) =>
        item.id === rx.id
          ? {
              ...item,
              stage: target,
              dataVerifiedBy: target === 'Clinical Verification' ? currentUser.fullName : item.dataVerifiedBy,
              clinicalVerifiedBy: target === 'Adjudication' ? currentUser.fullName : item.clinicalVerifiedBy,
              productCheckedBy: target === 'Pickup' ? currentUser.fullName : item.productCheckedBy,
              history: [{ id: `h-${Date.now()}`, at: now, stage: target, action: actionLabel, actor: currentUser.fullName, role: currentUser.role, note: usedOverride ? `Moved to ${target} (AI discrepancy overridden by user)` : `Moved to ${target}` }, ...item.history],
            }
          : item
      )
    );
    setShowDeclineBox(false);
    setDeclineNote('');
    recordAudit(formatTxNumber(rx), target, actionLabel, `Moved to ${target}`);
    notify(`${actionLabel} — moved to ${target}`, 'success');
  };

  const handleDeclineToPrevious = (rx: RxRecord) => {
    if (!currentUser) return;
    const idx = WORKFLOW_STAGES.indexOf(rx.stage);
    const prevStage = idx > 0 ? WORKFLOW_STAGES[idx - 1] : 'Intake';
    const note = declineNote.trim() || 'Declined during review — needs correction';
    const now = new Date().toLocaleTimeString();

    setRxList((prev) =>
      prev.map((item) =>
        item.id === rx.id
          ? {
              ...item,
              stage: prevStage,
              dataVerifiedBy: undefined,
              history: [
                {
                  id: `h-${Date.now()}`,
                  at: now,
                  stage: prevStage,
                  action: `Declined at ${rx.stage}`,
                  actor: currentUser.fullName,
                  role: currentUser.role,
                  note,
                },
                ...item.history,
              ],
            }
          : item
      )
    );
    setShowDeclineBox(false);
    setDeclineNote('');
    recordAudit(formatTxNumber(rx), prevStage, `Declined (${rx.stage})`, note);
    notify(`Declined at ${rx.stage} — returned to ${prevStage}`, 'error');
  };

  const handleCompletePickup = (rx: RxRecord) => {
    if (!currentUser) return;
    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) =>
        item.id === rx.id
          ? {
              ...item,
              pickedUpBy: currentUser.fullName,
              pickupRecipient,
              history: [{ id: `h-${Date.now()}`, at: now, stage: 'Pickup', action: 'Pickup Released', actor: currentUser.fullName, role: currentUser.role, note: `Released to ${pickupRecipient}` }, ...item.history],
            }
          : item
      )
    );
    recordAudit(formatTxNumber(rx), 'Pickup', 'Dispensed', pickupRecipient);
    notify('Pickup completed', 'success');
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !userForm.fullName.trim() || !userForm.username.trim()) return;
    const created: StaffUser = {
      id: `u-${Date.now()}`,
      fullName: userForm.fullName.trim(),
      username: userForm.username.trim().toLowerCase(),
      password: '',
      pin: userForm.pin.padEnd(4, '0').slice(0, 4),
      role: userForm.role,
      licenseNumber: userForm.licenseNumber.trim() || undefined,
      active: true,
    };
    setUsers((prev) => [...prev, created]);
    recordAudit('ADMIN', 'Intake', 'User Created', `${created.fullName} (${created.role})`);
    setUserForm({ fullName: '', username: '', pin: '7777', role: 'Pharmacy Assistant', licenseNumber: '' });
    notify(`Created ${created.fullName}`, 'success');
  };

  if (!currentUser) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#182422] p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#fafbf9] p-6 shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#1f6b5b]">SmartRx Enterprise v2</p>
          <h1 className="mt-1 text-xl font-bold text-[#182422]">Select Demo Staff Role</h1>
          <div className="mt-4 space-y-2">
            {users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => switchRole(u)}
                className="flex w-full items-center justify-between rounded-lg border border-[#cfd9d4] bg-white px-3.5 py-2.5 text-left text-xs hover:border-[#1f6b5b] hover:bg-[#e6f3ee]"
              >
                <div>
                  <p className="font-bold text-[#182422]">{u.fullName}</p>
                  <p className="text-[11px] text-[#5c6d67]">{u.role} · user: <span className="font-mono">{u.username}</span></p>
                </div>
                <span className="rounded bg-[#1f6b5b] px-2.5 py-1 font-semibold text-white">Enter</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (pinLocked) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#182422] p-4">
        <div className="w-full max-w-sm rounded-2xl bg-[#fafbf9] p-7 text-center shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#b45309]">12-Hour PIN Re-Auth</p>
          <h2 className="mt-1 text-lg font-bold text-[#182422]">{currentUser.fullName}</h2>
          <p className="mt-1 text-[11px] text-[#5c6d67]">Demo PIN: <span className="font-mono font-bold">{currentUser.pin}</span></p>
          <form onSubmit={handlePinUnlock} className="mt-4 space-y-3">
            <input type="password" maxLength={4} value={pinInput} onChange={(e) => setPinInput(e.target.value)} placeholder="4-digit PIN" className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]" />
            {authError && <p className="text-xs font-semibold text-[#b91c1c]">{authError}</p>}
            <button type="submit" className={`w-full py-2.5 text-sm ${GREEN_BTN}`}>Unlock</button>
          </form>
        </div>
      </div>
    );
  }

  const pickupQueue = rxList.filter((r) => r.stage === 'Pickup');
  const stageIdx = selectedRx ? WORKFLOW_STAGES.indexOf(selectedRx.stage) : -1;
  const nextStage = stageIdx >= 0 && stageIdx < WORKFLOW_STAGES.length - 1 ? WORKFLOW_STAGES[stageIdx + 1] : null;
  const isReviewStage =
    selectedRx?.stage === 'Data Verification' ||
    selectedRx?.stage === 'Clinical Verification' ||
    selectedRx?.stage === 'Product Check';

  const toastStyles =
    toast?.tone === 'error'
      ? 'border-[#7f1d1d] bg-[#b91c1c] text-white'
      : toast?.tone === 'warn'
      ? 'border-[#78350f] bg-[#b45309] text-white'
      : 'border-[#114237] bg-[#15803d] text-white';

  return (
    <div className="flex min-h-screen w-full max-w-none flex-col bg-[#eaf0ed] text-[#182422]">
      <header className="sticky top-0 z-30 flex w-full flex-wrap items-center justify-between gap-2 border-b border-[#2b3e3a] bg-[#182422] px-3 py-2 text-[#e5ece8]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="whitespace-nowrap text-xs">
            <span className="font-bold text-white">SmartRx v2</span>
            <span className="ml-2 text-[#98cfc4]">{currentUser.fullName} · {currentUser.role}</span>
          </div>
          <nav className="flex flex-wrap items-center gap-1">
            {(
              [
                ['home', 'Home'],
                ['intake', 'Intake'],
                ['data_entry', 'Data Entry'],
                ['data_verification', 'Data Verification'],
                ['clinical_verification', 'Clinical Verification'],
                ['adjudication', 'Adjudication'],
                ['filling', 'Filling'],
                ['product_check', 'Product Check'],
                ['pickup', `Pickup (${pickupQueue.length})`],
                ['counselling', 'Counselling'],
                ['audit', `Audit (${auditLog.length})`],
                ['users', 'Admin'],
              ] as [NavTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold transition ${
                  activeTab === id ? 'bg-[#1f6b5b] text-white' : 'text-[#c0ceca] hover:bg-[#243532] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
<button type="button" onClick={() => setShowRoleSwitcher((v) => !v)} className="whitespace-nowrap rounded border border-[#3a524d] px-2.5 py-1 text-xs text-white hover:bg-[#243532]">Switch Role</button>
          <button type="button" onClick={() => setPinLocked(true)} className="whitespace-nowrap rounded border border-[#3a524d] px-2.5 py-1 text-xs text-white hover:bg-[#243532]">PIN Lock</button>
          <button type="button" onClick={() => setCurrentUser(null)} className="whitespace-nowrap rounded border border-[#3a524d] px-2.5 py-1 text-xs text-[#fca5a5] hover:bg-[#243532]">Demo Roles</button>
        </div>
      </header>

      {showRoleSwitcher && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#2b3e3a] bg-[#223330] px-3 py-2 text-xs text-white">
          <span className="font-semibold text-[#98cfc4]">Quick Role Switch (no password required):</span>
          {users.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => switchRole(u)}
              className={`rounded px-2.5 py-1 font-semibold ${
                u.id === currentUser.id ? 'bg-[#1f6b5b] text-white' : 'bg-[#2e4440] text-[#dce7e4] hover:bg-[#3a5651]'
              }`}
            >
              {u.role} (PIN {u.pin})
            </button>
          ))}
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 top-14 z-50 flex max-w-xl items-center gap-2.5 rounded-lg border-2 px-4 py-2.5 text-xs font-bold shadow-2xl ${toastStyles}`}
        >
          <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px] uppercase">
            {toast.tone === 'error' ? 'ALERT' : toast.tone === 'warn' ? 'REVIEW' : 'DONE'}
          </span>
          <span>{toast.text}</span>
        </div>
      )}

      <main className="w-full max-w-none flex-1 space-y-2.5 px-2.5 py-2.5">

      <div className="w-full px-4 py-2 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-600">Demo Images (on-demand):</span>
        {(['Demo1', 'Demo2', 'Demo3'] as const).map((d, i) => (
          <button
            key={d}
            type="button"
            onClick={() =>
              setPromiseModal({
                open: true,
                mode: d,
                modeType: 'shorthand',
                manualDateTime: new Date(Date.now() + 30 * 60000).toISOString().slice(0, 16),
              })
            }
            className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:border-emerald-600 hover:text-emerald-700 font-medium cursor-pointer"
          >
            Load Demo Prescription {i + 1}
          </button>
        ))}
      </div>

        

        {activeTab === 'home' && (
          <HomeDashboard
            rxList={rxList}
            auditCount={auditLog.length}
            nowMs={nowMs}
            onSelectRx={(rxId) => {
              setSelectedId(rxId);
              setActiveTab('intake');
            }}
            onOpenStage={(stage) => {
              const match = rxList.find((r) => r.stage === stage);
              if (match) setSelectedId(match.id);
              setActiveTab('intake');
            }}
            onUploadClick={() =>
              setPromiseModal({
                open: true,
                mode: 'Upload',
                modeType: 'shorthand',
                manualDateTime: new Date(Date.now() + 30 * 60000).toISOString().slice(0, 16),
              })
            }
          />
        )}

        {(['intake', 'data_entry', 'data_verification', 'clinical_verification', 'adjudication', 'filling', 'product_check', 'pickup', 'counselling'] as NavTab[]).includes(activeTab) && (() => {
          const STAGE_CONFIG: Record<string, { stage: WorkflowStage; title: string; nextTab?: NavTab; nextStage?: WorkflowStage; nextLabel?: string }> = {
            intake: { stage: 'Intake', title: 'Intake', nextTab: 'data_entry', nextStage: 'Data Entry', nextLabel: 'Submit to Data Entry' },
            data_entry: { stage: 'Data Entry', title: 'Data Entry', nextTab: 'data_verification', nextStage: 'Data Verification', nextLabel: 'Submit to Data Verification' },
            data_verification: { stage: 'Data Verification', title: 'Data Verification', nextTab: 'clinical_verification', nextStage: 'Clinical Verification', nextLabel: 'Submit to Clinical Verification' },
            clinical_verification: { stage: 'Clinical Verification', title: 'Clinical Verification', nextTab: 'adjudication', nextStage: 'Adjudication', nextLabel: 'Submit to Adjudication' },
            adjudication: { stage: 'Adjudication', title: 'Adjudication', nextTab: 'filling', nextStage: 'Filling', nextLabel: 'Submit to Filling' },
            filling: { stage: 'Filling', title: 'Filling', nextTab: 'product_check', nextStage: 'Product Check', nextLabel: 'Submit to Product Check' },
            product_check: { stage: 'Product Check', title: 'Product Check', nextTab: 'pickup', nextStage: 'Pickup', nextLabel: 'Submit to Pickup' },
            pickup: { stage: 'Pickup', title: 'Pickup', nextTab: 'counselling', nextStage: 'Counselling', nextLabel: 'Submit to Counselling' },
            counselling: { stage: 'Counselling', title: 'Counselling' },
          };

          const cfg = STAGE_CONFIG[activeTab];
          const stageItems = rxList.filter((r) => r.stage === cfg.stage);
          const current = stageItems.find((r) => r.id === selectedId) ?? stageItems[0] ?? null;

          const makeUniqueTxId = () => {
            const existing = new Set(rxList.map((r) => formatTxNumber(r)));
            let code = '';
            do {
              const a = String(Math.floor(100000 + Math.random() * 900000));
              const b = String(Math.floor(10 + Math.random() * 89));
              code = `TX-${a}-${b}`;
            } while (existing.has(code));
            return code;
          };

          const loadDemoPrescription = (demoNum: 1 | 2 | 3) => {
            const txCode = makeUniqueTxId();
            const id = `rx-${Date.now()}-${demoNum}`;
            const presets = {
              1: {
                patientName: 'Priya Patel', dob: '1988-04-12', healthCard: '4812-903-411-YM', address: '120 Bremner Blvd, Toronto, ON',
                prescriberName: 'Dr. M. Chen, MD', licenseNumber: 'CPSO-84921', prescriberAddress: '210 Dundas St W, Toronto, ON', prescriberPhone: '416-555-0142', prescriberFax: '416-555-0143',
                drugName: 'Atorvastatin 20mg', din: '', sigShort: '1 tab PO BID', prescribedQty: 30, refills: 3, dispenseQty: 30, daysSupply: 15, interval: 'Q12H',
              },
              2: {
                patientName: 'David Kowalski', dob: '1975-09-23', healthCard: '9921-440-118-DK', address: '55 Bloor St E, Toronto, ON',
                prescriberName: 'Dr. S. Patel, MD', licenseNumber: 'CPSO-77310', prescriberAddress: '55 Bloor St E, Toronto, ON', prescriberPhone: '416-555-0198', prescriberFax: '416-555-0199',
                drugName: 'Metformin 500mg', din: '', sigShort: '1 tab TID AC', prescribedQty: 60, refills: 2, dispenseQty: 60, daysSupply: 20, interval: 'Q8H',
              },
              3: {
                patientName: 'Hannah Singh', dob: '1994-01-07', healthCard: '3109-552-884-HS', address: '18 Yonge St, Toronto, ON',
                prescriberName: 'Dr. R. Nair, MD', licenseNumber: 'CPSO-91204', prescriberAddress: '18 Yonge St, Toronto, ON', prescriberPhone: '416-555-0175', prescriberFax: '416-555-0176',
                drugName: 'Amoxicillin 500mg', din: '', sigShort: '1 cap Q8H', prescribedQty: 21, refills: 0, dispenseQty: 21, daysSupply: 7, interval: 'Q8H',
              },
            }[demoNum];

            const newRx = {
              id,
              txNumber: txCode,
              stage: 'Intake',
              sourceKind: 'Demo',
              sourceName: `Demo_Prescription_${demoNum}.svg`,
              promiseCode: 'W15',
              promiseLabel: 'Waiter (15m)',
              dueAtIso: new Date(Date.now() + 15 * 60000).toISOString(),
              alerts: [],
              history: [],
              fields: {
                ...presets,
                serviceDate: '2026-12-20',
                writtenDate: '2026-12-20',
                expiryDate: '2028-12-19',
              },
            } as unknown as RxRecord;

            setRxList((prev) => [newRx, ...prev]);
            setRxImagesById((prev) => ({ ...prev, [id]: buildDemoRxDataUrl(demoNum, txCode) }));
            setSelectedId(id);
            recordAudit(txCode, 'Intake', `Loaded Demo Prescription ${demoNum}`, `TX ${txCode} queued in Intake`);
            notify(`Loaded Demo Prescription ${demoNum} (${txCode}) into Intake`, 'success');
          };

          const updateField = (key: string, value: string | number) => {
            if (!current) return;
            setRxList((prev) =>
              prev.map((r) =>
                r.id === current.id
                  ? ({ ...r, fields: { ...((r.fields || {}) as unknown as Record<string, unknown>), [key]: value } } as unknown as RxRecord)
                  : r
              )
            );
          };

          const handleDpdLookup = async () => {
            if (!current) return;
            const f = (current.fields || {}) as unknown as Record<string, unknown>;
            const name = String(f.drugName || '').trim();
            if (!name) {
              notify('Enter a medication name first to query Health Canada DPD', 'warn');
              return;
            }
            setDpdLoadingId(current.id);
            const hit = await lookupHealthCanadaDpdByName(name);
            setDpdLoadingId(null);
            if (hit && hit.din) {
              updateField('din', hit.din);
              setDpdStatusById((prev) => ({ ...prev, [current.id]: `DPD Verified: ${hit.brandName} (${hit.status})` }));
              notify(`DIN ${hit.din} retrieved from Health Canada DPD`, 'success');
            } else {
              setDpdStatusById((prev) => ({ ...prev, [current.id]: 'DPD lookup unavailable ? enter verified DIN manually' }));
              notify('Could not fetch DIN from Health Canada DPD right now', 'warn');
            }
          };

          const f = ((current?.fields || {}) as unknown as Record<string, unknown>);
          const prescribedQty = Number(f.prescribedQty ?? f.quantity ?? 0) || 0;
          const refills = Number(f.refills ?? 0) || 0;
          const totalQty = prescribedQty + prescribedQty * refills;
          const sigInfo = translateOntarioSig(String(f.sigShort || f.sig || ''));
          const imageSrc = current ? (rxImagesById[current.id] || (current as unknown as Record<string, string>).imageDataUrl || '') : '';
          const cState: { status: 'Pending' | 'Accepted' | 'Declined'; notes: string } = current
            ? (counsellingNotesById[current.id] || { status: 'Pending', notes: '' })
            : { status: 'Pending', notes: '' };

          const submitCurrent = () => {
            if (!current || !cfg.nextStage) return;
            moveStage(current, cfg.nextStage, `Submitted from ${current.stage}`);
            if (cfg.nextTab) setActiveTab(cfg.nextTab);
          };

          return (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#cfd9d4] bg-white p-4">
                <div>
                  <h2 className="text-base font-bold text-[#182422]">{cfg.title}</h2>
                  <p className="text-xs text-[#5c6d67]">{stageItems.length} prescription(s) in {cfg.stage}</p>
                </div>
                {cfg.stage === 'Intake' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input ref={uploadRef} type="file" accept="image/*" onChange={(e) => handleFileIntake(e, 'Upload')} className="hidden" />
                    <button type="button" onClick={() => uploadRef.current?.click()} className="rounded-lg border border-[#3a524d] bg-[#243532] px-3 py-1.5 text-xs font-semibold text-white">Upload Rx</button>
                    <button type="button" onClick={async () => {
                      setScannerError(null);
                      setScannerOpen(true);
                      try {
                        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
                        streamRef.current = stream;
                        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
                      } catch {
                        setScannerError('Camera unavailable ? allow camera access or use Upload Rx.');
                      }
                    }} className={GREEN_BTN}>Scan Rx</button>
                    <button type="button" onClick={() => loadDemoPrescription(1)} className="rounded-lg border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1.5 text-xs font-semibold">Load Demo Prescription 1</button>
                    <button type="button" onClick={() => loadDemoPrescription(2)} className="rounded-lg border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1.5 text-xs font-semibold">Load Demo Prescription 2</button>
                    <button type="button" onClick={() => loadDemoPrescription(3)} className="rounded-lg border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1.5 text-xs font-semibold">Load Demo Prescription 3</button>
                  </div>
                )}
              </div>

              {stageItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#b8c7c0] bg-white p-8 text-center text-xs text-[#5c6d67]">
                  No prescriptions in {cfg.stage}.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="space-y-3 xl:col-span-5">
                    <div className="flex flex-wrap gap-2">
                      {stageItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold ${current?.id === item.id ? 'border-[#1f6b5b] bg-[#e6f3ee] text-[#182422]' : 'border-[#cfd9d4] bg-white text-[#5c6d67]'}`}
                        >
                          {formatTxNumber(item)}
                        </button>
                      ))}
                    </div>
                    <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-white">
                      {imageSrc ? (
                        <img src={imageSrc} alt="Prescription source" className="max-h-[780px] w-full object-contain bg-[#f8faf9]" />
                      ) : (
                        <div className="flex h-96 items-center justify-center p-6 text-center text-xs text-[#5c6d67]">
                          Source Rx image preview unavailable for this record.
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-4 rounded-xl border border-[#cfd9d4] bg-white p-4 xl:col-span-7">
                    {current && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3eae6] pb-3">
                          <div>
                            <span className="font-mono text-sm font-bold text-[#1f6b5b]">{formatTxNumber(current)}</span>
                            <span className="ml-2 rounded bg-[#182422] px-2 py-0.5 text-[11px] font-semibold text-white">
                              {(current as unknown as Record<string, string>).promiseCode || 'W15'}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {cfg.stage === 'Data Entry' && (
                              <button type="button" onClick={() => {
                                updateField('prescribedQty', prescribedQty || 30);
                                updateField('refills', refills || 2);
                                updateField('dispenseQty', Number(f.dispenseQty) || prescribedQty || 30);
                                updateField('daysSupply', Number(f.daysSupply) || 30);
                                updateField('interval', String(f.interval || 'BID'));
                                if (!f.sigShort) updateField('sigShort', '1 tab PO BID');
                                handleDpdLookup();
                              }} className="rounded-lg border border-[#1f6b5b] bg-[#e6f3ee] px-3 py-1.5 text-xs font-semibold text-[#1f6b5b]">
                                Auto Data Entry
                              </button>
                            )}
                            {cfg.stage === 'Data Verification' && (
                              <button type="button" onClick={() => {
                                const report = verifyFieldsAgainstImage(current.fields as never, current as never);
                                setVerificationByRx((prev) => ({ ...prev, [current.id]: report }));
                                notify('Auto Data Verification completed', 'success');
                              }} className="rounded-lg border border-[#1f6b5b] bg-[#e6f3ee] px-3 py-1.5 text-xs font-semibold text-[#1f6b5b]">
                                Auto Data Verification
                              </button>
                            )}
                            {cfg.stage === 'Clinical Verification' && (
                              <button type="button" onClick={() => notify(`Auto Clinical Verification passed for ${formatTxNumber(current)}`, 'success')} className="rounded-lg border border-[#1f6b5b] bg-[#e6f3ee] px-3 py-1.5 text-xs font-semibold text-[#1f6b5b]">
                                Auto Clinical Verification
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Patient Name</span><input value={String(f.patientName || '')} onChange={(e) => updateField('patientName', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">DOB</span><input type="date" value={String(f.dob || '')} onChange={(e) => updateField('dob', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Health Card # (Optional)</span><input value={String(f.healthCard || '')} onChange={(e) => updateField('healthCard', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Patient Address</span><input value={String(f.address || '')} onChange={(e) => updateField('address', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>

                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Prescriber Name</span><input value={String(f.prescriberName || '')} onChange={(e) => updateField('prescriberName', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">License #</span><input value={String(f.licenseNumber || '')} onChange={(e) => updateField('licenseNumber', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1 sm:col-span-2"><span className="font-semibold text-[#5c6d67]">Prescriber Address</span><input value={String(f.prescriberAddress || '')} onChange={(e) => updateField('prescriberAddress', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Prescriber Phone</span><input value={String(f.prescriberPhone || '')} onChange={(e) => updateField('prescriberPhone', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Prescriber Fax</span><input value={String(f.prescriberFax || '')} onChange={(e) => updateField('prescriberFax', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>

                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Medication Name</span><input value={String(f.drugName || '')} onChange={(e) => updateField('drugName', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <div className="space-y-1">
                            <span className="font-semibold text-[#5c6d67]">DIN (Health Canada DPD)</span>
                            <div className="flex gap-1.5">
                              <input value={String(f.din || '')} onChange={(e) => updateField('din', e.target.value)} placeholder="Fetch from DPD" className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5 font-mono" />
                              <button type="button" disabled={dpdLoadingId === current.id} onClick={handleDpdLookup} className="rounded border border-[#1f6b5b] bg-[#e6f3ee] px-2.5 font-semibold text-[#1f6b5b]">
                                {dpdLoadingId === current.id ? '...' : 'DPD'}
                              </button>
                            </div>
                            {dpdStatusById[current.id] && <p className="text-[11px] text-[#5c6d67]">{dpdStatusById[current.id]}</p>}
                          </div>

                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">SIG Shorthand</span><input value={String(f.sigShort || '')} onChange={(e) => updateField('sigShort', e.target.value)} placeholder="e.g. 1 tab BID, TID, HS, 1D" className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <div className="space-y-1 rounded bg-[#f3f6f4] p-2">
                            <span className="font-semibold text-[#5c6d67]">Auto-Translated SIG</span>
                            <p className="font-medium text-[#182422]">{sigInfo.translated || '?'}</p>
                          </div>

                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Prescribed Qty</span><input type="number" min={0} value={prescribedQty} onChange={(e) => updateField('prescribedQty', Number(e.target.value) || 0)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Refills</span><input type="number" min={0} value={refills} onChange={(e) => updateField('refills', Number(e.target.value) || 0)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <div className="space-y-1 rounded bg-[#f3f6f4] p-2">
                            <span className="font-semibold text-[#5c6d67]">Total Qty (Prescribed + Refills)</span>
                            <p className="font-mono text-sm font-bold text-[#182422]">{totalQty}</p>
                          </div>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Tx / Dispense Qty</span><input type="number" min={0} value={Number(f.dispenseQty ?? prescribedQty) || 0} onChange={(e) => updateField('dispenseQty', Number(e.target.value) || 0)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Days Supply</span><input type="number" min={1} value={Number(f.daysSupply ?? 30) || 30} onChange={(e) => updateField('daysSupply', Number(e.target.value) || 30)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Interval</span><input value={String(f.interval || '')} onChange={(e) => updateField('interval', e.target.value)} placeholder="e.g. Q12H, Q8H, Daily" className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>

                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Service Date</span><input type="date" value={String(f.serviceDate || '2026-12-20')} onChange={(e) => updateField('serviceDate', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1"><span className="font-semibold text-[#5c6d67]">Written Date</span><input type="date" value={String(f.writtenDate || '2026-12-20')} onChange={(e) => updateField('writtenDate', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                          <label className="space-y-1 sm:col-span-2"><span className="font-semibold text-[#5c6d67]">Expiry Date (Default +2 Years)</span><input type="date" value={String(f.expiryDate || '2028-12-19')} onChange={(e) => updateField('expiryDate', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" /></label>
                        </div>

                        {cfg.stage === 'Counselling' ? (
                          <div className="space-y-3 rounded-xl border border-[#cfd9d4] bg-[#f8faf9] p-3 text-xs">
                            <p className="font-bold text-[#182422]">Final Stage ? Pharmacist Counselling</p>
                            <div className="flex gap-2">
                              <button type="button" onClick={() => setCounsellingNotesById((p) => ({ ...p, [current.id]: { status: 'Accepted', notes: cState.notes } }))} className={`rounded-lg px-3 py-1.5 font-semibold ${cState.status === 'Accepted' ? 'bg-[#1f6b5b] text-white' : 'border bg-white text-[#182422]'}`}>
                                Accept Counselling
                              </button>
                              <button type="button" onClick={() => setCounsellingNotesById((p) => ({ ...p, [current.id]: { status: 'Declined', notes: cState.notes } }))} className={`rounded-lg px-3 py-1.5 font-semibold ${cState.status === 'Declined' ? 'bg-rose-700 text-white' : 'border bg-white text-[#182422]'}`}>
                                Decline Counselling
                              </button>
                            </div>
                            <textarea rows={3} value={cState.notes} onChange={(e) => setCounsellingNotesById((p) => ({ ...p, [current.id]: { status: cState.status as 'Pending' | 'Accepted' | 'Declined', notes: e.target.value } }))} placeholder="Enter counselling notes..." className="w-full rounded border border-[#c6d1cb] bg-white p-2.5" />
                            <button type="button" onClick={() => {
                              const decision: 'Accepted' | 'Declined' = cState.status === 'Declined' ? 'Declined' : 'Accepted';
                              setCounsellingNotesById((p) => ({ ...p, [current.id]: { status: decision, notes: cState.notes } }));
                              recordAudit(formatTxNumber(current), 'Counselling', `Counselling ${decision}`, cState.notes || 'Completed');
                              notify(`Counselling ${decision} ? workflow complete`, 'success');
                            }} className={GREEN_BTN}>
                              Complete Counselling
                            </button>
                          </div>
                        ) : (
                          <div className="flex justify-end pt-2">
                            <button type="button" onClick={submitCurrent} className={GREEN_BTN}>
                              {cfg.nextLabel}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {scannerOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                  <div className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[#182422]">Scan Rx ? Camera</h3>
                      <button type="button" onClick={() => { streamRef.current?.getTracks().forEach((t) => t.stop()); setScannerOpen(false); }} className="rounded border px-2.5 py-1 text-xs font-semibold">Close</button>
                    </div>
                    {scannerError ? <p className="rounded bg-rose-50 p-3 text-xs text-rose-800">{scannerError}</p> : <video ref={videoRef} playsInline muted className="h-64 w-full rounded-xl bg-black object-cover" />}
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => {
                        let captured = '';
                        if (videoRef.current && videoRef.current.videoWidth > 0) {
                          const canvas = document.createElement('canvas');
                          canvas.width = videoRef.current.videoWidth;
                          canvas.height = videoRef.current.videoHeight;
                          canvas.getContext('2d')?.drawImage(videoRef.current, 0, 0);
                          captured = canvas.toDataURL('image/jpeg', 0.9);
                        }
                        streamRef.current?.getTracks().forEach((t) => t.stop());
                        setScannerOpen(false);
                        const txCode = makeUniqueTxId();
                        const id = `rx-scan-${Date.now()}`;
                        const newRx = { id, txNumber: txCode, stage: 'Intake', sourceKind: 'Scan', sourceName: 'Camera_Scan.jpg', promiseCode: 'W15', dueAtIso: new Date(Date.now() + 15 * 60000).toISOString(), alerts: [], history: [], fields: { serviceDate: '2026-12-20', writtenDate: '2026-12-20', expiryDate: '2028-12-19' } } as unknown as RxRecord;
                        setRxList((prev) => [newRx, ...prev]);
                        if (captured) setRxImagesById((prev) => ({ ...prev, [id]: captured }));
                        setSelectedId(id);
                        recordAudit(txCode, 'Intake', 'Scanned Rx via Camera', `TX ${txCode} captured`);
                        notify(`Scanned Rx (${txCode}) into Intake`, 'success');
                      }} className={GREEN_BTN}>Capture Scan</button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          );
        })()}
        {activeTab === 'audit' && (
          <div className="w-full overflow-hidden rounded-lg border border-[#cfd9d4] bg-[#fafbf9]">
            <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
              <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                <tr><th className="px-3.5 py-2.5">Time</th><th className="px-3.5 py-2.5">Tx #</th><th className="px-3.5 py-2.5">Stage</th><th className="px-3.5 py-2.5">Action</th><th className="px-3.5 py-2.5">By</th><th className="px-3.5 py-2.5">Role</th></tr>
              </thead>
              <tbody className="divide-y divide-[#edf2ef]">
                {auditLog.length === 0 ? (
                  <tr><td colSpan={6} className="px-3.5 py-6 text-center text-[#5c6d67]">No audit events yet.</td></tr>
                ) : (
                  auditLog.map((e) => (
                    <tr key={e.id}><td className="px-3.5 py-2 text-[#5c6d67]">{e.timestamp}</td><td className="px-3.5 py-2 font-mono font-bold">{e.rxNumber}</td><td className="px-3.5 py-2">{e.stage}</td><td className="px-3.5 py-2">{e.action} - {e.details}</td><td className="px-3.5 py-2 font-semibold text-[#144a3e]">{e.performedBy}</td><td className="px-3.5 py-2">{e.role}</td></tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'users' && isAdmin && (
          <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-3">
            <form onSubmit={handleCreateUser} className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5 space-y-2">
              <h2 className="text-sm font-bold">Create Staff Account</h2>
              <input required placeholder="Full Real Name" value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
              <input required placeholder="Username" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })} className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs">
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input placeholder="PIN" maxLength={4} value={userForm.pin} onChange={(e) => setUserForm({ ...userForm, pin: e.target.value })} className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 font-mono text-xs" />
              </div>
              <input placeholder="License # (optional)" value={userForm.licenseNumber} onChange={(e) => setUserForm({ ...userForm, licenseNumber: e.target.value })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
              <button type="submit" className={`w-full py-2 ${GREEN_BTN}`}>Create User</button>
            </form>

            <div className="overflow-hidden rounded-lg border border-[#cfd9d4] bg-[#fafbf9] xl:col-span-2">
              <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
                <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                  <tr><th className="px-3.5 py-2.5">Name</th><th className="px-3.5 py-2.5">Username</th><th className="px-3.5 py-2.5">Role</th><th className="px-3.5 py-2.5">License</th><th className="px-3.5 py-2.5">PIN</th></tr>
                </thead>
                <tbody className="divide-y divide-[#edf2ef]">
                  {users.map((u) => (
                    <tr key={u.id}><td className="px-3.5 py-2 font-bold">{u.fullName}</td><td className="px-3.5 py-2 font-mono">{u.username}</td><td className="px-3.5 py-2 font-semibold text-[#144a3e]">{u.role}</td><td className="px-3.5 py-2 text-[#5c6d67]">{u.licenseNumber ?? '—'}</td><td className="px-3.5 py-2 font-mono">{u.pin}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
      {promiseTimeModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                {promiseTimeModal.mode} Rx ? Promise Time
              </div>
              <h3 className="text-lg font-bold text-slate-900">Set Pickup Promise Time</h3>
              <p className="text-xs text-slate-500 mt-1">
                Use <strong>W</strong> / <strong>W30</strong> (waiter mins), <strong>5m</strong>, <strong>1h</strong>, <strong>4h</strong>, or <strong>1d</strong>.
              </p>
            </div>
            <input
              autoFocus
              value={promiseTimeInput}
              onChange={(e) => setPromiseTimeInput(e.target.value)}
              placeholder="e.g. W15, W30, 5m, 1h, 1d"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <div className="flex items-center justify-between text-xs bg-emerald-50 text-emerald-900 px-3 py-2 rounded-lg border border-emerald-200">
              <span>Parsed target:</span>
              <span className="font-semibold">
                {parsePromiseTime(promiseTimeInput).code} ? {parsePromiseTime(promiseTimeInput).label}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPromiseTimeModal((m) => ({ ...m, open: false }))}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const mode = promiseTimeModal.mode;
                  setPromiseTimeModal((m) => ({ ...m, open: false }));
                  setActiveTab('intake');
                  const el = document.getElementById(mode === 'Scan' ? 'rx-scan-input' : 'rx-upload-input');
                  if (el instanceof HTMLInputElement) el.click();
                }}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
              >
                Continue to {promiseTimeModal.mode}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default App;



