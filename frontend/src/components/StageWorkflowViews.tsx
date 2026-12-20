import React, { useEffect, useState } from 'react';

export interface ApprovedRxSummary {
  id: string;
  txNumber: string;
  patientName: string;
  dob: string;
  healthCard: string;
  drugName: string;
  din: string;
  sigShort: string;
  sigTranslated: string;
  prescribedQty: number;
  refills: number;
  dispenseQty: number;
  daysSupply: number;
  interval: string;
  prescriberName: string;
  licenseNumber: string;
  serviceDate: string;
  writtenDate: string;
  expiryDate: string;
}

function buildMedicationFallbackSvg(drugName: string, din: string): string {
  const safeName = (drugName || 'Medication').replace(/[<>&"]/g, '');
  const safeDin = (din || 'DIN Pending').replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="380" viewBox="0 0 520 380">
    <rect width="520" height="380" rx="16" fill="#f3f6f4"/>
    <rect x="24" y="24" width="472" height="332" rx="12" fill="#ffffff" stroke="#cfd9d4" stroke-width="2"/>
    <g transform="translate(260,150)">
      <ellipse cx="0" cy="0" rx="92" ry="44" fill="#e6f3ee" stroke="#1f6b5b" stroke-width="4"/>
      <line x1="-88" y1="0" x2="88" y2="0" stroke="#1f6b5b" stroke-width="3" stroke-dasharray="6,4"/>
    </g>
    <text x="260" y="240" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#182422">${safeName}</text>
    <text x="260" y="272" text-anchor="middle" font-family="monospace" font-size="14" fill="#5c6d67">DIN: ${safeDin}</text>
    <text x="260" y="308" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#6a7d76">Visual Reference — Verify Imprint, Colour &amp; Strength</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const MedicationPhotoCard: React.FC<{ drugName: string; din: string }> = ({ drugName, din }) => {
  const fallback = buildMedicationFallbackSvg(drugName, din);
  const [imgUrl, setImgUrl] = useState<string>(fallback);

  useEffect(() => {
    let active = true;
    const baseQuery = (drugName || '').split(/\s+/)[0]?.trim();
    if (!baseQuery) {
      setImgUrl(fallback);
      return;
    }
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(baseQuery)}`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        const thumb = data?.originalimage?.source || data?.thumbnail?.source;
        setImgUrl(typeof thumb === 'string' && thumb.startsWith('http') ? thumb : fallback);
      })
      .catch(() => {
        if (active) setImgUrl(fallback);
      });
    return () => {
      active = false;
    };
  }, [drugName, din]);

  return (
    <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-white p-3">
      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#5c6d67]">
        <span>Medication Reference Photo</span>
        <span className="font-mono">{din || 'DIN Pending'}</span>
      </div>
      <img
        src={imgUrl}
        alt={drugName}
        onError={() => setImgUrl(fallback)}
        className="max-h-[420px] w-full rounded-lg bg-[#f8faf9] object-contain"
      />
    </div>
  );
};

export const ApprovedDataCard: React.FC<{ summary: ApprovedRxSummary; title?: string }> = ({
  summary,
  title = 'Clinically Approved Prescription Data',
}) => {
  const totalQty = summary.prescribedQty + summary.prescribedQty * summary.refills;
  return (
    <div className="space-y-3 rounded-xl border border-[#cfd9d4] bg-white p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between border-b border-[#e3eae6] pb-2">
        <span className="font-bold text-[#182422]">{title}</span>
        <span className="rounded bg-[#e6f3ee] px-2 py-0.5 font-mono font-bold text-[#1f6b5b]">{summary.txNumber}</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div><span className="text-[#5c6d67]">Patient:</span> <strong>{summary.patientName || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">DOB:</span> <strong>{summary.dob || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">Health Card:</span> <strong>{summary.healthCard || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">Prescriber:</span> <strong>{summary.prescriberName || '—'}</strong></div>
        <div className="sm:col-span-2"><span className="text-[#5c6d67]">Medication:</span> <strong className="text-[#1f6b5b]">{summary.drugName || '—'}</strong> {summary.din ? `(DIN ${summary.din})` : ''}</div>
        <div className="sm:col-span-2"><span className="text-[#5c6d67]">Directions:</span> <strong>{summary.sigTranslated || summary.sigShort || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">Prescribed Qty:</span> <strong>{summary.prescribedQty}</strong></div>
        <div><span className="text-[#5c6d67]">Refills / Total:</span> <strong>{summary.refills} / {totalQty}</strong></div>
        <div><span className="text-[#5c6d67]">Tx Dispense Qty:</span> <strong>{summary.dispenseQty}</strong></div>
        <div><span className="text-[#5c6d67]">Days Supply:</span> <strong>{summary.daysSupply}</strong></div>
        <div><span className="text-[#5c6d67]">Interval:</span> <strong>{summary.interval || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">Service Date:</span> <strong>{summary.serviceDate || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">Written Date:</span> <strong>{summary.writtenDate || '—'}</strong></div>
        <div><span className="text-[#5c6d67]">Expiry Date:</span> <strong>{summary.expiryDate || '—'}</strong></div>
      </div>
    </div>
  );
};

export const FillingQueueView: React.FC<{
  items: { id: string; txNumber: string; drugName: string; patientName: string }[];
  onConfirmFill: (id: string) => void;
}> = ({ items, onConfirmFill }) => (
  <section className="space-y-3 rounded-xl border border-[#cfd9d4] bg-white p-4">
    <div>
      <h2 className="text-base font-bold text-[#182422]">Filling Queue</h2>
      <p className="text-xs text-[#5c6d67]">{items.length} prescription(s) ready to fill</p>
    </div>
    {items.length === 0 ? (
      <div className="rounded-lg border border-dashed border-[#b8c7c0] p-6 text-center text-xs text-[#5c6d67]">
        No prescriptions in Filling.
      </div>
    ) : (
      <div className="divide-y divide-[#e3eae6] rounded-lg border border-[#cfd9d4]">
        {items.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-mono font-bold text-[#1f6b5b]">{item.txNumber}</span>
              <span className="font-semibold text-[#182422]">{item.drugName || 'Medication'}</span>
              <span className="text-[#5c6d67]">{item.patientName || 'Patient'}</span>
            </div>
            <button
              type="button"
              onClick={() => onConfirmFill(item.id)}
              className="rounded-lg bg-[#1f6b5b] px-4 py-1.5 font-semibold text-white hover:bg-[#154c40]"
            >
              Confirm Fill
            </button>
          </div>
        ))}
      </div>
    )}
  </section>
);

export const PickupQueueView: React.FC<{
  items: { id: string; txNumber: string; drugName: string; patientName: string }[];
  onPickup: (id: string) => void;
}> = ({ items, onPickup }) => (
  <section className="space-y-3 rounded-xl border border-[#cfd9d4] bg-white p-4">
    <div>
      <h2 className="text-base font-bold text-[#182422]">Pickup Queue</h2>
      <p className="text-xs text-[#5c6d67]">{items.length} prescription(s) ready for pickup</p>
    </div>
    {items.length === 0 ? (
      <div className="rounded-lg border border-dashed border-[#b8c7c0] p-6 text-center text-xs text-[#5c6d67]">
        No prescriptions in Pickup.
      </div>
    ) : (
      <div className="divide-y divide-[#e3eae6] rounded-lg border border-[#cfd9d4]">
        {items.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold text-[#182422]">{item.patientName || 'Patient'}</span>
              <span className="font-medium text-[#1f6b5b]">{item.drugName || 'Medication'}</span>
              <span className="font-mono text-[#5c6d67]">{item.txNumber}</span>
            </div>
            <button
              type="button"
              onClick={() => onPickup(item.id)}
              className="rounded-lg bg-[#1f6b5b] px-4 py-1.5 font-semibold text-white hover:bg-[#154c40]"
            >
              Picked Up → Send to Counselling
            </button>
          </div>
        ))}
      </div>
    )}
  </section>
);
