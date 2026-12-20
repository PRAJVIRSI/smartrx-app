export interface SigTranslation {
  normalized: string;
  translated: string;
  defaultedOralRoute: boolean;
}

const SIG_TOKENS: Array<[RegExp, string]> = [
  [/\bPO\b/i, 'by mouth'],
  [/\bBID\b/i, 'twice daily'],
  [/\bTID\b/i, 'three times daily'],
  [/\bQID\b/i, 'four times daily'],
  [/\b(QD|1D|OD)\b/i, 'once daily'],
  [/\bQHS\b|\bHS\b/i, 'at bedtime'],
  [/\bQ\s*4\s*H\b|\bQ4H\b/i, 'every 4 hours'],
  [/\bQ\s*6\s*H\b|\bQ6H\b/i, 'every 6 hours'],
  [/\bQ\s*8\s*H\b|\bQ8H\b/i, 'every 8 hours'],
  [/\bQ\s*12\s*H\b|\bQ12H\b/i, 'every 12 hours'],
  [/\bPRN\b/i, 'as needed'],
  [/\bAC\b/i, 'before meals'],
  [/\bPC\b/i, 'after meals'],
  [/\bTAB(S)?\b/i, 'tablet(s)'],
  [/\bCAP(S)?\b/i, 'capsule(s)'],
];

export function translateOntarioSig(rawSig: string): SigTranslation {
  const trimmed = (rawSig || '').trim();
  if (!trimmed) {
    return { normalized: '', translated: '', defaultedOralRoute: false };
  }

  let out = trimmed;
  for (const [rx, replacement] of SIG_TOKENS) {
    out = out.replace(rx, replacement);
  }

  const hasExplicitRoute = /\b(po|by mouth|iv|im|sc|subq|topical|pr|pv|inh|ophth|otic|sl|buccal)\b/i.test(trimmed);
  const looksOral = /\b(tab|tablet|cap|capsule|1d|qd|bid|tid|qid|hs|qhs|prn|ac|pc)\b/i.test(trimmed);
  const defaultedOralRoute = !hasExplicitRoute && looksOral;

  if (defaultedOralRoute) {
    out = `${out} (route defaulted to PO / by mouth)`;
  }

  return {
    normalized: trimmed,
    translated: out.replace(/\s+/g, ' ').trim(),
    defaultedOralRoute,
  };
}

export interface DpdDrugResult {
  din: string;
  brandName: string;
  companyName: string;
  status: string;
  source: 'Health Canada DPD' | 'Unverified (Offline)';
}

export async function lookupHealthCanadaDpdByName(drugName: string): Promise<DpdDrugResult | null> {
  const q = drugName.trim();
  if (!q) return null;
  try {
    const url = `https://health-products.canada.ca/api/drug/drugproduct/?brandname=${encodeURIComponent(q)}&status=Marketed&type=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    const first = data[0];
    return {
      din: String(first.drug_identification_number || ''),
      brandName: String(first.brand_name || q),
      companyName: String(first.company_name || ''),
      status: String(first.status || 'Marketed'),
      source: 'Health Canada DPD',
    };
  } catch {
    return null;
  }
}

export function buildDemoRxDataUrl(demoNum: 1 | 2 | 3, txCode: string): string {
  const demos = {
    1: {
      title: 'ONTARIO PRESCRIPTION — DEMO #1',
      patient: 'Priya Patel | DOB: 1988-04-12 | OHIP: 4812-903-411-YM',
      prescriber: 'Dr. M. Chen, MD | CPSO #84921 | 210 Dundas St W, Toronto',
      drug: 'ATORVASTATIN 20MG TABLET (DIN: lookup DPD)',
      sig: '1 TAB PO BID | Qty: 30 | Refills: 3 | Total: 120',
    },
    2: {
      title: 'ONTARIO PRESCRIPTION — DEMO #2',
      patient: 'David Kowalski | DOB: 1975-09-23 | OHIP: 9921-440-118-DK',
      prescriber: 'Dr. S. Patel, MD | CPSO #77310 | 55 Bloor St E, Toronto',
      drug: 'METFORMIN 500MG TABLET (DIN: lookup DPD)',
      sig: '1 TAB TID AC | Qty: 60 | Refills: 2 | Total: 180',
    },
    3: {
      title: 'ONTARIO PRESCRIPTION — DEMO #3',
      patient: 'Hannah Singh | DOB: 1994-01-07 | OHIP: 3109-552-884-HS',
      prescriber: 'Dr. R. Nair, MD | CPSO #91204 | 18 Yonge St, Toronto',
      drug: 'AMOXICILLIN 500MG CAPSULE (DIN: lookup DPD)',
      sig: '1 CAP Q8H | Qty: 21 | Refills: 0 | Total: 21',
    },
  }[demoNum];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="1040" viewBox="0 0 760 1040">
    <rect width="760" height="1040" fill="#fcfdfb"/>
    <rect x="28" y="28" width="704" height="984" rx="12" fill="#ffffff" stroke="#1f6b5b" stroke-width="3"/>
    <rect x="28" y="28" width="704" height="76" rx="10" fill="#182422"/>
    <text x="56" y="74" fill="#ffffff" font-family="Arial, sans-serif" font-size="24" font-weight="bold">${demos.title}</text>
    <text x="56" y="148" fill="#1f6b5b" font-family="monospace" font-size="20" font-weight="bold">TX: ${txCode}</text>
    <line x1="56" y1="170" x2="704" y2="170" stroke="#cfd9d4" stroke-width="2"/>
    <text x="56" y="215" fill="#5c6d67" font-family="Arial" font-size="16" font-weight="bold">PATIENT</text>
    <text x="56" y="246" fill="#182422" font-family="Arial" font-size="20">${demos.patient}</text>
    <text x="56" y="315" fill="#5c6d67" font-family="Arial" font-size="16" font-weight="bold">PRESCRIBER</text>
    <text x="56" y="346" fill="#182422" font-family="Arial" font-size="20">${demos.prescriber}</text>
    <text x="56" y="435" fill="#5c6d67" font-family="Arial" font-size="16" font-weight="bold">Rx</text>
    <text x="56" y="476" fill="#182422" font-family="Arial" font-size="24" font-weight="bold">${demos.drug}</text>
    <text x="56" y="524" fill="#1f6b5b" font-family="Arial" font-size="21">${demos.sig}</text>
    <rect x="56" y="760" width="648" height="180" rx="8" fill="#f3f6f4" stroke="#c6d1cb"/>
    <text x="80" y="810" fill="#5c6d67" font-family="Arial" font-size="16">Authorized Ontario Prescriber Signature (Demo Sample)</text>
    <path d="M90 895 Q180 820 250 890 T420 880 T590 870" fill="none" stroke="#182422" stroke-width="3.5"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
