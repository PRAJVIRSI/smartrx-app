import React, { useEffect, useMemo, useRef, useState } from 'react';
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
type NavTab = 'workflow' | 'pickup' | 'kpi' | 'audit' | 'users' | 'home';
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
  const [rxList, setRxList] = useState<RxRecord[]>(() => buildSamplePrescriptions());
  const [selectedId, setSelectedId] = useState<string>('rx-maple-1');
  const [auditLog, setAuditLog] = useState<AuditEvent[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: ToastTone } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState<string>('');
  const [showDeclineBox, setShowDeclineBox] = useState<boolean>(false);
  const [pickupRecipient, setPickupRecipient] = useState('Patient (In-Person)');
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
                ['workflow', 'Workflow & Entry'],
                ['pickup', `Pickup (${pickupQueue.length})`],
                ['kpi', 'Home'],
                ['audit', `Audit (${auditLog.length})`],
                ...(isAdmin ? [['users', 'Admin']] : []),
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
          <input ref={uploadRef} type="file" accept="image/*" onChange={(e) =>
              handleFileIntake(e, 'Upload')} className="hidden" />
          <input ref={scanRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFileIntake(e, 'Scan')} className="hidden" />
          <button type="button" onClick={() => uploadRef.current?.click()} className="whitespace-nowrap rounded border border-[#3a524d] bg-[#243532] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#2f4541]">Upload Rx</button>
          <button type="button" onClick={() => scanRef.current?.click()} className={GREEN_BTN}>Scan Rx</button>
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
              setActiveTab('workflow');
            }}
            onOpenStage={(stage) => {
              const match = rxList.find((r) => r.stage === stage);
              if (match) setSelectedId(match.id);
              setActiveTab('workflow');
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

        {activeTab === 'workflow' && (
          <>
            <div className="flex w-full flex-wrap gap-1.5">
              {WORKFLOW_STAGES.map((stage) => {
                const permitted = allowedStages.includes(stage);
                const count = rxList.filter((r) => r.stage === stage).length;
                const activeStage = selectedRx?.stage === stage;
                return (
                  <div
                    key={stage}
                    className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] ${
                      activeStage
                        ? 'border-[#1f6b5b] bg-[#dff0e9]'
                        : permitted
                        ? 'border-[#cfd9d4] bg-[#fafbf9]'
                        : 'border-[#d6deda] bg-[#dfe6e2] opacity-55'
                    }`}
                  >
                    <span className="font-semibold">{stage}</span>
                    <span className={`rounded-full px-1.5 text-[10px] font-bold ${count ? 'bg-[#1f6b5b] text-white' : 'bg-[#d4ddd8] text-[#53645e]'}`}>{count}</span>
                  </div>
                );
              })}
            </div>

            <div className="flex w-full gap-2 overflow-x-auto pb-0.5">
              {rxList.map((rx, idx) => (
                <button
                  key={rx.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(rx.id);
                    setShowDeclineBox(false);
                  }}
                  className={`shrink-0 rounded-md border px-3 py-1.5 text-left text-xs ${
                    selectedRx?.id === rx.id ? 'border-[#1f6b5b] bg-[#fafbf9] ring-2 ring-[#1f6b5b]/30' : 'border-[#cfd9d4] bg-[#f2f5f3]'
                  }`}
                >
                  <span className="font-mono font-bold">{formatTxNumber(rx, idx + 1)}</span>
                  <span className="ml-2 rounded bg-[#d8eae4] px-1.5 py-0.5 text-[10px] font-semibold text-[#144a3e]">{rx.stage}</span>
                  <p className="mt-0.5 text-[11px] font-medium">{rx.sourceLabel}</p>
                </button>
              ))}
            </div>

            {selectedRx && (
              <div className="grid w-full grid-cols-1 gap-3 lg:grid-cols-[38fr_62fr]">
                <div className="min-w-0">
                  <div className="sticky top-12 overflow-hidden rounded-lg border-2 border-[#b7c7c0] bg-[#fafbf9] p-2 shadow-sm">
                    <div className="mb-1.5 flex items-center justify-between border-b border-[#e2e8e4] pb-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#1f6b5b]">
                        Prescription Image
                      </span>
                      <span className="font-mono text-[10px] font-semibold text-[#1e2d29]">
                        {selectedTx}
                      </span>
                    </div>
                    <img
                      src={selectedRx.sourceImageUrl || renderPrescriptionImageDataUrl(selectedRx.groundTruth)}
                      alt={selectedRx.sourceLabel}
                      className="max-h-[82vh] w-full rounded bg-white object-contain"
                    />
                  </div>
                </div>

                <div className="min-w-0 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#cfd9d4] bg-[#fafbf9] px-3.5 py-2.5">
                    <div className="text-xs">
                      <span className="font-bold">Stage: {selectedRx.stage}</span>
                      <span className="ml-2 font-mono font-semibold text-[#1f6b5b]">{selectedTx}</span>
                      <span className="ml-3 text-[#5c6d67]">
                        Data Ver: <strong className={selectedRx.dataVerifiedBy ? 'text-[#15803d]' : 'text-[#b91c1c]'}>{selectedRx.dataVerifiedBy ?? 'Unverified'}</strong> · Clinical: {selectedRx.clinicalVerifiedBy ?? '—'} · Product: {selectedRx.productCheckedBy ?? '—'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={!!busyAction} onClick={() => handleAutoDataEntry(selectedRx)} className={GREEN_BTN}>
                        {busyAction === 'entry' ? 'Auto Entering...' : 'Auto Data Entry'}
                      </button>
                      <button type="button" disabled={!!busyAction} onClick={() => handleAutoDataVerification(selectedRx)} className={GREEN_OUTLINE_BTN}>
                        {busyAction === 'dataVerify' ? 'Verifying...' : 'Auto Data Verification'}
                      </button>
                      <button type="button" disabled={!!busyAction} onClick={() => handleAutoClinicalVerification(selectedRx)} className={GREEN_OUTLINE_BTN}>
                        {busyAction === 'clinicalVerify' ? 'Checking...' : 'Auto Clinical Verification'}
                      </button>

                      {selectedRx.stage === 'Data Entry' && nextStage && (
                        <button type="button" onClick={() => moveStage(selectedRx, nextStage, 'Submit Data Entry')} className={GREEN_BTN}>
                          Submit -&gt; {nextStage}
                        </button>
                      )}
                      {selectedRx.stage === 'Filling' && nextStage && (
                        <button type="button" onClick={() => moveStage(selectedRx, nextStage, 'Confirm Filling')} className={GREEN_BTN}>
                          Confirm -&gt; {nextStage}
                        </button>
                      )}
                      {isReviewStage && nextStage && (
                        <>
                          <button type="button" onClick={() => moveStage(selectedRx, nextStage, `Accept ${selectedRx.stage}`)} className={GREEN_BTN}>
                            Accept -&gt; {nextStage}
                          </button>
                          <button type="button" onClick={() => setShowDeclineBox((v) => !v)} className={DECLINE_BTN}>
                            Decline
                          </button>
                        </>
                      )}
                      {!isReviewStage && selectedRx.stage !== 'Data Entry' && selectedRx.stage !== 'Filling' && nextStage && (
                        <button type="button" onClick={() => moveStage(selectedRx, nextStage, `Move to ${nextStage}`)} className={GREEN_BTN}>
                          Advance -&gt; {nextStage}
                        </button>
                      )}
                    </div>
                  </div>

                  {activeReport && !activeReport.passed && (
                    <div className="rounded-lg border-2 border-[#b91c1c] bg-[#fef2f2] p-3 text-xs text-[#7f1d1d]">
                      <p className="font-extrabold uppercase tracking-wide">
                        Image Verification Failed ({activeReport.details.length} Discrepancy)
                      </p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-5">
                        {activeReport.details.map((d) => (
                          <li key={d.field}>
                            <strong>{d.label}:</strong> entered <code className="rounded bg-white px-1 py-0.5 font-mono text-[#991b1b]">{d.entered}</code>, Rx image shows <code className="rounded bg-white px-1 py-0.5 font-mono text-[#144a3e]">{d.expected}</code>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {showDeclineBox && isReviewStage && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-[#b91c1c] bg-[#fef2f2] p-3">
                      <input
                        value={declineNote}
                        onChange={(e) => setDeclineNote(e.target.value)}
                        placeholder={`Enter decline note for ${selectedRx.stage} (returns Rx to previous stage)...`}
                        className="min-w-[260px] flex-1 rounded-md border border-[#fca5a5] bg-white px-3 py-1.5 text-xs text-[#182422]"
                      />
                      <button type="button" onClick={() => handleDeclineToPrevious(selectedRx)} className={DECLINE_BTN}>
                        Confirm Decline &amp; Return
                      </button>
                    </div>
                  )}

                  <SectionCard
                    step="01"
                    title="Patient Information"
                    meta={`Allergies: ${selectedRx.patientProfile.allergies.join(', ')} · ${selectedRx.patientProfile.renalNote}`}
                    values={selectedRx.fields}
                    formatErrors={formatErrors}
                    imageMismatches={imageMismatches}
                    onChange={(k, v) => updateField(selectedRx.id, k, v)}
                    items={[
                      { key: 'patientName', label: 'Patient Name', type: 'text', span: 'xl:col-span-2' },
                      { key: 'dob', label: 'Date of Birth', type: 'date' },
                      { key: 'patientHcn' as keyof RxFields, label: 'Patient HCN', type: 'text', placeholder: 'Optional if not on Rx' },
                      { key: 'patientAddress' as keyof RxFields, label: 'Patient Address', type: 'text', placeholder: 'Optional if not on Rx' },
                      { key: 'rxNumber', label: 'Tx Number (Auto)', type: 'text', readOnly: true },
                    ]}
                  />

                  <SectionCard
                    step="02"
                    title="Prescriber Information"
                    meta="CPSO credential & clinic contact"
                    values={selectedRx.fields}
                    formatErrors={formatErrors}
                    imageMismatches={imageMismatches}
                    onChange={(k, v) => updateField(selectedRx.id, k, v)}
                    items={[
                      { key: 'prescriberName', label: 'Prescriber Name', type: 'text' },
                      { key: 'cpsoLicense', label: 'CPSO #', type: 'text' },
                      { key: 'clinicAddress', label: 'Clinic Address', type: 'text', span: 'xl:col-span-2' },
                      { key: 'phone', label: 'Phone', type: 'text', hint: '416-555-0148' },
                      { key: 'fax', label: 'Fax', type: 'text', hint: '416-555-0192' },
                    ]}
                  />

                  <SectionCard
                    step="03"
                    title="Medication & SIG"
                    meta="DIN fills only if known; SIG shorthand translates automatically"
                    values={selectedRx.fields}
                    formatErrors={formatErrors}
                    imageMismatches={imageMismatches}
                    onChange={(k, v) => updateField(selectedRx.id, k, v)}
                    items={[
                      { key: 'din', label: 'DIN (Optional)', type: 'text' },
                      { key: 'drugName', label: 'Medication Name', type: 'text' },
                      { key: 'strength', label: 'Strength', type: 'text' },
                      { key: 'dosageForm', label: 'Dosage Form', type: 'text' },
                      { key: 'sigShorthand', label: 'SIG Shorthand', type: 'text', hint: 'bid / tid / qid / prn' },
                      { key: 'sigTranslated', label: 'Translated Directions', type: 'text', span: 'xl:col-span-2' },
                    ]}
                  />

                  <SectionCard
                    step="04"
                    title="Dispensing Quantities & Dates"
                    meta="Total Qty = Prescribed Qty + (Prescribed Qty x Refills)"
                    values={selectedRx.fields}
                    formatErrors={formatErrors}
                    imageMismatches={imageMismatches}
                    onChange={(k, v) => updateField(selectedRx.id, k, v)}
                    items={[
                      { key: 'prescribedQty', label: 'Prescribed Qty', type: 'number' },
                      { key: 'refills', label: 'Refills', type: 'number' },
                      { key: 'totalQty', label: 'Total Qty (Auto)', type: 'text', readOnly: true, hint: 'Rx + Rx*Refills' },
                      { key: 'txQty', label: 'Tx Qty', type: 'number' },
                      { key: 'daysSupply', label: 'Days Supply', type: 'number' },
                      { key: 'intervalDays', label: 'Interval (Days)', type: 'number' },
                      { key: 'writtenDate', label: 'Written Date', type: 'date' },
                      { key: 'serviceDate', label: 'Service Date', type: 'date' },
                      { key: 'expiryDate', label: 'Expiry (+2 Yrs)', type: 'date' },
                    ]}
                  />

                  <div className="w-full rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5 space-y-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1f6b5b]">Clinical Verification (Patient DB Agent)</h3>
                    {selectedRx.alerts.length === 0 ? (
                      <p className="text-xs text-[#5c6d67]">Click Auto Clinical Verification or Auto Data Entry to inspect DDI, allergy, and dose checks.</p>
                    ) : (
                      selectedRx.alerts.map((a, i) => (
                        <div key={`${a.title}-${i}`} className={`rounded border px-3 py-2 text-xs ${a.severity === 'High' ? 'border-[#fca5a5] bg-[#fef2f2] text-[#7f1d1d]' : a.severity === 'Moderate' ? 'border-[#fcd34d] bg-[#fffbeb] text-[#78350f]' : 'border-[#c5ddd4] bg-[#e9f2ee] text-[#144a3e]'}`}>
                          <strong>[{a.severity} · {a.category}] {a.title}:</strong> {a.detail}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="w-full rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5">
                    <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[#1f6b5b]">Action Accountability Trail</h3>
                    <ul className="space-y-1 text-xs">
                      {selectedRx.history.map((h) => (
                        <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded bg-[#f2f5f3] px-3 py-1.5">
                          <span><strong>{h.stage} · {h.action}:</strong> {h.note}</span>
                          <span className="text-[#1f6b5b]">{h.actor} ({h.role}) · {h.at}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'pickup' && (
          <div className="w-full rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold">Pickup Desk</h2>
              <select value={pickupRecipient} onChange={(e) => setPickupRecipient(e.target.value)} className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs">
                <option>Patient (In-Person)</option>
                <option>Authorized Caregiver / Family</option>
                <option>Courier / Delivery</option>
              </select>
            </div>
            {pickupQueue.length === 0 ? (
              <p className="rounded border border-dashed border-[#c6d1cb] p-6 text-center text-xs text-[#5c6d67]">No prescriptions at Pickup yet.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {pickupQueue.map((rx, idx) => (
                  <div key={rx.id} className="rounded-lg border border-[#cfd9d4] bg-[#f3f6f4] p-3.5 space-y-2">
                    <p className="font-mono text-xs font-bold text-[#1f6b5b]">{formatTxNumber(rx, idx + 1)}</p>
                    <p className="text-sm font-bold">{rx.fields.patientName || rx.groundTruth.patientName}</p>
                    <p className="text-xs text-[#5c6d67]">{rx.fields.drugName || rx.groundTruth.drugName} {rx.fields.strength || rx.groundTruth.strength}</p>
                    {rx.pickedUpBy ? (
                      <p className="rounded bg-[#d8eae4] px-2.5 py-1.5 text-xs font-semibold text-[#144a3e]">Released to {rx.pickupRecipient} by {rx.pickedUpBy}</p>
                    ) : (
                      <button type="button" onClick={() => handleCompletePickup(rx)} className={`w-full py-2 ${GREEN_BTN}`}>Complete Pickup</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'kpi' && (
          <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">Total Tx</p><p className="mt-1 text-3xl font-bold">{rxList.length}</p></div>
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">High Flags</p><p className="mt-1 text-3xl font-bold text-[#b91c1c]">{rxList.filter((r) => r.alerts.some((a) => a.severity === 'High')).length}</p></div>
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">Pickup Queue</p><p className="mt-1 text-3xl font-bold text-[#1f6b5b]">{pickupQueue.length}</p></div>
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">Audit Events</p><p className="mt-1 text-3xl font-bold">{auditLog.length}</p></div>
          </div>
        )}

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
                  setActiveTab('workflow');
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



