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

/** Total Qty = Prescribed Qty + (Prescribed Qty * Refills), e.g., 30 + (30 * 3) = 120 */
export function computeTotalQty(prescribedQty: string, refills: string): string {
  const rxQty = Number(prescribedQty);
  const rf = Number(refills);
  if (!Number.isFinite(rxQty) || rxQty <= 0) return '';
  const safeRefills = Number.isFinite(rf) && rf >= 0 ? rf : 0;
  return String(Math.round(rxQty + rxQty * safeRefills));
}

export function emptyFields(): RxFields {
  const today = todayIso();
  return {
    patientName: '',
    dob: '',
    prescriberName: '',
    cpsoLicense: '',
    clinicAddress: '',
    phone: '',
    fax: '',
    rxNumber: '',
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
    intervalDays: '',
    totalQty: '',
    qtyRemaining: '',
    refillsRemaining: '',
    writtenDate: today,
    serviceDate: today,
    expiryDate: addTwoYearsIso(today),
  };
}

export function validateRxFields(f: RxFields): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!f.patientName.trim() || f.patientName.trim().length < 2) {
    errors.patientName = 'Required.';
  }
  if (!f.dob.trim()) {
    errors.dob = 'Required.';
  }
  if (!f.prescriberName.trim() || f.prescriberName.trim().length < 3) {
    errors.prescriberName = 'Required.';
  }
  if (!/^\d{5,8}$/.test(f.cpsoLicense.trim())) {
    errors.cpsoLicense = '5-8 digits.';
  }
  if (!f.clinicAddress.trim()) {
    errors.clinicAddress = 'Required.';
  }
  if (!/^\d{3}-\d{3}-\d{4}$/.test(f.phone.trim())) {
    errors.phone = 'Format: 416-555-0148.';
  }
  if (f.fax.trim() && !/^\d{3}-\d{3}-\d{4}$/.test(f.fax.trim())) {
    errors.fax = 'Format: 416-555-0192.';
  }
  if (!f.rxNumber.trim() || !/^[A-Z0-9-]{4,20}$/i.test(f.rxNumber.trim())) {
    errors.rxNumber = '4-20 chars (e.g. RX-884120).';
  }
  if (!f.drugName.trim()) {
    errors.drugName = 'Required.';
  }
  if (!/^\d{8}$/.test(f.din.trim())) {
    errors.din = '8-digit DIN.';
  }
  const rxQty = Number(f.prescribedQty);
  if (!Number.isFinite(rxQty) || rxQty <= 0 || rxQty > 9999) {
    errors.prescribedQty = '1-9999.';
  }
  const tx = Number(f.txQty);
  if (!Number.isFinite(tx) || tx <= 0 || tx > 9999) {
    errors.txQty = '1-9999.';
  }
  const days = Number(f.daysSupply);
  if (!Number.isFinite(days) || days <= 0 || days > 365) {
    errors.daysSupply = '1-365.';
  }
  if (f.writtenDate && f.serviceDate && f.writtenDate > f.serviceDate) {
    errors.serviceDate = 'Before written date.';
  }
  return errors;
}
