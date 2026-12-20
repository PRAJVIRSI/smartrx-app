import type { RxFields } from '../types/smartrx';
import { translateSigShorthand } from './sig';

export interface ImageVerificationReport {
  passed: boolean;
  fieldMismatches: Partial<Record<keyof RxFields, string>>;
  details: { field: keyof RxFields; label: string; entered: string; expected: string }[];
}

const FIELD_LABELS: Record<keyof RxFields, string> = {
  patientName: 'Patient Name',
  dob: 'Date of Birth',
  rxNumber: 'Rx Number',
  prescriberName: 'Prescriber Name',
  cpsoLicense: 'CPSO #',
  clinicAddress: 'Clinic Address',
  phone: 'Phone',
  fax: 'Fax',
  din: 'DIN',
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

const NUMERIC_KEYS = new Set<keyof RxFields>([
  'prescribedQty',
  'refills',
  'totalQty',
  'txQty',
  'daysSupply',
  'intervalDays',
  'qtyRemaining',
  'refillsRemaining',
]);

function normalizeValue(key: keyof RxFields, raw: string): string {
  const trimmed = raw.trim();
  if (NUMERIC_KEYS.has(key)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? String(n) : trimmed;
  }
  if (key === 'din') {
    return trimmed.replace(/\D/g, '');
  }
  if (key === 'sigTranslated') {
    return translateSigShorthand(trimmed).toLowerCase();
  }
  return trimmed.toLowerCase().replace(/\s+/g, ' ');
}

export function verifyFieldsAgainstImage(
  entered: RxFields,
  groundTruth: RxFields
): ImageVerificationReport {
  const fieldMismatches: Partial<Record<keyof RxFields, string>> = {};
  const details: ImageVerificationReport['details'] = [];

  (Object.keys(FIELD_LABELS) as (keyof RxFields)[]).forEach((key) => {
    const actualRaw = entered[key] ?? '';
    const expectedRaw = groundTruth[key] ?? '';
    if (!expectedRaw.trim() && !actualRaw.trim()) return;

    const actualNorm = normalizeValue(key, actualRaw);
    const expectedNorm = normalizeValue(key, expectedRaw);

    if (actualNorm !== expectedNorm) {
      const msg = `Image mismatch: expected "${expectedRaw || '—'}", got "${actualRaw || 'blank'}"`;
      fieldMismatches[key] = msg;
      details.push({
        field: key,
        label: FIELD_LABELS[key],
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
