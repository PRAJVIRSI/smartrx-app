import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildSamplePrescriptions, DEFAULT_USERS, renderPrescriptionImageDataUrl, runClinicalEngine } from './data/samples';
import { addTwoYearsIso, emptyFields, todayIso, validateRxFields } from './utils/validation';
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

export const App: React.FC = () => {
  const [users, setUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('smartrx_users_v3');
    return saved ? (JSON.parse(saved) as StaffUser[]) : DEFAULT_USERS;
  });
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [sessionStart, setSessionStart] = useState<number>(0);
  const [pinLocked, setPinLocked] = useState<boolean>(false);

  // Login / PIN
  const [username, setUsername] = useState('manager');
  const [password, setPassword] = useState('password123');
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // Workstation
  const [activeTab, setActiveTab] = useState<NavTab>('workflow');
  const [rxList, setRxList] = useState<RxRecord[]>(() => buildSamplePrescriptions());
  const [selectedId, setSelectedId] = useState<string>('rx-maple-1');
  const [auditLog, setAuditLog] = useState<AuditEvent[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pickupRecipient, setPickupRecipient] = useState('Patient (In-Person)');
  const uploadRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  // Admin User Management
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
    localStorage.setItem('smartrx_users_v3', JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (!currentUser || pinLocked) return;
    const interval = setInterval(() => {
      if (Date.now() - sessionStart > TWELVE_HOURS_MS) {
        setPinLocked(true);
      }
    }, 30_000);
    return () => clearInterval(interval);
  }, [currentUser, sessionStart, pinLocked]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4200);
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

  const fieldErrors = useMemo(
    () => (selectedRx ? validateRxFields(selectedRx.fields) : {}),
    [selectedRx]
  );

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
    notify(`Signed in as ${match.fullName} (${match.role}). 12-hour PIN window active.`);
  };

  const handlePinUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (pinInput !== currentUser.pin) {
      setAuthError('Incorrect 4-digit PIN.');
      return;
    }
    setSessionStart(Date.now());
    setPinLocked(false);
    setPinInput('');
    setAuthError(null);
    notify(`Unlocked by ${currentUser.fullName}.`);
  };

  const handleFileIntake = (e: React.ChangeEvent<HTMLInputElement>, sourceKind: 'Upload' | 'Scan') => {
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    const url = URL.createObjectURL(file);
    const id = `img-${Date.now()}`;
    const blank = emptyFields();
    const sampleTruth = buildSamplePrescriptions()[0].groundTruth;
    const newRx: RxRecord = {
      id,
      sourceImageUrl: url,
      sourceLabel: `${sourceKind}: ${file.name}`,
      stage: 'Intake',
      isAutoEntered: false,
      patientProfile: {
        allergies: ['NKDA'],
        activeMeds: ['Clarithromycin 500 mg PO BID'],
        renalNote: 'Pending profile verification',
      },
      groundTruth: { ...sampleTruth, rxNumber: `RX-${Math.floor(900000 + Math.random() * 99999)}` },
      fields: blank,
      alerts: [],
      history: [
        {
          id: `h-${id}-0`,
          at: new Date().toLocaleTimeString(),
          stage: 'Intake',
          action: `${sourceKind} Intake`,
          actor: currentUser.fullName,
          role: currentUser.role,
          note: `Added ${file.name}; fields intentionally blank until Auto Data Entry or manual entry.`,
        },
      ],
    };
    setRxList((prev) => [newRx, ...prev]);
    setSelectedId(id);
    recordAudit(newRx.groundTruth.rxNumber, 'Intake', `${sourceKind} Rx`, file.name);
    notify(`${sourceKind}ed ${file.name} into Intake (blank fields ready).`);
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
          history: [
            {
              id: `h-${Date.now()}`,
              at: now,
              stage: nextStage,
              action: 'Auto Data Entry',
              actor: currentUser.fullName,
              role: currentUser.role,
              note: 'Populated all Rx fields from image OCR and moved to Data Entry.',
            },
            ...item.history,
          ],
        };
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );
    recordAudit(rx.groundTruth.rxNumber, 'Data Entry', 'Auto Data Entry', 'Parsed image into validated fields');
    notify(`Auto Data Entry completed by ${currentUser.fullName}.`);
  };

  const updateField = (rxId: string, key: keyof RxFields, value: string) => {
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rxId) return item;
        const nextFields = { ...item.fields, [key]: value };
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

  const handleMoveToStage = (rx: RxRecord, target: WorkflowStage) => {
    if (!currentUser) return;
    if (!allowedStages.includes(target)) {
      notify(`Access denied: ${currentUser.role} cannot access ${target}.`);
      return;
    }
    if (target === 'Clinical Verification' && Object.keys(validateRxFields(rx.fields)).length > 0) {
      notify('Fix highlighted field validation errors before Data/Clinical Verification.');
      return;
    }
    if (target === 'Adjudication' && !isPharmacist && rx.alerts.some((a) => a.severity === 'High')) {
      notify('High-severity clinical alert requires a Pharmacist, Manager, or Owner.');
      return;
    }
    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rx.id) return item;
        return {
          ...item,
          stage: target,
          dataVerifiedBy: target === 'Clinical Verification' ? currentUser.fullName : item.dataVerifiedBy,
          clinicalVerifiedBy: target === 'Adjudication' ? currentUser.fullName : item.clinicalVerifiedBy,
          productCheckedBy: target === 'Packaging' ? currentUser.fullName : item.productCheckedBy,
          history: [
            {
              id: `h-${Date.now()}`,
              at: now,
              stage: target,
              action: `Stage → ${target}`,
              actor: currentUser.fullName,
              role: currentUser.role,
              note: `Transitioned to ${target}`,
            },
            ...item.history,
          ],
        };
      })
    );
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, target, 'Stage Transition', `Moved to ${target}`);
    notify(`${rx.fields.rxNumber || rx.groundTruth.rxNumber} → ${target} (${currentUser.fullName}).`);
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
              history: [
                {
                  id: `h-${Date.now()}`,
                  at: now,
                  stage: 'Pickup',
                  action: 'Pickup Released',
                  actor: currentUser.fullName,
                  role: currentUser.role,
                  note: `Released to ${pickupRecipient}`,
                },
                ...item.history,
              ],
            }
          : item
      )
    );
    recordAudit(rx.fields.rxNumber || rx.groundTruth.rxNumber, 'Pickup', 'Dispensed / Picked Up', `Recipient: ${pickupRecipient}`);
    notify(`Pickup completed by ${currentUser.fullName}.`);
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
    notify(`Created ${created.fullName}.`);
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !resetTargetId || !resetPassword.trim()) return;
    setUsers((prev) => prev.map((u) => (u.id === resetTargetId ? { ...u, password: resetPassword.trim() } : u)));
    const target = users.find((u) => u.id === resetTargetId);
    recordAudit('ADMIN', 'Intake', 'Password Reset', `Reset password for ${target?.fullName ?? resetTargetId}`);
    notify(`Password updated for ${target?.fullName ?? 'user'}.`);
  };

  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-teal-700">SmartRx Enterprise v2</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Pharmacy Workstation Login</h1>
          <p className="mt-1 text-xs text-slate-500">RBAC stages · 12-hour PIN re-authentication · Full audit trail</p>
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <label className="block text-xs font-semibold text-slate-700">
              Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            {authError && <p className="text-xs font-semibold text-rose-600">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
              Sign In
            </button>
          </form>
          <div className="mt-5 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
            <p className="font-bold text-slate-800">Demo Staff (password: <code className="font-mono">password123</code>)</p>
            <p className="mt-1">owner (1111) · manager (2222) · rph (3333) · tech (4444) · assistant (5555) · intern (6666)</p>
          </div>
        </div>
      </div>
    );
  }

  if (pinLocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
        <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-600">12-Hour PIN Re-Auth</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{currentUser.fullName}</h2>
          <p className="text-xs text-slate-500">{currentUser.role}</p>
          <form onSubmit={handlePinUnlock} className="mt-5 space-y-3">
            <input
              type="password"
              maxLength={4}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="4-digit PIN"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]"
            />
            {authError && <p className="text-xs font-semibold text-rose-600">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
              Unlock
            </button>
            <button type="button" onClick={() => { setCurrentUser(null); setPinLocked(false); }} className="w-full text-xs text-slate-500 hover:text-slate-800">
              Switch Account
            </button>
          </form>
        </div>
      </div>
    );
  }

  const pickupQueue = rxList.filter((r) => r.stage === 'Pickup');

  return (
    <div className="flex min-h-screen w-full bg-slate-100 text-slate-900">
      {/* Full-bleed Left Rail */}
      <aside className="flex w-64 shrink-0 flex-col justify-between bg-slate-950 text-slate-100">
        <div>
          <div className="border-b border-slate-800 px-5 py-4">
            <p className="text-[11px] font-bold uppercase tracking-widest text-teal-400">SmartRx v2</p>
            <p className="text-sm font-bold">Enterprise Pharmacy OS</p>
          </div>
          <nav className="space-y-1 p-3">
            {(
              [
                ['workflow', 'Workflow & Triage'],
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
                className={`w-full rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition ${
                  activeTab === id ? 'bg-teal-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        {/* Bottom-left user identity */}
        <div className="border-t border-slate-800 p-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">
              {currentUser.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('')}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-white">{currentUser.fullName}</p>
              <p className="truncate text-[11px] text-teal-300">{currentUser.role}</p>
            </div>
          </div>
          <div className="mt-3 flex gap-1.5">
            <button type="button" onClick={() => setPinLocked(true)} className="flex-1 rounded bg-slate-800 py-1 text-[11px] font-medium hover:bg-slate-700">
              PIN Lock
            </button>
            <button type="button" onClick={() => setCurrentUser(null)} className="flex-1 rounded bg-slate-800 py-1 text-[11px] font-medium text-rose-300 hover:bg-slate-700">
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Fluid Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3.5">
          <div>
            <h1 className="text-base font-bold text-slate-900">SmartRx Clinical &amp; Dispensing Workstation</h1>
            <p className="text-xs text-slate-500">
              Role Scope: <strong>{currentUser.role}</strong> · Permitted Stages: {allowedStages.join(' · ')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={uploadRef} type="file" accept="image/*" onChange={(e) => handleFileIntake(e, 'Upload')} className="hidden" />
            <input ref={scanRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFileIntake(e, 'Scan')} className="hidden" />
            <button type="button" onClick={() => uploadRef.current?.click()} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">
              Upload Rx Image
            </button>
            <button type="button" onClick={() => scanRef.current?.click()} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
              Scan Rx
            </button>
            {toast && <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">{toast}</span>}
          </div>
        </header>

        <main className="w-full max-w-none flex-1 space-y-5 px-6 py-5">
          {activeTab === 'workflow' && (
            <>
              {/* 10-Stage Strip with RBAC lock badges */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-10">
                {WORKFLOW_STAGES.map((stage) => {
                  const permitted = allowedStages.includes(stage);
                  const count = rxList.filter((r) => r.stage === stage).length;
                  return (
                    <div
                      key={stage}
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        permitted ? 'border-slate-200 bg-white' : 'border-slate-200/60 bg-slate-100 opacity-55'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="truncate font-bold text-slate-800">{stage}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${count ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                          {count}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] text-slate-500">{permitted ? 'Allowed' : 'Restricted'}</p>
                    </div>
                  );
                })}
              </div>

              {/* Rx Queue Selector */}
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {rxList.map((rx) => {
                  const high = rx.alerts.some((a) => a.severity === 'High');
                  return (
                    <button
                      key={rx.id}
                      type="button"
                      onClick={() => setSelectedId(rx.id)}
                      className={`shrink-0 rounded-xl border px-4 py-2.5 text-left transition ${
                        selectedRx?.id === rx.id ? 'border-teal-600 bg-white ring-2 ring-teal-600/30' : 'border-slate-200 bg-white/80 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-800">{rx.fields.rxNumber || rx.groundTruth.rxNumber}</span>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${high ? 'bg-rose-100 text-rose-800' : 'bg-teal-100 text-teal-800'}`}>
                          {rx.stage}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-slate-900">{rx.sourceLabel}</p>
                      <p className="text-[11px] text-slate-500">{rx.isAutoEntered ? 'Auto-entered' : 'Blank — awaiting entry'}</p>
                    </button>
                  );
                })}
              </div>

              {selectedRx && (
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                  {/* Independent Rx Image Panel (never mutated by editing inputs) */}
                  <div className="xl:col-span-5 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-bold">Source Prescription Image</span>
                      <span>{selectedRx.sourceLabel}</span>
                    </div>
                    <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
                      <img
                        src={selectedRx.sourceImageUrl || renderPrescriptionImageDataUrl(selectedRx.groundTruth)}
                        alt={selectedRx.sourceLabel}
                        className="max-h-[680px] w-full object-contain"
                      />
                    </div>
                  </div>

                  {/* Entry, Validation, Clinical Triage & Stage Controls */}
                  <div className="xl:col-span-7 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          Stage: <span className="text-teal-700">{selectedRx.stage}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Data Verified: {selectedRx.dataVerifiedBy ?? '—'} · Clinical: {selectedRx.clinicalVerifiedBy ?? '—'} · Product Check: {selectedRx.productCheckedBy ?? '—'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleAutoDataEntry(selectedRx)}
                          className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800"
                        >
                          Auto Data Entry
                        </button>
                        {WORKFLOW_STAGES.indexOf(selectedRx.stage) < WORKFLOW_STAGES.length - 1 && (
                          <button
                            type="button"
                            onClick={() => handleMoveToStage(selectedRx, WORKFLOW_STAGES[WORKFLOW_STAGES.indexOf(selectedRx.stage) + 1])}
                            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                          >
                            Advance → {WORKFLOW_STAGES[WORKFLOW_STAGES.indexOf(selectedRx.stage) + 1]}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Validated Prescription Fields (Blank until Auto Data Entry or manual entry) */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Prescription Data Entry &amp; Validation
                      </h2>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {(
                          [
                            ['rxNumber', 'Rx Number', 'text'],
                            ['cpsoLicense', 'CPSO License #', 'text'],
                            ['phone', 'Phone (416-555-0148)', 'text'],
                            ['patientName', 'Patient Name', 'text'],
                            ['dob', 'Patient DOB', 'date'],
                            ['patientAddress', 'Patient Address (Postal)', 'text'],
                            ['drugName', 'Drug Name', 'text'],
                            ['din', 'DIN (8 digits)', 'text'],
                            ['strength', 'Strength', 'text'],
                            ['sigShorthand', 'SIG Shorthand', 'text'],
                            ['sigTranslated', 'Translated Label Instruction', 'text'],
                            ['txQty', 'Tx Qty', 'number'],
                            ['daysSupply', 'Days Supply', 'number'],
                            ['writtenDate', 'Written Date', 'date'],
                            ['serviceDate', 'Service Date', 'date'],
                            ['expiryDate', 'Expiry Date (+2 yrs)', 'date'],
                          ] as [keyof RxFields, string, string][]
                        ).map(([key, label, type]) => (
                          <label key={key} className="text-[11px] font-semibold text-slate-700">
                            {label}
                            <input
                              type={type}
                              value={selectedRx.fields[key]}
                              onChange={(e) => updateField(selectedRx.id, key, e.target.value)}
                              className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                                fieldErrors[key] ? 'border-rose-500 bg-rose-50/50' : 'border-slate-300'
                              }`}
                            />
                            {fieldErrors[key] && <span className="mt-0.5 block text-[10px] text-rose-600">{fieldErrors[key]}</span>}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Clinical Verification against Patient Profile DB */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                          Clinical Verification (Patient DB Cross-Check)
                        </h2>
                        <span className="text-[11px] text-slate-500">
                          Allergies: <strong>{selectedRx.patientProfile.allergies.join(', ')}</strong> · Meds: <strong>{selectedRx.patientProfile.activeMeds.join(', ')}</strong> · {selectedRx.patientProfile.renalNote}
                        </span>
                      </div>
                      {selectedRx.alerts.length === 0 ? (
                        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                          Run Auto Data Entry or enter drug details to execute DDI, allergy, duplicate therapy, and dosing checks.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {selectedRx.alerts.map((a, i) => (
                            <div
                              key={`${a.title}-${i}`}
                              className={`rounded-xl border p-3 text-xs ${
                                a.severity === 'High'
                                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                                  : a.severity === 'Moderate'
                                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                              }`}
                            >
                              <p className="font-bold">[{a.severity} · {a.category}] {a.title}</p>
                              <p className="mt-0.5">{a.detail}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Accountability History */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">Action Accountability Trail</h2>
                      <ul className="space-y-1.5 text-xs">
                        {selectedRx.history.map((h) => (
                          <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                            <span><strong>{h.stage}:</strong> {h.note}</span>
                            <span className="font-medium text-teal-800">{h.actor} ({h.role}) · {h.at}</span>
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
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Pickup Desk</h2>
                  <p className="text-xs text-slate-500">Verify recipient identity and release completed prescriptions.</p>
                </div>
                <select value={pickupRecipient} onChange={(e) => setPickupRecipient(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                  <option>Patient (In-Person)</option>
                  <option>Authorized Caregiver / Family</option>
                  <option>Courier / Delivery</option>
                </select>
              </div>
              {pickupQueue.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                  No prescriptions are in Pickup yet. Advance a prescription through Filling → Product Check → Packaging → Counseling → Pickup.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {pickupQueue.map((rx) => (
                    <div key={rx.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <p className="font-mono text-xs font-bold text-teal-700">{rx.fields.rxNumber || rx.groundTruth.rxNumber}</p>
                      <p className="text-sm font-bold">{rx.fields.patientName || rx.groundTruth.patientName}</p>
                      <p className="text-xs text-slate-600">{rx.fields.drugName || rx.groundTruth.drugName} {rx.fields.strength || rx.groundTruth.strength}</p>
                      {rx.pickedUpBy ? (
                        <p className="rounded bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">
                          Released to {rx.pickupRecipient} by {rx.pickedUpBy}
                        </p>
                      ) : (
                        <button type="button" onClick={() => handleCompletePickup(rx)} className="w-full rounded-lg bg-teal-700 py-2 text-xs font-bold text-white hover:bg-teal-800">
                          Complete Pickup
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'kpi' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-bold uppercase text-slate-500">Total Rx Queue</p>
                <p className="mt-2 text-3xl font-bold">{rxList.length}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-bold uppercase text-slate-500">High Clinical Flags</p>
                <p className="mt-2 text-3xl font-bold text-rose-600">{rxList.filter((r) => r.alerts.some((a) => a.severity === 'High')).length}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-bold uppercase text-slate-500">Ready at Pickup</p>
                <p className="mt-2 text-3xl font-bold text-teal-700">{pickupQueue.length}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-bold uppercase text-slate-500">Audit Events</p>
                <p className="mt-2 text-3xl font-bold">{auditLog.length}</p>
              </div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Rx #</th>
                    <th className="px-4 py-3">Stage</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Performed By</th>
                    <th className="px-4 py-3">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLog.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No actions logged yet.</td></tr>
                  ) : (
                    auditLog.map((e) => (
                      <tr key={e.id}>
                        <td className="px-4 py-2.5 text-slate-500">{e.timestamp}</td>
                        <td className="px-4 py-2.5 font-mono font-bold">{e.rxNumber}</td>
                        <td className="px-4 py-2.5">{e.stage}</td>
                        <td className="px-4 py-2.5">{e.action} — {e.details}</td>
                        <td className="px-4 py-2.5 font-bold text-teal-800">{e.performedBy}</td>
                        <td className="px-4 py-2.5">{e.role}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'users' && isAdmin && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="space-y-4">
                <form onSubmit={handleCreateUser} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <h2 className="text-sm font-bold">Create Pharmacy Staff Account</h2>
                  <input required placeholder="Full Real Name" value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  <input required placeholder="Username" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  <div className="grid grid-cols-2 gap-2">
                    <input placeholder="Password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                    <input placeholder="4-digit PIN" maxLength={4} value={userForm.pin} onChange={(e) => setUserForm({ ...userForm, pin: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
                  </div>
                  <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <input placeholder="License # (e.g. OCP-12345)" value={userForm.licenseNumber} onChange={(e) => setUserForm({ ...userForm, licenseNumber: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-teal-700 py-2 text-xs font-bold text-white hover:bg-teal-800">Create User</button>
                </form>

                <form onSubmit={handleResetPassword} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <h2 className="text-sm font-bold">Reset User Password (Owner / Manager Only)</h2>
                  <select value={resetTargetId} onChange={(e) => setResetTargetId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
                    <option value="">Select staff member...</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.role})</option>)}
                  </select>
                  <input value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} placeholder="New password" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  <button type="submit" className="w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800">Update Password</button>
                </form>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-2">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Real Name</th>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">License</th>
                      <th className="px-4 py-3">PIN</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3 font-bold text-slate-900">{u.fullName}</td>
                        <td className="px-4 py-3 font-mono">{u.username}</td>
                        <td className="px-4 py-3 font-semibold text-teal-800">{u.role}</td>
                        <td className="px-4 py-3 text-slate-500">{u.licenseNumber ?? '—'}</td>
                        <td className="px-4 py-3 font-mono">{u.pin}</td>
                      </tr>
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
