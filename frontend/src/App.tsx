import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSamplePrescriptions,
  DEFAULT_USERS,
  fetchDinOnlyIfExists,
  renderPrescriptionImageDataUrl,
  runClinicalEngine,
} from './data/samples';
import { translateSigShorthand } from './utils/sig';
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
type NavTab = 'workflow' | 'pickup' | 'kpi' | 'audit' | 'users';

interface InputSpec {
  key: keyof RxFields;
  label: string;
  type: 'text' | 'date' | 'number';
  readOnly?: boolean;
  hint?: string;
  span?: string;
}

const SectionCard: React.FC<{
  step: string;
  title: string;
  meta: string;
  items: InputSpec[];
  values: RxFields;
  errors: Record<string, string>;
  onChange: (k: keyof RxFields, v: string) => void;
}> = ({ step, title, meta, items, values, errors, onChange }) => (
  <section className="w-full rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5 shadow-[0_1px_2px_rgba(16,28,25,0.04)]">
    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8e4] pb-1.5">
      <div className="flex items-center gap-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#23584f] font-mono text-[10px] font-bold text-[#f4f7f5]">
          {step}
        </span>
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#1e2d29]">{title}</h3>
          <p className="text-[11px] text-[#5c6d67]">{meta}</p>
        </div>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-6">
      {items.map((item) => {
        const err = errors[item.key];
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
              value={values[item.key]}
              onChange={(e) => onChange(item.key, e.target.value)}
              className={`mt-1 w-full rounded-md border px-2.5 py-1.5 text-xs transition focus:border-[#23584f] focus:outline-none ${
                item.readOnly
                  ? 'cursor-not-allowed border-[#d5ded9] bg-[#e9efec] font-mono font-bold text-[#1e4e46]'
                  : err
                  ? 'border-[#b94a3e] bg-[#fdf3f2] text-[#2c1917]'
                  : 'border-[#c6d1cb] bg-[#f3f6f4] text-[#1a2623]'
              }`}
            />
            {err && <span className="mt-0.5 block text-[10px] font-medium text-[#a33b30]">{err}</span>}
          </label>
        );
      })}
    </div>
  </section>
);

