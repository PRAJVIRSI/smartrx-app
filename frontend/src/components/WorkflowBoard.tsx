import React, { useState } from 'react';
import type { Prescription, WorkflowStage } from '../types/pharmacy';

const STAGES: WorkflowStage[] = [
  'Intake',
  'Verification',
  'Adjudication',
  'Fulfillment',
  'QualityCheck',
  'Packaging',
  'Counseling',
  'Outbox',
];

const STAGE_COLORS: Record<WorkflowStage, string> = {
  Intake: 'bg-sky-50 border-sky-200 text-sky-900',
  Verification: 'bg-indigo-50 border-indigo-200 text-indigo-900',
  Adjudication: 'bg-violet-50 border-violet-200 text-violet-900',
  Fulfillment: 'bg-amber-50 border-amber-200 text-amber-900',
  QualityCheck: 'bg-orange-50 border-orange-200 text-orange-900',
  Packaging: 'bg-cyan-50 border-cyan-200 text-cyan-900',
  Counseling: 'bg-teal-50 border-teal-200 text-teal-900',
  Outbox: 'bg-emerald-50 border-emerald-200 text-emerald-900',
};

interface Props {
  prescriptions: Prescription[];
  onTransition: (
    id: string,
    targetStage: WorkflowStage,
    options?: { mark_counseling_completed?: boolean; waiver_reason?: string }
  ) => Promise<void>;
}

export const WorkflowBoard: React.FC<Props> = ({ prescriptions, onTransition }) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAdvance = async (rx: Prescription, nextStage: WorkflowStage) => {
    setBusyId(rx.id);
    try {
      await onTransition(rx.id, nextStage);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Prescription Workflow Board</h2>
          <p className="text-sm text-slate-500">
            {prescriptions.length === 0
              ? 'No prescriptions in queue yet. Add sample Rx records via your backend API (/docs) to see cards move across stages.'
              : `Tracking ${prescriptions.length} active prescription${prescriptions.length === 1 ? '' : 's'} across 8 stages.`}
          </p>
        </div>
        <span className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-xs font-medium text-teal-700 ring-1 ring-inset ring-teal-600/20">
          Live Queue: {prescriptions.length} Rx
        </span>
      </div>

      <div className="flex gap-4 overflow-x-auto pb-4">
        {STAGES.map((stage, stageIdx) => {
          const items = prescriptions.filter((rx) => rx.stage === stage);
          const nextStage = STAGES[stageIdx + 1];

          return (
            <div
              key={stage}
              className="flex w-72 shrink-0 flex-col rounded-xl border border-slate-200 bg-slate-100/70"
            >
              <div className={`flex items-center justify-between rounded-t-xl border-b px-3.5 py-2.5 ${STAGE_COLORS[stage]}`}>
                <h3 className="text-sm font-semibold">{stage}</h3>
                <span className="rounded-full bg-white/80 px-2 py-0.5 text-xs font-bold shadow-sm">
                  {items.length}
                </span>
              </div>

              <div className="flex flex-1 flex-col gap-2.5 p-2.5">
                {items.length === 0 ? (
                  <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white/50 text-xs text-slate-400">
                    Empty queue
                  </div>
                ) : (
                  items.map((rx) => {
                    const record = rx as unknown as Record<string, unknown>;
                    const title = String(record.medication_name ?? record.drug_name ?? record.rx_number ?? rx.id);
                    const subtitle = String(record.patient_name ?? record.patient_id ?? 'Patient record');
                    return (
                      <article
                        key={rx.id}
                        className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-slate-900">{title}</p>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                            {rx.id.slice(0, 6)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
                        {nextStage && (
                          <button
                            type="button"
                            disabled={busyId === rx.id}
                            onClick={() => void handleAdvance(rx, nextStage)}
                            className="mt-3 w-full rounded-md bg-teal-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-teal-700 disabled:opacity-50"
                          >
                            {busyId === rx.id ? 'Moving...' : `Move to ${nextStage} →`}
                          </button>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
