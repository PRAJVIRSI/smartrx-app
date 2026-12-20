import React from 'react';
import type { RxRecord } from '../types/smartrx';

export const RxDocumentPreview: React.FC<{ rx: RxRecord }> = ({ rx }) => {
  if (rx.imageUrl) {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-600">
          <span>Scanned / Uploaded Prescription Image</span>
          <span className="font-mono">{rx.rxNumber}</span>
        </div>
        <img src={rx.imageUrl} alt={`Prescription ${rx.rxNumber}`} className="max-h-[540px] w-full object-contain bg-slate-100 p-2" />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-300 bg-white p-5 font-sans text-slate-900 shadow-sm">
      <div className="border-2 border-slate-800 px-3 py-2">
        <p className="text-sm font-extrabold tracking-wide text-slate-900">
          PRESCRIPTION — SYNTHETIC TEST DATA
        </p>
        <p className="text-xs text-slate-600">
          {rx.clinicName} &nbsp;|&nbsp; {rx.clinicAddress}
        </p>
      </div>

      <div className="mt-4 space-y-3 text-xs">
        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Prescriber Information
          </p>
          <p className="mt-1.5"><span className="font-medium text-slate-500">Doctor Name:</span> {rx.prescriberName}</p>
          <p><span className="font-medium text-slate-500">License # (CPSO):</span> {rx.cpsoLicense}</p>
          <p><span className="font-medium text-slate-500">Phone:</span> {rx.phone} &nbsp;&nbsp; <span className="font-medium text-slate-500">Fax:</span> {rx.fax}</p>
          <p><span className="font-medium text-slate-500">Clinic Address:</span> {rx.clinicAddress}</p>
        </div>

        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Patient Information
          </p>
          <p className="mt-1.5"><span className="font-medium text-slate-500">Patient Name:</span> {rx.patientName}</p>
          <p><span className="font-medium text-slate-500">DOB:</span> {rx.dob} &nbsp;&nbsp; <span className="font-medium text-slate-500">Gender:</span> {rx.gender}</p>
          <p><span className="font-medium text-slate-500">Address:</span> {rx.patientAddress}</p>
        </div>

        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Medication &amp; Sig Details
          </p>
          <p className="mt-1.5 font-semibold text-slate-900">
            {rx.drugName} {rx.strength} {rx.dosageForm}
          </p>
          <p className="text-slate-600"><span className="font-medium">SIG Shorthand:</span> <span className="font-mono">{rx.sigShorthand}</span></p>
          <p className="text-slate-700"><span className="font-medium">Label Instruction:</span> {rx.sigTranslated}</p>
        </div>

        <div>
          <p className="border-b border-slate-200 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
            Quantity &amp; Dispensing Parameters
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-slate-700">
            <p>Prescribed Qty: <strong>{rx.prescribedQty}</strong></p>
            <p>No. Refills: <strong>{rx.refills}</strong></p>
            <p>Tx Qty: <strong>{rx.txQty}</strong></p>
            <p>Days Supply: <strong>{rx.daysSupply}</strong></p>
            <p>Total Prescribed: <strong>{rx.totalQty}</strong></p>
            <p>Qty Remaining: <strong>{rx.qtyRemaining}</strong></p>
            <p>Refills Remaining: <strong>{rx.refillsRemaining}</strong></p>
            <p>Interval: <strong>{rx.intervalDays} days</strong></p>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded border border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] italic text-slate-500">
        Fictional sample prescription generated solely for SmartRx software demo &amp; testing.
      </div>
    </div>
  );
};
