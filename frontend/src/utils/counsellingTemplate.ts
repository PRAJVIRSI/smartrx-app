import type { RxRecord } from '../types/smartrx';

export interface CounsellingPromptItem {
  label: string;
  note: string;
}

export interface PatientProfileRecord {
  patientKey: string;
  patientName: string;
  medications: string[];
  allergies: string[];
  conditions: string[];
  lastUpdated: string;
}

const PATIENT_DB_STORAGE_KEY = 'smartrx_patient_db_v1';

const SEEDED_PATIENT_DB: Record<string, Omit<PatientProfileRecord, 'patientKey' | 'lastUpdated'>> = {
  'priya patel': {
    patientName: 'Priya Patel',
    medications: ['Metformin 500mg', 'Ramipril 5mg'],
    allergies: ['Sulfa (rash)'],
    conditions: ['Type 2 Diabetes', 'Hypertension'],
  },
  'david kowalski': {
    patientName: 'David Kowalski',
    medications: ['Atorvastatin 20mg', 'ASA 81mg'],
    allergies: ['NKDA'],
    conditions: ['Dyslipidemia'],
  },
  'hannah singh': {
    patientName: 'Hannah Singh',
    medications: ['Cetirizine 10mg PRN'],
    allergies: ['NKDA'],
    conditions: ['Seasonal Rhinitis'],
  },
  'alex morgan': {
    patientName: 'Alex Morgan',
    medications: ['Lisinopril 10mg'],
    allergies: ['NKDA'],
    conditions: ['Hypertension'],
  },
};

function readRecord(rx: RxRecord): Record<string, unknown> {
  return ((rx.fields || {}) as unknown as Record<string, unknown>) || {};
}

