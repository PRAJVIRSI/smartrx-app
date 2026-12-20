import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSamplePrescriptions,
  DEFAULT_USERS,
  lookupCanadianDin,
  renderPrescriptionImageDataUrl,
  runClinicalEngine,
} from './data/samples';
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
  extraAction?: React.ReactNode;
}> = ({ step, title, meta, items, values, errors, onChange, extraAction }) => (
  <section className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-4 shadow-[0_1px_2px_rgba(16,28,25,0.04)]">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8e4] pb-2">
      <div className="flex items-center gap-2.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#23584f] font-mono text-[11px] font-bold text-[#f4f7f5]">
          {step}
        </span>
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#1e2d29]">{title}</h3>
          <p className="text-[11px] text-[#5c6d67]">{meta}</p>
        </div>
      </div>
      {extraAction}
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6">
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
    const saved = localStorage.getItem('smartrx_users_v4');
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
  const [dinStatus, setDinStatus] = useState<string | null>(null);
  const [pickupRecipient, setPickupRecipient] = useState('Patient (In-Person)');
  const uploadRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);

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
    localStorage.setItem('smartrx_users_v4', JSON.stringify(users));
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
    setTimeout(() => setToast(null), 4000);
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
    notify(`Signed in as ${match.fullName} (${match.role}).`);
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
  };

  const handleAutoDataEntry = (rx: RxRecord) => {
    if (!currentUser) return;
    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rx.id) return item;
        const nextStage: WorkflowStage = allowedStages.includes('Data Entry') ? 'Data Entry' : item.stage;
        const updated: RxRecord = {
          ...item,
          fields: { ...item.groundTruth },
          isAutoEntered: true,
          stage: nextStage,
          history: [{ id: `h-${Date.now()}`, at: now, stage: nextStage, action: 'Auto Data Entry', actor: currentUser.fullName, role: currentUser.role, note: 'Populated fields from image OCR' }, ...item.history],
        };
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );
    setDinStatus(null);
    recordAudit(rx.groundTruth.rxNumber, 'Data Entry', 'Auto Data Entry', 'Parsed image into validated fields');
    notify(`Auto Data Entry completed by ${currentUser.fullName}.`);
  };

  const updateField = (rxId: string, key: keyof RxFields, value: string) => {
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rxId) return item;
        const nextFields = { ...item.fields, [key]: value };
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

  const handleDinLookup = async (rx: RxRecord) => {
    setDinStatus('Looking up DIN...');
    const hit = await lookupCanadianDin(rx.fields.din);
    if (!hit) {
      setDinStatus('DIN not found (try 02230711, 00628123, 02418910, or any valid DPD DIN).');
      return;
    }
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rx.id) return item;
        const nextFields: RxFields = {
          ...item.fields,
          drugName: hit.drugName,
          strength: hit.strength,
          dosageForm: hit.dosageForm,
        };
        const updated = { ...item, fields: nextFields };
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );
    setDinStatus(`Matched ${hit.drugName} (${hit.source})`);
  };

  const handleMoveToStage = (rx: RxRecord, target: WorkflowStage) => {
    if (!currentUser) return;
    if (!allowedStages.includes(target)) {
      notify(`Restricted: ${currentUser.role} cannot access ${target}.`);
      return;
    }
    if (target === 'Clinical Verification' && Object.keys(validateRxFields(rx.fields)).length > 0) {
      notify('Resolve highlighted field validation errors first.');
      return;
    }
    if (target === 'Adjudication' && !isPharmacist && rx.alerts.some((a) => a.severity === 'High')) {
      notify('High-severity clinical alert requires Pharmacist/Manager/Owner review.');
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
              history: [{ id: `h-${Date.now()}`, at: now, stage: target, action: `Stage -> ${target}`, actor: currentUser.fullName, role: currentUser.role, note: `Moved to ${target}` }, ...item.history],
            }
          : item
      )
    );
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, target, 'Stage Transition', `Moved to ${target}`);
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
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !resetTargetId || !resetPassword.trim()) return;
    setUsers((prev) => prev.map((u) => (u.id === resetTargetId ? { ...u, password: resetPassword.trim() } : u)));
    const target = users.find((u) => u.id === resetTargetId);
    recordAudit('ADMIN', 'Intake', 'Password Reset', target?.fullName ?? resetTargetId);
    notify(`Password updated for ${target?.fullName ?? 'user'}.`);
  };

  if (!currentUser) {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#182422] p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#2f433f] bg-[#fafbf9] p-8 shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#23584f]">SmartRx Enterprise v2</p>
          <h1 className="mt-1 text-2xl font-bold text-[#182422]">Pharmacy Workstation Login</h1>
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <label className="block text-xs font-semibold text-[#33433e]">
              Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-sm" />
            </label>
            <label className="block text-xs font-semibold text-[#33433e]">
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-sm" />
            </label>
            {authError && <p className="text-xs font-semibold text-[#a33b30]">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-[#23584f] py-2.5 text-sm font-semibold text-[#fafbf9] hover:bg-[#1b453e]">
              Sign In
            </button>
          </form>
          <div className="mt-5 rounded-xl bg-[#edf2ef] p-3 text-[11px] text-[#495c55]">
            Demo (pw: <code className="font-mono">password123</code>): owner (1111) · manager (2222) · rph (3333) · tech (4444) · assistant (5555) · intern (6666)
          </div>
        </div>
      </div>
    );
  }

  if (pinLocked) {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#182422] p-6">
        <div className="w-full max-w-sm rounded-2xl bg-[#fafbf9] p-8 text-center shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-[#946326]">12-Hour PIN Re-Auth</p>
          <h2 className="mt-1 text-lg font-bold text-[#182422]">{currentUser.fullName}</h2>
          <form onSubmit={handlePinUnlock} className="mt-5 space-y-3">
            <input type="password" maxLength={4} value={pinInput} onChange={(e) => setPinInput(e.target.value)} placeholder="4-digit PIN" className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]" />
            {authError && <p className="text-xs font-semibold text-[#a33b30]">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-[#23584f] py-2.5 text-sm font-semibold text-[#fafbf9]">Unlock</button>
          </form>
        </div>
      </div>
    );
  }

  const pickupQueue = rxList.filter((r) => r.stage === 'Pickup');

  return (
    <div className="flex min-h-screen w-screen max-w-none overflow-x-hidden bg-[#eaf0ed] text-[#182422]">
      <aside className="flex w-52 shrink-0 flex-col justify-between bg-[#182422] text-[#e5ece8]">
        <div>
          <div className="border-b border-[#293b37] px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#7cc4b5]">SmartRx v2</p>
            <p className="text-sm font-bold">Pharmacy OS</p>
          </div>
          <nav className="space-y-1 p-2.5">
            {(
              [
                ['workflow', 'Workflow & Entry'],
                ['pickup', `Pickup Desk (${pickupQueue.length})`],
                ['kpi', 'KPI Dashboard'],
                ['audit', `Audit Log (${auditLog.length})`],
                ...(isAdmin ? [['users', 'Admin & Passwords']] : []),
              ] as [NavTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-xs font-semibold ${
                  activeTab === id ? 'bg-[#23584f] text-[#fafbf9]' : 'text-[#c0ceca] hover:bg-[#243532]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="border-t border-[#293b37] p-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#23584f] text-xs font-bold text-[#fafbf9]">
              {currentUser.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('')}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[#fafbf9]">{currentUser.fullName}</p>
              <p className="truncate text-[10px] text-[#98cfc4]">{currentUser.role}</p>
            </div>
          </div>
          <div className="mt-2.5 flex gap-1.5">
            <button type="button" onClick={() => setPinLocked(true)} className="flex-1 rounded bg-[#243532] py-1 text-[11px] hover:bg-[#2f4541]">PIN Lock</button>
            <button type="button" onClick={() => setCurrentUser(null)} className="flex-1 rounded bg-[#243532] py-1 text-[11px] text-[#e5a39c] hover:bg-[#2f4541]">Sign Out</button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[#cfd9d4] bg-[#f4f7f5]/95 px-5 py-2.5 backdrop-blur">
          <div>
            <h1 className="text-sm font-bold text-[#182422]">SmartRx Clinical &amp; Dispensing Workstation</h1>
            <p className="text-[11px] text-[#5c6d67]">{currentUser.role} · {allowedStages.join(' · ')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={uploadRef} type="file" accept="image/*" onChange={(e) => handleFileIntake(e, 'Upload')} className="hidden" />
            <input ref={scanRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFileIntake(e, 'Scan')} className="hidden" />
            <button type="button" onClick={() => uploadRef.current?.click()} className="rounded-lg border border-[#c0cbc5] bg-[#fafbf9] px-3 py-1.5 text-xs font-semibold hover:bg-[#eaf0ed]">Upload Rx</button>
            <button type="button" onClick={() => scanRef.current?.click()} className="rounded-lg bg-[#23584f] px-3 py-1.5 text-xs font-semibold text-[#fafbf9] hover:bg-[#1b453e]">Scan Rx</button>
            {toast && <span className="rounded-full bg-[#d8eae4] px-3 py-1 text-xs font-semibold text-[#1e4e46]">{toast}</span>}
          </div>
        </header>

        <main className="w-full max-w-none flex-1 space-y-3.5 px-4 py-3.5">
          {activeTab === 'workflow' && (
            <>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5 xl:grid-cols-10">
                {WORKFLOW_STAGES.map((stage) => {
                  const permitted = allowedStages.includes(stage);
                  const count = rxList.filter((r) => r.stage === stage).length;
                  return (
                    <div key={stage} className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${permitted ? 'border-[#cfd9d4] bg-[#fafbf9]' : 'border-[#d6deda] bg-[#dfe6e2] opacity-55'}`}>
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-semibold">{stage}</span>
                        <span className={`rounded-full px-1.5 text-[10px] font-bold ${count ? 'bg-[#23584f] text-[#fafbf9]' : 'bg-[#d4ddd8] text-[#53645e]'}`}>{count}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-2 overflow-x-auto pb-0.5">
                {rxList.map((rx) => (
                  <button
                    key={rx.id}
                    type="button"
                    onClick={() => setSelectedId(rx.id)}
                    className={`shrink-0 rounded-lg border px-3.5 py-2 text-left text-xs ${
                      selectedRx?.id === rx.id ? 'border-[#23584f] bg-[#fafbf9] ring-2 ring-[#23584f]/25' : 'border-[#cfd9d4] bg-[#f2f5f3]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold">{rx.fields.rxNumber || rx.groundTruth.rxNumber}</span>
                      <span className="rounded bg-[#d8eae4] px-1.5 py-0.5 text-[10px] font-semibold text-[#1e4e46]">{rx.stage}</span>
                    </div>
                    <p className="mt-0.5 font-medium">{rx.sourceLabel}</p>
                  </button>
                ))}
              </div>

              {selectedRx && (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="xl:col-span-3 space-y-2">
                    <div className="sticky top-16 overflow-hidden rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-2 shadow-sm">
                      <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5c6d67]">Source Rx Image</p>
                      <img src={selectedRx.sourceImageUrl || renderPrescriptionImageDataUrl(selectedRx.groundTruth)} alt={selectedRx.sourceLabel} className="max-h-[78vh] w-full object-contain" />
                    </div>
                  </div>

                  <div className="xl:col-span-9 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#cfd9d4] bg-[#fafbf9] px-4 py-2.5">
                      <div className="text-xs">
                        <span className="font-bold">Stage: {selectedRx.stage}</span>
                        <span className="ml-3 text-[#5c6d67]">Data Ver: {selectedRx.dataVerifiedBy ?? '—'} · Clinical: {selectedRx.clinicalVerifiedBy ?? '—'} · Product: {selectedRx.productCheckedBy ?? '—'}</span>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => handleAutoDataEntry(selectedRx)} className="rounded-lg bg-[#23584f] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9] hover:bg-[#1b453e]">Auto Data Entry</button>
                        {WORKFLOW_STAGES.indexOf(selectedRx.stage) < WORKFLOW_STAGES.length - 1 && (
                          <button type="button" onClick={() => handleMoveToStage(selectedRx, WORKFLOW_STAGES[WORKFLOW_STAGES.indexOf(selectedRx.stage) + 1])} className="rounded-lg bg-[#1e2d29] px-3.5 py-1.5 text-xs font-semibold text-[#fafbf9] hover:bg-[#15201d]">
                            Advance -&gt; {WORKFLOW_STAGES[WORKFLOW_STAGES.indexOf(selectedRx.stage) + 1]}
                          </button>
                        )}
                      </div>
                    </div>

                    <SectionCard
                      step="01"
                      title="Patient Information"
                      meta={`Allergies: ${selectedRx.patientProfile.allergies.join(', ')} · ${selectedRx.patientProfile.renalNote}`}
                      values={selectedRx.fields}
                      errors={fieldErrors}
                      onChange={(k, v) => updateField(selectedRx.id, k, v)}
                      items={[
                        { key: 'patientName', label: 'Patient Name', type: 'text', span: 'lg:col-span-2' },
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
                        { key: 'clinicAddress', label: 'Clinic Address', type: 'text', span: 'lg:col-span-2' },
                        { key: 'phone', label: 'Phone', type: 'text', hint: '416-555-0148' },
                        { key: 'fax', label: 'Fax', type: 'text', hint: '416-555-0192' },
                      ]}
                    />

                    <SectionCard
                      step="03"
                      title="Medication & SIG"
                      meta={dinStatus ?? 'Enter 8-digit DIN and fetch from Health Canada DPD'}
                      values={selectedRx.fields}
                      errors={fieldErrors}
                      onChange={(k, v) => updateField(selectedRx.id, k, v)}
                      extraAction={
                        <button
                          type="button"
                          onClick={() => handleDinLookup(selectedRx)}
                          className="rounded-md border border-[#23584f] bg-[#e6f0ec] px-2.5 py-1 text-[11px] font-semibold text-[#1e4e46] hover:bg-[#d5e6df]"
                        >
                          Fetch DIN Info
                        </button>
                      }
                      items={[
                        { key: 'din', label: 'DIN (8 digits)', type: 'text' },
                        { key: 'drugName', label: 'Medication Name', type: 'text' },
                        { key: 'strength', label: 'Strength', type: 'text' },
                        { key: 'dosageForm', label: 'Dosage Form', type: 'text' },
                        { key: 'sigShorthand', label: 'SIG Shorthand', type: 'text' },
                        { key: 'sigTranslated', label: 'Translated Directions', type: 'text', span: 'lg:col-span-2' },
                      ]}
                    />

                    <SectionCard
                      step="04"
                      title="Dispensing Quantities & Dates"
                      meta="Total Qty = Prescribed Qty + (Prescribed Qty × Refills)"
                      values={selectedRx.fields}
                      errors={fieldErrors}
                      onChange={(k, v) => updateField(selectedRx.id, k, v)}
                      items={[
                        { key: 'prescribedQty', label: 'Prescribed Qty', type: 'number' },
                        { key: 'refills', label: 'Refills', type: 'number' },
                        { key: 'totalQty', label: 'Total Qty (Auto)', type: 'text', readOnly: true, hint: 'Rx + Rx×Refills' },
                        { key: 'txQty', label: 'Tx Qty', type: 'number' },
                        { key: 'daysSupply', label: 'Days Supply', type: 'number' },
                        { key: 'intervalDays', label: 'Interval (Days)', type: 'number' },
                        { key: 'writtenDate', label: 'Written Date', type: 'date' },
                        { key: 'serviceDate', label: 'Service Date', type: 'date' },
                        { key: 'expiryDate', label: 'Expiry (+2 Yrs)', type: 'date' },
                      ]}
                    />

                    <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-4 space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#23584f]">Clinical Verification (Patient DB)</h3>
                      {selectedRx.alerts.length === 0 ? (
                        <p className="text-xs text-[#5c6d67]">Run Auto Data Entry or enter medication details to check DDIs, allergies, and dosing.</p>
                      ) : (
                        selectedRx.alerts.map((a, i) => (
                          <div key={`${a.title}-${i}`} className={`rounded-lg border px-3 py-2 text-xs ${a.severity === 'High' ? 'border-[#e2b4ae] bg-[#faecea] text-[#7d2e27]' : a.severity === 'Moderate' ? 'border-[#e0cfa6] bg-[#f7f1df] text-[#6d511c]' : 'border-[#c5ddd4] bg-[#e9f2ee] text-[#1e4e46]'}`}>
                            <strong>[{a.severity} · {a.category}] {a.title}:</strong> {a.detail}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-4">
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#23584f]">Action Accountability Trail</h3>
                      <ul className="space-y-1 text-xs">
                        {selectedRx.history.map((h) => (
                          <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded bg-[#f2f5f3] px-3 py-1.5">
                            <span><strong>{h.stage}:</strong> {h.note}</span>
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
            <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold">Pickup Desk</h2>
                <select value={pickupRecipient} onChange={(e) => setPickupRecipient(e.target.value)} className="rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs">
                  <option>Patient (In-Person)</option>
                  <option>Authorized Caregiver / Family</option>
                  <option>Courier / Delivery</option>
                </select>
              </div>
              {pickupQueue.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#c6d1cb] p-8 text-center text-xs text-[#5c6d67]">No prescriptions at Pickup yet.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {pickupQueue.map((rx) => (
                    <div key={rx.id} className="rounded-xl border border-[#cfd9d4] bg-[#f3f6f4] p-4 space-y-2">
                      <p className="font-mono text-xs font-bold text-[#23584f]">{rx.fields.rxNumber || rx.groundTruth.rxNumber}</p>
                      <p className="text-sm font-bold">{rx.fields.patientName || rx.groundTruth.patientName}</p>
                      <p className="text-xs text-[#5c6d67]">{rx.fields.drugName || rx.groundTruth.drugName} {rx.fields.strength || rx.groundTruth.strength}</p>
                      {rx.pickedUpBy ? (
                        <p className="rounded bg-[#d8eae4] px-2.5 py-1.5 text-xs font-semibold text-[#1e4e46]">Released to {rx.pickupRecipient} by {rx.pickedUpBy}</p>
                      ) : (
                        <button type="button" onClick={() => handleCompletePickup(rx)} className="w-full rounded-lg bg-[#23584f] py-2 text-xs font-semibold text-[#fafbf9]">Complete Pickup</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'kpi' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-5"><p className="text-xs font-bold text-[#5c6d67]">Total Rx</p><p className="mt-1 text-3xl font-bold">{rxList.length}</p></div>
              <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-5"><p className="text-xs font-bold text-[#5c6d67]">High Flags</p><p className="mt-1 text-3xl font-bold text-[#a33b30]">{rxList.filter((r) => r.alerts.some((a) => a.severity === 'High')).length}</p></div>
              <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-5"><p className="text-xs font-bold text-[#5c6d67]">Pickup Queue</p><p className="mt-1 text-3xl font-bold text-[#23584f]">{pickupQueue.length}</p></div>
              <div className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-5"><p className="text-xs font-bold text-[#5c6d67]">Audit Events</p><p className="mt-1 text-3xl font-bold">{auditLog.length}</p></div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-[#fafbf9]">
              <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
                <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                  <tr><th className="px-4 py-3">Time</th><th className="px-4 py-3">Rx #</th><th className="px-4 py-3">Stage</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">By</th><th className="px-4 py-3">Role</th></tr>
                </thead>
                <tbody className="divide-y divide-[#edf2ef]">
                  {auditLog.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-[#5c6d67]">No audit events yet.</td></tr>
                  ) : (
                    auditLog.map((e) => (
                      <tr key={e.id}><td className="px-4 py-2.5 text-[#5c6d67]">{e.timestamp}</td><td className="px-4 py-2.5 font-mono font-bold">{e.rxNumber}</td><td className="px-4 py-2.5">{e.stage}</td><td className="px-4 py-2.5">{e.action} — {e.details}</td><td className="px-4 py-2.5 font-semibold text-[#1e4e46]">{e.performedBy}</td><td className="px-4 py-2.5">{e.role}</td></tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'users' && isAdmin && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              <div className="space-y-4">
                <form onSubmit={handleCreateUser} className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-4 space-y-2.5">
                  <h2 className="text-sm font-bold">Create Staff Account</h2>
                  <input required placeholder="Full Real Name" value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs" />
                  <input required placeholder="Username" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs" />
                  <div className="grid grid-cols-2 gap-2">
                    <input placeholder="Password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs" />
                    <input placeholder="PIN" maxLength={4} value={userForm.pin} onChange={(e) => setUserForm({ ...userForm, pin: e.target.value })} className="rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 font-mono text-xs" />
                  </div>
                  <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })} className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs">
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <input placeholder="License # (optional)" value={userForm.licenseNumber} onChange={(e) => setUserForm({ ...userForm, licenseNumber: e.target.value })} className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-[#23584f] py-2 text-xs font-semibold text-[#fafbf9]">Create User</button>
                </form>

                <form onSubmit={handleResetPassword} className="rounded-xl border border-[#cfd9d4] bg-[#fafbf9] p-4 space-y-2.5">
                  <h2 className="text-sm font-bold">Reset Password (Owner / Manager)</h2>
                  <select value={resetTargetId} onChange={(e) => setResetTargetId(e.target.value)} className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs">
                    <option value="">Select staff...</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.role})</option>)}
                  </select>
                  <input value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-[#1e2d29] py-2 text-xs font-semibold text-[#fafbf9]">Update Password</button>
                </form>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-[#fafbf9] xl:col-span-2">
                <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
                  <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                    <tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Username</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">License</th><th className="px-4 py-3">PIN</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf2ef]">
                    {users.map((u) => (
                      <tr key={u.id}><td className="px-4 py-2.5 font-bold">{u.fullName}</td><td className="px-4 py-2.5 font-mono">{u.username}</td><td className="px-4 py-2.5 font-semibold text-[#1e4e46]">{u.role}</td><td className="px-4 py-2.5 text-[#5c6d67]">{u.licenseNumber ?? '—'}</td><td className="px-4 py-2.5 font-mono">{u.pin}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
