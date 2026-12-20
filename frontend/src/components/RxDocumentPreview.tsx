import React from 'react';
import type { RxRecord } from '../types/smartrx';

export const RxDocumentPreview: React.FC<{ rx: RxRecord }> = ({ rx }) => {
  const f = rx.groundTruth;

  if (rx.sourceImageUrl) {
    return (
      <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600">
          <span>{rx.sourceLabel}</span>
          <span className="font-mono font-semibold text-slate-800">{f.rxNumber}</span>
        </div>
        <img
          src={rx.sourceImageUrl}
          alt={rx.sourceLabel}
          className="max-h-[680px] w-full bg-slate-100 object-contain p-2"
        />
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-300 bg-white p-5 font-sans text-slate-900 shadow-sm">
      <div className="border-2 border-slate-800 px-3 py-2">
        <p className="text-sm font-extrabold tracking-wide text-slate-900">
          PRESCRIPTION — SYNTHETIC TEST DATA
        </p>
        <p className="text-xs text-slate-600">
          {f.clinicName} &nbsp;|&nbsp; {f.clinicAddress}
        </p>
      </div>

      <div className="mt-4 space-y-3 text-xs">
        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Prescriber Information
          </p>
          <p className="mt-1.5"><span className="font-medium text-slate-500">Doctor Name:</span> {f.prescriberName}</p>
          <p><span className="font-medium text-slate-500">License # (CPSO):</span> {f.cpsoLicense}</p>
          <p><span className="font-medium text-slate-500">Phone:</span> {f.phone} &nbsp;&nbsp; <span className="font-medium text-slate-500">Fax:</span> {f.fax}</p>
          <p><span className="font-medium text-slate-500">Clinic Address:</span> {f.clinicAddress}</p>
        </div>

        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Patient Information
          </p>
          <p className="mt-1.5"><span className="font-medium text-slate-500">Patient Name:</span> {f.patientName}</p>
          <p><span className="font-medium text-slate-500">DOB:</span> {f.dob} &nbsp;&nbsp; <span className="font-medium text-slate-500">Gender:</span> {f.gender}</p>
          <p><span className="font-medium text-slate-500">Address:</span> {f.patientAddress}</p>
        </div>

        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Medication &amp; Sig Details
          </p>
          <p className="mt-1.5 font-semibold text-slate-900">
            {f.drugName} {f.strength} {f.dosageForm}
          </p>
          <p className="text-slate-600"><span className="font-medium">SIG Shorthand:</span> <span className="font-mono">{f.sigShorthand}</span></p>
          <p className="text-slate-700"><span className="font-medium">Label Instruction:</span> {f.sigTranslated}</p>
        </div>

        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Quantity &amp; Dispensing Parameters
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-slate-700">
            <p>Prescribed Qty: <strong>{f.prescribedQty}</strong></p>
            <p>No. Refills: <strong>{f.refills}</strong></p>
            <p>Tx Qty: <strong>{f.txQty}</strong></p>
            <p>Days Supply: <strong>{f.daysSupply}</strong></p>
            <p>Total Prescribed: <strong>{f.totalQty}</strong></p>
            <p>Qty Remaining: <strong>{f.qtyRemaining}</strong></p>
            <p>Refills Remaining: <strong>{f.refillsRemaining}</strong></p>
            <p>Interval: <strong>{f.intervalDays} days</strong></p>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded border border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] italic text-slate-500">
        Fictional sample prescription generated solely for SmartRx software demo &amp; testing.
      </div>
    </div>
  );
};
