import React, { useCallback, useEffect, useState } from 'react';
import { apiClient } from './api/client';
import { AuditLogPanel } from './components/AuditLogPanel';
import { KpiDashboard } from './components/KpiDashboard';
import { WorkflowBoard } from './components/WorkflowBoard';
import type { AuditLogEntry, KpiSnapshot, Prescription, WorkflowStage } from './types/pharmacy';

type TabKey = 'workflow' | 'kpi' | 'audit';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('workflow');
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [kpi, setKpi] = useState<KpiSnapshot | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    setLoadError(null);
    try {
      const [rxData, kpiData, logData] = await Promise.all([
        apiClient.listPrescriptions(),
        apiClient.getKpi(),
        apiClient.getAuditLogs(100),
      ]);
      setPrescriptions(rxData);
      setKpi(kpiData);
      setAuditLogs(logData);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load pharmacy data.');
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const handleTransition = async (
    id: string,
    targetStage: WorkflowStage,
    options?: { mark_counseling_completed?: boolean; waiver_reason?: string }
  ) => {
    await apiClient.transitionPrescription(id, { target_stage: targetStage, ...options });
    await refreshData();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">SmartRx</p>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Enterprise Pharmacy Workflow Console
            </h1>
          </div>
          <nav className="flex gap-1 rounded-lg bg-slate-100 p-1" aria-label="Primary tabs">
            {([['workflow', 'Workflow Board'], ['kpi', 'KPI Dashboard'], ['audit', 'Audit Log']] as const).map(
              ([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    activeTab === key ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              )
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {loadError && (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {loadError}
          </div>
        )}
        {activeTab === 'workflow' && <WorkflowBoard prescriptions={prescriptions} onTransition={handleTransition} />}
        {activeTab === 'kpi' && <KpiDashboard kpi={kpi} />}
        {activeTab === 'audit' && <AuditLogPanel logs={auditLogs} />}
      </main>
    </div>
  );
};

export default App;