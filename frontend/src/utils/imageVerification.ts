import type { RxFields } from '../types/smartrx';
import { translateSigShorthand } from './sig';

export type VerifiableFieldKey = keyof RxFields | 'patientHcn' | 'patientAddress';
type ExtendedRxFields = RxFields & { patientHcn?: string; patientAddress?: string };

export interface ImageVerificationReport {
  passed: boolean;
  fieldMismatches: Partial<Record<VerifiableFieldKey, string>>;
  details: { field: VerifiableFieldKey; label: string; entered: string; expected: string }[];
}

const FIELD_LABELS: Partial<Record<VerifiableFieldKey, string>> = {
  patientName: 'Patient Name',
  dob: 'Date of Birth',
  patientHcn: 'Patient HCN',
  patientAddress: 'Patient Address',
  prescriberName: 'Prescriber Name',
  cpsoLicense: 'CPSO #',
  clinicAddress: 'Clinic Address',
  phone: 'Phone',
  fax: 'Fax',
  drugName: 'Medication Name',
  strength: 'Strength',
  dosageForm: 'Dosage Form',
  sigShorthand: 'SIG Shorthand',
  sigTranslated: 'Translated Directions',
  prescribedQty: 'Prescribed Qty',
  refills: 'Refills',
  totalQty: 'Total Qty',
  txQty: 'Tx Qty',
  daysSupply: 'Days Supply',
  intervalDays: 'Interval (Days)',
  qtyRemaining: 'Qty Remaining',
  refillsRemaining: 'Refills Remaining',
  writtenDate: 'Written Date',
  serviceDate: 'Service Date',
  expiryDate: 'Expiry Date',
};

const NUMERIC_KEYS = new Set<VerifiableFieldKey>([
  'prescribedQty',
  'refills',
  'totalQty',
  'txQty',
  'daysSupply',
  'intervalDays',
  'qtyRemaining',
  'refillsRemaining',
]);

function stripOralRoute(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(by mouth|p\.?o\.?|orally|per os)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeValue(key: VerifiableFieldKey, raw: string): string {
  const trimmed = raw.trim();
  if (NUMERIC_KEYS.has(key)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? String(n) : trimmed;
  }
  if (key === 'sigTranslated') {
    const expanded = translateSigShorthand(trimmed) || trimmed;
    return stripOralRoute(expanded);
  }
  if (key === 'sigShorthand') {
    return stripOralRoute(trimmed);
  }
  return trimmed.toLowerCase().replace(/\s+/g, ' ');
}


const FIELD_ALIASES: Partial<Record<VerifiableFieldKey, string[]>> = {
  patientHcn: ['patientHcn', 'healthCard'],
  patientAddress: ['patientAddress', 'address'],
  cpsoLicense: ['cpsoLicense', 'licenseNumber'],
  clinicAddress: ['clinicAddress', 'prescriberAddress'],
  sigShorthand: ['sigShorthand', 'sigShort'],
  txQty: ['txQty', 'dispenseQty'],
  intervalDays: ['intervalDays', 'interval'],
};

function readFieldValue(record: Record<string, unknown>, key: VerifiableFieldKey): string {
  const candidates = FIELD_ALIASES[key] || [key];
  for (const k of candidates) {
    const v = record[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return '';
}

export function verifyFieldsAgainstImage(
  entered: RxFields,
  groundTruth: RxFields
): ImageVerificationReport {
  const actualExt = entered as unknown as Record<string, unknown>;
  const expectedExt = groundTruth as unknown as Record<string, unknown>;
  const fieldMismatches: Partial<Record<VerifiableFieldKey, string>> = {};
  const details: ImageVerificationReport['details'] = [];

  (Object.keys(FIELD_LABELS) as VerifiableFieldKey[]).forEach((key) => {
    const label = FIELD_LABELS[key];
    if (!label) return;

    const expectedRaw = readFieldValue(expectedExt, key);
    const actualRaw = readFieldValue(actualExt, key);

    if (!expectedRaw && !actualRaw) return;
    if (!expectedRaw && (key === 'patientHcn' || key === 'patientAddress')) return;

    const actualNorm = normalizeValue(key, actualRaw);
    const expectedNorm = normalizeValue(key, expectedRaw);

    if (actualNorm !== expectedNorm) {
      fieldMismatches[key] = `Expected "${expectedRaw || 'blank'}", got "${actualRaw || 'blank'}"`;
      details.push({
        field: key,
        label,
        entered: actualRaw || '(blank)',
        expected: expectedRaw || '(blank)',
      });
    }
  });

  return {
    passed: details.length === 0,
    fieldMismatches,
    details,
  };
}
