import React, { useMemo } from 'react';
import type { RxRecord, WorkflowStage } from '../types/smartrx';
import { WORKFLOW_STAGES } from '../types/smartrx';
import {
  PROMISE_BUCKETS,
  type PromiseBucket,
  formatTimeRemaining,
  getPromiseBucket,
} from '../utils/promiseTime';

interface HomeDashboardProps {
  rxList: RxRecord[];
  auditCount: number;
  nowMs: number;
  onSelectRx: (rxId: string) => void;
  onOpenStage: (stage: WorkflowStage) => void;
  onUploadClick: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  rxList,
  auditCount,
  nowMs,
  onSelectRx,
  onOpenStage,
  onUploadClick,
}) => {
  const { matrix, bucketTotals, stageTotals, highFlags, pickupQueue, urgentWaiters, overdueCount } =
    useMemo(() => {
      const m: Record<WorkflowStage, Record<PromiseBucket, RxRecord[]>> = {} as Record<
        WorkflowStage,
        Record<PromiseBucket, RxRecord[]>
      >;
      const bTotals: Record<PromiseBucket, number> = {
        overdue: 0,
        urgent: 0,
        waiter: 0,
        '1h': 0,
        '4h': 0,
        '12h': 0,
        '24h': 0,
      };
      const sTotals: Record<WorkflowStage, number> = {} as Record<WorkflowStage, number>;

      WORKFLOW_STAGES.forEach((stage) => {
        sTotals[stage] = 0;
        m[stage] = {
          overdue: [],
          urgent: [],
          waiter: [],
          '1h': [],
          '4h': [],
          '12h': [],
          '24h': [],
        };
      });

      let flags = 0;
      rxList.forEach((rx) => {
        const bucket = getPromiseBucket(rx.dueAt, nowMs, rx.promiseTimeCode);
        if (m[rx.stage]) {
          m[rx.stage][bucket].push(rx);
          sTotals[rx.stage] += 1;
          bTotals[bucket] += 1;
        }
        flags += rx.alerts.filter((a) => a.severity === 'High').length;
      });

      return {
        matrix: m,
        bucketTotals: bTotals,
        stageTotals: sTotals,
        highFlags: flags,
        pickupQueue: sTotals['Pickup'] || 0,
        urgentWaiters: bTotals.urgent + bTotals.waiter,
        overdueCount: bTotals.overdue,
      };
    }, [rxList, nowMs]);

  const upcomingDue = useMemo(() => {
    return [...rxList]
      .sort((a, b) => {
        const ta = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      })
      .slice(0, 6);
  }, [rxList]);

  return (
    <div className="w-full space-y-5">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl bg-emerald-950 text-white p-4 shadow-sm border border-emerald-900">
          <div className="text-xs font-medium uppercase tracking-wider text-emerald-200">
            Total Daily Rx
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums">{rxList.length}</div>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm border border-red-200">
          <div className="text-xs font-semibold uppercase tracking-wider text-red-700">
            Overdue
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums text-red-700">{overdueCount}</div>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm border border-amber-200">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-800">
            Urgent / Waiters
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums text-amber-700">{urgentWaiters}</div>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            High Flags
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums text-rose-700">{highFlags}</div>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Pickup Queue
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums text-emerald-700">{pickupQueue}</div>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Audit Events
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums text-slate-900">{auditCount}</div>
        </div>
      </div>

      {/* Main Queue Matrix: Total Daily Rx (top-left) | Time Buckets | Stages as rows */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Pharmacy Queue &amp; Promise-Time Board
            </h2>
            <p className="text-xs text-slate-500">
              Click any non-zero cell to open that stage. Codes: <span className="font-semibold">W30</span> = Waiter 30m,{' '}
              <span className="font-semibold">5m</span> = Urgent, <span className="font-semibold">1h</span> = 1 hour,{' '}
              <span className="font-semibold">1d</span> = 1 day.
            </p>
          </div>
          <button
            type="button"
            onClick={onUploadClick}
            className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
          >
            + Upload Rx (Set Promise Time)
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <th className="sticky left-0 z-10 bg-emerald-950 text-white text-left px-4 py-3 min-w-[190px] border-r border-emerald-900">
                  <div className="text-[10px] uppercase tracking-widest text-emerald-300">
                    Total Daily Rx
                  </div>
                  <div className="text-2xl font-bold leading-tight tabular-nums">
                    {rxList.length}
                  </div>
                </th>
                {PROMISE_BUCKETS.map((b) => (
                  <th
                    key={b.key}
                    className="px-3 py-3 text-center font-semibold min-w-[100px] border-r border-slate-200 last:border-r-0"
                  >
                    <div className="text-xs font-bold text-slate-800">{b.shortLabel}</div>
                    <div className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {bucketTotals[b.key]} Rx
                    </div>
                  </th>
                ))}
                <th className="px-4 py-3 text-center font-bold text-slate-900 bg-slate-200/70 min-w-[80px]">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {WORKFLOW_STAGES.map((stage, idx) => (
                <tr
                  key={stage}
                  className={idx % 2 === 0 ? 'bg-white border-b border-slate-100' : 'bg-slate-50/40 border-b border-slate-100'}
                >
                  <td className="sticky left-0 z-10 bg-inherit px-4 py-2.5 font-semibold text-slate-800 border-r border-slate-200">
                    <button
                      type="button"
                      onClick={() => onOpenStage(stage)}
                      className="text-left hover:text-emerald-700 transition-colors cursor-pointer flex items-center justify-between w-full gap-2"
                    >
                      <span>{stage}</span>
                      <span className="text-[11px] font-medium text-slate-400">Open →</span>
                    </button>
                  </td>
                  {PROMISE_BUCKETS.map((b) => {
                    const items = matrix[stage][b.key];
                    const count = items.length;
                    return (
                      <td
                        key={b.key}
                        className="px-2 py-2 text-center border-r border-slate-100 last:border-r-0"
                      >
                        {count > 0 ? (
                          <button
                            type="button"
                            onClick={() => onSelectRx(items[0].id)}
                            className={`w-full rounded-lg border px-2 py-1.5 font-bold tabular-nums transition-transform hover:scale-[1.03] cursor-pointer ${b.accent}`}
                            title={items.map((i) => `${i.fields.rxNumber} · ${i.fields.patientName} (${formatTimeRemaining(i.dueAt, nowMs)})`).join('\n')}
                          >
                            {count}
                          </button>
                        ) : (
                          <span className="text-slate-300 tabular-nums">—</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-center font-bold text-slate-800 bg-slate-100/70 tabular-nums">
                    {stageTotals[stage]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Upcoming Due Prescriptions */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
            Next Due Prescriptions (Waiters &amp; Priority)
          </h3>
          <span className="text-xs text-slate-500">Sorted by promise time</span>
        </div>
        <div className="divide-y divide-slate-100">
          {upcomingDue.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">
              No prescriptions in queue yet. Go to the <strong>Intake</strong> tab to upload a prescription or load a demo prescription.
            </div>
          ) : (
            upcomingDue.map((rx) => {
              const bucket = getPromiseBucket(rx.dueAt, nowMs, rx.promiseTimeCode);
              const meta = PROMISE_BUCKETS.find((b) => b.key === bucket) ?? PROMISE_BUCKETS[6];
              return (
                <button
                  key={rx.id}
                  type="button"
                  onClick={() => onSelectRx(rx.id)}
                  className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-emerald-50/50 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-[200px]">
                    <div className="font-semibold text-slate-900 text-sm">
                      {rx.fields.patientName || 'Unnamed Patient'}{' '}
                      <span className="font-normal text-slate-400">· {rx.fields.rxNumber}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {rx.fields.drugName || 'Pending Entry'} {rx.fields.strength}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                      {rx.stage}
                    </span>
                    <span className={`px-2.5 py-1 rounded-full border text-xs font-bold tabular-nums ${meta.accent}`}>
                      {rx.promiseTimeCode ? `${rx.promiseTimeCode} · ` : ''}
                      {formatTimeRemaining(rx.dueAt, nowMs)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
