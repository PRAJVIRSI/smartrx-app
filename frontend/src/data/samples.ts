import type { ClinicalAlert, RxFields, RxRecord, StaffUser } from '../types/smartrx';
import { addTwoYearsIso, computeTotalQty, emptyFields, todayIso } from '../utils/validation';

export const DEFAULT_USERS: StaffUser[] = [
  { id: 'u-1', username: 'owner', password: 'password123', pin: '1111', fullName: 'Dr. Anita Sharma, RPh', role: 'Pharmacy Owner', licenseNumber: 'OCP-40219', active: true },
  { id: 'u-2', username: 'manager', password: 'password123', pin: '2222', fullName: 'Rajvirsinh Purohit, RPh', role: 'Pharmacy Manager', licenseNumber: 'OCP-55108', active: true },
  { id: 'u-3', username: 'rph', password: 'password123', pin: '3333', fullName: 'Sarah Jenkins, RPh', role: 'Pharmacist', licenseNumber: 'OCP-61920', active: true },
  { id: 'u-4', username: 'tech', password: 'password123', pin: '4444', fullName: 'Devon Brooks, RPhT', role: 'Pharmacy Technician', licenseNumber: 'OCP-T-8841', active: true },
  { id: 'u-5', username: 'assistant', password: 'password123', pin: '5555', fullName: 'Priya Patel', role: 'Pharmacy Assistant', active: true },
  { id: 'u-6', username: 'intern', password: 'password123', pin: '6666', fullName: 'Liam O’Connor', role: 'Pharmacy Intern', licenseNumber: 'OCP-I-3310', active: true },
];

export interface DinLookupResult {
  din: string;
  drugName: string;
  strength: string;
  dosageForm: string;
  source: 'Health Canada DPD' | 'Local Canadian Reference';
}

const LOCAL_DIN_MAP: Record<string, Omit<DinLookupResult, 'din' | 'source'>> = {
  '02230711': { drugName: 'Atorvastatin', strength: '20 mg', dosageForm: 'Oral Tablet' },
  '00628123': { drugName: 'Amoxicillin', strength: '500 mg', dosageForm: 'Oral Capsule' },
  '02418910': { drugName: 'Metformin ER', strength: '1000 mg', dosageForm: 'Extended-Release Tablet' },
  '02247395': { drugName: 'Ramipril', strength: '5 mg', dosageForm: 'Oral Capsule' },
  '02241628': { drugName: 'Pantoprazole', strength: '40 mg', dosageForm: 'Delayed-Release Tablet' },
};

