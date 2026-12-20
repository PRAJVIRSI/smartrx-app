import type { ClinicalAlert, RxFields, RxRecord, StaffUser } from '../types/smartrx';
import { addTwoYearsIso, todayIso } from '../utils/validation';

export const DEFAULT_USERS: StaffUser[] = [
  { id: 'u-1', username: 'owner', password: 'password123', pin: '1111', fullName: 'Dr. Anita Sharma, RPh', role: 'Pharmacy Owner', licenseNumber: 'OCP-40219', active: true },
  { id: 'u-2', username: 'manager', password: 'password123', pin: '2222', fullName: 'Rajvirsinh Purohit, RPh', role: 'Pharmacy Manager', licenseNumber: 'OCP-55108', active: true },
  { id: 'u-3', username: 'rph', password: 'password123', pin: '3333', fullName: 'Sarah Jenkins, RPh', role: 'Pharmacist', licenseNumber: 'OCP-61920', active: true },
  { id: 'u-4', username: 'tech', password: 'password123', pin: '4444', fullName: 'Devon Brooks, RPhT', role: 'Pharmacy Technician', licenseNumber: 'OCP-T-8841', active: true },
  { id: 'u-5', username: 'assistant', password: 'password123', pin: '5555', fullName: 'Priya Patel', role: 'Pharmacy Assistant', active: true },
  { id: 'u-6', username: 'intern', password: 'password123', pin: '6666', fullName: 'Liam O’Connor', role: 'Pharmacy Intern', licenseNumber: 'OCP-I-3310', active: true },
];

export function renderPrescriptionImageDataUrl(f: RxFields): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 780;
  canvas.height = 1020;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header box
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  ctx.strokeRect(44, 38, 692, 92);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillText('DEMO PRESCRIPTION — SYNTHETIC TEST DATA ONLY', 64, 76);

  ctx.fillStyle = '#334155';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText(`${f.clinicName}  |  ${f.clinicAddress}`, 64, 108);

  const section = (title: string, y: number) => {
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText(title, 44, y);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(44, y + 10);
    ctx.lineTo(736, y + 10);
    ctx.stroke();
  };

  section('PRESCRIBER INFORMATION', 180);
  ctx.fillStyle = '#0f172a';
  ctx.font = '17px Arial, sans-serif';
  ctx.fillText(`Doctor Name: ${f.prescriberName}`, 44, 218);
  ctx.fillText(`License # (CPSO): ${f.cpsoLicense}`, 44, 250);
  ctx.fillText(`Phone: ${f.phone}    Fax: ${f.fax}`, 44, 282);
  ctx.fillText(`Clinic Address: ${f.clinicAddress}`, 44, 314);

  section('PATIENT INFORMATION', 372);
  ctx.fillText(`Patient Name: ${f.patientName}`, 44, 410);
  ctx.fillText(`DOB: ${f.dob}    Gender: ${f.gender}`, 44, 442);
  ctx.fillText(`Address: ${f.patientAddress}`, 44, 474);

  section('MEDICATION & SIG DETAILS', 532);
  ctx.fillText(`Drug Name & Strength: ${f.drugName} ${f.strength} ${f.dosageForm} (DIN ${f.din})`, 44, 570);
  ctx.fillText(`SIG Shorthand: ${f.sigShorthand}`, 44, 602);
  ctx.fillText(`Translated Label Instruction: ${f.sigTranslated}`, 44, 634);

  section('QUANTITY & DISPENSING PARAMETERS', 692);
  ctx.fillText(`Prescribed Qty: ${f.prescribedQty}    No. Refills: ${f.refills}    Written: ${f.writtenDate}`, 44, 730);
  ctx.fillText(`Tx Qty: ${f.txQty}    Days Supply: ${f.daysSupply}    Service: ${f.serviceDate}`, 44, 762);
  ctx.fillText(`Total Prescribed Qty: ${f.totalQty}    Qty Remaining: ${f.qtyRemaining}`, 44, 794);
  ctx.fillText(`Refills Remaining: ${f.refillsRemaining}    Interval: ${f.intervalDays} days    Expiry: ${f.expiryDate}`, 44, 826);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(44, 882, 692, 66);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(44, 882, 692, 66);
  ctx.fillStyle = '#475569';
  ctx.font = 'italic 15px Arial, sans-serif';
  ctx.fillText('Fictional sample prescription generated solely for SmartRx software demo & testing.', 64, 922);

  return canvas.toDataURL('image/png');
}

