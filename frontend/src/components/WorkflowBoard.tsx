import React from 'react';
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

interface Props {
  prescriptions: Prescription[];
  onTransition: (
    id: string,
    targetStage: WorkflowStage,
    options?: { mark_counseling_completed?: boolean; waiver_reason?: string }
  ) => Promise<void>;
}

export const WorkflowBoard: React.FC<Props> = ({ prescriptions }) => (
  <section>
    <h2>Workflow Stages</h2>
    <div>
      {STAGES.map((stage) => (
        <div key={stage}>
          <h3>{stage}</h3>
          <span>{prescriptions.filter((rx) => rx.stage === stage).length}</span>
        </div>
      ))}
    </div>
  </section>
);
