import React from 'react';
import type { KpiSnapshot } from '../types/pharmacy';

export const KpiDashboard: React.FC<{ kpi: KpiSnapshot | null }> = ({ kpi }) => {
  const entries = kpi ? Object.entries(kpi as unknown as Record<string, unknown>) : [];

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">KPI Dashboard</h2>
        <p className="text-sm text-slate-500">Real-time operational metrics from the SmartRx backend.</p>
      </div>

      {!kpi || entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">No KPI metrics returned yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Once your backend database has prescriptions, live turnaround and throughput stats will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {entries.map(([key, value]) => {
            const label = key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
            const display = typeof value === 'object' ? JSON.stringify(value) : String(value);
            return (
              <div key={key} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-2 truncate text-2xl font-bold text-slate-900">{display}</p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
