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

const CURATED_MED_IMAGES: Record<string, string> = {
  atorvastatin: '/meds/atorvastatin.jpg',
  lipitor: '/meds/atorvastatin.jpg',
  metformin: '/meds/metformin.jpg',
  glucophage: '/meds/metformin.jpg',
  amoxicillin: '/meds/amoxicillin.jpg',
};

function detectDosageForm(drugName: string): 'capsule' | 'tablet' | 'bottle' {
  const q = (drugName || '').toLowerCase();
  if (q.includes('cap') || q.includes('amoxicillin')) return 'capsule';
  if (q.includes('syrup') || q.includes('solution') || q.includes('drops') || q.includes('inhaler') || q.includes('cream')) {
    return 'bottle';
  }
  return 'tablet';
}

function buildDosageFormFallbackSvg(drugName: string, din: string): string {
  const safeName = (drugName || 'Medication').replace(/[<>&"]/g, '');
  const safeDin = (din || 'DIN Pending').replace(/[<>&"]/g, '');
  const form = detectDosageForm(drugName);

  const artwork =
    form === 'capsule'
      ? `<g transform="translate(260,152)">
           <rect x="-95" y="-34" width="98" height="68" rx="34" fill="#b91c1c" stroke="#7f1d1d" stroke-width="3"/>
           <rect x="-5" y="-34" width="100" height="68" rx="34" fill="#f8fafc" stroke="#475569" stroke-width="3"/>
           <rect x="-6" y="-32" width="12" height="64" fill="#e2e8f0"/>
         </g>`
      : form === 'bottle'
      ? `<g transform="translate(260,148)">
           <rect x="-34" y="-76" width="68" height="24" rx="6" fill="#334155"/>
           <rect x="-56" y="-52" width="112" height="142" rx="14" fill="#e6f3ee" stroke="#1f6b5b" stroke-width="3.5"/>
           <rect x="-44" y="-16" width="88" height="72" rx="6" fill="#ffffff" stroke="#cfd9d4" stroke-width="2"/>
         </g>`
      : `<g transform="translate(260,152)">
           <circle cx="-55" cy="0" r="38" fill="#ffffff" stroke="#1f6b5b" stroke-width="3.5"/>
           <line x1="-82" y1="0" x2="-28" y2="0" stroke="#94a3b8" stroke-width="2.5"/>
           <ellipse cx="48" cy="0" rx="54" ry="30" fill="#fef3c7" stroke="#b45309" stroke-width="3.5"/>
         </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="380" viewBox="0 0 520 380">
    <rect width="520" height="380" rx="16" fill="#eef3f0"/>
    <rect x="24" y="24" width="472" height="332" rx="12" fill="#ffffff" stroke="#cfd9d4" stroke-width="2"/>
    ${artwork}
    <text x="260" y="256" text-anchor="middle" font-family="Arial, sans-serif" font-size="21" font-weight="700" fill="#182422">${safeName}</text>
    <text x="260" y="284" text-anchor="middle" font-family="monospace" font-size="13" fill="#5c6d67">DIN: ${safeDin} ? ${form.toUpperCase()}</text>
    <text x="260" y="316" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#6a7d76">Add image in public/meds/ or upload below</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const MedicationPhotoCard: React.FC<{ drugName: string; din: string }> = ({ drugName, din }) => {
  const fallback = buildDosageFormFallbackSvg(drugName, din);
  const baseName = (drugName || '').split(/\s+/)[0]?.trim().toLowerCase() || '';
  const curated = CURATED_MED_IMAGES[baseName];

  const [customUrl, setCustomUrl] = useState<string | null>(null);
  const [imgUrl, setImgUrl] = useState<string>(curated || fallback);
  const [sourceTag, setSourceTag] = useState<string>(curated ? 'Local /meds/ Photo' : 'Dosage Ref');

  useEffect(() => {
    let active = true;
    if (customUrl) {
      setImgUrl(customUrl);
      setSourceTag('Uploaded Ref');
      return;
    }
    if (curated) {
      setImgUrl(curated);
      setSourceTag('Local /meds/ Photo');
      return;
    }
    setImgUrl(fallback);
    setSourceTag('Dosage Ref');

    const query = (drugName || '').split(/\s+/)[0]?.trim();
    if (!query) return;

    const commonsUrl =
      'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=1&prop=imageinfo&iiprop=url&format=json&origin=*&gsrsearch=' +
      encodeURIComponent(query + ' tablet OR capsule OR pill');

    fetch(commonsUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
        const first = pages[0] as { imageinfo?: { url?: string }[] } | undefined;
        const url = first?.imageinfo?.[0]?.url;
        if (typeof url === 'string' && /^https?:\/\//i.test(url) && !/\.svg$/i.test(url)) {
          setImgUrl(url);
          setSourceTag('Wikimedia Commons');
        }
      })
      .catch(() => {
        // keep dosage-form fallback
      });

    return () => {
      active = false;
    };
  }, [curated, customUrl, fallback, drugName]);

  const onPickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCustomUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[#cfd9d4] bg-white p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5c6d67]">
        <span>Medication Photo ? {sourceTag}</span>
        <label className="cursor-pointer rounded border border-[#cfd9d4] bg-[#f8faf9] px-2 py-0.5 text-[#182422] hover:bg-[#e6f3ee]">
          Upload Photo
          <input type="file" accept="image/*" onChange={onPickPhoto} className="hidden" />
        </label>
      </div>
      <img
        src={imgUrl}
        alt={drugName}
        onError={() => {
          setImgUrl(fallback);
          setSourceTag('Dosage Ref');
        }}
        className="max-h-[420px] w-full rounded-lg bg-[#f8faf9] object-contain"
      />
      <div className="mt-1.5 text-right font-mono text-[10px] text-[#6a7d76]">{din || 'DIN Pending'}</div>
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