export const App: React.FC = () => {
  const [users, setUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('smartrx_users_v6');
    return saved ? (JSON.parse(saved) as StaffUser[]) : DEFAULT_USERS;
  });
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [sessionStart, setSessionStart] = useState<number>(0);
  const [pinLocked, setPinLocked] = useState<boolean>(false);

  const [username, setUsername] = useState('manager');
  const [password, setPassword] = useState('password123');
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('workflow');
  const [rxList, setRxList] = useState<RxRecord[]>(() => buildSamplePrescriptions());
  const [selectedId, setSelectedId] = useState<string>('rx-maple-1');
  const [auditLog, setAuditLog] = useState<AuditEvent[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState<string>('');
  const [showDeclineBox, setShowDeclineBox] = useState<boolean>(false);
  const [pickupRecipient, setPickupRecipient] = useState('Patient (In-Person)');
  const uploadRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const [userForm, setUserForm] = useState({
    fullName: '',
    username: '',
    password: 'password123',
    pin: '7777',
    role: 'Pharmacy Assistant' as UserRole,
    licenseNumber: '',
  });
  const [resetTargetId, setResetTargetId] = useState<string>('');
  const [resetPassword, setResetPassword] = useState<string>('newpass123');

  useEffect(() => {
    localStorage.setItem('smartrx_users_v6', JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (!currentUser || pinLocked) return;
    const interval = setInterval(() => {
      if (Date.now() - sessionStart > TWELVE_HOURS_MS) setPinLocked(true);
    }, 30_000);
    return () => clearInterval(interval);
  }, [currentUser, sessionStart, pinLocked]);

  const notify = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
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
  const fieldErrors = useMemo(() => (selectedRx ? validateRxFields(selectedRx.fields) : {}), [selectedRx]);

  const recordAudit = (rxNumber: string, stage: WorkflowStage, action: string, details: string) => {
    if (!currentUser) return;
    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}-${prev.length + 1}`,
        timestamp: new Date().toLocaleString(),
        rxNumber,
        stage,
        action,
        details,
        performedBy: currentUser.fullName,
        role: currentUser.role,
      },
      ...prev,
    ]);
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const match = users.find(
      (u) => u.active && u.username.toLowerCase() === username.trim().toLowerCase() && u.password === password
    );
    if (!match) {
      setAuthError('Invalid username or password.');
      return;
    }
    setCurrentUser(match);
    setSessionStart(Date.now());
    setPinLocked(false);
    setAuthError(null);
    notify(`Signed in as ${match.fullName}`);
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
      patientProfile: { allergies: ['NKDA'], activeMeds: ['Clarithromycin 500 mg PO BID'], renalNote: 'Pending profile check' },
      groundTruth: { ...sampleTruth, rxNumber: `RX-${Math.floor(900000 + Math.random() * 99999)}` },
      fields: emptyFields(),
      alerts: [],
      history: [{ id: `h-${id}-0`, at: new Date().toLocaleTimeString(), stage: 'Intake', action: `${sourceKind} Intake`, actor: currentUser.fullName, role: currentUser.role, note: `Added ${file.name}` }],
    };
    setRxList((prev) => [newRx, ...prev]);
    setSelectedId(id);
    recordAudit(newRx.groundTruth.rxNumber, 'Intake', `${sourceKind} Rx`, file.name);
    notify(`Queued ${file.name} in Intake`);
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
        const sigShort = item.groundTruth.sigShorthand;
        const mergedFields: RxFields = {
          ...item.groundTruth,
          din: din || item.fields.din,
          sigTranslated: translateSigShorthand(sigShort) || item.groundTruth.sigTranslated,
          totalQty: computeTotalQty(item.groundTruth.prescribedQty, item.groundTruth.refills),
        };
        const updated: RxRecord = {
          ...item,
          fields: mergedFields,
          isAutoEntered: true,
          stage: nextStage,
          history: [
            {
              id: `h-${Date.now()}`,
              at: now,
              stage: nextStage,
              action: 'Auto Data Entry',
              actor: currentUser.fullName,
              role: currentUser.role,
              note: din ? `Populated fields + DIN ${din}` : 'Populated fields (DIN not found)',
            },
            ...item.history,
          ],
        };
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );

    setBusyAction(null);
    recordAudit(rx.groundTruth.rxNumber, 'Data Entry', 'Auto Data Entry', din ? `DIN ${din}` : 'Fields populated');
    notify('Auto Data Entry completed');
  };

  const handleAutoDataVerification = (rx: RxRecord) => {
    if (!currentUser || busyAction) return;
    setBusyAction('dataVerify');
    const errs = Object.keys(validateRxFields(rx.fields));
    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) =>
        item.id === rx.id
          ? {
              ...item,
              dataVerifiedBy: errs.length === 0 ? currentUser.fullName : item.dataVerifiedBy,
              history: [
                {
                  id: `h-${Date.now()}`,
                  at: now,
                  stage: item.stage,
                  action: 'Auto Data Verification',
                  actor: currentUser.fullName,
                  role: currentUser.role,
                  note: errs.length === 0 ? 'All required fields passed format checks' : `Issues: ${errs.join(', ')}`,
                },
                ...item.history,
              ],
            }
          : item
      )
    );
    setBusyAction(null);
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, rx.stage, 'Auto Data Verification', errs.length === 0 ? 'Passed' : errs.join(', '));
    notify(errs.length === 0 ? 'Auto Data Verification passed' : `Auto Data Verification found ${errs.length} issue(s)`);
  };

  const handleAutoClinicalVerification = (rx: RxRecord) => {
    if (!currentUser || busyAction) return;
    setBusyAction('clinicalVerify');
    const alerts = runClinicalEngine(rx);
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
                  note: `Agent checked DDI/Allergy/Dose (${alerts.length} flag(s))`,
                },
                ...item.history,
              ],
            }
          : item
      )
    );
    setBusyAction(null);
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, rx.stage, 'Auto Clinical Verification', `${alerts.length} flag(s)`);
    notify(`Auto Clinical Verification completed (${alerts.length} flag(s))`);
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
        const updated = { ...item, fields: nextFields };
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );
  };

  const moveStage = (rx: RxRecord, target: WorkflowStage, actionLabel: string) => {
    if (!currentUser) return;
    if (!allowedStages.includes(target)) {
      notify(`Restricted: ${currentUser.role} cannot access ${target}`);
      return;
    }
    if (target === 'Clinical Verification' && Object.keys(validateRxFields(rx.fields)).length > 0) {
      notify('Fix highlighted field errors before Clinical Verification');
      return;
    }
    if (target === 'Adjudication' && !isPharmacist && rx.alerts.some((a) => a.severity === 'High')) {
      notify('High clinical alert requires Pharmacist/Manager/Owner review');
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
              productCheckedBy: target === 'Packaging' ? currentUser.fullName : item.productCheckedBy,
              history: [{ id: `h-${Date.now()}`, at: now, stage: target, action: actionLabel, actor: currentUser.fullName, role: currentUser.role, note: `Moved to ${target}` }, ...item.history],
            }
          : item
      )
    );
    setShowDeclineBox(false);
    setDeclineNote('');
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, target, actionLabel, `Moved to ${target}`);
    notify(`Moved to ${target}`);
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
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, prevStage, `Declined (${rx.stage})`, note);
    notify(`Declined & returned to ${prevStage}`);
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
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, 'Pickup', 'Dispensed', pickupRecipient);
    notify('Pickup completed');
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !userForm.fullName.trim() || !userForm.username.trim()) return;
    const created: StaffUser = {
      id: `u-${Date.now()}`,
      fullName: userForm.fullName.trim(),
      username: userForm.username.trim().toLowerCase(),
      password: userForm.password,
      pin: userForm.pin.padEnd(4, '0').slice(0, 4),
      role: userForm.role,
      licenseNumber: userForm.licenseNumber.trim() || undefined,
      active: true,
    };
    setUsers((prev) => [...prev, created]);
    recordAudit('ADMIN', 'Intake', 'User Created', `${created.fullName} (${created.role})`);
    setUserForm({ fullName: '', username: '', password: 'password123', pin: '7777', role: 'Pharmacy Assistant', licenseNumber: '' });
    notify(`Created ${created.fullName}`);
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !resetTargetId || !resetPassword.trim()) return;
    setUsers((prev) => prev.map((u) => (u.id === resetTargetId ? { ...u, password: resetPassword.trim() } : u)));
    const target = users.find((u) => u.id === resetTargetId);
    recordAudit('ADMIN', 'Intake', 'Password Reset', target?.fullName ?? resetTargetId);
    notify(`Password updated for ${target?.fullName ?? 'user'}`);
  };

  if (!currentUser) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#182422] p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#2f433f] bg-[#fafbf9] p-7 shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#23584f]">SmartRx Enterprise v2</p>
          <h1 className="mt-1 text-2xl font-bold text-[#182422]">Pharmacy Workstation Login</h1>
          <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
            <label className="block text-xs font-semibold text-[#33433e]">
              Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-sm" />
            </label>
            <label className="block text-xs font-semibold text-[#33433e]">
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-sm" />
            </label>
            {authError && <p className="text-xs font-semibold text-[#a33b30]">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-[#23584f] py-2.5 text-sm font-semibold text-[#fafbf9] hover:bg-[#1b453e]">Sign In</button>
          </form>
        </div>
      </div>
    );
  }

  if (pinLocked) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#182422] p-4">
        <div className="w-full max-w-sm rounded-2xl bg-[#fafbf9] p-7 text-center shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#946326]">12-Hour PIN Re-Auth</p>
          <h2 className="mt-1 text-lg font-bold text-[#182422]">{currentUser.fullName}</h2>
          <form onSubmit={handlePinUnlock} className="mt-4 space-y-3">
            <input type="password" maxLength={4} value={pinInput} onChange={(e) => setPinInput(e.target.value)} placeholder="4-digit PIN" className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]" />
            {authError && <p className="text-xs font-semibold text-[#a33b30]">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-[#23584f] py-2.5 text-sm font-semibold text-[#fafbf9]">Unlock</button>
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

  return (
    <div className="flex min-h-screen w-full max-w-none flex-col bg-[#eaf0ed] text-[#182422]">
      <header className="sticky top-0 z-20 flex w-full flex-wrap items-center justify-between gap-2 border-b border-[#2b3e3a] bg-[#182422] px-3 py-2 text-[#e5ece8]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs">
            <span className="font-bold text-[#fafbf9]">SmartRx v2</span>
            <span className="ml-2 text-[#98cfc4]">{currentUser.fullName} · {currentUser.role}</span>
          </div>
          <nav className="flex flex-wrap items-center gap-1">
            {(
              [
                ['workflow', 'Workflow & Entry'],
                ['pickup', `Pickup (${pickupQueue.length})`],
                ['kpi', 'KPIs'],
                ['audit', `Audit (${auditLog.length})`],
                ...(isAdmin ? [['users', 'Admin']] : []),
              ] as [NavTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`rounded px-2.5 py-1 text-xs font-semibold ${
                  activeTab === id ? 'bg-[#23584f] text-[#fafbf9]' : 'text-[#c0ceca] hover:bg-[#243532]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input ref={uploadRef} type="file" accept="image/*" onChange={(e) => handleFileIntake(e, 'Upload')} className="hidden" />
          <input ref={scanRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFileIntake(e, 'Scan')} className="hidden" />
          <button type="button" onClick={() => uploadRef.current?.click()} className="rounded border border-[#3a524d] bg-[#243532] px-2.5 py-1 text-xs font-semibold hover:bg-[#2f4541]">Upload Rx</button>
          <button type="button" onClick={() => scanRef.current?.click()} className="rounded bg-[#2c6e63] px-2.5 py-1 text-xs font-semibold text-[#fafbf9] hover:bg-[#23584f]">Scan Rx</button>
          <button type="button" onClick={() => setPinLocked(true)} className="rounded border border-[#3a524d] px-2.5 py-1 text-xs hover:bg-[#243532]">PIN Lock</button>
          <button type="button" onClick={() => setCurrentUser(null)} className="rounded border border-[#3a524d] px-2.5 py-1 text-xs text-[#e5a39c] hover:bg-[#243532]">Sign Out</button>
        </div>
      </header>

      {toast && (
        <div className="w-full border-b border-[#b4d2c7] bg-[#d8eae4] px-3 py-1.5 text-xs font-semibold text-[#19473f]">
          {toast}
        </div>
      )}

      <main className="w-full max-w-none flex-1 space-y-2.5 px-2.5 py-2.5">
        {activeTab === 'workflow' && (
          <>
            <div className="grid w-full grid-cols-2 gap-1.5 sm:grid-cols-5 lg:grid-cols-10">
              {WORKFLOW_STAGES.map((stage) => {
                const permitted = allowedStages.includes(stage);
                const count = rxList.filter((r) => r.stage === stage).length;
                const activeStage = selectedRx?.stage === stage;
                return (
                  <div
                    key={stage}
                    className={`rounded-md border px-2 py-1 text-[11px] ${
                      activeStage
                        ? 'border-[#23584f] bg-[#e3efe9]'
                        : permitted
                        ? 'border-[#cfd9d4] bg-[#fafbf9]'
                        : 'border-[#d6deda] bg-[#dfe6e2] opacity-55'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate font-semibold">{stage}</span>
                      <span className={`rounded-full px-1.5 text-[10px] font-bold ${count ? 'bg-[#23584f] text-[#fafbf9]' : 'bg-[#d4ddd8] text-[#53645e]'}`}>{count}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex w-full gap-2 overflow-x-auto pb-0.5">
              {rxList.map((rx) => (
                <button
                  key={rx.id}
                  type="button"
                  onClick={() => setSelectedId(rx.id)}
                  className={`shrink-0 rounded-md border px-3 py-1.5 text-left text-xs ${
                    selectedRx?.id === rx.id ? 'border-[#23584f] bg-[#fafbf9] ring-2 ring-[#23584f]/25' : 'border-[#cfd9d4] bg-[#f2f5f3]'
                  }`}
                >
                  <span className="font-mono font-bold">{rx.fields.rxNumber || rx.groundTruth.rxNumber}</span>
                  <span className="ml-2 rounded bg-[#d8eae4] px-1.5 py-0.5 text-[10px] font-semibold text-[#1e4e46]">{rx.stage}</span>
                  <p className="mt-0.5 text-[11px] font-medium">{rx.sourceLabel}</p>
                </button>
              ))}
            </div>

            {selectedRx && (
              <div className="grid w-full grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="lg:col-span-3 xl:col-span-2">
                  <div className="sticky top-12 overflow-hidden rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-1.5 shadow-sm">
                    <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5c6d67]">Rx Image</p>
                    <img
                      src={selectedRx.sourceImageUrl || renderPrescriptionImageDataUrl(selectedRx.groundTruth)}
                      alt={selectedRx.sourceLabel}
                      className="max-h-[78vh] w-full object-contain"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 lg:col-span-9 xl:col-span-10">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#cfd9d4] bg-[#fafbf9] px-3.5 py-2.5">
                    <div className="text-xs">
                      <span className="font-bold">Stage: {selectedRx.stage}</span>
                      <span className="ml-3 text-[#5c6d67]">
                        Data Ver: {selectedRx.dataVerifiedBy ?? '—'} · Clinical: {selectedRx.clinicalVerifiedBy ?? '—'} · Product: {selectedRx.productCheckedBy ?? '—'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={!!busyAction} onClick={() => handleAutoDataEntry(selectedRx)} className="rounded-md bg-[#23584f] px-3 py-1.5 text-xs font-semibold text-[#fafbf9] hover:bg-[#1b453e] disabled:opacity-60">
                        {busyAction === 'entry' ? 'Auto Entering...' : 'Auto Data Entry'}
                      </button>
                      <button type="button" disabled={!!busyAction} onClick={() => handleAutoDataVerification(selectedRx)} className="rounded-md border border-[#23584f] bg-[#e6f0ec] px-3 py-1.5 text-xs font-semibold text-[#1e4e46] hover:bg-[#d5e6df] disabled:opacity-60">
                        Auto Data Verification
                      </button>
                      <button type="button" disabled={!!busyAction} onClick={() => handleAutoClinicalVerification(selectedRx)} className="rounded-md border border-[#23584f] bg-[#e6f0ec] px-3 py-1.5 text-xs font-semibold text-[#1e4e46] hover:bg-[#d5e6df] disabled:opacity-60">
                        Auto Clinical Verification
                      </button>

                      {selectedRx.stage === 'Data Entry' && nextStage && (
                        <button type="button" onClick={() => moveStage(selectedRx, nextStage, 'Submitted Data Entry')} className="rounded-md bg-[#1e2d29] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9]">
                          Submit -&gt; {nextStage}
                        </button>
                      )}
                      {selectedRx.stage === 'Filling' && nextStage && (
                        <button type="button" onClick={() => moveStage(selectedRx, nextStage, 'Confirmed Filling')} className="rounded-md bg-[#1e2d29] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9]">
                          Confirm -&gt; {nextStage}
                        </button>
                      )}
                      {isReviewStage && nextStage && (
                        <>
                          <button type="button" onClick={() => moveStage(selectedRx, nextStage, `Accepted ${selectedRx.stage}`)} className="rounded-md bg-[#23584f] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9]">
                            Accept -&gt; {nextStage}
                          </button>
                          <button type="button" onClick={() => setShowDeclineBox((v) => !v)} className="rounded-md bg-[#9f3f36] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9]">
                            Decline
                          </button>
                        </>
                      )}
                      {!isReviewStage && selectedRx.stage !== 'Data Entry' && selectedRx.stage !== 'Filling' && nextStage && (
                        <button type="button" onClick={() => moveStage(selectedRx, nextStage, `Moved to ${nextStage}`)} className="rounded-md bg-[#1e2d29] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9]">
                          Advance -&gt; {nextStage}
                        </button>
                      )}
                    </div>
                  </div>

                  {showDeclineBox && isReviewStage && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e2b4ae] bg-[#faecea] p-3">
                      <input
                        value={declineNote}
                        onChange={(e) => setDeclineNote(e.target.value)}
                        placeholder={`Write decline reason for ${selectedRx.stage} (returned to previous stage)...`}
                        className="min-w-[260px] flex-1 rounded-md border border-[#cfa19b] bg-white px-3 py-1.5 text-xs text-[#182422]"
                      />
                      <button type="button" onClick={() => handleDeclineToPrevious(selectedRx)} className="rounded-md bg-[#9f3f36] px-3.5 py-1.5 text-xs font-semibold text-white">
                        Confirm Decline &amp; Return
                      </button>
                    </div>
                  )}

                  <SectionCard
                    step="01"
                    title="Patient Information"
                    meta={`Allergies: ${selectedRx.patientProfile.allergies.join(', ')} · ${selectedRx.patientProfile.renalNote}`}
                    values={selectedRx.fields}
                    errors={fieldErrors}
                    onChange={(k, v) => updateField(selectedRx.id, k, v)}
                    items={[
                      { key: 'patientName', label: 'Patient Name', type: 'text', span: 'xl:col-span-2' },
                      { key: 'dob', label: 'Date of Birth', type: 'date' },
                      { key: 'rxNumber', label: 'Rx Number', type: 'text' },
                    ]}
                  />

                  <SectionCard
                    step="02"
                    title="Prescriber Information"
                    meta="CPSO credential & clinic contact"
                    values={selectedRx.fields}
                    errors={fieldErrors}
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
                    meta="DIN auto-fetches only if present; SIG shorthand auto-translates to directions"
                    values={selectedRx.fields}
                    errors={fieldErrors}
                    onChange={(k, v) => updateField(selectedRx.id, k, v)}
                    items={[
                      { key: 'din', label: 'DIN (8 digits)', type: 'text' },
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
                    errors={fieldErrors}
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
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#23584f]">Clinical Verification (Patient DB Agent)</h3>
                    {selectedRx.alerts.length === 0 ? (
                      <p className="text-xs text-[#5c6d67]">Run Auto Clinical Verification or Auto Data Entry to inspect DDI, allergy, and dose checks.</p>
                    ) : (
                      selectedRx.alerts.map((a, i) => (
                        <div key={`${a.title}-${i}`} className={`rounded border px-3 py-2 text-xs ${a.severity === 'High' ? 'border-[#e2b4ae] bg-[#faecea] text-[#7d2e27]' : a.severity === 'Moderate' ? 'border-[#e0cfa6] bg-[#f7f1df] text-[#6d511c]' : 'border-[#c5ddd4] bg-[#e9f2ee] text-[#1e4e46]'}`}>
                          <strong>[{a.severity} · {a.category}] {a.title}:</strong> {a.detail}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="w-full rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5">
                    <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[#23584f]">Action Accountability Trail</h3>
                    <ul className="space-y-1 text-xs">
                      {selectedRx.history.map((h) => (
                        <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded bg-[#f2f5f3] px-3 py-1.5">
                          <span><strong>{h.stage} · {h.action}:</strong> {h.note}</span>
                          <span className="text-[#23584f]">{h.actor} ({h.role}) · {h.at}</span>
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
                {pickupQueue.map((rx) => (
                  <div key={rx.id} className="rounded-lg border border-[#cfd9d4] bg-[#f3f6f4] p-3.5 space-y-2">
                    <p className="font-mono text-xs font-bold text-[#23584f]">{rx.fields.rxNumber || rx.groundTruth.rxNumber}</p>
                    <p className="text-sm font-bold">{rx.fields.patientName || rx.groundTruth.patientName}</p>
                    <p className="text-xs text-[#5c6d67]">{rx.fields.drugName || rx.groundTruth.drugName} {rx.fields.strength || rx.groundTruth.strength}</p>
                    {rx.pickedUpBy ? (
                      <p className="rounded bg-[#d8eae4] px-2.5 py-1.5 text-xs font-semibold text-[#1e4e46]">Released to {rx.pickupRecipient} by {rx.pickedUpBy}</p>
                    ) : (
                      <button type="button" onClick={() => handleCompletePickup(rx)} className="w-full rounded bg-[#23584f] py-2 text-xs font-semibold text-[#fafbf9]">Complete Pickup</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'kpi' && (
          <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">Total Rx</p><p className="mt-1 text-3xl font-bold">{rxList.length}</p></div>
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">High Flags</p><p className="mt-1 text-3xl font-bold text-[#a33b30]">{rxList.filter((r) => r.alerts.some((a) => a.severity === 'High')).length}</p></div>
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">Pickup Queue</p><p className="mt-1 text-3xl font-bold text-[#23584f]">{pickupQueue.length}</p></div>
            <div className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-4"><p className="text-xs font-bold text-[#5c6d67]">Audit Events</p><p className="mt-1 text-3xl font-bold">{auditLog.length}</p></div>
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="w-full overflow-hidden rounded-lg border border-[#cfd9d4] bg-[#fafbf9]">
            <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
              <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                <tr><th className="px-3.5 py-2.5">Time</th><th className="px-3.5 py-2.5">Rx #</th><th className="px-3.5 py-2.5">Stage</th><th className="px-3.5 py-2.5">Action</th><th className="px-3.5 py-2.5">By</th><th className="px-3.5 py-2.5">Role</th></tr>
              </thead>
              <tbody className="divide-y divide-[#edf2ef]">
                {auditLog.length === 0 ? (
                  <tr><td colSpan={6} className="px-3.5 py-6 text-center text-[#5c6d67]">No audit events yet.</td></tr>
                ) : (
                  auditLog.map((e) => (
                    <tr key={e.id}><td className="px-3.5 py-2 text-[#5c6d67]">{e.timestamp}</td><td className="px-3.5 py-2 font-mono font-bold">{e.rxNumber}</td><td className="px-3.5 py-2">{e.stage}</td><td className="px-3.5 py-2">{e.action} - {e.details}</td><td className="px-3.5 py-2 font-semibold text-[#1e4e46]">{e.performedBy}</td><td className="px-3.5 py-2">{e.role}</td></tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'users' && isAdmin && (
          <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="space-y-3">
              <form onSubmit={handleCreateUser} className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5 space-y-2">
                <h2 className="text-sm font-bold">Create Staff Account</h2>
                <input required placeholder="Full Real Name" value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
                <input required placeholder="Username" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
                <div className="grid grid-cols-2 gap-2">
                  <input placeholder="Password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
                  <input placeholder="PIN" maxLength={4} value={userForm.pin} onChange={(e) => setUserForm({ ...userForm, pin: e.target.value })} className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 font-mono text-xs" />
                </div>
                <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs">
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input placeholder="License # (optional)" value={userForm.licenseNumber} onChange={(e) => setUserForm({ ...userForm, licenseNumber: e.target.value })} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
                <button type="submit" className="w-full rounded bg-[#23584f] py-2 text-xs font-semibold text-[#fafbf9]">Create User</button>
              </form>

              <form onSubmit={handleResetPassword} className="rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5 space-y-2">
                <h2 className="text-sm font-bold">Reset Password (Owner / Manager)</h2>
                <select value={resetTargetId} onChange={(e) => setResetTargetId(e.target.value)} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs">
                  <option value="">Select staff...</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.role})</option>)}
                </select>
                <input value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs" />
                <button type="submit" className="w-full rounded bg-[#1e2d29] py-2 text-xs font-semibold text-[#fafbf9]">Update Password</button>
              </form>
            </div>

            <div className="overflow-hidden rounded-lg border border-[#cfd9d4] bg-[#fafbf9] xl:col-span-2">
              <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
                <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                  <tr><th className="px-3.5 py-2.5">Name</th><th className="px-3.5 py-2.5">Username</th><th className="px-3.5 py-2.5">Role</th><th className="px-3.5 py-2.5">License</th><th className="px-3.5 py-2.5">PIN</th></tr>
                </thead>
                <tbody className="divide-y divide-[#edf2ef]">
                  {users.map((u) => (
                    <tr key={u.id}><td className="px-3.5 py-2 font-bold">{u.fullName}</td><td className="px-3.5 py-2 font-mono">{u.username}</td><td className="px-3.5 py-2 font-semibold text-[#1e4e46]">{u.role}</td><td className="px-3.5 py-2 text-[#5c6d67]">{u.licenseNumber ?? '—'}</td><td className="px-3.5 py-2 font-mono">{u.pin}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
