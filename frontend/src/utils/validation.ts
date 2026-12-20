import type { RxFields } from '../types/smartrx';

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addTwoYearsIso(isoDate: string): string {
  const base = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setFullYear(base.getFullYear() + 2);
  return base.toISOString().slice(0, 10);
}

export function emptyFields(): RxFields {
  const today = todayIso();
  return {
    rxNumber: '',
    clinicName: '',
    clinicAddress: '',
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
    writtenDate: today,
    serviceDate: today,
    expiryDate: addTwoYearsIso(today),
  };
}

export function validateRxFields(f: RxFields): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!f.rxNumber.trim() || !/^[A-Z0-9-]{4,20}$/i.test(f.rxNumber.trim())) {
    errors.rxNumber = 'Use 4-20 alphanumeric/dash chars (e.g. RX-884120).';
  }
  if (!f.patientName.trim() || f.patientName.trim().length < 2) {
    errors.patientName = 'Patient full name is required.';
  }
  if (!f.prescriberName.trim() || f.prescriberName.trim().length < 3) {
    errors.prescriberName = 'Prescriber name is required.';
  }
  if (!/^\d{5,8}$/.test(f.cpsoLicense.trim())) {
    errors.cpsoLicense = 'CPSO license must be 5-8 digits.';
  }
  if (!/^\d{3}-\d{3}-\d{4}$/.test(f.phone.trim())) {
    errors.phone = 'Format: 416-555-0148.';
  }
  if (!/^\d{8}$/.test(f.din.trim())) {
    errors.din = 'DIN must be 8 digits (e.g. 02230711).';
  }
  if (!f.drugName.trim()) {
    errors.drugName = 'Medication name is required.';
  }
  if (!f.sigTranslated.trim()) {
    errors.sigTranslated = 'Translated label instruction is required.';
  }
  const tx = Number(f.txQty);
  if (!Number.isFinite(tx) || tx <= 0 || tx > 999) {
    errors.txQty = 'Tx Qty must be 1-999.';
  }
  const days = Number(f.daysSupply);
  if (!Number.isFinite(days) || days <= 0 || days > 365) {
    errors.daysSupply = 'Days supply must be 1-365.';
  }
  if (f.patientAddress.trim() && !/[A-Z]\d[A-Z]\s?\d[A-Z]\d/i.test(f.patientAddress)) {
    errors.patientAddress = 'Include valid Canadian postal code (e.g. M5C 1G6).';
  }
  if (f.writtenDate && f.serviceDate && f.writtenDate > f.serviceDate) {
    errors.serviceDate = 'Service date cannot be earlier than written date.';
  }
  return errors;
}
