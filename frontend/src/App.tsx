import { SmartRxFooter } from './components/SmartRxFooter';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildDemoRxDataUrl, lookupHealthCanadaDpdByName, translateOntarioSig } from './utils/ontarioRx';
import { ApprovedDataCard, FillingQueueView, MedicationPhotoCard, PickupQueueView, type ApprovedRxSummary } from './components/StageWorkflowViews';
import { DataEntryForm, addTwoYearsDateInput } from './components/DataEntryForm';
import { IntakeSplitView, type IntakePatientFields, type IntakeRecordItem } from './components/IntakeSplitView';
import {
  buildSamplePrescriptions,
  DEFAULT_USERS,
  fetchDinOnlyIfExists,
  formatTxNumber,
  runClinicalEngine,
} from './data/samples';
import { translateSigShorthand } from './utils/sig';
import { evaluateTherapeuticAppropriateness } from './utils/clinicalEngine';
import { buildCounsellingTemplate, syncRxToPatientDatabase } from './utils/counsellingTemplate';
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
type NavTab =
  | 'home'
  | 'intake'
  | 'data_entry'
  | 'data_verification'
  | 'clinical_verification'
  | 'adjudication'
  | 'filling'
  | 'product_check'
  | 'pickup'
  | 'counselling'
  | 'audit'
  | 'users';
type ToastTone = 'success' | 'warn' | 'error';

const GREEN_BTN =
  'whitespace-nowrap rounded-md bg-[#1f6b5b] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#154c40] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#1f6b5b]/40 disabled:opacity-60';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#182422] p-6 text-white">
          <div className="w-full max-w-lg space-y-3 rounded-2xl border border-[#3a524d] bg-[#223330] p-6">
            <h2 className="text-base font-bold text-[#fca5a5]">SmartRx Render Recovery</h2>
            <p className="font-mono text-xs text-[#dce7e4]">{this.state.error.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className={GREEN_BTN}
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function generateTxNumber(): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  const suffix = Math.floor(10 + Math.random() * 89);
  return `TX-${rand}-${suffix}`;
}

function extractRecordFields(rx: RxRecord): Record<string, unknown> {
  return (rx.fields || {}) as unknown as Record<string, unknown>;
}


function extractHealthCardFromDemo(sourceImageUrl?: string, fields?: Record<string, unknown>): string {
  const existing = String(fields?.healthCard || fields?.healthCardNumber || fields?.hcn || fields?.ohip || '').trim();
  if (existing) return existing;
  if (!sourceImageUrl) return '';
  try {
    const decoded = decodeURIComponent(sourceImageUrl);
    const m = decoded.match(/(?:OHIP|HCN|Health\s*Card[^0-9A-Z]*)[:\s-]*([0-9]{4}-[0-9]{3}-[0-9]{3}-[A-Z]{2}|[0-9]{10}[A-Z]{0,2})/i);
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

type ExtractedRxVision = {
  patientName?: string;
  dob?: string;
  healthCard?: string;
  phone?: string;
  address?: string;
  prescriberName?: string;
  licenseNumber?: string;
  prescriberAddress?: string;
  prescriberPhone?: string;
  prescriberFax?: string;
  drugName?: string;
  din?: string;
  sigShort?: string;
  prescribedQty?: number | null;
  refills?: number | null;
  dispenseQty?: number | null;
  totalQty?: number | null;
  daysSupply?: number | null;
  interval?: string;
  serviceDate?: string;
  writtenDate?: string;
  expiryDate?: string;
};

function reconcilePrescriptionMath(raw: ExtractedRxVision) {
  const toNum = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v.replace(/[^0-9.]/g, ""));
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return null;
  };
  const prescribedQty = toNum(raw.prescribedQty);
  const refills = toNum(raw.refills);
  const dispenseQty = toNum(raw.dispenseQty) ?? (prescribedQty !== null ? prescribedQty : null);
  const explicitTotalQty = toNum(raw.totalQty);
  const computedTotalQty = prescribedQty !== null ? prescribedQty * (1 + (refills ?? 0)) : explicitTotalQty;
  const totalQty = explicitTotalQty !== null && prescribedQty === null ? explicitTotalQty : computedTotalQty;
  return { prescribedQty, refills, dispenseQty, totalQty, daysSupply: toNum(raw.daysSupply) };
}

const visionCache = new Map<string, Promise<{ data: ExtractedRxVision | null; reason?: string }>>();

async function compressImageDataUrl(dataUrl: string, maxWidth = 1024, quality = 0.72): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function extractPrescriptionWithVision(
  imageDataUrl: string
): Promise<{ data: ExtractedRxVision | null; reason?: string }> {
  if (!imageDataUrl || !imageDataUrl.startsWith("data:image/")) {
    return { data: null, reason: "No valid image data URL." };
  }
  const cacheKey = imageDataUrl.length + ":" + imageDataUrl.slice(0, 128) + ":" + imageDataUrl.slice(-128);
  const existing = visionCache.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    const compressed = await compressImageDataUrl(imageDataUrl, 1024, 0.72);
    const res = await fetch("/api/vision-rx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageDataUrl: compressed }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      data?: ExtractedRxVision;
      error?: string;
    };
    if (!res.ok || !payload?.data) {
      visionCache.delete(cacheKey);
      return { data: null, reason: payload?.error || "Vision API HTTP " + res.status };
    }
    return { data: payload.data };
  })();

  visionCache.set(cacheKey, task);
  return task;
}

async function extractPrescriptionWithVisionIndependent(
  imageDataUrl: string
): Promise<{ data: ExtractedRxVision | null; reason?: string; model?: string }> {
  if (!imageDataUrl || !imageDataUrl.startsWith("data:image/")) {
    return { data: null, reason: "No valid image data URL." };
  }
  const compressed = await compressImageDataUrl(imageDataUrl, 1024, 0.72);
  const res = await fetch("/api/vision-rx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageDataUrl: compressed, mode: "verify" }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    data?: ExtractedRxVision;
    error?: string;
    model?: string;
  };
  if (!res.ok || !payload?.data) {
    return { data: null, reason: payload?.error || "Vision verify HTTP " + res.status };
  }
  return { data: payload.data, model: payload.model };
}

function getRecordTx(rx: RxRecord): string {
  const raw = (rx as unknown as Record<string, unknown>).txNumber;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return formatTxNumber(rx);
}


const VERIFIED_DPD_DINS: Record<string, { din: string; label: string }> = {
  'atorvastatin 20mg': { din: '02310902', label: 'DPD: TEVA-ATORVASTATIN 20 MG' },
  'atorvastatin': { din: '02310902', label: 'DPD: TEVA-ATORVASTATIN 20 MG' },
  'metformin 500mg': { din: '02246820', label: 'DPD: SANDOZ METFORMIN FC 500 MG' },
  'metformin': { din: '02246820', label: 'DPD: SANDOZ METFORMIN FC 500 MG' },
  'amoxicillin 500mg': { din: '02433079', label: 'DPD: JAMP-AMOXICILLIN 500 MG' },
  'amoxicillin': { din: '02433079', label: 'DPD: JAMP-AMOXICILLIN 500 MG' },
};

