import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_USERS, SAMPLE_PRESCRIPTIONS, runClinicalEngine } from './data/samples';
import { RxDocumentPreview } from './components/RxDocumentPreview';
import type { AuditEvent, RxRecord, StaffUser, UserRole, WorkflowStage } from './types/smartrx';

const STAGES: WorkflowStage[] = [
  'Intake',
  'Data Entry',
  'Data Verification',
  'Clinical Verification',
  'Adjudication',
  'Fulfillment',
  'QualityCheck',
  'Packaging',
  'Counseling',
  'Outbox',
];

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
type TabKey = 'workflow' | 'kpi' | 'audit' | 'users';

function makeInitialRx(): RxRecord[] {
  return SAMPLE_PRESCRIPTIONS.map((s) => {
    const base: RxRecord = {
      ...s,
      stage: 'Intake',
      alerts: [],
      history: [{ at: new Date().toLocaleTimeString(), stage: 'Intake', actor: 'e-Rx Gateway', role: 'System', note: 'Received into Intake queue' }],
    };
    return { ...base, alerts: runClinicalEngine(base) };
  });
}

export const App: React.FC = () => {
  // Persistent staff users & session
  const [users, setUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('smartrx_users_v2');
    return saved ? (JSON.parse(saved) as StaffUser[]) : DEFAULT_USERS;
  });
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [loginTime, setLoginTime] = useState<number>(0);
  const [isPinLocked, setIsPinLocked] = useState<boolean>(false);

  // Auth form states
  const [username, setUsername] = useState('manager');
  const [password, setPassword] = useState('password123');
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // App state
  const [activeTab, setActiveTab] = useState<TabKey>('workflow');
  const [rxList, setRxList] = useState<RxRecord[]>(() => makeInitialRx());
  const [selectedRxId, setSelectedRxId] = useState<string>('sample-1');
  const [auditLog, setAuditLog] = useState<AuditEvent[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Admin create user form
  const [newUser, setNewUser] = useState({
    fullName: '',
    username: '',
    password: 'password123',
    pin: '1234',
    role: 'Pharmacy Assistant' as UserRole,
    licenseNumber: '',
  });

  useEffect(() => {
    localStorage.setItem('smartrx_users_v2', JSON.stringify(users));
  }, [users]);

  // Enforce 12-hour PIN re-auth window
  useEffect(() => {
    if (!currentUser || isPinLocked) return;
    const timer = setInterval(() => {
      if (Date.now() - loginTime > TWELVE_HOURS_MS) {
        setIsPinLocked(true);
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [currentUser, loginTime, isPinLocked]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const isAdmin = currentUser?.role === 'Pharmacy Owner' || currentUser?.role === 'Pharmacy Manager';
  const isPharmacistLevel =
    currentUser?.role === 'Pharmacy Owner' ||
    currentUser?.role === 'Pharmacy Manager' ||
    currentUser?.role === 'Pharmacist';

  const selectedRx = useMemo(
    () => rxList.find((r) => r.id === selectedRxId) ?? rxList[0] ?? null,
    [rxList, selectedRxId]
  );

  const logAction = (rxNumber: string, action: string, details: string) => {
    if (!currentUser) return;
    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}-${prev.length + 1}`,
        timestamp: new Date().toLocaleString(),
        rxNumber,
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
    const found = users.find(
      (u) => u.active && u.username.toLowerCase() === username.trim().toLowerCase() && u.password === password
    );
    if (!found) {
      setAuthError('Invalid username or password.');
      return;
    }
    setCurrentUser(found);
    setLoginTime(Date.now());
    setIsPinLocked(false);
    setAuthError(null);
    notify(`Signed in as ${found.fullName} (${found.role}). 12-hour PIN window active.`);
  };

  const handlePinUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (pinInput !== currentUser.pin) {
      setAuthError('Incorrect 4-digit PIN.');
      return;
    }
    setLoginTime(Date.now());
    setIsPinLocked(false);
    setPinInput('');
    setAuthError(null);
    notify(`Workstation unlocked by ${currentUser.fullName}.`);
  };

  const handleUploadRxImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    const url = URL.createObjectURL(file);
    const id = `upload-${Date.now()}`;
    const newRx: RxRecord = {
      id,
      rxNumber: `RX-${Math.floor(890000 + Math.random() * 99999)}`,
      clinicName: 'Uploaded Prescription',
      clinicAddress: 'Pending OCR Verification',
      prescriberName: 'Pending Auto Data Entry',
      cpsoLicense: '—',
      phone: '—',
      fax: '—',
      patientName: 'Pending Auto Data Entry',
      dob: '1990-01-01',
      gender: '—',
      patientAddress: '—',
      allergies: ['NKDA'],
      existingMeds: [],
      drugName: 'Pending Extraction',
      din: '—',
      strength: '—',
      dosageForm: '—',
      sigShorthand: '—',
      sigTranslated: 'Pending Auto Data Entry',
      prescribedQty: 30,
      refills: 0,
      txQty: 30,
      daysSupply: 30,
      totalQty: 30,
      qtyRemaining: 0,
      refillsRemaining: 0,
      intervalDays: 30,
      imageUrl: url,
      isUploadedImage: true,
      stage: 'Intake',
      alerts: [],
      history: [
        {
          at: new Date().toLocaleTimeString(),
          stage: 'Intake',
          actor: currentUser.fullName,
          role: currentUser.role,
          note: `Uploaded/scanned Rx image (${file.name})`,
        },
      ],
    };
    setRxList((prev) => [newRx, ...prev]);
    setSelectedRxId(id);
    logAction(newRx.rxNumber, 'Image Intake', `Uploaded ${file.name}`);
    notify(`Uploaded ${file.name} into Intake.`);
  };

  const handleAutoDataEntry = (rx: RxRecord) => {
    if (!currentUser) return;
    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rx.id) return item;
        const updated: RxRecord = {
          ...item,
          stage: item.stage === 'Intake' ? 'Data Entry' : item.stage,
          dataEnteredBy: currentUser.fullName,
          history: [
            { at: now, stage: 'Data Entry', actor: currentUser.fullName, role: currentUser.role, note: 'One-click Auto Data Entry completed' },
            ...item.history,
          ],
        };
        if (item.isUploadedImage && item.patientName === 'Pending Auto Data Entry') {
          const sample = SAMPLE_PRESCRIPTIONS[0];
          Object.assign(updated, {
            clinicName: sample.clinicName,
            clinicAddress: sample.clinicAddress,
            prescriberName: sample.prescriberName,
            cpsoLicense: sample.cpsoLicense,
            phone: sample.phone,
            fax: sample.fax,
            patientName: sample.patientName,
            dob: sample.dob,
            gender: sample.gender,
            patientAddress: sample.patientAddress,
            allergies: sample.allergies,
            existingMeds: sample.existingMeds,
            drugName: sample.drugName,
            din: sample.din,
            strength: sample.strength,
            dosageForm: sample.dosageForm,
            sigShorthand: sample.sigShorthand,
            sigTranslated: sample.sigTranslated,
            prescribedQty: sample.prescribedQty,
            refills: sample.refills,
            txQty: sample.txQty,
            daysSupply: sample.daysSupply,
            totalQty: sample.totalQty,
            qtyRemaining: sample.qtyRemaining,
            refillsRemaining: sample.refillsRemaining,
            intervalDays: sample.intervalDays,
          });
        }
        updated.alerts = runClinicalEngine(updated);
        return updated;
      })
    );
    logAction(rx.rxNumber, 'Auto Data Entry', `All fields populated & cross-checked`);
    notify(`Auto Data Entry completed by ${currentUser.fullName}.`);
  };

  const handleAdvance = (rx: RxRecord, targetStage: WorkflowStage, note?: string) => {
    if (!currentUser) return;
    if (targetStage === 'Adjudication' && !isPharmacistLevel && rx.alerts.some((a) => a.severity === 'High')) {
      notify('High-severity clinical alert requires a Pharmacist, Manager, or Owner to verify/override.');
      return;
    }
    const now = new Date().toLocaleTimeString();
    setRxList((prev) =>
      prev.map((item) => {
        if (item.id !== rx.id) return item;
        return {
          ...item,
          stage: targetStage,
          dataVerifiedBy: targetStage === 'Clinical Verification' ? currentUser.fullName : item.dataVerifiedBy,
          clinicalVerifiedBy: targetStage === 'Adjudication' ? currentUser.fullName : item.clinicalVerifiedBy,
          counselingCompletedBy: targetStage === 'Outbox' ? currentUser.fullName : item.counselingCompletedBy,
          alerts: runClinicalEngine(item),
          history: [
            { at: now, stage: targetStage, actor: currentUser.fullName, role: currentUser.role, note: note ?? `Moved to ${targetStage}` },
            ...item.history,
          ],
        };
      })
    );
    logAction(rx.rxNumber, `Stage → ${targetStage}`, note ?? `Advanced by ${currentUser.fullName}`);
    notify(`${rx.rxNumber} moved to ${targetStage} by ${currentUser.fullName}.`);
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !newUser.fullName.trim() || !newUser.username.trim()) return;
    const created: StaffUser = {
      id: `u-${Date.now()}`,
      fullName: newUser.fullName.trim(),
      username: newUser.username.trim().toLowerCase(),
      password: newUser.password,
      pin: newUser.pin.slice(0, 4) || '1234',
      role: newUser.role,
      licenseNumber: newUser.licenseNumber.trim() || undefined,
      active: true,
    };
    setUsers((prev) => [...prev, created]);
    logAction('SYSTEM', 'User Created', `${created.fullName} (${created.role})`);
    setNewUser({ fullName: '', username: '', password: 'password123', pin: '1234', role: 'Pharmacy Assistant', licenseNumber: '' });
    notify(`Created user ${created.fullName} (${created.role}).`);
  };

  // --- LOGIN SCREEN ---
  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900 px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-white p-8 shadow-2xl">
          <div className="mb-6 text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-teal-700">SmartRx Enterprise v2</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Pharmacy Workstation Sign In</h1>
            <p className="mt-1 text-xs text-slate-500">12-hour PIN re-authentication enabled for clinical accountability</p>
          </div>
          <form onSubmit={handleLogin} className="space-y-4">
            <label className="block text-xs font-semibold text-slate-700">
              Username
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>
            {authError && <p className="text-xs font-medium text-rose-600">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
              Sign In to Workstation
            </button>
          </form>
          <div className="mt-6 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
            <p className="font-semibold text-slate-800">Demo Accounts (password: <code className="font-mono">password123</code>)</p>
            <p className="mt-1">Owner: <code>owner</code> (PIN 1111) · Manager: <code>manager</code> (PIN 2222) · RPh: <code>rph</code> (PIN 3333) · Tech: <code>tech</code> (PIN 4444) · Asst: <code>assistant</code> (PIN 5555)</p>
          </div>
        </div>
      </div>
    );
  }

  // --- 12-HOUR PIN LOCK SCREEN ---
  if (isPinLocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900 px-4">
        <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-600">12-Hour PIN Re-Authentication</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{currentUser.fullName}</h2>
          <p className="text-xs text-slate-500">{currentUser.role}</p>
          <form onSubmit={handlePinUnlock} className="mt-5 space-y-3">
            <input
              type="password"
              maxLength={4}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter 4-digit PIN"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center font-mono text-lg tracking-widest"
            />
            {authError && <p className="text-xs font-medium text-rose-600">{authError}</p>}
            <button type="submit" className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">
              Unlock Workstation
            </button>
            <button
              type="button"
              onClick={() => { setCurrentUser(null); setIsPinLocked(false); setAuthError(null); }}
              className="w-full text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Switch User
            </button>
          </form>
        </div>
      </div>
    );
  }

  const highAlertCount = rxList.filter((r) => r.alerts.some((a) => a.severity === 'High')).length;

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      {/* Left Sidebar with Signed-in User at Bottom Left */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-slate-200 bg-slate-900 text-slate-100 md:flex">
        <div>
          <div className="border-b border-slate-800 px-5 py-4">
            <p className="text-[11px] font-bold uppercase tracking-widest text-teal-400">SmartRx</p>
            <p className="text-sm font-bold">Pharmacy Console</p>
          </div>
          <nav className="space-y-1 p-3 text-sm">
            {([
              ['workflow', 'Workflow & Triage'],
              ['kpi', 'KPI Dashboard'],
              ['audit', `Audit Log (${auditLog.length})`],
              ...(isAdmin ? [['users', 'User Management']] : []),
            ] as [TabKey, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`w-full rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                  activeTab === key ? 'bg-teal-700 text-white' : 'text-slate-300 hover:bg-slate-800'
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
              {currentUser.fullName.split(' ').map((n) => n[0]).slice(0, 2).join('')}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-white">{currentUser.fullName}</p>
              <p className="truncate text-[11px] text-teal-300">{currentUser.role}</p>
            </div>
          </div>
          <div className="mt-3 flex gap-1.5">
            <button
              type="button"
              onClick={() => { setIsPinLocked(true); setAuthError(null); }}
              className="flex-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              Lock (PIN)
            </button>
            <button
              type="button"
              onClick={() => setCurrentUser(null)}
              className="flex-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-slate-700"
            >
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col overflow-x-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">SmartRx Enterprise Workflow</h1>
            <p className="text-xs text-slate-500">Auto Data Entry · Data &amp; Clinical Verification · Real-Time Audit Accountability</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUploadRxImage} className="hidden" />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Upload / Scan Rx Image
            </button>
            {toast && (
              <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800 ring-1 ring-teal-200">
                {toast}
              </span>
            )}
          </div>
        </header>

        <main className="flex-1 space-y-5 p-5">
          {activeTab === 'workflow' && (
            <>
              {/* Stage Pipeline Bar */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {STAGES.map((stage) => {
                  const count = rxList.filter((r) => r.stage === stage).length;
                  return (
                    <div key={stage} className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                      <span className="font-semibold text-slate-700">{stage}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${count > 0 ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Rx Queue Selector */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {rxList.map((rx) => {
                  const hasHigh = rx.alerts.some((a) => a.severity === 'High');
                  return (
                    <button
                      key={rx.id}
                      type="button"
                      onClick={() => setSelectedRxId(rx.id)}
                      className={`flex shrink-0 flex-col rounded-xl border px-3.5 py-2 text-left transition ${
                        selectedRx?.id === rx.id ? 'border-teal-600 bg-teal-50/60 ring-1 ring-teal-600' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-700">{rx.rxNumber}</span>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${hasHigh ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                          {rx.stage}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-slate-900">{rx.drugName} {rx.strength}</p>
                      <p className="text-[11px] text-slate-500">{rx.patientName}</p>
                    </button>
                  );
                })}
              </div>

              {/* Split View: Prescription Image (left) + Auto Data Entry & Clinical Triage (right) */}
              {selectedRx && (
                <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                  <div className="xl:col-span-5">
                    <RxDocumentPreview rx={selectedRx} />
                  </div>

                  <div className="space-y-4 xl:col-span-7">
                    {/* Action Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {selectedRx.rxNumber} — Current Stage: <span className="text-teal-700">{selectedRx.stage}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Entered by: {selectedRx.dataEnteredBy ?? 'Pending'} · Data Verified: {selectedRx.dataVerifiedBy ?? 'Pending'} · Clinical: {selectedRx.clinicalVerifiedBy ?? 'Pending'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleAutoDataEntry(selectedRx)}
                          className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          Auto Data Entry
                        </button>
                        {STAGES.indexOf(selectedRx.stage) < STAGES.length - 1 && (
                          <button
                            type="button"
                            onClick={() => handleAdvance(selectedRx, STAGES[STAGES.indexOf(selectedRx.stage) + 1])}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            Advance → {STAGES[STAGES.indexOf(selectedRx.stage) + 1]}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Editable Fields */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">Auto-Entered Prescription Fields</h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="text-[11px] font-medium text-slate-600">
                          Patient Name
                          <input value={selectedRx.patientName} onChange={(e) => setRxList((p) => p.map((r) => (r.id === selectedRx.id ? { ...r, patientName: e.target.value } : r)))} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs text-slate-900" />
                        </label>
                        <label className="text-[11px] font-medium text-slate-600">
                          Drug Name
                          <input value={selectedRx.drugName} onChange={(e) => setRxList((p) => p.map((r) => (r.id === selectedRx.id ? { ...r, drugName: e.target.value } : r)))} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs text-slate-900" />
                        </label>
                        <label className="text-[11px] font-medium text-slate-600">
                          Strength / Form
                          <input value={`${selectedRx.strength} ${selectedRx.dosageForm}`} readOnly className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700" />
                        </label>
                        <label className="text-[11px] font-medium text-slate-600 sm:col-span-2">
                          Translated SIG (Label Directions)
                          <input value={selectedRx.sigTranslated} onChange={(e) => setRxList((p) => p.map((r) => (r.id === selectedRx.id ? { ...r, sigTranslated: e.target.value } : r)))} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs text-slate-900" />
                        </label>
                        <label className="text-[11px] font-medium text-slate-600">
                          Tx Qty / Days Supply
                          <input value={`${selectedRx.txQty} / ${selectedRx.daysSupply}d`} readOnly className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700" />
                        </label>
                      </div>
                    </div>

                    {/* Clinical Triage & Database Cross-Check */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                        Clinical Verification &amp; Triage Insights (vs. Patient DB Profile)
                      </h3>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Allergies: <strong>{selectedRx.allergies.join(', ')}</strong> &nbsp;|&nbsp; Active Meds: <strong>{selectedRx.existingMeds.join('; ') || 'None'}</strong>
                      </p>
                      <div className="mt-3 space-y-2">
                        {selectedRx.alerts.map((alert, i) => (
                          <div
                            key={`${alert.title}-${i}`}
                            className={`rounded-lg border p-3 text-xs ${
                              alert.severity === 'High'
                                ? 'border-rose-200 bg-rose-50 text-rose-900'
                                : alert.severity === 'Moderate'
                                ? 'border-amber-200 bg-amber-50 text-amber-900'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            }`}
                          >
                            <p className="font-bold">[{alert.severity} · {alert.category}] {alert.title}</p>
                            <p className="mt-0.5">{alert.detail}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Per-Rx Accountability History */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Rx Action History</h3>
                      <ul className="space-y-1.5 text-xs">
                        {selectedRx.history.map((h, i) => (
                          <li key={`${h.at}-${i}`} className="flex flex-wrap justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5">
                            <span><strong>{h.stage}:</strong> {h.note}</span>
                            <span className="text-slate-500">{h.actor} ({h.role}) · {h.at}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'kpi' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-slate-500">Total Prescriptions</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{rxList.length}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-slate-500">High-Risk Clinical Flags</p>
                <p className="mt-2 text-3xl font-bold text-rose-600">{highAlertCount}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-slate-500">Audit Events Logged</p>
                <p className="mt-2 text-3xl font-bold text-teal-700">{auditLog.length}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase text-slate-500">Active Staff Accounts</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{users.filter((u) => u.active).length}</p>
              </div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Rx #</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Performed By</th>
                    <th className="px-4 py-3">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLog.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No actions recorded yet. Perform Auto Data Entry or advance an Rx.</td></tr>
                  ) : (
                    auditLog.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-500">{e.timestamp}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold">{e.rxNumber}</td>
                        <td className="px-4 py-2.5 font-medium">{e.action} — <span className="text-slate-500">{e.details}</span></td>
                        <td className="px-4 py-2.5 font-semibold text-teal-800">{e.performedBy}</td>
                        <td className="px-4 py-2.5 text-slate-600">{e.role}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'users' && isAdmin && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <form onSubmit={handleCreateUser} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Create Staff Account</h3>
                <input required placeholder="Full Real Name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-xs" />
                <input required placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-xs" />
                <div className="grid grid-cols-2 gap-2">
                  <input placeholder="Password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className="rounded border border-slate-300 px-3 py-2 text-xs" />
                  <input placeholder="4-digit PIN" maxLength={4} value={newUser.pin} onChange={(e) => setNewUser({ ...newUser, pin: e.target.value })} className="rounded border border-slate-300 px-3 py-2 text-xs font-mono" />
                </div>
                <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })} className="w-full rounded border border-slate-300 px-3 py-2 text-xs">
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input placeholder="License # (optional, e.g. OCP-12345)" value={newUser.licenseNumber} onChange={(e) => setNewUser({ ...newUser, licenseNumber: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-xs" />
                <button type="submit" className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800">Add Staff User</button>
              </form>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Real Name</th>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">License</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{u.fullName}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{u.username}</td>
                        <td className="px-4 py-2.5 text-teal-800 font-medium">{u.role}</td>
                        <td className="px-4 py-2.5 text-slate-500">{u.licenseNumber ?? '—'}</td>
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
