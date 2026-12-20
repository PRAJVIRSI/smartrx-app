import type { RxRecord } from '../types/smartrx';

export type ClinicalAlertSeverity = 'High' | 'Moderate';

export interface ClinicalAlert {
  category:
    | 'Drug-Drug Interaction'
    | 'Allergy / Cross-Reactivity'
    | 'Duplicate Therapy'
    | 'Dose Appropriateness';
  severity: ClinicalAlertSeverity;
  title: string;
  detail: string;
}

function getField(rx: RxRecord, keys: string[]): string {
  const f = (rx.fields || {}) as unknown as Record<string, unknown>;
  for (const k of keys) {
    const v = f[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return '';
}

function calcAgeYears(dob: string): number | null {
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const m = now.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < parsed.getDate())) age--;
  return age;
}

export function evaluateTherapeuticAppropriateness(rx: RxRecord): ClinicalAlert[] {
  const alerts: ClinicalAlert[] = [];
  const drug = getField(rx, ['drugName']).toLowerCase();
  const strength = getField(rx, ['strength']).toLowerCase();
  const sig = getField(rx, ['sigShorthand', 'sigShort', 'sigTranslated']).toLowerCase();
  const dob = getField(rx, ['dob']);
  const age = calcAgeYears(dob);

  const profileMedsRaw = getField(rx, ['existingMedications', 'profileMedications', 'medications']);
  const allergiesRaw = getField(rx, ['allergies', 'drugAllergies']);
  const conditionsRaw = getField(rx, ['conditions', 'medicalConditions', 'diagnosis']);

  const profileMeds = profileMedsRaw.toLowerCase();
  const allergies = allergiesRaw.toLowerCase();
  const conditions = conditionsRaw.toLowerCase();

  const isAtorvastatin = drug.includes('atorvastatin') || drug.includes('lipitor');
  const isMetformin = drug.includes('metformin') || drug.includes('glucophage');
  const isAmoxicillin = drug.includes('amoxicillin');

  // 1. Drug-Drug Interaction against patient profile medications
  if (isAtorvastatin && /clarithromycin|itraconazole|ketoconazole|cyclosporine|gemfibrozil|amiodarone/.test(profileMeds)) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'High',
      title: 'Profile Statin Interaction',
      detail: `Active profile medication conflicts with atorvastatin (${profileMedsRaw}).`,
    });
  }
  if (isMetformin && /contrast|cimetidine|dolutegravir|topiramate/.test(profileMeds)) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'Moderate',
      title: 'Profile Metformin Interaction',
      detail: `Active profile medication may alter metformin clearance (${profileMedsRaw}).`,
    });
  }

  // 2. Allergies / Cross-Reactivity
  if (isAmoxicillin && /penicillin|amoxicillin|beta-lactam|cephalosporin/.test(allergies)) {
    alerts.push({
      category: 'Allergy / Cross-Reactivity',
      severity: 'High',
      title: 'Beta-Lactam Allergy / Cross-Reactivity',
      detail: `Patient allergy profile lists "${allergiesRaw}".`,
    });
  } else if (allergies && drug && allergies.includes(drug.split(/\s+/)[0])) {
    alerts.push({
      category: 'Allergy / Cross-Reactivity',
      severity: 'High',
      title: 'Direct Drug Allergy Match',
      detail: `Patient allergy profile lists "${allergiesRaw}".`,
    });
  }

  // 3. Duplicate Therapy against patient profile
  const drugToken = drug.split(/\s+/)[0];
  if (drugToken && profileMeds.includes(drugToken)) {
    alerts.push({
      category: 'Duplicate Therapy',
      severity: 'High',
      title: 'Duplicate Therapy on Profile',
      detail: `${drugToken} already appears in patient profile medications.`,
    });
  }
  if (isAtorvastatin && /simvastatin|rosuvastatin|pravastatin|lovastatin/.test(profileMeds)) {
    alerts.push({
      category: 'Duplicate Therapy',
      severity: 'High',
      title: 'Duplicate Statin Class',
      detail: 'Another statin is already present in patient profile medications.',
    });
  }

  // 4. Dose Appropriateness by age & condition
  if (isAtorvastatin && (sig.includes('bid') || sig.includes('twice') || sig.includes('tid') || sig.includes('three times'))) {
    alerts.push({
      category: 'Dose Appropriateness',
      severity: 'High',
      title: 'Frequency Outside Standard Range',
      detail: 'Atorvastatin is typically once daily; verify multi-daily dosing with prescriber.',
    });
  }
  if (isMetformin && /renal|ckd|kidney/.test(conditions) && /2000|2500|2550|3000/.test(strength)) {
    alerts.push({
      category: 'Dose Appropriateness',
      severity: 'High',
      title: 'Renal Condition Dose Check',
      detail: 'Verify eGFR/renal dosing limits for metformin against documented kidney condition.',
    });
  }
  if (isAtorvastatin && /pregnancy|pregnant/.test(conditions)) {
    alerts.push({
      category: 'Dose Appropriateness',
      severity: 'High',
      title: 'Pregnancy Contraindication',
      detail: 'Statin therapy is contraindicated in documented pregnancy.',
    });
  }
  if (age !== null && age < 18 && (isAtorvastatin || isMetformin)) {
    alerts.push({
      category: 'Dose Appropriateness',
      severity: 'Moderate',
      title: 'Pediatric Dose Review',
      detail: `Patient age ${age} yrs: confirm pediatric indication and dosing.`,
    });
  }

  return alerts;
}
