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

function getProfileText(rx: RxRecord, kind: 'meds' | 'allergies' | 'renal'): string {
  const rec = rx as unknown as Record<string, unknown>;
  const profile = (rec.patientProfile || {}) as Record<string, unknown>;

  if (kind === 'meds') {
    const fromField = getField(rx, ['existingMedications', 'profileMedications', 'medications']);
    if (fromField) return fromField;
    const active = profile.activeMeds;
    if (Array.isArray(active)) return active.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    return String(active || '').trim();
  }

  if (kind === 'allergies') {
    const fromField = getField(rx, ['allergies', 'drugAllergies']);
    if (fromField) return fromField;
    const allergies = profile.allergies;
    if (Array.isArray(allergies)) return allergies.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    return String(allergies || '').trim();
  }

  const fromField = getField(rx, ['conditions', 'medicalConditions', 'diagnosis']);
  if (fromField) return fromField;
  return String(profile.renalNote || '').trim();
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

function parseNumber(val: string): number | null {
  const m = val.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

export function evaluateTherapeuticAppropriateness(rx: RxRecord): ClinicalAlert[] {
  const alerts: ClinicalAlert[] = [];
  const drug = getField(rx, ['drugName']).toLowerCase();
  const rawStrength = getField(rx, ['strength']).toLowerCase();
  const embeddedStrength = (drug.match(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml)\b/gi) || []).join(' ').toLowerCase();
  const strength = `${rawStrength} ${embeddedStrength}`.trim();
  const sig = getField(rx, ['sigShorthand', 'sigShort', 'sigTranslated']).toLowerCase();
  const dob = getField(rx, ['dob']);
  const age = calcAgeYears(dob);

  const dispenseQty = parseNumber(getField(rx, ['dispenseQty', 'prescribedQty']));
  const daysSupply = parseNumber(getField(rx, ['daysSupply']));

  const profileMedsRaw = getProfileText(rx, 'meds');
  const allergiesRaw = getProfileText(rx, 'allergies');
  const conditionsRaw = getProfileText(rx, 'renal');

  const profileMeds = profileMedsRaw.toLowerCase();
  const allergies = allergiesRaw.toLowerCase();
  const conditions = conditionsRaw.toLowerCase();

  const isAtorvastatin = drug.includes('atorvastatin') || drug.includes('lipitor');
  const isMetformin = drug.includes('metformin') || drug.includes('glucophage');
  const isAmoxicillin = drug.includes('amoxicillin');
  const isWarfarinOrDoac = /warfarin|apixaban|rivaroxaban|dabigatran|edoxaban/.test(drug);
  const isSsriOrSnri = /sertraline|fluoxetine|paroxetine|citalopram|escitalopram|venlafaxine|duloxetine/.test(drug);
  const isBenzodiazepineOrZDrug = /lorazepam|diazepam|alprazolam|clonazepam|zolpidem|zopiclone/.test(drug);
  const isOpioid = /oxycodone|hydromorphone|morphine|codeine|tramadol|fentanyl/.test(drug);

  // 1. Drug-Drug Interactions against patient profile medications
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
  if (isWarfarinOrDoac && /ibuprofen|naproxen|diclofenac|celecoxib|aspirin|asa|clopidogrel/.test(profileMeds)) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'High',
      title: 'Bleeding Risk — Anticoagulant + Antiplatelet/NSAID',
      detail: `Active profile includes bleeding-risk agent (${profileMedsRaw}).`,
    });
  }
  if (isSsriOrSnri && /tramadol|linezolid|moclobemide|triptan|sumatriptan|maoi/.test(profileMeds)) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'High',
      title: 'Serotonin Toxicity Risk',
      detail: `Active profile therapy may increase serotonergic risk (${profileMedsRaw}).`,
    });
  }
  if (isOpioid && (isBenzodiazepineOrZDrug || /lorazepam|diazepam|alprazolam|clonazepam|zolpidem|zopiclone/.test(profileMeds))) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'High',
      title: 'CNS / Respiratory Depression Co-Prescribing',
      detail: 'Concurrent opioid and benzodiazepine/sedative therapy requires high-alert review.',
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
  } else if (allergies && !allergies.includes('nkda') && drug && allergies.includes(drug.split(/\s+/)[0])) {
    alerts.push({
      category: 'Allergy / Cross-Reactivity',
      severity: 'High',
      title: 'Direct Drug Allergy Match',
      detail: `Patient allergy profile lists "${allergiesRaw}".`,
    });
  }

  // 3. Duplicate Therapy against patient profile
  const drugToken = drug.split(/\s+/)[0];
  if (drugToken && drugToken.length >= 4 && profileMeds.includes(drugToken)) {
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

  // 4. Dose Appropriateness by age, condition & supply math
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
  if (age !== null && age >= 65 && isBenzodiazepineOrZDrug) {
    alerts.push({
      category: 'Dose Appropriateness',
      severity: 'Moderate',
      title: 'Older Adult Sedative Caution (Beers)',
      detail: `Patient age ${age} yrs: benzodiazepines/Z-drugs carry elevated fall and delirium risk.`,
    });
  }
  if (dispenseQty !== null && daysSupply !== null && daysSupply > 0) {
    const rate = dispenseQty / daysSupply;
    if (rate > 12) {
      alerts.push({
        category: 'Dose Appropriateness',
        severity: 'Moderate',
        title: 'High Daily Unit Rate',
        detail: `Dispense rate is ${rate.toFixed(1)} units/day (${dispenseQty} over ${daysSupply} days); confirm SIG and pack size.`,
      });
    }
  }

  return alerts;
}
