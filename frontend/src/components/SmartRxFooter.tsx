import React from 'react';

export const SmartRxFooter: React.FC = () => {
  return (
    <footer className="bg-[#111c19] text-slate-300 py-3.5 border-t border-emerald-950 mt-auto w-full">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row justify-between items-center gap-2">
        <div className="text-center sm:text-left">
          <p className="text-sm font-semibold text-white tracking-tight">
            SmartRx v2 — Pharmacy Workflow Console
          </p>
          <p className="text-xs text-slate-400">
            Simulated pharmacy environment &bull; Synthetic data only &bull; Designed &amp; built by{' '}
            <span className="text-emerald-300 font-medium">Purohit Rajvirsinh</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            System Operational
          </span>
          <span className="text-slate-400 font-mono">v2.0.0</span>
          <span className="text-slate-400">&copy; 2026 Purohit Rajvirsinh</span>
        </div>
      </div>
    </footer>
  );
};