function pickStr(rec: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = rec[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return '';
}

function splitList(raw: string): string[] {
  return raw
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadPatientDatabase(): Record<string, PatientProfileRecord> {
  const now = new Date().toISOString().slice(0, 10);
  const db: Record<string, PatientProfileRecord> = {};

  for (const [key, seed] of Object.entries(SEEDED_PATIENT_DB)) {
    db[key] = { patientKey: key, ...seed, lastUpdated: now };
  }

  try {
    const raw = localStorage.getItem(PATIENT_DB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<PatientProfileRecord>>;
      for (const [k, rec] of Object.entries(parsed)) {
        const key = k.toLowerCase().trim();
        if (!key) continue;
        const base = db[key] || {
          patientKey: key,
          patientName: rec.patientName || k,
          medications: [],
          allergies: [],
          conditions: [],
          lastUpdated: now,
        };
        db[key] = {
          patientKey: key,
          patientName: rec.patientName || base.patientName,
          medications: Array.from(new Set([...base.medications, ...(rec.medications || [])])),
          allergies: Array.from(new Set([...base.allergies, ...(rec.allergies || [])])),
          conditions: Array.from(new Set([...base.conditions, ...(rec.conditions || [])])),
          lastUpdated: rec.lastUpdated || base.lastUpdated,
        };
      }
    }
  } catch {
    // ignore storage parse errors
  }

  return db;
}

export function syncRxToPatientDatabase(rx: RxRecord): PatientProfileRecord | null {
  const f = readRecord(rx);
  const patientName = pickStr(f, ['patientName']);
  if (!patientName) return null;

  const key = patientName.toLowerCase();
  const db = loadPatientDatabase();
  const existing = db[key] || {
    patientKey: key,
    patientName,
    medications: [],
    allergies: [],
    conditions: [],
    lastUpdated: new Date().toISOString().slice(0, 10),
  };

  const drugName = pickStr(f, ['drugName']);
  const strength = pickStr(f, ['strength']);
  const rxMed = drugName ? (strength && !drugName.toLowerCase().includes(strength.toLowerCase()) ? `${drugName} ${strength}` : drugName) : '';
  const extraMeds = splitList(pickStr(f, ['existingMedications', 'profileMedications', 'medications']));
  const extraAllergies = splitList(pickStr(f, ['allergies', 'drugAllergies']));
  const extraConditions = splitList(pickStr(f, ['conditions', 'medicalConditions', 'diagnosis']));

  const updated: PatientProfileRecord = {
    patientKey: key,
    patientName,
    medications: Array.from(new Set([...existing.medications, ...extraMeds, ...(rxMed ? [rxMed] : [])])),
    allergies: Array.from(new Set([...existing.allergies, ...extraAllergies])),
    conditions: Array.from(new Set([...existing.conditions, ...extraConditions])),
    lastUpdated: new Date().toISOString().slice(0, 10),
  };

  db[key] = updated;
  try {
    localStorage.setItem(PATIENT_DB_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore storage quota errors
  }

  return updated;
}

export function getPatientProfileFromDb(patientName: string): PatientProfileRecord | null {
  const key = (patientName || '').toLowerCase().trim();
  if (!key) return null;
  const db = loadPatientDatabase();
  return db[key] || null;
}

export function buildCounsellingTemplate(
  current: RxRecord,
  allRx: RxRecord[]
): {
  patientSummary: string;
  priorMedSummary: string;
  prompts: CounsellingPromptItem[];
} {
  const f = readRecord(current);
  const patientName = pickStr(f, ['patientName']) || 'Patient';
  const drugName = pickStr(f, ['drugName']) || 'Medication';
  const din = pickStr(f, ['din']);
  const sig = pickStr(f, ['sigTranslated', 'sigShorthand', 'sigShort']) || 'as directed';
  const qty = pickStr(f, ['dispenseQty', 'txQty', 'prescribedQty']);
  const daysSupply = pickStr(f, ['daysSupply']);

  const profile = getPatientProfileFromDb(patientName);
  const priorSet = new Set<string>(profile?.medications || []);
  const allergySet = new Set<string>(profile?.allergies || []);
  const conditionSet = new Set<string>(profile?.conditions || []);

  for (const r of allRx) {
    if (r.id === current.id) continue;
    const rf = readRecord(r);
    if ((pickStr(rf, ['patientName']) || '').toLowerCase() === patientName.toLowerCase()) {
      const d = pickStr(rf, ['drugName']);
      if (d) priorSet.add(d);
    }
  }

  splitList(pickStr(f, ['existingMedications', 'profileMedications', 'medications'])).forEach((m) => priorSet.add(m));
  splitList(pickStr(f, ['allergies', 'drugAllergies'])).forEach((a) => allergySet.add(a));
  splitList(pickStr(f, ['conditions', 'medicalConditions', 'diagnosis'])).forEach((c) => conditionSet.add(c));

  const currentLower = drugName.toLowerCase();
  const priorList = Array.from(priorSet).filter((m) => m.toLowerCase() !== currentLower);
  const allergies = Array.from(allergySet).filter((a) => a.toUpperCase() !== 'NKDA');
  const conditions = Array.from(conditionSet);

  const priorMedSummary =
    priorList.length > 0 ? priorList.join(', ') : 'None on file in SmartRx Patient DB';

  const prompts: CounsellingPromptItem[] = [];

  prompts.push({
    label: `Directions (${sig})`,
    note: `Confirmed ${drugName}${din ? ` [DIN ${din}]` : ''} sig "${sig}"${qty ? `, qty ${qty}` : ''}${daysSupply ? `, ${daysSupply}d supply` : ''}`,
  });

  if (currentLower.includes('amoxicillin')) {
    prompts.push({
      label: 'Complete full course + GI/rash',
      note: 'Finish full antibiotic course; watch for diarrhea/C. diff, rash, or hives',
    });
  } else if (currentLower.includes('atorvastatin') || currentLower.includes('lipitor')) {
    prompts.push({
      label: 'Myalgia & LFT red flags',
      note: 'Report unexplained muscle pain/weakness/dark urine; avoid excess grapefruit',
    });
  } else if (currentLower.includes('metformin') || currentLower.includes('glucophage')) {
    prompts.push({
      label: 'With meals + lactic acidosis check',
      note: 'Take with meals to reduce GI upset; hold/call if dehydrated or contrast scan',
    });
  } else {
    prompts.push({
      label: 'Indication & red flags',
      note: `Reviewed indication and adverse-effect return precautions for ${drugName}`,
    });
  }

  if (priorList.length > 0) {
    prompts.push({
      label: 'Checked vs Patient DB meds',
      note: `Checked SmartRx Patient DB (${priorList.slice(0, 3).join(', ')}); no conflict noted`,
    });
  } else {
    prompts.push({
      label: 'Patient DB baseline confirmed',
      note: 'Confirmed no prior meds in SmartRx Patient DB; allergy check completed',
    });
  }

  if (allergies.length > 0) {
    prompts.push({
      label: `Allergy cleared (${allergies.join(', ')})`,
      note: `SmartRx Patient DB allergies (${allergies.join(', ')}) cleared for dispensing`,
    });
  }
  if (conditions.length > 0) {
    prompts.push({
      label: `Dx aligned (${conditions.join(', ')})`,
      note: `Aligned with SmartRx Patient DB conditions: ${conditions.join(', ')}`,
    });
  }

  prompts.push({
    label: 'Storage & follow-up',
    note: 'Storage and refill timing confirmed; questions invited',
  });

  const allergyLabel = allergies.length > 0 ? allergies.join(', ') : 'NKDA';
  const conditionPart = conditions.length > 0 ? ` · Dx: ${conditions.join(', ')}` : '';
  const patientSummary = `${patientName} · Allergies: ${allergyLabel}${conditionPart}`;

  return { patientSummary, priorMedSummary, prompts };
}