const AppInner: React.FC = () => {
  const [users, setUsers] = useState<StaffUser[]>(() => {
    try {
      const saved = localStorage.getItem('smartrx_users_v8');
      return saved ? (JSON.parse(saved) as StaffUser[]) : DEFAULT_USERS;
    } catch {
      return DEFAULT_USERS;
    }
  });

  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [sessionStart, setSessionStart] = useState<number>(() => Date.now());
  const [pinLocked, setPinLocked] = useState<boolean>(false);
  const [showRoleSwitcher, setShowRoleSwitcher] = useState<boolean>(false);

  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [nowMs] = useState<number>(() => Date.now());
  
  const updateRxPromiseTime = (rxId: string, rawInput: string) => {
    const parsed = parsePromiseTime(rawInput);
    setRxList((prev) =>
      prev.map((r) =>
        r.id === rxId
          ? { ...r, promiseTimeCode: parsed.code, dueAt: parsed.dueAtIso }
          : r
      )
    );
    notify(`Promise time updated to ${parsed.code} (${parsed.label})`, 'success');
  };

  const [promiseTimeInput, setPromiseTimeInput] = useState<string>('W15');
  const [promiseTimeModal, setPromiseTimeModal] = useState<{
      open: boolean;
      mode: 'Upload' | 'Scan' | 'Demo';
      demoNum?: 1 | 2 | 3;
    }>({ open: false, mode: 'Upload' });
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [rxList, setRxList] = useState<RxRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [auditLog, setAuditLog] = useState<AuditEvent[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: ToastTone } | null>(null);
  const [pickupRecipient, setPickupRecipient] = useState('Patient (In-Person)');
  const [rxImagesById, setRxImagesById] = useState<Record<string, string>>({});
  const [counsellingNotesById, setCounsellingNotesById] = useState<
    Record<string, { status: 'Pending' | 'Accepted' | 'Declined'; notes: string }>
  >({});
  const [dpdLoadingId, setDpdLoadingId] = useState<string | null>(null);
  const [dpdStatusById, setDpdStatusById] = useState<Record<string, string>>({});
  const [declineNote, setDeclineNote] = useState<string>('');
  const [clinicalAlertsByRx, setClinicalAlertsByRx] = useState<Record<string, ReturnType<typeof evaluateTherapeuticAppropriateness>>>({});
  const [clinicalResolutionByRx, setClinicalResolutionByRx] = useState<Record<string, string>>({});
  const [verificationByRx, setVerificationByRx] = useState<
    Record<string, ReturnType<typeof verifyFieldsAgainstImage>>
  >({});
  const [dataVerifOverrideId, setDataVerifOverrideId] = useState<string | null>(null);
  const [adjudicationClearedByRx, setAdjudicationClearedByRx] = useState<Record<string, boolean>>({});
  const [adjudicationCodeByRx, setAdjudicationCodeByRx] = useState<Record<string, string>>({});

  const uploadRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const [userForm, setUserForm] = useState({
    fullName: '',
    username: '',
    pin: '7777',
    role: 'Pharmacy Assistant' as UserRole,
    licenseNumber: '',
  });

  useEffect(() => {
    try {
      localStorage.setItem('smartrx_users_v8', JSON.stringify(users));
    } catch {
      // ignore storage quota errors
    }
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
      setScannerError('Unable to access camera. Allow camera access or use Upload Rx.');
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

  const makeUniqueTxNumber = (extra: string[] = []): string => {
    const used = new Set<string>([...rxList.map(getRecordTx), ...extra]);
    let tx = generateTxNumber();
    let guard = 0;
    while (used.has(tx) && guard < 200) {
      tx = generateTxNumber();
      guard += 1;
    }
    return tx;
  };

  const handleFileIntake = (e: React.ChangeEvent<HTMLInputElement>, sourceKind: 'Upload' | 'Scan') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser) return;

    const txCode = makeUniqueTxNumber();
    const id = `img-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const parsedPromise = parsePromiseTime(promiseTimeInput);
    const sampleTruth = buildSamplePrescriptions()[0].groundTruth;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const newRx = {
        id,
        txNumber: txCode,
        sourceImageUrl: dataUrl,
        sourceLabel: `${sourceKind}: ${file.name}`,
        stage: 'Intake' as WorkflowStage,
        isAutoEntered: false,
        promiseTimeCode: parsedPromise.code,
        dueAt: parsedPromise.dueAtIso,
        patientProfile: {
          allergies: ['NKDA'],
          activeMeds: ['Clarithromycin 500 mg PO BID'],
          renalNote: 'Pending profile check',
        },
        groundTruth: { ...sampleTruth, rxNumber: txCode },
        fields: {
          ...emptyFields(),
          patientName: '',
          dob: '',
          healthCard: '',
          address: '',
          phone: '',
        },
        alerts: [],
        history: [
          {
            id: `h-${id}-0`,
            at: new Date().toLocaleTimeString(),
            stage: 'Intake' as WorkflowStage,
            action: `${sourceKind} Intake`,
            actor: currentUser.fullName,
            role: currentUser.role,
            note: `Added ${file.name} (${txCode})`,
          },
        ],
      } as unknown as RxRecord;

      setRxList((prev) => [newRx, ...prev]);
      if (dataUrl) {
        setRxImagesById((prev) => ({ ...prev, [id]: dataUrl }));
      }
      setSelectedId(id);
      recordAudit(txCode, 'Intake', `${sourceKind} Rx`, file.name);
      notify(`Queued ${file.name} (${txCode}) in Intake`, 'success');
    };
    reader.readAsDataURL(file);
  };

  const handleLoadDemoInIntake = (
    demoNum: 1 | 2 | 3,
    txNumber: string,
    imageUrl: string,
    fields: IntakePatientFields
  ) => {
    const id = `rx-demo-${Date.now()}-${demoNum}`;
    const presets = {
      1: {
        prescriberName: 'Dr. M. Chen, MD',
        licenseNumber: 'CPSO-84921',
        prescriberAddress: '210 Dundas St W, Toronto, ON',
        prescriberPhone: '',
        prescriberFax: '',
        drugName: 'Atorvastatin 20mg',
        din: '',
        sigShort: '1 tab PO BID',
        prescribedQty: 30,
        refills: 3,
        dispenseQty: 30,
        daysSupply: 15,
        interval: 'Q12H',
      },
      2: {
        prescriberName: 'Dr. S. Patel, MD',
        licenseNumber: 'CPSO-77310',
        prescriberAddress: '55 Bloor St E, Toronto, ON',
        prescriberPhone: '416-555-0198',
        prescriberFax: '416-555-0199',
        drugName: 'Metformin 500mg',
        din: '',
        sigShort: '1 tab TID AC',
        prescribedQty: 60,
        refills: 2,
        dispenseQty: 60,
        daysSupply: 20,
        interval: 'Q8H',
      },
      3: {
        prescriberName: 'Dr. R. Nair, MD',
        licenseNumber: 'CPSO-91204',
        prescriberAddress: '18 Yonge St, Toronto, ON',
        prescriberPhone: '416-555-0175',
        prescriberFax: '416-555-0176',
        drugName: 'Amoxicillin 500mg',
        din: '',
        sigShort: '1 cap Q8H',
        prescribedQty: 21,
        refills: 0,
        dispenseQty: 21,
        daysSupply: 7,
        interval: 'Q8H',
      },
    }[demoNum];

    const todayIso = new Date().toISOString().slice(0, 10);
    const expiryIso = addTwoYearsIso(todayIso);
    const demoHcn = extractHealthCardFromDemo(imageUrl, fields as unknown as Record<string, unknown>);

    const newRx = {
      id,
      txNumber,
      sourceImageUrl: imageUrl,
      sourceLabel: `Demo ${demoNum}`,
      stage: 'Intake' as WorkflowStage,
      isAutoEntered: false,
      promiseTimeCode: '',
      dueAt: parsePromiseTime(promiseTimeInput).dueAtIso,
      patientProfile: { allergies: ['NKDA'], activeMeds: [], renalNote: 'Pending profile check' },
      groundTruth: {
        ...emptyFields(),
        ...fields,
        ...presets,
        serviceDate: todayIso,
        writtenDate: todayIso,
        expiryDate: expiryIso,
        rxNumber: txNumber,
      },
      fields: {
        ...emptyFields(),
        patientName: '',
        dob: '',
        healthCard: '',
        address: '',
        phone: '',
        serviceDate: todayIso,
        writtenDate: todayIso,
        expiryDate: expiryIso,
      },
      alerts: [],
      history: [],
    } as unknown as RxRecord;

    setRxList((prev) => [newRx, ...prev]);
    setRxImagesById((prev) => ({ ...prev, [id]: imageUrl }));
    setSelectedId(id);
    recordAudit(txNumber, 'Intake', `Loaded Demo Prescription ${demoNum}`, `${txNumber} queued in Intake`);
    notify(`Loaded Demo Prescription ${demoNum} (${txNumber}) — click Auto Intake to populate`, 'success');
  };

  const handleAutoIntake = (rxId: string) => {
    const target = rxList.find((r) => r.id === rxId);
    if (!target) return;
    const imgUrl = rxImagesById[target.id] || target.sourceImageUrl || "";
    const gt = extractRecordFields({ ...target, fields: target.groundTruth } as RxRecord);
    const cur = extractRecordFields(target);
    const seededMath = reconcilePrescriptionMath(gt as ExtractedRxVision);
    const cleanStr = (v: unknown) => (typeof v === "string" ? v.trim() : "");

    const seeded: Record<string, unknown> = {
      ...cur,
      ...(cleanStr(gt.patientName) ? { patientName: cleanStr(gt.patientName) } : {}),
      ...(cleanStr(gt.dob) ? { dob: cleanStr(gt.dob) } : {}),
      ...(cleanStr(gt.healthCard) ? { healthCard: cleanStr(gt.healthCard) } : {}),
      ...(cleanStr(gt.phone) ? { phone: cleanStr(gt.phone) } : {}),
      ...(cleanStr(gt.address) ? { address: cleanStr(gt.address) } : {}),
    };

    setRxList((prev) =>
      prev.map((item) => (item.id === rxId ? ({ ...item, fields: seeded as unknown as RxFields } as unknown as RxRecord) : item))
    );

    if (!imgUrl) {
      notify("No Rx image available for Vision extraction.", "warn");
      return;
    }

    void extractPrescriptionWithVision(imgUrl).then(({ data, reason }) => {
      if (!data) {
        notify("Vision OCR skipped (" + (reason || "no key") + "); kept existing fields without guessing.", "warn");
        return;
      }
      const math = reconcilePrescriptionMath(data);
      setRxList((prev) =>
        prev.map((item) => {
          if (item.id !== rxId) return item;
          const curItem = extractRecordFields(item);
          const gtItem = extractRecordFields({ ...item, fields: item.groundTruth } as RxRecord);
          const fullExtracted: Record<string, unknown> = {
            ...gtItem,
            ...(cleanStr(data.patientName) ? { patientName: cleanStr(data.patientName) } : {}),
            ...(cleanStr(data.dob) ? { dob: cleanStr(data.dob) } : {}),
            ...(cleanStr(data.healthCard) ? { healthCard: cleanStr(data.healthCard) } : {}),
            ...(cleanStr(data.phone) ? { phone: cleanStr(data.phone) } : {}),
            ...(cleanStr(data.address) ? { address: cleanStr(data.address) } : {}),
            ...(cleanStr(data.prescriberName) ? { prescriberName: cleanStr(data.prescriberName) } : {}),
            ...(cleanStr(data.licenseNumber) ? { licenseNumber: cleanStr(data.licenseNumber) } : {}),
            ...(cleanStr(data.prescriberAddress) ? { prescriberAddress: cleanStr(data.prescriberAddress) } : {}),
            ...(cleanStr(data.prescriberPhone) ? { prescriberPhone: cleanStr(data.prescriberPhone) } : {}),
            ...(cleanStr(data.prescriberFax) ? { prescriberFax: cleanStr(data.prescriberFax) } : {}),
            ...(cleanStr(data.drugName) ? { drugName: cleanStr(data.drugName) } : {}),
            ...(cleanStr(data.din) ? { din: cleanStr(data.din) } : {}),
            ...(cleanStr(data.sigShort) ? { sigShort: cleanStr(data.sigShort) } : {}),
            ...(math.prescribedQty !== null ? { prescribedQty: math.prescribedQty } : {}),
            ...(math.refills !== null ? { refills: math.refills } : {}),
            ...(math.dispenseQty !== null ? { dispenseQty: math.dispenseQty } : {}),
            ...(math.totalQty !== null ? { totalQty: math.totalQty } : {}),
            ...(math.daysSupply !== null ? { daysSupply: math.daysSupply } : {}),
            ...(cleanStr(data.interval) ? { interval: cleanStr(data.interval) } : {}),
          };
          const normAddr = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          const clinicNorm = normAddr(fullExtracted.prescriberAddress || gtItem.prescriberAddress || curItem.prescriberAddress);
          const candidatePatAddr = cleanStr(data.address);
          const candidateNorm = normAddr(candidatePatAddr);
          const isClinicLeak = Boolean(candidateNorm && clinicNorm && (candidateNorm === clinicNorm || clinicNorm.includes(candidateNorm) || candidateNorm.includes(clinicNorm)));
          const intakeOnly: Record<string, unknown> = {
            ...curItem,
            ...(cleanStr(data.patientName) ? { patientName: cleanStr(data.patientName) } : {}),
            ...(cleanStr(data.dob) ? { dob: cleanStr(data.dob) } : {}),
            ...(cleanStr(data.healthCard) ? { healthCard: cleanStr(data.healthCard) } : {}),
            ...(cleanStr(data.phone) ? { phone: cleanStr(data.phone) } : {}),
            ...(candidatePatAddr && !isClinicLeak ? { address: candidatePatAddr } : { address: "" }),
          };
          return {
            ...item,
            groundTruth: fullExtracted as unknown as RxFields,
            fields: intakeOnly as unknown as RxFields,
          };
        })
      );
      notify("Vision Rx extraction complete.", "success");
    });
  };
  const moveStage = (rx: RxRecord, target: WorkflowStage, actionLabel: string) => {
    if (!currentUser) return;
    if (!allowedStages.includes(target)) {
      notify(`Restricted: ${currentUser.role} cannot access ${target}`, 'error');
      return;
    }

    if (target === 'Adjudication' && !isPharmacist && rx.alerts?.some((a) => a.severity === 'High')) {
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
              history: [
                {
                  id: `h-${Date.now()}`,
                  at: now,
                  stage: target,
                  action: actionLabel,
                  actor: currentUser.fullName,
                  role: currentUser.role,
                  note: `Moved to ${target}`,
                },
                ...(item.history || []),
              ],
            }
          : item
      )
    );
    recordAudit(getRecordTx(rx), target, actionLabel, `Moved to ${target}`);
    notify(`${actionLabel} — moved to ${target}`, 'success');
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
                ...(item.history || []),
              ],
            }
          : item
      )
    );
    recordAudit(getRecordTx(rx), 'Pickup', 'Dispensed', pickupRecipient);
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
                  <p className="text-[11px] text-[#5c6d67]">
                    {u.role} · user: <span className="font-mono">{u.username}</span>
                  </p>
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
          <p className="mt-1 text-[11px] text-[#5c6d67]">
            Demo PIN: <span className="font-mono font-bold">{currentUser.pin}</span>
          </p>
          <form onSubmit={handlePinUnlock} className="mt-4 space-y-3">
            <input
              type="password"
              maxLength={4}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="4-digit PIN"
              className="w-full rounded-lg border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]"
            />
            {authError && <p className="text-xs font-semibold text-[#b91c1c]">{authError}</p>}
            <button type="submit" className={`w-full py-2.5 text-sm ${GREEN_BTN}`}>
              Unlock
            </button>
          </form>
        </div>
      </div>
    );
  }

  const pickupQueue = rxList.filter((r) => r.stage === 'Pickup');
  const toastStyles =
    toast?.tone === 'error'
      ? 'border-[#7f1d1d] bg-[#b91c1c] text-white'
      : toast?.tone === 'warn'
      ? 'border-[#78350f] bg-[#b45309] text-white'
      : 'border-[#114237] bg-[#15803d] text-white';

  const intakeItems: IntakeRecordItem[] = rxList
    .filter((r) => r.stage === 'Intake')
    .map((r) => {
      const f = extractRecordFields(r);
      const imageUrl =
        rxImagesById[r.id] ||
        r.sourceImageUrl ||
        String((r as unknown as Record<string, unknown>).imageDataUrl || '');
      return {
        id: r.id,
        txNumber: getRecordTx(r),
        promiseCode: r.promiseTimeCode || String((r as unknown as Record<string, unknown>).promiseCode || 'W15'),
        sourceName: r.sourceLabel,
        imageUrl,
        fields: {
          patientName: String(f.patientName || ''),
          dob: String(f.dob || ''),
          healthCard: String(f.healthCard || ''),
          address: String(f.address || ''),
          phone: String(f.phone || ''),
        },
      };
    });

  return (
    <div className="flex min-h-screen w-full max-w-none flex-col bg-[#eaf0ed] text-[#182422]">
      <input
        ref={uploadRef}
        id="rx-upload-input"
        type="file"
        accept="image/*"
        onChange={(e) => handleFileIntake(e, 'Upload')}
        className="hidden"
      />

      <header className="sticky top-0 z-30 flex w-full flex-col gap-1.5 border-b border-[#2b3e3a] bg-[#182422] px-3 py-2 text-[#e5ece8]">
        <div className="whitespace-nowrap text-xs">
          <span className="font-bold text-white">SmartRx v2</span>
          <span className="ml-2 text-[#98cfc4]">
            {currentUser.fullName} · {currentUser.role}
          </span>
        </div>
        <div className="flex w-full items-center justify-between gap-2 overflow-x-auto whitespace-nowrap">
          <nav className="flex flex-1 items-center justify-between gap-1.5">
            {(
              [
                ['home', 'Home'],
                ['intake', 'Intake'],
                ['data_entry', 'Data Entry'],
                ['adjudication', 'Adjudication'],
                ['data_verification', 'Data Verification'],
                ['clinical_verification', 'Clinical Verification'],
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
                className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold transition ${
                  activeTab === id ? 'bg-[#1f6b5b] text-white' : 'text-[#c0ceca] hover:bg-[#243532] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="flex flex-1 items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setShowRoleSwitcher((v) => !v)}
              className="shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold text-[#c0ceca] transition hover:bg-[#243532] hover:text-white"
            >
              Switch Role
            </button>
            <button
              type="button"
              onClick={() => setPinLocked(true)}
              className="shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold text-[#c0ceca] transition hover:bg-[#243532] hover:text-white"
            >
              PIN Lock
            </button>
          </div>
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
        {activeTab === 'home' && (
          <HomeDashboard
            rxList={rxList}
            auditCount={auditLog.length}
            nowMs={nowMs}
            onSelectRx={(rxId) => {
              const rx = rxList.find((r) => r.id === rxId);
              setSelectedId(rxId);
              const stageToTab: Record<string, NavTab> = {
                'Intake': 'intake',
                'Data Entry': 'data_entry',
                'Adjudication': 'adjudication',
                'Data Verification': 'data_verification',
                'Clinical Verification': 'clinical_verification',
                'Filling': 'filling',
                'Product Check': 'product_check',
                'Pickup': 'pickup',
                'Counselling': 'counselling',
              };
              setActiveTab(rx ? (stageToTab[rx.stage] ?? 'intake') : 'intake');
            }}
            onOpenStage={(stage) => {
              const match = rxList.find((r) => r.stage === stage);
              if (match) setSelectedId(match.id);
              const stageToTab: Record<string, NavTab> = {
                'Intake': 'intake',
                'Data Entry': 'data_entry',
                'Adjudication': 'adjudication',
                'Data Verification': 'data_verification',
                'Clinical Verification': 'clinical_verification',
                'Filling': 'filling',
                'Product Check': 'product_check',
                'Pickup': 'pickup',
                'Counselling': 'counselling',
              };
              setActiveTab(stageToTab[stage] ?? 'intake');
            }}
            onUploadClick={() => setPromiseTimeModal({ mode: 'Upload', open: true })}
          />
        )}

        {activeTab === 'intake' && (
          <IntakeSplitView
            items={intakeItems}
            selectedId={selectedId}
            onSelect={(id) => setSelectedId(id)}
            onUploadClick={() => uploadRef.current?.click()}
            onScanClick={openScanner}
            onLoadDemo={handleLoadDemoInIntake}
                onUpdatePromiseTime={updateRxPromiseTime}
            onUpdateField={(id, key, value) => {
              setRxList((prev) =>
                prev.map((r) =>
                  r.id === id
                    ? ({ ...r, fields: { ...extractRecordFields(r), [key]: value } } as unknown as RxRecord)
                    : r
                )
              );
            }}
            onAutoIntake={handleAutoIntake}
            onSubmitToDataEntry={(id) => {
              const targetRx = rxList.find((r) => r.id === id);
              if (!targetRx) return;
              moveStage(targetRx, 'Data Entry', 'Submitted from Intake');
              setSelectedId(id);
              setActiveTab('data_entry');
            }}
          />
        )}

        {(
          [
            'data_entry',
            'data_verification',
            'clinical_verification',
            'adjudication',
            'filling',
            'product_check',
            'pickup',
            'counselling',
          ] as NavTab[]
        ).includes(activeTab) &&
          (() => {
            const STAGE_CONFIG: Record<
              string,
              { stage: WorkflowStage; title: string; nextTab?: NavTab; nextStage?: WorkflowStage; nextLabel?: string }
            > = {
              data_entry: {
                stage: 'Data Entry',
                title: 'Data Entry',
                nextTab: 'adjudication',
                nextStage: 'Adjudication',
                nextLabel: 'Submit to Adjudication',
              },
              adjudication: {
                stage: 'Adjudication',
                title: 'Adjudication',
                nextTab: 'data_verification',
                nextStage: 'Data Verification',
                nextLabel: 'Submit to Data Verification',
              },
              data_verification: {
                stage: 'Data Verification',
                title: 'Data Verification',
                nextTab: 'clinical_verification',
                nextStage: 'Clinical Verification',
                nextLabel: 'Submit to Clinical Verification',
              },
              clinical_verification: {
                stage: 'Clinical Verification',
                title: 'Clinical Verification',
                nextTab: 'filling',
                nextStage: 'Filling',
                nextLabel: 'Submit to Filling',
              },
              filling: {
                stage: 'Filling',
                title: 'Filling',
                nextTab: 'product_check',
                nextStage: 'Product Check',
                nextLabel: 'Submit to Product Check',
              },
              product_check: {
                stage: 'Product Check',
                title: 'Product Check',
                nextTab: 'pickup',
                nextStage: 'Pickup',
                nextLabel: 'Submit to Pickup',
              },
              pickup: {
                stage: 'Pickup',
                title: 'Pickup',
                nextTab: 'counselling',
                nextStage: 'Counselling',
                nextLabel: 'Submit to Counselling',
              },
              counselling: { stage: 'Counselling', title: 'Counselling' },
            };

            const cfg = STAGE_CONFIG[activeTab];
            const stageItems = rxList.filter((r) => r.stage === cfg.stage);
            const current = stageItems.find((r) => r.id === selectedId) ?? stageItems[0] ?? null;
            const f = current ? extractRecordFields(current) : {};
            const prescribedQty = Number(f.prescribedQty ?? f.quantity ?? 0) || 0;
            const refills = Number(f.refills ?? 0) || 0;
            const totalQty = prescribedQty + prescribedQty * refills;
            const sigInfo = translateOntarioSig(String(f.sigShort || f.sig || ''));
            const imageSrc = current
              ? rxImagesById[current.id] ||
                current.sourceImageUrl ||
                String((current as unknown as Record<string, unknown>).imageDataUrl || '')
              : '';
            const cState = current
              ? counsellingNotesById[current.id] || { status: 'Pending' as const, notes: '' }
              : { status: 'Pending' as const, notes: '' };

            const updateField = (key: string, value: string | number) => {
              if (!current) return;
              setRxList((prev) =>
                prev.map((r) =>
                  r.id === current.id
                    ? ({ ...r, fields: { ...extractRecordFields(r), [key]: value } } as unknown as RxRecord)
                    : r
                )
              );
            };

            const handleDpdLookup = async (overrideName?: string) => {
              if (!current) return;
              const name = String(overrideName ?? f.drugName ?? '').trim();
              const key = name.toLowerCase();
              const matched =
                VERIFIED_DPD_DINS[key] ||
                Object.entries(VERIFIED_DPD_DINS).find(([k]) => key.includes(k))?.[1];
              if (matched) {
                updateField('din', matched.din);
                setDpdStatusById((prev) => ({ ...prev, [current.id]: matched.label }));
                return;
              }
              if (!name) return;
              setDpdLoadingId(current.id);
              const fallbackDin = await fetchDinOnlyIfExists(name, String(f.din || ''));
              const hit = await lookupHealthCanadaDpdByName(name);
              setDpdLoadingId(null);
              const din = hit?.din || fallbackDin;
              if (din) {
                updateField('din', din);
                setDpdStatusById((prev) => ({
                  ...prev,
                  [current.id]: hit ? `DPD: ${hit.brandName} (${hit.status})` : 'Verified DIN',
                }));
              }
            };

            
            const toApprovedSummary = (rx: RxRecord): ApprovedRxSummary => {
              const rf = extractRecordFields(rx);
              const sigStr = String(rf.sigShort || rf.sig || '');
              const pQty = Number(rf.prescribedQty ?? rf.quantity ?? 0) || 0;
              return {
                id: rx.id,
                txNumber: getRecordTx(rx),
                patientName: String(rf.patientName || ''),
                dob: String(rf.dob || ''),
                healthCard: String(rf.healthCard || ''),
                drugName: String(rf.drugName || ''),
                din: String(rf.din || ''),
                sigShort: sigStr,
                sigTranslated: translateOntarioSig(sigStr).translated || String(rf.sigTranslated || ''),
                prescribedQty: pQty,
                refills: Number(rf.refills ?? 0) || 0,
                dispenseQty: Number(rf.dispenseQty ?? pQty) || 0,
                daysSupply: Number(rf.daysSupply ?? 0) || 0,
                interval: String(rf.interval || ''),
                prescriberName: String(rf.prescriberName || ''),
                licenseNumber: String(rf.licenseNumber || ''),
                serviceDate: String(rf.serviceDate || ''),
                writtenDate: String(rf.writtenDate || ''),
                expiryDate: String(rf.expiryDate || ''),
              };
            };

            const declineToPrevStage = (rx: RxRecord) => {
              const idx = WORKFLOW_STAGES.indexOf(rx.stage);
              const prevStage = idx > 0 ? WORKFLOW_STAGES[idx - 1] : 'Intake';
              const prevTabMap: Record<WorkflowStage, NavTab> = {
                Intake: 'intake',
                'Data Entry': 'data_entry',
                'Data Verification': 'data_verification',
                'Clinical Verification': 'clinical_verification',
                Adjudication: 'adjudication',
                Filling: 'filling',
                'Product Check': 'product_check',
                Pickup: 'pickup',
                Counselling: 'counselling',
              };
              const reason = declineNote.trim() || `Declined at ${rx.stage}`;
              setDeclineNote('');
              moveStage(rx, prevStage, `Declined (${reason})`);
              setSelectedId(rx.id);
              setActiveTab(prevTabMap[prevStage]);
            };

            if (cfg.stage === 'Filling') {
              return (
                <FillingQueueView
                  items={stageItems.map((item) => {
                    const rf = extractRecordFields(item);
                    return {
                      id: item.id,
                      txNumber: getRecordTx(item),
                      drugName: String(rf.drugName || 'Medication'),
                      patientName: String(rf.patientName || 'Patient'),
                    };
                  })}
                  onConfirmFill={(id) => {
                    const targetRx = rxList.find((r) => r.id === id);
                    if (!targetRx) return;
                    moveStage(targetRx, 'Product Check', 'Fill Confirmed');
                    setSelectedId(id);
                    setActiveTab('product_check');
                  }}
                />
              );
            }

            if (cfg.stage === 'Pickup') {
              return (
                <PickupQueueView
                  items={stageItems.map((item) => {
                    const rf = extractRecordFields(item);
                    return {
                      id: item.id,
                      txNumber: getRecordTx(item),
                      drugName: String(rf.drugName || 'Medication'),
                      patientName: String(rf.patientName || 'Patient'),
                    };
                  })}
                  onPickup={(id) => {
                    const targetRx = rxList.find((r) => r.id === id);
                    if (!targetRx) return;
                    handleCompletePickup(targetRx);
                    moveStage(targetRx, 'Counselling', 'Picked Up ? Counselling');
                    setSelectedId(id);
                    setActiveTab('counselling');
                  }}
                />
              );
            }

            const isReviewStage =
              cfg.stage === 'Data Verification' ||
              cfg.stage === 'Clinical Verification' ||
              cfg.stage === 'Product Check';

            return (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#cfd9d4] bg-white p-4">
                  <div>
                    <h2 className="text-base font-bold text-[#182422]">{cfg.title}</h2>
                    <p className="text-xs text-[#5c6d67]">
                      {stageItems.length} prescription(s) in {cfg.stage}
                    </p>
                  </div>
                </div>

                {stageItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#b8c7c0] bg-white p-8 text-center text-xs text-[#5c6d67]">
                    No prescriptions in {cfg.stage}.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 lg:[grid-template-columns:40%_minmax(0,60%)]">
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {stageItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedId(item.id)}
                            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold ${
                              current?.id === item.id
                                ? 'border-[#1f6b5b] bg-[#e6f3ee] text-[#182422]'
                                : 'border-[#cfd9d4] bg-white text-[#5c6d67]'
                            }`}
                          >
                            {getRecordTx(item)}
                          </button>
                        ))}
                      </div>
                      {current && cfg.stage === 'Product Check' ? (
                        <MedicationPhotoCard
                          drugName={String(f.drugName || '')}
                          din={String(f.din || '')}
                        />
                      ) : (
                        <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-white p-3">
                          {imageSrc ? (
                            <img
                              src={imageSrc}
                              alt="Prescription source"
                              className="max-h-[680px] w-full rounded-lg bg-[#f8faf9] object-contain"
                            />
                          ) : (
                            <div className="flex h-80 items-center justify-center p-6 text-center text-xs text-[#5c6d67]">
                              Source Rx image preview unavailable for this record.
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-4">
                      {current && cfg.stage === 'Product Check' && (
                        <>
                          <ApprovedDataCard summary={toApprovedSummary(current)} />
                          <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-[#cfd9d4] bg-white p-3">
                            <input
                              value={declineNote}
                              onChange={(e) => setDeclineNote(e.target.value)}
                              placeholder="Reason if declining..."
                              className="rounded border border-[#c6d1cb] px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => declineToPrevStage(current)}
                              className="rounded-lg bg-[#b91c1c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#991b1b]"
                            >
                              Decline
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                moveStage(current, 'Pickup', 'Product Check Accepted');
                                setSelectedId(current.id);
                                setActiveTab('pickup');
                              }}
                              className={GREEN_BTN}
                            >
                              Accept
                            </button>
                          </div>
                        </>
                      )}

                      {current && cfg.stage === 'Counselling' && (
                        <div className="space-y-3">
                          {(() => {
                            const tpl = buildCounsellingTemplate(current, rxList);
                            const currentDecision = cState.status;
                            const currentNotes = cState.notes || '';
                            const appendNote = (line: string) =>
                              setCounsellingNotesById((p) => {
                                const prev = p[current.id] || { status: 'Accepted' as const, notes: '' };
                                const next = prev.notes
                                  ? (prev.notes.includes(line) ? prev.notes : `${prev.notes}; ${line}`)
                                  : line;
                                return { ...p, [current.id]: { status: 'Accepted', notes: next } };
                              });
                            
                              return (
                              <>
                                <div className="space-y-2.5 rounded-xl border border-[#cfd9d4] bg-white p-4 text-xs">
                                  <div className="flex items-start justify-between gap-2 border-b border-[#e3eae6] pb-2">
                                    <div>
                                      <p className="font-bold text-[#182422]">Counselling Template (Rx + Profile)</p>
                                      <p className="text-[11px] text-[#5c6d67]">{tpl.patientSummary}</p>
                                      <p className="text-[11px] text-[#5c6d67]">Prior Meds: {tpl.priorMedSummary}</p>
                                    </div>
                                    <span className="shrink-0 rounded bg-[#e6f3ee] px-2 py-0.5 font-mono font-bold text-[#1f6b5b]">
                                      {getRecordTx(current)}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {tpl.prompts.map((item) => (
                                      <button
                                        key={item.label}
                                        type="button"
                                        onClick={() => appendNote(item.note)}
                                        className="rounded-full border border-[#cfd9d4] bg-[#f8faf9] px-2.5 py-1 text-[11px] font-medium text-[#182422] hover:bg-[#e6f3ee]"
                                      >
                                        + {item.label}
                                      </button>
                                    ))}
                                    <button
                                      type="button"
                                      onClick={() => appendNote(tpl.prompts.map((p) => p.note).join('; '))}
                                      className="rounded-full border border-[#1f6b5b] bg-[#e6f3ee] px-2.5 py-1 text-[11px] font-semibold text-[#1f6b5b] hover:bg-[#d4ebe2]"
                                    >
                                      Insert All Notes
                                    </button>
                                  </div>
                                </div>
                                <div className="space-y-3 rounded-xl border border-[#cfd9d4] bg-white p-4 text-xs">
                                  <div className="flex items-center justify-between">
                                    <p className="font-bold text-[#182422]">Pharmacist Counselling Decision</p>
                                    <span className="text-[11px] text-[#5c6d67]">
                                      {currentDecision === 'Accepted'
                                        ? 'Accepted ? notes required'
                                        : currentDecision === 'Declined'
                                          ? 'Declined ? ready to submit'
                                          : 'Select Accept or Decline first'}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCounsellingNotesById((p) => ({
                                          ...p,
                                          [current.id]: { status: 'Accepted', notes: p[current.id]?.notes || '' },
                                        }))
                                      }
                                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                                        currentDecision === 'Accepted'
                                          ? 'bg-[#1f6b5b] text-white'
                                          : 'border border-[#cfd9d4] bg-white text-[#182422]'
                                      }`}
                                    >
                                      Accept Counselling
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCounsellingNotesById((p) => ({
                                          ...p,
                                          [current.id]: { status: 'Declined', notes: p[current.id]?.notes || '' },
                                        }))
                                      }
                                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                                        currentDecision === 'Declined'
                                          ? 'bg-rose-700 text-white'
                                          : 'border border-[#cfd9d4] bg-white text-[#182422]'
                                      }`}
                                    >
                                      Decline Counselling
                                    </button>
                                  </div>
                                  {currentDecision === 'Accepted' && (
                                    <textarea
                                      rows={4}
                                      value={currentNotes}
                                      onChange={(e) =>
                                        setCounsellingNotesById((p) => ({
                                          ...p,
                                          [current.id]: { status: 'Accepted', notes: e.target.value },
                                        }))
                                      }
                                      placeholder="Enter pharmacist counselling notes (required)..."
                                      className="w-full rounded border border-[#c6d1cb] bg-[#f8faf9] p-2.5"
                                    />
                                  )}
                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (currentDecision !== 'Accepted' && currentDecision !== 'Declined') {
                                          notify('Select Accept Counselling or Decline Counselling before submitting.', 'error');
                                          return;
                                        }
                                        if (currentDecision === 'Accepted' && !currentNotes.trim()) {
                                          notify('Enter pharmacist counselling notes before submitting accepted counselling.', 'error');
                                          return;
                                        }
                                        const msg =
                                          currentDecision === 'Accepted'
                                            ? `Patient counselled (${getRecordTx(current)})`
                                            : `Patient declined counselling (${getRecordTx(current)})`;
                                        syncRxToPatientDatabase(current);
                                        recordAudit(
                                          getRecordTx(current),
                                          'Counselling',
                                          currentDecision === 'Accepted' ? 'Patient Counselled' : 'Patient Declined Counselling',
                                          currentNotes.trim() || 'Declined by patient'
                                        );
                                        setRxList((prev) => prev.filter((r) => r.id !== current.id));
                                        setSelectedId(null);
                                        notify(`${msg} ? removed from Counselling queue`, 'success');
                                        setActiveTab('home');
                                      }}
                                      className={GREEN_BTN}
                                    >
                                      Submit Counselling
                                    </button>
                                  </div>
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      )}

                      {current && cfg.stage !== 'Product Check' && cfg.stage !== 'Counselling' && (
                        <>
                                                    {current && cfg.stage === 'Adjudication' && (
                            <div className="space-y-2.5 rounded-xl border border-[#cfd9d4] bg-white p-4 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="font-bold text-[#182422]">Third-Party Adjudication Gate</p>
                                  <p className="text-[11px] text-[#5c6d67]">
                                    Confirm plan/ID accuracy and click Clear Adjudication before submitting to Data Verification.
                                  </p>
                                </div>
                                <span
                                  className={
                                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold ' +
                                    (adjudicationClearedByRx[current.id]
                                      ? 'bg-emerald-100 text-emerald-900'
                                      : 'bg-amber-100 text-amber-900')
                                  }
                                >
                                  {adjudicationClearedByRx[current.id] ? 'Cleared' : 'Pending Clearance'}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={adjudicationCodeByRx[current.id] || ''}
                                  onChange={(e) =>
                                    setAdjudicationCodeByRx((prev) => ({ ...prev, [current.id]: e.target.value }))
                                  }
                                  placeholder="Optional intervention / note code (e.g. DA, MC, 09)"
                                  className="min-w-[240px] flex-1 rounded border border-[#c6d1cb] bg-[#f8faf9] px-2.5 py-1.5 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextCleared = !adjudicationClearedByRx[current.id];
                                    setAdjudicationClearedByRx((prev) => ({ ...prev, [current.id]: nextCleared }));
                                    if (nextCleared) {
                                      const code = (adjudicationCodeByRx[current.id] || '').trim();
                                      recordAudit(
                                        getRecordTx(current),
                                        'Adjudication',
                                        'Adjudication Cleared',
                                        code ? 'Code/note: ' + code : 'Cleared for Data Verification'
                                      );
                                      notify('Adjudication cleared — you can now submit to Data Verification.', 'success');
                                    }
                                  }}
                                  className={GREEN_BTN}
                                >
                                  {adjudicationClearedByRx[current.id] ? 'Adjudication Cleared' : 'Clear Adjudication'}
                                </button>
                              </div>
                            </div>
                          )}

                          <DataEntryForm
                            txNumber={getRecordTx(current)}
                            stageLabel={cfg.title}
                            showActionButton={
                              cfg.stage === 'Data Entry' ||
                              cfg.stage === 'Data Verification' ||
                              cfg.stage === 'Clinical Verification'
                            }
                            actionLabel={
                              cfg.stage === 'Data Verification'
                                ? 'Auto Data Verification'
                                : cfg.stage === 'Clinical Verification'
                                ? 'Auto Clinical Verification'
                                : 'Auto Data Entry'
                            }
                            fields={{
                              patientName: String(f.patientName || ''),
                              dob: String(f.dob || ''),
                              healthCard: String(f.healthCard || ''),
                              address: String(f.address || ''),
                              phone: String(f.phone || ''),
                              prescriberName: String(f.prescriberName || ''),
                              licenseNumber: String(f.licenseNumber || ''),
                              prescriberAddress: String(f.prescriberAddress || ''),
                              prescriberPhone: String(f.prescriberPhone || ''),
                              prescriberFax: String(f.prescriberFax || ''),
                              drugName: String(f.drugName || ''),
                              din: String(f.din || ''),
                              sigShort: String(f.sigShort || ''),
                              prescribedQty,
                              refills,
                              dispenseQty: Number(f.dispenseQty) || prescribedQty,
                              daysSupply: Number(f.daysSupply) || 0,
                              interval: String(f.interval || ''),
                              serviceDate: String(f.serviceDate || new Date().toISOString().slice(0, 10)),
                              writtenDate: String(f.writtenDate || new Date().toISOString().slice(0, 10)),
                              expiryDate: String(
                                f.expiryDate ||
                                  addTwoYearsDateInput(String(f.serviceDate || new Date().toISOString().slice(0, 10)))
                              ),
                            }}
                            dpdLoading={dpdLoadingId === current.id}
                            dpdStatus={dpdStatusById[current.id]}
                            onChange={(key, value) => updateField(key, value)}
                            onLookupDpd={() => { void handleDpdLookup(); }}
                            onAutoAction={async () => {
                              if (cfg.stage === 'Data Verification') {
                                const rawReport = verifyFieldsAgainstImage(current.fields, current.groundTruth);
                                const normText = (v: unknown) =>
                                  String(v ?? '')
                                    .trim()
                                    .toLowerCase()
                                    .replace(/\b(days?|day|mg|mcg|ml|tablets?|capsules?|tabs?|caps?)\b/g, '')
                                    .replace(/[^a-z0-9]+/g, ' ')
                                    .trim();
                                const normNum = (v: unknown): number | null => {
                                  const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
                                  if (!m) return null;
                                  const n = Number(m[0]);
                                  return Number.isFinite(n) ? n : null;
                                };

                                const gtRaw = ((current.groundTruth || {}) as unknown) as Record<string, unknown>;
                                const gtFields = (extractRecordFields({ ...current, fields: current.groundTruth } as RxRecord) as unknown) as Record<string, unknown>;
                                const curFields = (extractRecordFields(current) as unknown) as Record<string, unknown>;
                                const imgUrl = rxImagesById[current.id] || current.sourceImageUrl || '';

                                notify('Running independent second-pass Vision audit + deterministic checks...', 'success');
                                const indepRes: { data: ExtractedRxVision | null; reason?: string; model?: string } = imgUrl
                                  ? await extractPrescriptionWithVisionIndependent(imgUrl).catch(() => ({
                                      data: null,
                                      reason: 'Network error during independent audit',
                                    }))
                                  : { data: null, reason: 'No source image available' };

                                const freshOcr = ((indepRes?.data || {}) as unknown) as Record<string, unknown>;
                                const hasFreshOcr = Boolean(indepRes?.data);

                                const pickFreshExpected = (keys: string[]) => {
                                  for (const k of keys) {
                                    const v = hasFreshOcr ? (freshOcr[k] ?? gtRaw[k] ?? gtFields[k]) : (gtRaw[k] ?? gtFields[k]);
                                    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
                                  }
                                  return '';
                                };
                                const pickIntakeSnapshot = (keys: string[]) => {
                                  for (const k of keys) {
                                    const v = gtRaw[k] ?? gtFields[k];
                                    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
                                  }
                                  return '';
                                };

                                const checks: Array<{
                                  keys: string[];
                                  label: string;
                                  actual: string;
                                  numeric?: boolean;
                                }> = [
                                  { keys: ['patientName'], label: 'Patient Name', actual: String(curFields.patientName || '') },
                                  { keys: ['dob'], label: 'DOB', actual: String(curFields.dob || '') },
                                  { keys: ['healthCard'], label: 'Health Card / HCN', actual: String(curFields.healthCard || '') },
                                  { keys: ['address'], label: 'Patient Address', actual: String(curFields.address || '') },
                                  { keys: ['prescriberName'], label: 'Prescriber Name', actual: String(curFields.prescriberName || '') },
                                  { keys: ['licenseNumber'], label: 'License #', actual: String(curFields.licenseNumber || '') },
                                  { keys: ['prescriberAddress'], label: 'Prescriber Address', actual: String(curFields.prescriberAddress || '') },
                                  { keys: ['prescriberPhone'], label: 'Prescriber Phone', actual: String(curFields.prescriberPhone || '') },
                                  { keys: ['prescriberFax'], label: 'Prescriber Fax', actual: String(curFields.prescriberFax || '') },
                                  { keys: ['drugName'], label: 'Medication Name', actual: String(curFields.drugName || '') },
                                  { keys: ['sigShort'], label: 'SIG Shorthand', actual: String(curFields.sigShort || '') },
                                  { keys: ['prescribedQty'], label: 'Prescribed Qty', actual: String(curFields.prescribedQty ?? ''), numeric: true },
                                  { keys: ['refills'], label: 'Refills', actual: String(curFields.refills ?? ''), numeric: true },
                                  { keys: ['dispenseQty'], label: 'Tx / Dispense Qty', actual: String(curFields.dispenseQty ?? ''), numeric: true },
                                  { keys: ['totalQty'], label: 'Total Qty', actual: String(curFields.totalQty ?? '').trim() || String(prescribedQty + prescribedQty * refills), numeric: true },
                                  { keys: ['daysSupply'], label: 'Days Supply', actual: String(curFields.daysSupply ?? ''), numeric: true },
                                  { keys: ['interval'], label: 'Interval', actual: String(curFields.interval || '') },
                                ];

                                const clinicAddr = String(f.prescriberAddress || '').trim().toLowerCase();
                                const details: Array<{ label: string; entered: string; expected: string }> = [];

                                for (const c of checks) {
                                  const expected = pickFreshExpected(c.keys);
                                  if (!expected) continue;
                                  if (c.label.toLowerCase().includes('address') && clinicAddr && expected.trim().toLowerCase() === clinicAddr) {
                                    continue;
                                  }
                                  const actualNum = normNum(c.actual);
                                  const expectedNum = normNum(expected);
                                  const matchesAudit = c.numeric
                                    ? actualNum !== null && expectedNum !== null && actualNum === expectedNum
                                    : normText(c.actual) === normText(expected);

                                  if (!matchesAudit) {
                                    const intakeSnap = pickIntakeSnapshot(c.keys);
                                    const differsFromIntake = Boolean(
                                      intakeSnap &&
                                        (c.numeric
                                          ? normNum(c.actual) !== normNum(intakeSnap)
                                          : normText(c.actual) !== normText(intakeSnap))
                                    );
                                    const tag = hasFreshOcr
                                      ? differsFromIntake
                                        ? '[MANUAL_EDIT_VS_INTAKE]'
                                        : '[WRONG_IMAGE_OR_OCR_MISMATCH]'
                                      : '[INTAKE_DIFF_ONLY]';
                                    details.push({
                                      label: `${c.label} ${tag}`,
                                      entered: c.actual || '(blank)',
                                      expected,
                                    });
                                  }
                                }

                                // Deterministic math, cap, date & Ontario format checks (advisory flags)
                                const pQtyNum = normNum(curFields.prescribedQty);
                                const dQtyNum = normNum(curFields.dispenseQty);
                                const refNum = normNum(curFields.refills) ?? 0;
                                const daysNum = normNum(curFields.daysSupply);
                                const totActualNum = normNum(String(curFields.totalQty ?? '').trim() || String(prescribedQty + prescribedQty * refills));

                                if (pQtyNum !== null && dQtyNum !== null && dQtyNum > pQtyNum) {
                                  details.push({
                                    label: 'Tx Qty vs Prescribed Qty [RULE_VIOLATION]',
                                    entered: String(dQtyNum),
                                    expected: `<= ${pQtyNum}`,
                                  });
                                }
                                if (pQtyNum !== null && totActualNum !== null) {
                                  const expectedTotal = pQtyNum * (1 + refNum);
                                  if (Math.abs(totActualNum - expectedTotal) > 0.01) {
                                    details.push({
                                      label: 'Total Qty Math [RULE_VIOLATION]',
                                      entered: String(totActualNum),
                                      expected: String(expectedTotal),
                                    });
                                  }
                                }
                                if (daysNum !== null && (daysNum <= 0 || daysNum > 100)) {
                                  details.push({
                                    label: 'Days Supply Cap [RULE_VIOLATION]',
                                    entered: String(daysNum),
                                    expected: '1-100 days',
                                  });
                                }

                                const svcStr = String(curFields.serviceDate || '').trim();
                                const wrtStr = String(curFields.writtenDate || '').trim();
                                const expStr = String(curFields.expiryDate || '').trim();
                                const svcMs = svcStr ? Date.parse(svcStr) : NaN;
                                const wrtMs = wrtStr ? Date.parse(wrtStr) : NaN;
                                const expMs = expStr ? Date.parse(expStr) : NaN;
                                if (!Number.isNaN(wrtMs) && !Number.isNaN(svcMs) && wrtMs > svcMs) {
                                  details.push({
                                    label: 'Written vs Service Date [RULE_VIOLATION]',
                                    entered: wrtStr,
                                    expected: `<= ${svcStr}`,
                                  });
                                }
                                if (!Number.isNaN(svcMs) && !Number.isNaN(expMs) && expMs < svcMs) {
                                  details.push({
                                    label: 'Expiry Date [RULE_VIOLATION]',
                                    entered: expStr,
                                    expected: `>= ${svcStr}`,
                                  });
                                }

                                const hcnVal = String(curFields.healthCard || '').trim();
                                if (hcnVal && !/^([0-9]{4}-?[0-9]{3}-?[0-9]{3}-?[A-Z]{2}|[0-9]{10}[A-Z]{0,2})$/i.test(hcnVal)) {
                                  details.push({
                                    label: 'Ontario HCN Format [FORMAT_ADVISORY]',
                                    entered: hcnVal,
                                    expected: 'XXXX-XXX-XXX-XX',
                                  });
                                }
                                const dinVal = String(curFields.din || '').trim();
                                if (dinVal && !/^[0-9]{8}$/.test(dinVal)) {
                                  details.push({
                                    label: 'DIN Format [FORMAT_ADVISORY]',
                                    entered: dinVal,
                                    expected: '8-digit DIN',
                                  });
                                }

                                const report = {
                                  ...rawReport,
                                  details,
                                  passed: details.length === 0,
                                } as ReturnType<typeof verifyFieldsAgainstImage>;
                                setVerificationByRx((prev) => ({ ...prev, [current.id]: report }));

                                if (!hasFreshOcr) {
                                  notify(
                                    `Independent re-OCR unavailable (${indepRes?.reason || 'timeout'}); ${details.length} deterministic/intake flag(s)`,
                                    'warn'
                                  );
                                } else if (report.passed) {
                                  notify(
                                    `Independent Data Verification PASSED (${indepRes.model || 'vision-verify'})`,
                                    'success'
                                  );
                                } else {
                                  notify(
                                    `Independent Data Verification FAILED — ${details.length} flag(s) detected`,
                                    'error'
                                  );
                                }
                                return;
                              }
                              if (cfg.stage === 'Clinical Verification') {
                                const alerts = evaluateTherapeuticAppropriateness(current);
                                setClinicalAlertsByRx((prev) => ({ ...prev, [current.id]: alerts }));
                                const hasHigh = alerts.some((a) => a.severity === 'High');
                                notify(
                                  hasHigh
                                    ? `Clinical Verification flagged ${alerts.length} alert(s) — HIGH severity review required`
                                    : `Auto Clinical Verification completed (${alerts.length} alert(s))`,
                                  hasHigh ? 'warn' : 'success'
                                );
                                return;
                              }
                              const gt = extractRecordFields({ ...current, fields: current.groundTruth } as RxRecord);
                              const gtRefills =
                                gt.refills !== undefined && gt.refills !== '' ? Number(gt.refills) : 0;
                              const gtQty = Number(gt.prescribedQty ?? gt.dispenseQty ?? 0) || 0;
                              updateField('patientName', String(gt.patientName ?? '').trim());
                              updateField('dob', String(gt.dob ?? '').trim());
                              updateField('healthCard', String(gt.healthCard ?? '').trim());
                              updateField('address', String(gt.address ?? '').trim().toLowerCase() === String(gt.prescriberAddress ?? '').trim().toLowerCase() ? '' : String(gt.address ?? '').trim());
                              updateField('phone', String(gt.phone ?? '').trim());
                              updateField('prescriberName', String(gt.prescriberName ?? '').trim());
                              updateField('licenseNumber', String(gt.licenseNumber ?? '').trim());
                              updateField('prescriberAddress', String(gt.prescriberAddress ?? '').trim());
                              updateField('prescriberPhone', String(gt.prescriberPhone ?? '').trim());
                              updateField('prescriberFax', String(gt.prescriberFax ?? '').trim());
                              updateField('prescribedQty', gtQty);
                              updateField('refills', Number.isFinite(gtRefills) ? gtRefills : 0);
                              updateField('dispenseQty', Number(gt.dispenseQty ?? gtQty) || gtQty);
                              updateField('daysSupply', Number(gt.daysSupply ?? 0) || 0);
                              updateField('interval', String(gt.interval ?? '').trim());
                              if (gt.drugName) updateField('drugName', String(gt.drugName).trim());
                              if (gt.din) updateField('din', String(gt.din).trim());
                              if (gt.sigShort) updateField('sigShort', String(gt.sigShort).trim());

                              const extractedHcn = extractHealthCardFromDemo(imageSrc, gt);
                              if (extractedHcn) updateField('healthCard', extractedHcn);
                              const rawAddr = String(gt.address ?? '').trim();
                              const rawClinic = String(gt.prescriberAddress ?? '').trim();
                              if (rawAddr && rawAddr.toLowerCase() !== rawClinic.toLowerCase()) {
                                updateField('address', rawAddr);
                              }
                              const rawSig = String(gt.sigShort ?? gt.sig ?? '').trim();
                              if (rawSig) updateField('sigShort', rawSig);
                              const rawInterval = String(gt.interval ?? '').trim();
                              if (rawInterval) updateField('interval', rawInterval);
                              const rawLic = String(gt.licenseNumber ?? gt.cpso ?? '').trim();
                              if (rawLic) updateField('licenseNumber', rawLic);
                              const rawPhone = String(gt.prescriberPhone ?? gt.phone ?? '').trim();
                              if (rawPhone && !String(f.prescriberPhone || '').trim()) updateField('prescriberPhone', rawPhone);
                              const rawFax = String(gt.prescriberFax ?? gt.fax ?? '').trim();
                              if (rawFax) updateField('prescriberFax', rawFax);

                              const resolvedDrugName = String(gt.drugName ?? f.drugName ?? '').trim();
                              if (resolvedDrugName) void handleDpdLookup(resolvedDrugName);
                            }}
                            onSubmit={() => {
                              if (cfg.stage === 'Adjudication' && !adjudicationClearedByRx[current.id]) {
                                notify('Click Clear Adjudication before submitting to Data Verification.', 'warn');
                                return;
                              }
                              if (cfg.stage === 'Data Verification') {
                                const report = verificationByRx[current.id];
                                if (!report) {
                                  notify('Run Auto Data Verification before accepting.', 'warn');
                                  return;
                                }
                                if (!report.passed && dataVerifOverrideId !== current.id) {
                                  setDataVerifOverrideId(current.id);
                                  notify(
                                    `Data Verification alert: ${report.details.length} mismatch(es) detected. Click Accept again to override and proceed.`,
                                    'warn'
                                  );
                                  return;
                                }
                                setDataVerifOverrideId(null);
                              }
                              if (cfg.nextStage && cfg.nextTab) {
                                moveStage(current, cfg.nextStage, isReviewStage ? `Accepted at ${current.stage}` : `Submitted from ${current.stage}`);
                                setSelectedId(current.id);
                                setActiveTab(cfg.nextTab);
                              }
                            }}
                            submitLabel={isReviewStage ? 'Accept' : cfg.nextLabel || 'Submit'}
                          />

                          {isReviewStage && (
                            <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-[#e3eae6] bg-white p-3">
                              <input
                                value={declineNote}
                                onChange={(e) => setDeclineNote(e.target.value)}
                                placeholder="Reason if declining..."
                                className="rounded border border-[#c6d1cb] px-2.5 py-1.5 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => declineToPrevStage(current)}
                                className="rounded-lg bg-[#b91c1c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#991b1b]"
                              >
                                Decline
                              </button>
                            </div>
                          )}

                          {verificationByRx[current.id] && (
                            <div
                              className={`rounded-xl border p-3 text-xs ${
                                verificationByRx[current.id].passed
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                  : 'border-rose-300 bg-rose-50 text-rose-900'
                              }`}
                            >
                              <p className="font-bold">
                                Data Verification: {verificationByRx[current.id].passed ? 'PASSED' : 'MISMATCHES DETECTED'} (
                                {verificationByRx[current.id].details.length} item(s))
                              </p>
                              {!verificationByRx[current.id].passed && (
                                <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                                  {verificationByRx[current.id].details.slice(0, 10).map((d, i) => (
                                    <li key={i}>
                                      <strong>{d.label}:</strong> entered <code>{String(d.entered)}</code> vs image <code>{String(d.expected)}</code>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}

                          {clinicalAlertsByRx[current.id] && cfg.stage === 'Clinical Verification' && (
                            <div className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                              <p className="font-bold">
                                Clinical Verification Alerts ({clinicalAlertsByRx[current.id].length})
                              </p>
                              {clinicalAlertsByRx[current.id].length === 0 ? (
                                <p>No clinical conflicts detected ? dose and patient profile appear appropriate.</p>
                              ) : (
                                clinicalAlertsByRx[current.id].map((a, i) => (
                                  <div key={i} className="rounded border border-amber-200 bg-white px-2.5 py-1.5">
                                    <span className="mr-2 rounded bg-amber-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                      {a.severity}
                                    </span>
                                    <strong>{a.title}:</strong> {a.detail}
                                  </div>
                                ))
                              )}
                              {cfg.stage === 'Clinical Verification' && (clinicalAlertsByRx[current.id]?.length ?? 0) > 0 && (
                                <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                                  <div className="font-semibold mb-1">Pharmacist Clinical Resolution / Override Note</div>
                                  <select
                                    className="mb-2 w-full rounded border border-amber-300 bg-white px-2 py-1 text-xs"
                                    value={clinicalResolutionByRx[current.id] || ''}
                                    onChange={(e) =>
                                      setClinicalResolutionByRx((prev) => ({ ...prev, [current.id]: e.target.value }))
                                    }
                                  >
                                    <option value="">Select resolution...</option>
                                    <option value="Prescriber consulted — therapy confirmed appropriate">Prescriber consulted — therapy confirmed appropriate</option>
                                    <option value="Patient counseled — monitoring plan in place">Patient counseled — monitoring plan in place</option>
                                    <option value="Dose/interval adjusted with prescriber approval">Dose/interval adjusted with prescriber approval</option>
                                    <option value="Held for clarification / refill authorization">Held for clarification / refill authorization</option>
                                  </select>
                                  <input
                                    type="text"
                                    placeholder="Optional pharmacist note (e.g., MD initials, eGFR, rationale)..."
                                    className="w-full rounded border border-amber-300 bg-white px-2 py-1 text-xs"
                                    value={clinicalResolutionByRx[current.id] || ''}
                                    onChange={(e) =>
                                      setClinicalResolutionByRx((prev) => ({ ...prev, [current.id]: e.target.value }))
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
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
                <tr>
                  <th className="px-3.5 py-2.5">Time</th>
                  <th className="px-3.5 py-2.5">Tx #</th>
                  <th className="px-3.5 py-2.5">Stage</th>
                  <th className="px-3.5 py-2.5">Action</th>
                  <th className="px-3.5 py-2.5">By</th>
                  <th className="px-3.5 py-2.5">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2ef]">
                {auditLog.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3.5 py-6 text-center text-[#5c6d67]">
                      No audit events yet.
                    </td>
                  </tr>
                ) : (
                  auditLog.map((e) => (
                    <tr key={e.id}>
                      <td className="px-3.5 py-2 text-[#5c6d67]">{e.timestamp}</td>
                      <td className="px-3.5 py-2 font-mono font-bold">{e.rxNumber}</td>
                      <td className="px-3.5 py-2">{e.stage}</td>
                      <td className="px-3.5 py-2">
                        {e.action} - {e.details}
                      </td>
                      <td className="px-3.5 py-2 font-semibold text-[#144a3e]">{e.performedBy}</td>
                      <td className="px-3.5 py-2">{e.role}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'users' && isAdmin && (
          <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-3">
            <form onSubmit={handleCreateUser} className="space-y-2 rounded-lg border border-[#cfd9d4] bg-[#fafbf9] p-3.5">
              <h2 className="text-sm font-bold">Create Staff Account</h2>
              <input
                required
                placeholder="Full Real Name"
                value={userForm.fullName}
                onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
                className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs"
              />
              <input
                required
                placeholder="Username"
                value={userForm.username}
                onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={userForm.role}
                  onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
                  className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="PIN"
                  maxLength={4}
                  value={userForm.pin}
                  onChange={(e) => setUserForm({ ...userForm, pin: e.target.value })}
                  className="rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <input
                placeholder="License # (optional)"
                value={userForm.licenseNumber}
                onChange={(e) => setUserForm({ ...userForm, licenseNumber: e.target.value })}
                className="w-full rounded border border-[#c6d1cb] bg-[#f3f6f4] px-3 py-1.5 text-xs"
              />
              <button type="submit" className={`w-full py-2 ${GREEN_BTN}`}>
                Create User
              </button>
            </form>

            <div className="overflow-hidden rounded-lg border border-[#cfd9d4] bg-[#fafbf9] xl:col-span-2">
              <table className="min-w-full divide-y divide-[#e2e8e4] text-left text-xs">
                <thead className="bg-[#edf2ef] font-bold uppercase text-[#5c6d67]">
                  <tr>
                    <th className="px-3.5 py-2.5">Name</th>
                    <th className="px-3.5 py-2.5">Username</th>
                    <th className="px-3.5 py-2.5">Role</th>
                    <th className="px-3.5 py-2.5">License</th>
                    <th className="px-3.5 py-2.5">PIN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2ef]">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3.5 py-2 font-bold">{u.fullName}</td>
                      <td className="px-3.5 py-2 font-mono">{u.username}</td>
                      <td className="px-3.5 py-2 font-semibold text-[#144a3e]">{u.role}</td>
                      <td className="px-3.5 py-2 text-[#5c6d67]">{u.licenseNumber ?? '—'}</td>
                      <td className="px-3.5 py-2 font-mono">{u.pin}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {scannerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#182422]">Scan Rx — Camera</h3>
              <button
                type="button"
                onClick={() => {
                  stopScanner();
                  setScannerOpen(false);
                }}
                className="rounded border px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            {scannerError ? (
              <p className="rounded bg-rose-50 p-3 text-xs text-rose-800">{scannerError}</p>
            ) : (
              <video ref={videoRef} playsInline muted className="h-64 w-full rounded-xl bg-black object-cover" />
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  let captured = '';
                  if (videoRef.current && videoRef.current.videoWidth > 0) {
                    const canvas = document.createElement('canvas');
                    canvas.width = videoRef.current.videoWidth;
                    canvas.height = videoRef.current.videoHeight;
                    canvas.getContext('2d')?.drawImage(videoRef.current, 0, 0);
                    captured = canvas.toDataURL('image/jpeg', 0.9);
                  }
                  stopScanner();
                  setScannerOpen(false);
                  const txCode = makeUniqueTxNumber();
                  const id = `rx-scan-${Date.now()}`;
                  const newRx = {
                    id,
                    txNumber: txCode,
                    sourceImageUrl: captured,
                    sourceLabel: 'Scan: Camera_Scan.jpg',
                    stage: 'Intake' as WorkflowStage,
                    promiseTimeCode: '',
      dueAt: parsePromiseTime(promiseTimeInput).dueAtIso,
                    alerts: [],
                    history: [],
                    fields: {
                      ...emptyFields(),
                      patientName: '',
                      dob: '',
                      healthCard: '',
                      address: '',
                      phone: '',
                    },
                  } as unknown as RxRecord;
                  setRxList((prev) => [newRx, ...prev]);
                  if (captured) setRxImagesById((prev) => ({ ...prev, [id]: captured }));
                  setSelectedId(id);
                  recordAudit(txCode, 'Intake', 'Scanned Rx via Camera', `TX ${txCode} captured`);
                  notify(`Scanned Rx (${txCode}) into Intake`, 'success');
                }}
                className={GREEN_BTN}
              >
                Capture Scan
              </button>
            </div>
          </div>
        </div>
      )}

      {promiseTimeModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                {promiseTimeModal.mode} Rx — Promise Time
              </div>
              <h3 className="text-lg font-bold text-slate-900">Set Pickup Promise Time</h3>
              <p className="mt-1 text-xs text-slate-500">
                Use <strong>W</strong> / <strong>W30</strong> (waiter mins), <strong>5m</strong>, <strong>1h</strong>,{' '}
                <strong>4h</strong>, or <strong>1d</strong>.
              </p>
            </div>
            <input
              autoFocus
              value={promiseTimeInput}
              onChange={(e) => setPromiseTimeInput(e.target.value)}
              placeholder="e.g. W15, W30, 5m, 1h, 1d"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <span>Parsed target:</span>
              <span className="font-semibold">
                {parsePromiseTime(promiseTimeInput).code} — {parsePromiseTime(promiseTimeInput).label}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPromiseTimeModal((m) => ({ ...m, open: false }))}
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const mode = promiseTimeModal.mode;
                  setPromiseTimeModal((m) => ({ ...m, open: false }));
                  setActiveTab('intake');
                  if (mode === 'Scan') {
                    openScanner();
                  } else {
                    uploadRef.current?.click();
                  }
                }}
                className="cursor-pointer rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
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

const App: React.FC = () => (
  <AppErrorBoundary>
    <div className="min-h-screen flex flex-col">
      <div className="flex-1 flex flex-col">
        <AppInner />
      </div>
      <SmartRxFooter />
    </div>
  </AppErrorBoundary>
);

export default App;





