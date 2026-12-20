import React from 'react';
import type { KpiSnapshot } from '../types/pharmacy';

export const KpiDashboard: React.FC<{ kpi: KpiSnapshot | null }> = ({ kpi }) => (
  <section>
    <h2>KPI Dashboard</h2>
    <pre>{JSON.stringify(kpi ?? {}, null, 2)}</pre>
  </section>
);
