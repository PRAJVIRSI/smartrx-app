import React, { useMemo, useState } from 'react';

interface ReferenceCard {
  id: string;
  badge: string;
  title: string;
  description: string;
  url: string;
  primaryLabel: string;
  secondaryUrl?: { label: string; url: string };
  calculatorTrigger?: boolean;
  icon: React.ReactNode;
}

interface RegimenPreset {
  id: string;
  category: 'Antibiotic' | 'Corticosteroid' | 'Analgesic/Antipyretic';
  label: string;
  mgPerKgPerDay: number;
  dosesPerDay: number;
  defaultConcMgPer5Ml: number;
  maxSingleMg: number;
  maxDailyMg: number;
  durationHint: string;
  note: string;
}

const REGIMEN_PRESETS: RegimenPreset[] = [
  {
    id: 'amox-aom-high',
    category: 'Antibiotic',
    label: 'Amoxicillin — Acute Otitis Media (High-Dose 90 mg/kg/day)',
    mgPerKgPerDay: 90,
    dosesPerDay: 2,
    defaultConcMgPer5Ml: 400,
    maxSingleMg: 1500,
    maxDailyMg: 3000,
    durationHint: 'Typically 5–10 days (age/severity dependent)',
    note: 'Check indication, penicillin allergy history, and local stewardship/step-therapy rules.',
  },
  {
    id: 'amox-strep',
    category: 'Antibiotic',
    label: 'Amoxicillin — Group A Strep Pharyngitis (50 mg/kg/day)',
    mgPerKgPerDay: 50,
    dosesPerDay: 1,
    defaultConcMgPer5Ml: 250,
    maxSingleMg: 1000,
    maxDailyMg: 1000,
    durationHint: 'Typically 10 days',
    note: 'Confirm once-daily vs BID regimen and verify max dose with pharmacist.',
  },
  {
    id: 'amox-clav-bd',
    category: 'Antibiotic',
    label: 'Amoxicillin/Clavulanate — AOM / Sinusitis (90 mg/kg/day amox)',
    mgPerKgPerDay: 90,
    dosesPerDay: 2,
    defaultConcMgPer5Ml: 400,
    maxSingleMg: 1500,
    maxDailyMg: 3000,
    durationHint: 'Typically 5–10 days',
    note: 'Verify ratio (e.g., 7:1 BID) so clavulanate GI tolerance stays within limits.',
  },
  {
    id: 'ceph-skin',
    category: 'Antibiotic',
    label: 'Cephalexin — Skin / Soft Tissue (50 mg/kg/day)',
    mgPerKgPerDay: 50,
    dosesPerDay: 3,
    defaultConcMgPer5Ml: 250,
    maxSingleMg: 500,
    maxDailyMg: 2000,
    durationHint: 'Typically 5–10 days',
    note: 'Verify beta-lactam cross-reactivity and divided frequency on Rx.',
  },
  {
    id: 'cefprozil-aom',
    category: 'Antibiotic',
    label: 'Cefprozil — AOM / Pharyngitis (30 mg/kg/day)',
    mgPerKgPerDay: 30,
    dosesPerDay: 2,
    defaultConcMgPer5Ml: 250,
    maxSingleMg: 500,
    maxDailyMg: 1000,
    durationHint: 'Typically 5–10 days',
    note: 'Check suspension strength (125 mg/5 mL vs 250 mg/5 mL) before dispensing.',
  },
  {
    id: 'azithro-day1',
    category: 'Antibiotic',
    label: 'Azithromycin — Day 1 Loading (10 mg/kg)',
    mgPerKgPerDay: 10,
    dosesPerDay: 1,
    defaultConcMgPer5Ml: 200,
    maxSingleMg: 500,
    maxDailyMg: 500,
    durationHint: 'Day 1 load; maintenance often 5 mg/kg x 4 days',
    note: 'Confirm whether Rx is Day 1 loading or maintenance course; check QT/interaction flags.',
  },
  {
    id: 'dex-croup',
    category: 'Corticosteroid',
    label: 'Dexamethasone — Croup / Airway (0.6 mg/kg single dose)',
    mgPerKgPerDay: 0.6,
    dosesPerDay: 1,
    defaultConcMgPer5Ml: 5,
    maxSingleMg: 12,
    maxDailyMg: 12,
    durationHint: 'Usually single dose (confirm orders/protocol)',
    note: 'Enter concentration as mg per 5 mL (e.g., 1 mg/mL = 5 mg/5 mL). Verify exact Rx strength.',
  },
  {
    id: 'acetaminophen-fever',
    category: 'Analgesic/Antipyretic',
    label: 'Acetaminophen — Fever / Pain (45 mg/kg/day ÷ 3–4x)',
    mgPerKgPerDay: 45,
    dosesPerDay: 3,
    defaultConcMgPer5Ml: 160,
    maxSingleMg: 1000,
    maxDailyMg: 4000,
    durationHint: 'PRN q4–6h; do not exceed max daily total',
    note: 'Check all combination cold/flu products for duplicate acetaminophen.',
  },
];

