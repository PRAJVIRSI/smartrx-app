import React from 'react';
import type { AuditLogEntry } from '../types/pharmacy';

export const AuditLogPanel: React.FC<{ logs: AuditLogEntry[] }> = ({ logs }) => (
  <section>
    <h2>Audit Log</h2>
    <ul>
      {logs.map((entry) => (
        <li key={entry.id}>{entry.action} — {entry.entity_id}</li>
      ))}
    </ul>
  </section>
);
