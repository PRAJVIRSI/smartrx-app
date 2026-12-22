import React from 'react';

export const SmartRxFooter: React.FC = () => {
  return (
    <footer className="bg-slate-900 text-slate-400 py-5 border-t border-slate-800 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row justify-between items-center gap-3">
        <div className="text-center sm:text-left">
          <p className="text-sm font-semibold text-slate-200 tracking-tight">
            SmartRx — Pharmacy Workflow Suite
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            HealthWATCH Delta intake automation &bull; Real-time queue &amp; promise-time tracking
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            System Operational
          </span>
          <span className="text-slate-500 font-mono">v1.0.0</span>
          <span className="text-slate-500">&copy; 2026 SmartRx</span>
        </div>
      </div>
    </footer>
  );
};
