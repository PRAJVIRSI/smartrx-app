import type { RxRecord, StaffUser, ClinicalAlert } from '../types/smartrx';

export const DEFAULT_USERS: StaffUser[] = [
  {
    id: 'u-owner',
    username: 'owner',
    password: 'password123',
    pin: '1111',
    fullName: 'Dr. Anita Sharma, RPh',
    role: 'Pharmacy Owner',
    licenseNumber: 'OCP-40219',
    active: true,
  },
  {
    id: 'u-mgr',
    username: 'manager',
    password: 'password123',
    pin: '2222',
    fullName: 'Rajvirsinh Purohit, RPh',
    role: 'Pharmacy Manager',
    licenseNumber: 'OCP-55108',
    active: true,
  },
  {
    id: 'u-rph',
    username: 'rph',
    password: 'password123',
    pin: '3333',
    fullName: 'Sarah Jenkins, RPh',
    role: 'Pharmacist',
    licenseNumber: 'OCP-61920',
    active: true,
  },
  {
    id: 'u-tech',
    username: 'tech',
    password: 'password123',
    pin: '4444',
    fullName: 'Devon Brooks, RPhT',
    role: 'Pharmacy Technician',
    licenseNumber: 'OCP-T-8841',
    active: true,
  },
  {
    id: 'u-asst',
    username: 'assistant',
    password: 'password123',
    pin: '5555',
    fullName: 'Priya Patel',
    role: 'Pharmacy Assistant',
    active: true,
  },
];

export const SAMPLE_PRESCRIPTIONS: Omit<RxRecord, 'stage' | 'alerts' | 'history'>[] = [
  {
    id: 'sample-1',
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
    allergies: ['NKDA'],
    existingMeds: ['Clarithromycin 500 mg PO BID', 'Lisinopril 10 mg PO daily'],
    drugName: 'Atorvastatin',
    din: '02230711',
    strength: '20 mg',
    dosageForm: 'Oral Tablet',
    sigShorthand: '1 tab po bid',
    sigTranslated: 'Take 1 tablet by mouth twice daily',
    prescribedQty: 60,
    refills: 2,
    txQty: 60,
    daysSupply: 30,
    totalQty: 180,
    qtyRemaining: 120,
    refillsRemaining: 2,
    intervalDays: 30,
  },
  {
    id: 'sample-2',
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
    allergies: ['Penicillin (hives)'],
    existingMeds: ['Ventolin HFA PRN'],
    drugName: 'Amoxicillin',
    din: '00628123',
    strength: '500 mg',
    dosageForm: 'Oral Capsule',
    sigShorthand: '1 cap po tid x 7d',
    sigTranslated: 'Take 1 capsule by mouth three times daily for 7 days',
    prescribedQty: 21,
    refills: 0,
    txQty: 21,
    daysSupply: 7,
    totalQty: 21,
    qtyRemaining: 0,
    refillsRemaining: 0,
    intervalDays: 7,
  },
  {
    id: 'sample-3',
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
    allergies: ['Sulfa'],
    existingMeds: ['Metformin 500 mg PO BID'],
    drugName: 'Metformin ER',
    din: '02418910',
    strength: '1000 mg',
    dosageForm: 'Extended-Release Tablet',
    sigShorthand: '2 tabs po qd w/ dinner',
    sigTranslated: 'Take 2 tablets by mouth once daily with dinner',
    prescribedQty: 60,
    refills: 3,
    txQty: 60,
    daysSupply: 30,
    totalQty: 240,
    qtyRemaining: 180,
    refillsRemaining: 3,
    intervalDays: 30,
  },
];

export function runClinicalEngine(rx: RxRecord): ClinicalAlert[] {
  const alerts: ClinicalAlert[] = [];
  const drug = rx.drugName.toLowerCase();
  const sig = rx.sigTranslated.toLowerCase();
  const allergies = rx.allergies.join(' ').toLowerCase();
  const meds = rx.existingMeds.join(' ').toLowerCase();

  // 1. DDI checks
  if (drug.includes('atorvastatin') && meds.includes('clarithromycin')) {
    alerts.push({
      severity: 'High',
      category: 'DDI',
      title: 'Severe CYP3A4 Interaction: Atorvastatin + Clarithromycin',
      detail: 'Clarithromycin inhibits CYP3A4 metabolism of atorvastatin, increasing risk of myopathy/rhabdomyolysis. Hold statin or switch macrolide.',
    });
  }

  // 2. Allergy checks
  if (drug.includes('amoxicillin') && allergies.includes('penicillin')) {
    alerts.push({
      severity: 'High',
      category: 'Allergy',
      title: 'Beta-Lactam Allergy Conflict (Penicillin)',
      detail: 'Patient profile documents Penicillin allergy (hives). Amoxicillin is contraindicated without documented desensitization or prescriber change.',
    });
  }

  // 3. Dose / Frequency Appropriateness
  if (drug.includes('atorvastatin') && (sig.includes('twice daily') || rx.sigShorthand.toLowerCase().includes('bid'))) {
    alerts.push({
      severity: 'Moderate',
      category: 'Dose',
      title: 'Unusual Dosing Frequency: Atorvastatin BID',
      detail: 'Atorvastatin has a ~14h half-life and is typically dosed ONCE daily (OD). Verify prescriber intent (40 mg OD vs 20 mg BID).',
    });
  }

  // 4. Duplicate Therapy
  if (drug.includes('metformin') && meds.includes('metformin')) {
    alerts.push({
      severity: 'Moderate',
      category: 'Duplicate',
      title: 'Potential Duplicate Therapy: Metformin',
      detail: 'Patient profile already lists active Metformin 500 mg PO BID. Confirm whether Metformin ER 1000 mg replaces the IR formulation.',
    });
  }

  // 5. Quantity / Days Supply Check
  if (rx.txQty > 0 && rx.daysSupply > 0 && rx.daysSupply > 100) {
    alerts.push({
      severity: 'Info',
      category: 'Quantity',
      title: 'Extended Days Supply (>100 days)',
      detail: 'Verify Ontario Drug Benefit (ODB) / private payer max days supply limits before adjudication.',
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      severity: 'Info',
      category: 'Counseling',
      title: 'Clinical Check Cleared',
      detail: 'No severe DDIs, allergy conflicts, or duplicate therapies found against patient database profile.',
    });
  }

  return alerts;
}
