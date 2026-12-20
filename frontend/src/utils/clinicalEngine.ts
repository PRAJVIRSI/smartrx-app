import type { RxRecord } from '../types/smartrx';

export type ClinicalAlertSeverity = 'High' | 'Moderate' | 'Info';

export interface ClinicalAlert {
  category:
    | 'Indication'
    | 'Dose Range & Frequency'
    | 'Renal / Hepatic'
    | 'Allergy / Cross-Reactivity'
    | 'Drug-Drug Interaction'
    | 'Duplicate Therapy'
    | 'Age / Pregnancy';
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

  const isAtorvastatin = drug.includes('atorvastatin') || drug.includes('lipitor');
  const isMetformin = drug.includes('metformin') || drug.includes('glucophage');
  const isAmoxicillin = drug.includes('amoxicillin');

  // 1. Indication
  if (isAtorvastatin) {
    alerts.push({
      category: 'Indication',
      severity: 'Info',
      title: 'Confirm Indication',
      detail: 'Verify lipid-lowering or cardiovascular risk-reduction indication (dyslipidemia / ASCVD prevention).',
    });
  } else if (isMetformin) {
    alerts.push({
      category: 'Indication',
      severity: 'Info',
      title: 'Confirm Indication',
      detail: 'Verify glycemic control indication (e.g., Type 2 diabetes mellitus).',
    });
  } else if (isAmoxicillin) {
    alerts.push({
      category: 'Indication',
      severity: 'Info',
      title: 'Confirm Indication & Culture',
      detail: 'Confirm suspected bacterial infection, site of infection, and appropriate antibiotic duration.',
    });
  }

  // 2. Dose Range & Frequency
  if (isAtorvastatin && (sig.includes('bid') || sig.includes('twice') || sig.includes('tid') || sig.includes('three times'))) {
    alerts.push({
      category: 'Dose Range & Frequency',
      severity: 'High',
      title: 'Unusual Atorvastatin Frequency',
      detail: 'Atorvastatin is typically dosed once daily (OD/QHS). Verify prescribed twice/three-times daily frequency.',
    });
  }
  if (isMetformin && /2500|3000|3500/.test(strength)) {
    alerts.push({
      category: 'Dose Range & Frequency',
      severity: 'High',
      title: 'High Metformin Dose',
      detail: 'Verify total daily dose does not exceed usual maximum (typically 2000–2550 mg/day).',
    });
  }
  if (isAmoxicillin && sig.includes('qd') && !sig.includes('bid') && !sig.includes('tid')) {
    alerts.push({
      category: 'Dose Range & Frequency',
      severity: 'Moderate',
      title: 'Check Amoxicillin Dosing Interval',
      detail: 'Amoxicillin is generally dosed BID or TID depending on indication and severity.',
    });
  }

  // 3. Renal / Hepatic Considerations
  if (isMetformin) {
    alerts.push({
      category: 'Renal / Hepatic',
      severity: 'Moderate',
      title: 'Renal Function (eGFR) Check',
      detail: 'Verify recent eGFR; reduce dose or avoid metformin in severe renal impairment (eGFR < 30 mL/min/1.73m²).',
    });
  }
  if (isAtorvastatin) {
    alerts.push({
      category: 'Renal / Hepatic',
      severity: 'Moderate',
      title: 'Hepatic Considerations',
      detail: 'Confirm no active liver disease or unexplained persistent transaminase elevations.',
    });
  }
  if (isAmoxicillin && age !== null && age >= 65) {
    alerts.push({
      category: 'Renal / Hepatic',
      severity: 'Moderate',
      title: 'Geriatric Renal Adjustment',
      detail: 'Confirm CrCl/eGFR in older adult patients; adjust amoxicillin interval if severely reduced.',
    });
  }

  // 4. Allergies / Cross-Reactivity
  if (isAmoxicillin) {
    alerts.push({
      category: 'Allergy / Cross-Reactivity',
      severity: 'High',
      title: 'Beta-Lactam / Penicillin Allergy Screen',
      detail: 'Verify patient profile for penicillin or cephalosporin hypersensitivity prior to dispensing.',
    });
  }

  // 5. Drug-Drug Interactions
  if (isAtorvastatin) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'Moderate',
      title: 'CYP3A4 / Statin Interactions',
      detail: 'Screen profile for strong CYP3A4 inhibitors (e.g., clarithromycin, itraconazole) and excess grapefruit intake.',
    });
  }
  if (isMetformin) {
    alerts.push({
      category: 'Drug-Drug Interaction',
      severity: 'Moderate',
      title: 'Contrast Media & Alcohol',
      detail: 'Screen for iodinated contrast procedures and excessive alcohol use (lactic acidosis risk).',
    });
  }

  // 6. Duplicate Therapy
  alerts.push({
    category: 'Duplicate Therapy',
    severity: 'Info',
    title: 'Profile Duplicate Therapy Check',
    detail: 'Confirm no active duplicate medication or same-class therapy on patient profile (demo single-Rx view).',
  });

  // 7. Age / Pregnancy Contraindications
  if (isAtorvastatin) {
    alerts.push({
      category: 'Age / Pregnancy',
      severity: 'High',
      title: 'Pregnancy / Lactation Contraindication',
      detail: 'Statins are generally contraindicated in pregnancy and breastfeeding. Confirm status if of childbearing potential.',
    });
  }
  if (age !== null && age < 18) {
    alerts.push({
      category: 'Age / Pregnancy',
      severity: 'Moderate',
      title: 'Pediatric Patient (<18 yrs)',
      detail: `Patient age ${age} yrs: verify weight-based dosing and pediatric appropriateness.`,
    });
  }

  return alerts;
}