export async function lookupCanadianDin(dinInput: string): Promise<DinLookupResult | null> {
  const clean = dinInput.replace(/\D/g, '');
  if (clean.length !== 8) return null;

  try {
    const res = await fetch(
      `https://health-products.canada.ca/api/drug/drugproduct/?din=${encodeURIComponent(clean)}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (res.ok) {
      const data = (await res.json()) as Array<{
        brand_name?: string;
        drug_identification_number?: string;
        descriptor?: string;
      }>;
      if (Array.isArray(data) && data.length > 0 && data[0].brand_name) {
        return {
          din: clean,
          drugName: data[0].brand_name,
          strength: data[0].descriptor || 'See DPD',
          dosageForm: 'DPD Verified',
          source: 'Health Canada DPD',
        };
      }
    }
  } catch {
    // Fallback to local verified reference when offline or CORS-restricted
  }

  const local = LOCAL_DIN_MAP[clean];
  if (!local) return null;
  return { din: clean, ...local, source: 'Local Canadian Reference' };
}

export function renderPrescriptionImageDataUrl(f: RxFields): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 980;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#fafbf9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 32, 688, 86);

  ctx.fillStyle = '#1e2926';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText('SYNTHETIC PRESCRIPTION — DEMO TEST IMAGE', 56, 70);
  ctx.fillStyle = '#5a6963';
  ctx.font = '14px Arial, sans-serif';
  ctx.fillText(`${f.clinicAddress}  |  Rx: ${f.rxNumber}`, 56, 100);

  const lines = [
    'PATIENT: ' + `${f.patientName}  |  DOB: ${f.dob}`,
    'PRESCRIBER: ' + `${f.prescriberName}  |  CPSO: ${f.cpsoLicense}`,
    'PHONE / FAX: ' + `${f.phone}  |  Fax: ${f.fax}`,
    'MEDICATION: ' + `${f.drugName} ${f.strength} (${f.dosageForm}) — DIN ${f.din}`,
    'SIG: ' + `${f.sigShorthand}  ->  ${f.sigTranslated}`,
    'QTY / REFILLS: ' + `Prescribed ${f.prescribedQty}  |  Refills ${f.refills}  |  Tx ${f.txQty}  |  Total ${f.totalQty}`,
    'SUPPLY / INTERVAL: ' + `${f.daysSupply} days  |  Every ${f.intervalDays} days`,
    'DATES: ' + `Written ${f.writtenDate}  |  Service ${f.serviceDate}  |  Expiry ${f.expiryDate}`,
  ];

  ctx.fillStyle = '#1e2926';
  ctx.font = '16px Arial, sans-serif';
  lines.forEach((line, idx) => {
    ctx.fillText(line, 44, 180 + idx * 54);
  });

  return canvas.toDataURL('image/png');
}

const today = todayIso();
const expiry = addTwoYearsIso(today);

function makeTruth(partial: Omit<RxFields, 'totalQty' | 'expiryDate'>): RxFields {
  return {
    ...partial,
    totalQty: computeTotalQty(partial.prescribedQty, partial.refills),
    expiryDate: addTwoYearsIso(partial.serviceDate || today),
  };
}

const RAW_SAMPLES: { id: string; label: string; profile: RxRecord['patientProfile']; truth: RxFields }[] = [
  {
    id: 'rx-maple-1',
    label: 'Rx #1 — Atorvastatin (30 × 3 = 120)',
    profile: { allergies: ['NKDA'], activeMeds: ['Clarithromycin 500 mg PO BID'], renalNote: 'eGFR 78 mL/min' },
    truth: makeTruth({
      patientName: 'Alex Morgan', dob: '1990-05-14',
      prescriberName: 'Dr. Jordan Patel, MD', cpsoLicense: '98412',
      clinicAddress: '450 Queen St W, Toronto, ON M5V 2A9', phone: '416-555-0148', fax: '416-555-0192',
      rxNumber: 'RX-884120', drugName: 'Atorvastatin', din: '02230711', strength: '20 mg', dosageForm: 'Oral Tablet',
      sigShorthand: '1 tab po bid', sigTranslated: 'Take 1 tablet by mouth twice daily',
      prescribedQty: '30', refills: '3', txQty: '30', daysSupply: '30', intervalDays: '30',
      qtyRemaining: '90', refillsRemaining: '3', writtenDate: today, serviceDate: today,
    }),
  },
  {
    id: 'rx-stclair-2',
    label: 'Rx #2 — Amoxicillin (Allergy Flag)',
    profile: { allergies: ['Penicillin'], activeMeds: ['Salbutamol HFA PRN'], renalNote: 'eGFR >90 mL/min' },
    truth: makeTruth({
      patientName: 'Elena Rostova', dob: '1984-03-12',
      prescriberName: 'Dr. Meera Kaur, MD', cpsoLicense: '112049',
      clinicAddress: '1012 St Clair Ave W, Toronto, ON M6E 1A4', phone: '416-555-0177', fax: '416-555-0178',
      rxNumber: 'RX-884121', drugName: 'Amoxicillin', din: '00628123', strength: '500 mg', dosageForm: 'Oral Capsule',
      sigShorthand: '1 cap po tid x 7d', sigTranslated: 'Take 1 capsule by mouth three times daily for 7 days',
      prescribedQty: '21', refills: '0', txQty: '21', daysSupply: '7', intervalDays: '7',
      qtyRemaining: '0', refillsRemaining: '0', writtenDate: today, serviceDate: today,
    }),
  },
  {
    id: 'rx-harbour-3',
    label: 'Rx #3 — Metformin ER (60 × 2 = 180)',
    profile: { allergies: ['Sulfa'], activeMeds: ['Metformin 500 mg PO BID'], renalNote: 'eGFR 64 mL/min' },
    truth: makeTruth({
      patientName: 'Marcus Chen', dob: '1972-11-28',
      prescriberName: 'Dr. Rafael Gomez, MD', cpsoLicense: '87320',
      clinicAddress: '207 Queens Quay W, Toronto, ON M5J 1A7', phone: '416-555-0112', fax: '416-555-0113',
      rxNumber: 'RX-884122', drugName: 'Metformin ER', din: '02418910', strength: '1000 mg', dosageForm: 'Extended-Release Tablet',
      sigShorthand: '2 tabs po qd', sigTranslated: 'Take 2 tablets by mouth once daily with dinner',
      prescribedQty: '60', refills: '2', txQty: '60', daysSupply: '30', intervalDays: '30',
      qtyRemaining: '120', refillsRemaining: '2', writtenDate: today, serviceDate: today,
    }),
  },
];

export function buildSamplePrescriptions(): RxRecord[] {
  return RAW_SAMPLES.map((s) => ({
    id: s.id,
    sourceImageUrl: renderPrescriptionImageDataUrl({ ...s.truth, expiryDate: expiry }),
    sourceLabel: s.label,
    stage: 'Intake',
    isAutoEntered: false,
    patientProfile: s.profile,
    groundTruth: s.truth,
    fields: emptyFields(),
    alerts: [],
    history: [
      {
        id: `h-${s.id}-0`,
        at: new Date().toLocaleTimeString(),
        stage: 'Intake',
        action: 'Image Queued',
        actor: 'e-Rx Gateway',
        role: 'System',
        note: 'Image loaded; entry fields start blank until Auto Data Entry or manual entry.',
      },
    ],
  }));
}

export function runClinicalEngine(rx: RxRecord): ClinicalAlert[] {
  const f = rx.fields;
  const alerts: ClinicalAlert[] = [];
  const drug = f.drugName.toLowerCase();
  const sig = `${f.sigShorthand} ${f.sigTranslated}`.toLowerCase();
  const allergies = rx.patientProfile.allergies.join(' ').toLowerCase();
  const meds = rx.patientProfile.activeMeds.join(' ').toLowerCase();

  if (drug.includes('atorvastatin') && meds.includes('clarithromycin')) {
    alerts.push({ severity: 'High', category: 'DDI', title: 'CYP3A4 Interaction: Atorvastatin + Clarithromycin', detail: 'Hold or switch macrolide to prevent myopathy.' });
  }
  if (drug.includes('amoxicillin') && allergies.includes('penicillin')) {
    alerts.push({ severity: 'High', category: 'Allergy', title: 'Allergy Conflict: Penicillin vs. Amoxicillin', detail: 'Contraindicated without prescriber authorization.' });
  }
  if (drug.includes('atorvastatin') && (sig.includes('bid') || sig.includes('twice daily'))) {
    alerts.push({ severity: 'Moderate', category: 'Dose', title: 'Frequency Review: Atorvastatin BID', detail: 'Confirm once-daily vs split-dose intent.' });
  }
  if (drug.includes('metformin') && meds.includes('metformin')) {
    alerts.push({ severity: 'Moderate', category: 'Duplicate', title: 'Duplicate Therapy: Metformin', detail: 'Verify IR-to-ER replacement.' });
  }
  if (Number(f.daysSupply) > 100) {
    alerts.push({ severity: 'Info', category: 'Quantity', title: 'Extended Days Supply (>100d)', detail: 'Check payer cap before adjudication.' });
  }
  if (alerts.length === 0 && f.drugName.trim()) {
    alerts.push({ severity: 'Info', category: 'Dose', title: 'No Severe Conflicts Detected', detail: 'Cross-checked against allergies and active meds.' });
  }
  return alerts;
}
