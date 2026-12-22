import React from 'react';

interface ReferenceCard {
  id: string;
  badge: string;
  title: string;
  description: string;
  url: string;
  secondaryUrl?: { label: string; url: string };
  accent: string;
}

const REFERENCE_CARDS: ReferenceCard[] = [
  {
    id: 'claimsecure-innovicares',
    badge: 'Co-Pay & Third Party',
    title: 'ClaimSecure & InnoviCares',
    description: 'Adjudication portals, patient co-pay assistance cards, and brand-name coverage lookups.',
    url: 'https://www.innovicares.ca/',
    secondaryUrl: { label: 'ClaimSecure', url: 'https://www.claimsecure.com/' },
    accent: 'border-l-blue-500',
  },
  {
    id: 'odb-formulary',
    badge: 'Provincial Coverage',
    title: 'ODB Formulary',
    description: 'Ontario Drug Benefit formulary search, Limited Use (LU) codes, and interchangeable pricing.',
    url: 'https://www.formulary.health.gov.on.ca/formulary/',
    accent: 'border-l-emerald-500',
  },
  {
    id: 'rxfiles-cps',
    badge: 'Drug Info',
    title: 'CPS / RxFiles',
    description: 'Quick monographs, dosing checks, and therapeutic comparison charts for dispensing review.',
    url: 'https://www.myrxtx.ca/',
    accent: 'border-l-indigo-500',
  },
  {
    id: 'drug-shortages',
    badge: 'Supply Status',
    title: 'Drug Shortages Canada',
    description: 'Live national shortage reports, estimated resupply dates, and discontinuations.',
    url: 'https://www.drugshortagescanada.ca/',
    accent: 'border-l-amber-500',
  },
  {
    id: 'ocp-portal',
    badge: 'Regulatory',
    title: 'OCP Portal',
    description: 'Ontario College of Pharmacists registrant directory, practice standards, and bylaws.',
    url: 'https://www.ocpinfo.com/',
    accent: 'border-l-slate-500',
  },
  {
    id: 'rxhelp-one',
    badge: 'Patient Savings',
    title: 'RxHelp ONE',
    description: 'Manufacturer co-pay support cards to lower out-of-pocket costs for eligible prescriptions.',
    url: 'https://www.rxhelpone.com/',
    accent: 'border-l-cyan-500',
  },
];

export const ReferenceCardsSection: React.FC = () => {
  return (
    <section className="w-full py-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Pharmacy Reference Portals
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Direct access to billing, formulary, shortage, and regulatory tools
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">
          6 Quick Links
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {REFERENCE_CARDS.map((card) => (
          <div
            key={card.id}
            className={`group bg-white rounded-lg border border-slate-200 border-l-4 ${card.accent} p-4 shadow-sm hover:shadow-md hover:border-slate-300 transition-all flex flex-col justify-between`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {card.badge}
                </span>
                <span className="text-slate-300 group-hover:text-slate-500 text-xs transition-colors">
                  &#8599;
                </span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900">
                {card.title}
              </h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                {card.description}
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-3">
              <a
                href={card.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline"
              >
                {card.secondaryUrl ? 'Open InnoviCares' : 'Open Portal'}
              </a>
              {card.secondaryUrl && (
                <>
                  <span className="text-slate-300">|</span>
                  <a
                    href={card.secondaryUrl.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline"
                  >
                    {card.secondaryUrl.label}
                  </a>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
