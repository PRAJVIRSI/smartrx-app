export type WorkflowStage =
  | 'Intake'
  | 'Verification'
  | 'Adjudication'
  | 'Fulfillment'
  | 'QualityCheck'
  | 'Packaging'
  | 'Counseling'
  | 'Outbox';

export interface Prescription {
  id: string;
  rx_number: string;
  patient_name: string;
  prescriber_name: string;
  medication_name: string;
  stage: WorkflowStage;
  counseling_required: boolean;
  counseling_completed: boolean;
}

export interface KpiSnapshot {
  total_prescriptions?: number;
  stage_counts?: Record<string, number>;
  inventory_alerts?: number;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entity_id: string;
  actor_role?: string;
  created_at?: string;
}

export interface TransitionPayload {
  target_stage: WorkflowStage;
  reason?: string;
}
