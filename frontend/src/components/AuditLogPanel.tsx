import React from 'react';
import type { AuditLogEntry } from '../types/pharmacy';

export const AuditLogPanel: React.FC<{ logs: AuditLogEntry[] }> = ({ logs }) => (
  <section className="space-y-4">
    <div className="flex items-center justify-between">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Audit Log</h2>
        <p className="text-sm text-slate-500">Immutable trail of prescription transitions and verification events.</p>
      </div>
      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
        {logs.length} event{logs.length === 1 ? '' : 's'}
      </span>
    </div>

    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {logs.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-medium text-slate-700">No audit events recorded yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Transitioning a prescription on the Workflow Board will log an entry here automatically.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity ID</th>
                <th className="px-4 py-3">Log ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{entry.action}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{entry.entity_id}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-400">{entry.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  </section>
);
