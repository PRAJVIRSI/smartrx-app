export type UserRole =
  | 'Pharmacy Owner'
  | 'Pharmacy Manager'
  | 'Pharmacist'
  | 'Pharmacy Technician'
  | 'Pharmacy Intern'
  | 'Pharmacy Student'
  | 'Pharmacy Assistant';

export type WorkflowStage =
  | 'Intake'
  | 'Data Entry'
  | 'Data Verification'
  | 'Clinical Verification'
  | 'Adjudication'
  | 'Filling'
  | 'Product Check'
  | 'Packaging'
  | 'Counseling'
  | 'Pickup';

export const WORKFLOW_STAGES: WorkflowStage[] = [
  'Intake',
  'Data Entry',
  'Data Verification',
  'Clinical Verification',
  'Adjudication',
  'Filling',
  'Product Check',
  'Packaging',
  'Counseling',
  'Pickup',
];

export const ROLE_ALLOWED_STAGES: Record<UserRole, WorkflowStage[]> = {
  'Pharmacy Owner': WORKFLOW_STAGES,
  'Pharmacy Manager': WORKFLOW_STAGES,
  Pharmacist: WORKFLOW_STAGES,
  'Pharmacy Technician': [
    'Intake',
    'Data Entry',
    'Data Verification',
    'Filling',
    'Product Check',
    'Packaging',
    'Pickup',
  ],
  'Pharmacy Assistant': ['Intake', 'Data Entry', 'Filling', 'Pickup'],
  'Pharmacy Intern': ['Intake', 'Data Entry', 'Filling', 'Clinical Verification', 'Pickup'],
  'Pharmacy Student': ['Intake', 'Data Entry', 'Filling', 'Clinical Verification', 'Pickup'],
};

export interface StaffUser {
  id: string;
  username: string;
  password: string;
  pin: string;
  fullName: string;
  role: UserRole;
  licenseNumber?: string;
  active: boolean;
}

export interface RxFields {
  // Patient Info
  patientName: string;
  dob: string;
  // Prescriber Info
  prescriberName: string;
  cpsoLicense: string;
  clinicAddress: string;
  phone: string;
  fax: string;
  // Medication & SIG
  rxNumber: string;
  drugName: string;
  din: string;
  strength: string;
  dosageForm: string;
  sigShorthand: string;
  sigTranslated: string;
  // Dispensing & Quantities
  prescribedQty: string;
  refills: string;
  txQty: string;
  daysSupply: string;
  intervalDays: string;
  totalQty: string;
  qtyRemaining: string;
  refillsRemaining: string;
  // Dates
  writtenDate: string;
  serviceDate: string;
  expiryDate: string;
}

export interface ClinicalAlert {
  severity: 'High' | 'Moderate' | 'Info';
  category: 'DDI' | 'Allergy' | 'Dose' | 'Duplicate' | 'Quantity';
  title: string;
  detail: string;
}

export interface HistoryEntry {
  id: string;
  at: string;
  stage: WorkflowStage;
  action: string;
  actor: string;
  role: UserRole | 'System';
  note: string;
}

export interface RxRecord {
  id: string;
  sourceImageUrl: string;
  sourceLabel: string;
  stage: WorkflowStage;
  isAutoEntered: boolean;
  dataVerifiedBy?: string;
  clinicalVerifiedBy?: string;
  productCheckedBy?: string;
  pickedUpBy?: string;
  pickupRecipient?: string;
  patientProfile: {
    allergies: string[];
    activeMeds: string[];
    renalNote: string;
  };
  groundTruth: RxFields;
  fields: RxFields;
  alerts: ClinicalAlert[];
  history: HistoryEntry[];
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  rxNumber: string;
  stage: WorkflowStage;
  action: string;
  details: string;
  performedBy: string;
  role: UserRole;
}