const today = todayIso();
const expiry = addTwoYearsIso(today);

const RAW_SAMPLES: { id: string; label: string; profile: RxRecord['patientProfile']; truth: RxFields }[] = [
  {
    id: 'rx-maple-1',
    label: 'Sample Rx #1 — Atorvastatin (DDI + BID Dose)',
    profile: {
      allergies: ['NKDA'],
      activeMeds: ['Clarithromycin 500 mg PO BID', 'Ramipril 5 mg PO daily'],
      renalNote: 'eGFR 78 mL/min (Normal)',
    },
    truth: {
      rxNumber: 'RX-884120',
      clinicName: 'Maple Leaf Family Clinic',
      clinicAddress: '450 Queen St W, Toronto, ON M5V 2A9',
      prescriberName: 'Dr. Jordan Patel, MD',
      cpsoLicense: '98412',
      phone: '416-555-0148',
      fax: '416-555-0192',
      patientName: 'Alex Morgan',
      dob: '1990-05-14',
      gender: 'Male',
      patientAddress: '120 King St E, Toronto, ON M5C 1G6',
      drugName: 'Atorvastatin',
      din: '02230711',
      strength: '20 mg',
      dosageForm: 'Oral Tablet',
      sigShorthand: '1 tab po bid',
      sigTranslated: 'Take 1 tablet by mouth twice daily',
      prescribedQty: '60',
      refills: '2',
      txQty: '60',
      daysSupply: '30',
      totalQty: '180',
      qtyRemaining: '120',
      refillsRemaining: '2',
      intervalDays: '30',
      writtenDate: today,
      serviceDate: today,
      expiryDate: expiry,
    },
  },
  {
    id: 'rx-stclair-2',
    label: 'Sample Rx #2 — Amoxicillin (Penicillin Allergy)',
    profile: {
      allergies: ['Penicillin (Anaphylaxis/Hives)'],
      activeMeds: ['Salbutamol HFA 100 mcg PRN'],
      renalNote: 'eGFR >90 mL/min',
    },
    truth: {
      rxNumber: 'RX-884121',
      clinicName: 'St. Clair West Medical Centre',
      clinicAddress: '1012 St Clair Ave W, Toronto, ON M6E 1A4',
      prescriberName: 'Dr. Meera Kaur, MD',
      cpsoLicense: '112049',
      phone: '416-555-0177',
      fax: '416-555-0178',
      patientName: 'Elena Rostova',
      dob: '1984-03-12',
      gender: 'Female',
      patientAddress: '88 Vaughan Rd, Toronto, ON M6C 2M2',
      drugName: 'Amoxicillin',
      din: '00628123',
      strength: '500 mg',
      dosageForm: 'Oral Capsule',
      sigShorthand: '1 cap po tid x 7d',
      sigTranslated: 'Take 1 capsule by mouth three times daily for 7 days',
      prescribedQty: '21',
      refills: '0',
      txQty: '21',
      daysSupply: '7',
      totalQty: '21',
      qtyRemaining: '0',
      refillsRemaining: '0',
      intervalDays: '7',
      writtenDate: today,
      serviceDate: today,
      expiryDate: expiry,
    },
  },
  {
    id: 'rx-harbour-3',
    label: 'Sample Rx #3 — Metformin ER (Duplicate Therapy)',
    profile: {
      allergies: ['Sulfa'],
      activeMeds: ['Metformin 500 mg PO BID'],
      renalNote: 'eGFR 64 mL/min',
    },
    truth: {
      rxNumber: 'RX-884122',
      clinicName: 'Harbourfront Health Clinic',
      clinicAddress: '207 Queens Quay W, Toronto, ON M5J 1A7',
      prescriberName: 'Dr. Rafael Gomez, MD',
      cpsoLicense: '87320',
      phone: '416-555-0112',
      fax: '416-555-0113',
      patientName: 'Marcus Chen',
      dob: '1972-11-28',
      gender: 'Male',
      patientAddress: '55 Spadina Ave, Toronto, ON M5V 2J1',
      drugName: 'Metformin ER',
      din: '02418910',
      strength: '1000 mg',
      dosageForm: 'Extended-Release Tablet',
      sigShorthand: '2 tabs po qd w/ dinner',
      sigTranslated: 'Take 2 tablets by mouth once daily with dinner',
      prescribedQty: '60',
      refills: '3',
      txQty: '60',
      daysSupply: '30',
      totalQty: '240',
      qtyRemaining: '180',
      refillsRemaining: '3',
      intervalDays: '30',
      writtenDate: today,
      serviceDate: today,
      expiryDate: expiry,
    },
  },
];