const REFERENCE_CARDS: ReferenceCard[] = [
  {
    id: 'innovicares-rxhelp',
    badge: 'Co-Pay & Savings',
    title: 'InnoviCares & RxHelp',
    description: 'Patient co-pay assistance cards and brand-name savings lookups for eligible prescriptions.',
    url: 'https://www.innovicares.ca/',
    primaryLabel: 'InnoviCares',
    secondaryUrl: { label: 'RxHelp', url: 'https://rxhelp.ca/en' },
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
      </svg>
    ),
  },
  {
    id: 'odb-formulary',
    badge: 'Provincial Coverage',
    title: 'ODB Formulary',
    description: 'Ontario Drug Benefit formulary search, Limited Use (LU) codes, and interchangeable pricing.',
    url: 'https://www.formulary.health.gov.on.ca/formulary/',
    primaryLabel: 'Open Formulary',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
  {
    id: 'rxvigilance-lexidrug',
    badge: 'Interactions & Monographs',
    title: 'RxVigilance & Lexidrug',
    description: 'Industry-standard Canadian clinical support for drug interactions, monographs, profile analysis, and dosing.',
    url: 'https://www.vigilance.ca/drug-software-rxvigilance',
    primaryLabel: 'RxVigilance',
    secondaryUrl: { label: 'Lexidrug', url: 'https://www.wolterskluwer.com/en/solutions/uptodate/pro/lexidrug' },
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      </svg>
    ),
  },
  {
    id: 'drug-product-database',
    badge: 'Health Canada',
    title: 'Drug Product Database',
    description: 'Official DIN lookup, active ingredients, drug status, and approved Canadian product monographs.',
    url: 'https://health-products.canada.ca/dpd-bdpp/',
    primaryLabel: 'Open DPD',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
      </svg>
    ),
  },
  {
    id: 'cpso-lookup',
    badge: 'Prescriber Lookup',
    title: 'CPSO Find a Doctor',
    description: 'Verify Ontario prescriber registration, CPSO license numbers, status, and practice location.',
    url: 'https://www.cpso.on.ca/',
    primaryLabel: 'Verify Prescriber',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2" />
      </svg>
    ),
  },
  {
    id: 'pediatric-dosing',
    badge: 'Pediatric Dosing',
    title: 'Pediatric Dose Calculator',
    description: 'Built-in mg/kg & suspension mL calculator for demo checks, paired with SickKids Ontario guidance.',
    url: 'https://www.sickkids.ca/en/care-services/for-health-care-providers/pharmacy/',
    primaryLabel: 'Dose Calculator',
    secondaryUrl: { label: 'SickKids', url: 'https://www.sickkids.ca/en/care-services/for-health-care-providers/pharmacy/' },
    calculatorTrigger: true,
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    ),
  },
];

