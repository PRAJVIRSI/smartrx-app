import React from 'react';

interface ReferenceCard {
  id: string;
  badge: string;
  title: string;
  description: string;
  url: string;
  primaryLabel: string;
  secondaryUrl?: { label: string; url: string };
  icon: React.ReactNode;
}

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
    id: 'interactions-monographs',
    badge: 'Interactions & Monographs',
    title: 'Interactions, Dosing & Monographs',
    description: 'Free screening for drug-drug/food interactions alongside official monographs, dosing directions, and alternatives.',
    url: 'https://www.drugs.com/drug_interactions.html',
    primaryLabel: 'Interactions',
    secondaryUrl: { label: 'DailyMed', url: 'https://dailymed.nlm.nih.gov/' },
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
    description: 'Weight-based mg/kg and liquid suspension mL calculator paired with Ontario SickKids guidance.',
    url: 'https://cliniqwise.com/medical-calculators/pediatric-dose-calculator',
    primaryLabel: 'Calculator',
    secondaryUrl: { label: 'SickKids', url: 'https://www.aboutkidshealth.ca/' },
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    ),
  },
];

export const ReferenceCardsSection: React.FC = () => {
  return (
    <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
            Pharmacy Reference Portals
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Free, no-subscription access to co-pay cards, formulary, interactions, monographs, DPD, CPSO, and pediatric dosing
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
              <a
                href={card.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/70 hover:bg-[#111c19] hover:text-white hover:border-[#111c19] transition-colors"
              >
                {card.primaryLabel}
                <span className="text-[10px] opacity-75">&#8599;</span>
              </a>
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
  );
};
