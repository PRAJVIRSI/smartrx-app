import React from 'react';
import { translateOntarioSig } from '../utils/ontarioRx';

export interface DataEntryFields {
  patientName: string;
  dob: string;
  healthCard: string;
  address: string;
  phone: string;
  prescriberName: string;
  licenseNumber: string;
  prescriberAddress: string;
  prescriberPhone: string;
  prescriberFax: string;
  drugName: string;
  din: string;
  sigShort: string;
  prescribedQty: number;
  refills: number;
  dispenseQty: number;
  daysSupply: number;
  interval: string;
  serviceDate: string;
  writtenDate: string;
  expiryDate: string;
}

interface DataEntryFormProps {
  txNumber: string;
  stageLabel?: string;
  actionLabel?: string;
  showActionButton?: boolean;
  fields: DataEntryFields;
  dpdLoading?: boolean;
  dpdStatus?: string;
  onChange: <K extends keyof DataEntryFields>(key: K, value: DataEntryFields[K]) => void;
  onLookupDpd: () => void;
  onAutoAction?: () => void;
  onSubmit: () => void;
  submitLabel?: string;
}

export function addTwoYearsDateInput(isoDate: string): string {
  const base = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  base.setFullYear(base.getFullYear() + 2);
  return base.toISOString().slice(0, 10);
}

export const DataEntryForm: React.FC<DataEntryFormProps> = ({
  txNumber,
  stageLabel = 'Ontario Data Entry',
  actionLabel = 'Auto Data Entry',
  showActionButton = true,
  fields,
  dpdLoading = false,
  dpdStatus,
  onChange,
  onLookupDpd,
  onAutoAction,
  onSubmit,
  submitLabel = 'Submit to Data Verification',
}) => {
  const prescribedQty = Math.max(0, Number(fields.prescribedQty) || 0);
  const refills = Math.max(0, Number(fields.refills) || 0);
  const totalQty = prescribedQty + prescribedQty * refills;
  const sigTranslation = translateOntarioSig(fields.sigShort || '');

  const handleServiceDateChange = (nextDate: string) => {
    onChange('serviceDate', nextDate);
    if (!fields.writtenDate) onChange('writtenDate', nextDate);
    onChange('expiryDate', addTwoYearsDateInput(nextDate));
  };

  return (
    <div className="space-y-4 rounded-xl border border-[#cfd9d4] bg-white p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3eae6] pb-3">
        <div>
          <span className="font-mono text-sm font-bold text-[#1f6b5b]">{txNumber}</span>
          <span className="ml-2 text-[11px] text-[#5c6d67]">{stageLabel}</span>
        </div>
        {showActionButton && onAutoAction && (
          <button
            type="button"
            onClick={onAutoAction}
            className="rounded-lg border border-[#1f6b5b] bg-[#e6f3ee] px-3 py-1.5 font-semibold text-[#1f6b5b] hover:bg-[#d4ebe2]"
          >
            {actionLabel}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Patient Name</span>
          <input value={fields.patientName} onChange={(e) => onChange('patientName', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">DOB</span>
          <input type="date" value={fields.dob} onChange={(e) => onChange('dob', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Health Card # (Optional)</span>
          <input value={fields.healthCard} onChange={(e) => onChange('healthCard', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Phone Number</span>
          <input value={fields.phone} onChange={(e) => onChange('phone', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="font-semibold text-[#5c6d67]">Patient Address (Optional)</span>
          <input value={fields.address} onChange={(e) => onChange('address', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Prescriber Name</span>
          <input value={fields.prescriberName} onChange={(e) => onChange('prescriberName', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">License #</span>
          <input value={fields.licenseNumber} onChange={(e) => onChange('licenseNumber', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="font-semibold text-[#5c6d67]">Prescriber Address</span>
          <input value={fields.prescriberAddress} onChange={(e) => onChange('prescriberAddress', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Prescriber Phone</span>
          <input value={fields.prescriberPhone} onChange={(e) => onChange('prescriberPhone', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Prescriber Fax</span>
          <input value={fields.prescriberFax} onChange={(e) => onChange('prescriberFax', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Medication Name</span>
          <input value={fields.drugName} onChange={(e) => onChange('drugName', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <div className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">DIN (Health Canada DPD)</span>
          <div className="flex gap-1.5">
            <input value={fields.din} onChange={(e) => onChange('din', e.target.value)} placeholder="Fetch from DPD" className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5 font-mono" />
            <button type="button" disabled={dpdLoading} onClick={onLookupDpd} className="rounded border border-[#1f6b5b] bg-[#e6f3ee] px-2.5 font-semibold text-[#1f6b5b]">
              {dpdLoading ? '...' : 'DPD'}
            </button>
          </div>
          {dpdStatus && <p className="text-[11px] text-[#5c6d67]">{dpdStatus}</p>}
        </div>

        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">SIG Shorthand</span>
          <input value={fields.sigShort} onChange={(e) => onChange('sigShort', e.target.value)} placeholder="e.g. BID, TID, HS, 1D, Q8H" className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <div className="space-y-1 rounded bg-[#f3f6f4] p-2">
          <span className="font-semibold text-[#5c6d67]">Auto-Translated SIG</span>
          <p className="font-medium text-[#182422]">{sigTranslation.translated || '—'}</p>
        </div>

        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Prescribed Qty</span>
          <input type="number" min={0} value={prescribedQty} onChange={(e) => onChange('prescribedQty', Math.max(0, Number(e.target.value) || 0))} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Refills</span>
          <input type="number" min={0} value={refills} onChange={(e) => onChange('refills', Math.max(0, Number(e.target.value) || 0))} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>

        <div className="space-y-1 rounded bg-[#f3f6f4] p-2">
          <span className="font-semibold text-[#5c6d67]">Total Qty (Prescribed + Refills)</span>
          <p className="font-mono text-sm font-bold text-[#182422]">{totalQty}</p>
        </div>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Tx / Dispense Qty</span>
          <input type="number" min={0} value={fields.dispenseQty} onChange={(e) => onChange('dispenseQty', Math.max(0, Number(e.target.value) || 0))} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Days Supply</span>
          <input type="number" min={1} value={fields.daysSupply} onChange={(e) => onChange('daysSupply', Math.max(1, Number(e.target.value) || 1))} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Interval</span>
          <input value={fields.interval} onChange={(e) => onChange('interval', e.target.value)} placeholder="e.g. Q12H, Q8H, Daily" className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Service Date</span>
          <input type="date" value={fields.serviceDate} onChange={(e) => handleServiceDateChange(e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-[#5c6d67]">Written Date</span>
          <input type="date" value={fields.writtenDate} onChange={(e) => onChange('writtenDate', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="font-semibold text-[#5c6d67]">Expiry Date (Default +2 Years)</span>
          <input type="date" value={fields.expiryDate} onChange={(e) => onChange('expiryDate', e.target.value)} className="w-full rounded border border-[#c6d1cb] px-2.5 py-1.5" />
        </label>
      </div>

      <div className="flex justify-end border-t border-[#e3eae6] pt-3">
        <button type="button" onClick={onSubmit} className="rounded-lg bg-[#1f6b5b] px-4 py-2 font-semibold text-white hover:bg-[#154c40]">
          {submitLabel}
        </button>
      </div>
    </div>
  );
};