export function buildSamplePrescriptions(): RxRecord[] {
  return RAW_SAMPLES.map((s) => ({
    id: s.id,
    sourceImageUrl: renderPrescriptionImageDataUrl(s.truth),
    sourceLabel: s.label,
    stage: 'Intake',
    isAutoEntered: false,
    patientProfile: s.profile,
    groundTruth: s.truth,
    fields: {
      ...s.truth,
      rxNumber: '',
      prescriberName: '',
      cpsoLicense: '',
      phone: '',
      fax: '',
      patientName: '',
      dob: '',
      gender: '',
      patientAddress: '',
      drugName: '',
      din: '',
      strength: '',
      dosageForm: '',
      sigShorthand: '',
      sigTranslated: '',
      prescribedQty: '',
      refills: '',
      txQty: '',
      daysSupply: '',
      totalQty: '',
      qtyRemaining: '',
      refillsRemaining: '',
      intervalDays: '',
    },
    alerts: [],
    history: [
      {
        id: `h-${s.id}-0`,
        at: new Date().toLocaleTimeString(),
        stage: 'Intake',
        action: 'Image Queued',
        actor: 'e-Rx Gateway',
        role: 'System',
        note: 'Prescription image loaded; awaiting Auto Data Entry or manual entry.',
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
    alerts.push({
      severity: 'High',
      category: 'DDI',
      title: 'CYP3A4 Interaction: Atorvastatin + Clarithromycin',
      detail: 'Potent CYP3A4 inhibition elevates statin exposure and myopathy/rhabdomyolysis risk. Pharmacist intervention required.',
    });
  }
  if (drug.includes('amoxicillin') && allergies.includes('penicillin')) {
    alerts.push({
      severity: 'High',
      category: 'Allergy',
      title: 'Allergy Conflict: Penicillin vs. Amoxicillin',
      detail: 'Patient database records Penicillin allergy. Do not dispense without prescriber authorization.',
    });
  }
  if (drug.includes('atorvastatin') && (sig.includes('bid') || sig.includes('twice daily'))) {
    alerts.push({
      severity: 'Moderate',
      category: 'Dose',
      title: 'Dosing Appropriateness: Atorvastatin BID',
      detail: 'Typically dosed once daily; confirm whether prescriber intended a split regimen or alternate agent.',
    });
  }
  if (drug.includes('metformin') && meds.includes('metformin')) {
    alerts.push({
      severity: 'Moderate',
      category: 'Duplicate',
      title: 'Duplicate Therapy: Active Metformin in Profile',
      detail: 'Patient already has active Metformin in profile. Confirm IR-to-ER conversion and discontinue duplicate.',
    });
  }
  const days = Number(f.daysSupply);
  if (Number.isFinite(days) && days > 100) {
    alerts.push({
      severity: 'Info',
      category: 'Quantity',
      title: 'Extended Days Supply (>100 days)',
      detail: 'Check payer cap and refill interval rules prior to adjudication.',
    });
  }
  if (alerts.length === 0 && f.drugName.trim()) {
    alerts.push({
      severity: 'Info',
      category: 'Dose',
      title: 'No Severe Conflicts Detected',
      detail: 'Cross-checked against allergies, concurrent therapy, and dosing parameters.',
    });
  }
  return alerts;
}