export const ReferenceCardsSection: React.FC = () => {
  const [calcOpen, setCalcOpen] = useState(false);
  const [presetId, setPresetId] = useState<string>(REGIMEN_PRESETS[0].id);
  const [weightKg, setWeightKg] = useState<string>('18');
  const [concMgPer5Ml, setConcMgPer5Ml] = useState<string>('400');

  const preset = useMemo(
    () => REGIMEN_PRESETS.find((p) => p.id === presetId) ?? REGIMEN_PRESETS[0],
    [presetId]
  );

  const calculation = useMemo(() => {
    const kg = Math.max(0, Number(weightKg) || 0);
    const lb = kg * 2.20462;
    const concPerMl = Math.max(0.01, (Number(concMgPer5Ml) || 250) / 5);
    const rawDailyMg = kg * preset.mgPerKgPerDay;
    const cappedDailyMg = Math.min(rawDailyMg, preset.maxDailyMg);
    const rawSingleMg = cappedDailyMg / preset.dosesPerDay;
    const cappedSingleMg = Math.min(rawSingleMg, preset.maxSingleMg);
    const mlPerDose = cappedSingleMg / concPerMl;
    const hitCap = rawDailyMg > preset.maxDailyMg || rawSingleMg > preset.maxSingleMg;

    return {
      kg,
      lb: Number(lb.toFixed(1)),
      cappedDailyMg: Number(cappedDailyMg.toFixed(2)),
      cappedSingleMg: Number(cappedSingleMg.toFixed(2)),
      mlPerDose: Number(mlPerDose.toFixed(2)),
      hitCap,
    };
  }, [weightKg, concMgPer5Ml, preset]);

  const handleSelectPreset = (nextId: string) => {
    setPresetId(nextId);
    const found = REGIMEN_PRESETS.find((p) => p.id === nextId);
    if (found) {
      setConcMgPer5Ml(String(found.defaultConcMgPer5Ml));
    }
  };

  return (
    <>
      <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
              Pharmacy Reference Portals
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Direct access to co-pay cards, ODB formulary, RxVigilance, Lexidrug, DPD, CPSO, and pediatric dosing
            </p>
          </div>
          <span className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200/70">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
            6 Quick Links
          </span>
        </div>

        <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 bg-slate-50/40">
          {REFERENCE_CARDS.map((card) => (
            <div
              key={card.id}
              className="group bg-white rounded-xl border border-slate-200 p-4 shadow-sm hover:shadow-md hover:border-emerald-700/40 transition-all duration-200 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#111c19]/5 text-emerald-800 border border-emerald-900/10 flex items-center justify-center group-hover:bg-[#111c19] group-hover:text-emerald-300 transition-colors">
                      {card.icon}
                    </div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {card.badge}
                    </span>
                  </div>
                  <span className="text-slate-300 group-hover:text-emerald-700 text-xs transition-colors">
                    &#8599;
                  </span>
                </div>

                <h4 className="text-sm font-semibold text-slate-900 leading-snug">
                  {card.title}
                </h4>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  {card.description}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                {card.calculatorTrigger ? (
                  <button
                    type="button"
                    onClick={() => setCalcOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/70 hover:bg-[#111c19] hover:text-white hover:border-[#111c19] transition-colors cursor-pointer"
                  >
                    {card.primaryLabel}
                  </button>
                ) : (
                  <a
                    href={card.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/70 hover:bg-[#111c19] hover:text-white hover:border-[#111c19] transition-colors"
                  >
                    {card.primaryLabel}
                    <span className="text-[10px] opacity-75">&#8599;</span>
                  </a>
                )}
                {card.secondaryUrl && (
                  <a
                    href={card.secondaryUrl.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 text-slate-700 border border-slate-200 hover:bg-[#111c19] hover:text-white hover:border-[#111c19] transition-colors"
                  >
                    {card.secondaryUrl.label}
                    <span className="text-[10px] opacity-75">&#8599;</span>
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {calcOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="bg-[#111c19] text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-semibold">Pediatric Dose Calculator (Demo Math Aid)</h4>
                <p className="text-[11px] text-emerald-300">
                  Not an official prescribing engine — confirm against RxVigilance, Lexidrug &amp; SickKids
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCalcOpen(false)}
                className="text-slate-300 hover:text-white text-sm px-2 py-1"
              >
                Close
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Regimen / Indication</label>
                <select
                  value={presetId}
                  onChange={(e) => handleSelectPreset(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 bg-white"
                >
                  {REGIMEN_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.category}] {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Weight (kg) <span className="font-normal text-slate-400">≈ {calculation.lb} lb</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Suspension (mg / 5 mL)</label>
                  <input
                    type="number"
                    min="1"
                    step="5"
                    value={concMgPer5Ml}
                    onChange={(e) => setConcMgPer5Ml(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600">Dose per administration:</span>
                  <span className="font-semibold text-slate-900">
                    {calculation.cappedSingleMg} mg ({calculation.mlPerDose} mL)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Estimated total daily:</span>
                  <span className="font-semibold text-slate-900">
                    {calculation.cappedDailyMg} mg/day ({preset.dosesPerDay}x/day)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Typical duration note:</span>
                  <span className="font-medium text-slate-700">{preset.durationHint}</span>
                </div>
                {calculation.hitCap && (
                  <p className="text-amber-700 font-medium pt-1">
                    Capped at reference max ({preset.maxSingleMg} mg/dose, {preset.maxDailyMg} mg/day).
                  </p>
                )}
                <p className="text-slate-500 pt-1">{preset.note}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
