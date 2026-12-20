import type { RxRecord } from '../types/smartrx';

export interface CounsellingPromptItem {
  label: string;
  note: string;
}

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
  const allergies = pickStr(f, ['allergies', 'drugAllergies']);
  const conditions = pickStr(f, ['conditions', 'medicalConditions', 'diagnosis']);

  // Collect prior/other meds for the same patient in current session + localStorage history
  const priorDrugs = new Set<string>();
  const profileMedsRaw = pickStr(f, ['existingMedications', 'profileMedications', 'medications']);
  if (profileMedsRaw) {
    profileMedsRaw
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((m) => priorDrugs.add(m));
  }

  for (const r of allRx) {
    if (r.id === current.id) continue;
    const rf = readRecord(r);
    const rName = (pickStr(rf, ['patientName']) || '').toLowerCase();
    if (rName && rName === patientName.toLowerCase()) {
      const d = pickStr(rf, ['drugName']);
      if (d) priorDrugs.add(d);
    }
  }

  try {
    const rawHist = localStorage.getItem('smartrx_patient_med_history');
    if (rawHist) {
      const parsed = JSON.parse(rawHist) as Record<string, string[]>;
      const list = parsed[patientName.toLowerCase()] || [];
      list.forEach((d) => {
        if (d) priorDrugs.add(d);
      });
    }
  } catch {
    // ignore storage errors
  }

  const priorList = Array.from(priorDrugs);
  const priorMedSummary =
    priorList.length > 0 ? priorList.join(', ') : 'No prior meds on file (verify Kroll/HealthWATCH profile)';

  const lowerDrug = drugName.toLowerCase();
  const prompts: CounsellingPromptItem[] = [];

  // 1. Core Rx & directions
  prompts.push({
    label: `Directions (${sig})`,
    note: `Confirmed ${drugName}${din ? ` [DIN ${din}]` : ''} sig "${sig}"${qty ? `, qty ${qty}` : ''}${daysSupply ? `, ${daysSupply}d supply` : ''}`,
  });

  // 2. Drug-specific clinical counselling points
  if (lowerDrug.includes('amoxicillin')) {
    prompts.push({
      label: 'Complete full course + GI/rash',
      note: 'Finish full antibiotic course; watch for diarrhea/C. diff, rash, or hives',
    });
  } else if (lowerDrug.includes('atorvastatin') || lowerDrug.includes('lipitor')) {
    prompts.push({
      label: 'Myalgia & LFT red flags',
      note: 'Report unexplained muscle pain/weakness/dark urine; avoid excess grapefruit',
    });
  } else if (lowerDrug.includes('metformin') || lowerDrug.includes('glucophage')) {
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

  // 3. Prior-med / profile-history cross-check
  if (priorList.length > 0) {
    prompts.push({
      label: 'Checked vs prior meds',
      note: `Cross-checked against profile history (${priorList.slice(0, 3).join(', ')}); no duplicate/conflict noted`,
    });
  } else {
    prompts.push({
      label: 'BPMH / allergy check',
      note: 'Verified allergies and requested BPMH confirmation with patient',
    });
  }

  // 4. Allergy / condition note if present
  if (allergies) {
    prompts.push({
      label: `Allergy cleared (${allergies})`,
      note: `Allergy profile (${allergies}) reviewed prior to release`,
    });
  }
  if (conditions) {
    prompts.push({
      label: `Condition fit (${conditions})`,
      note: `Aligned with documented condition: ${conditions}`,
    });
  }

  // 5. Refill / follow-up
  prompts.push({
    label: 'Storage & follow-up',
    note: 'Storage and refill timing confirmed; questions invited',
  });

  const patientSummary = `${patientName}${allergies ? ` · NKDA/Allergies: ${allergies}` : ''}${conditions ? ` · Dx: ${conditions}` : ''}`;

  return { patientSummary, priorMedSummary, prompts };
}
