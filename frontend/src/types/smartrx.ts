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
  | 'Pickup'
  | 'Counselling';

export const WORKFLOW_STAGES: WorkflowStage[] = [
  'Intake',
  'Data Entry',
  'Data Verification',
  'Clinical Verification',
  'Adjudication',
  'Filling',
  'Product Check',
  'Pickup',
  'Counselling',
];

export const ROLE_ALLOWED_STAGES: Record<UserRole, WorkflowStage[]> = {
  'Pharmacy Owner': [...WORKFLOW_STAGES],
  'Pharmacy Manager': [...WORKFLOW_STAGES],
  Pharmacist: [...WORKFLOW_STAGES],
  'Pharmacy Technician': [
    'Intake',
    'Data Entry',
    'Data Verification',
    'Adjudication',
    'Filling',
    'Product Check',
    'Pickup',
  ],
  'Pharmacy Intern': [...WORKFLOW_STAGES],
  'Pharmacy Student': [
    'Intake',
    'Data Entry',
    'Data Verification',
    'Filling',
    'Pickup',
  ],
  'Pharmacy Assistant': [
    'Intake',
    'Data Entry',
    'Adjudication',
    'Filling',
    'Pickup',
  ],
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
  patientName: string;
  dob: string;
  patientHcn?: string;
  patientAddress?: string;
  prescriberName: string;
  cpsoLicense: string;
  clinicAddress: string;
  phone: string;
  fax: string;
  rxNumber: string;
  drugName: string;
  din: string;
  strength: string;
  dosageForm: string;
  sigShorthand: string;
  sigTranslated: string;
  prescribedQty: string;
  refills: string;
  totalQty: string;
  txQty: string;
  daysSupply: string;
  intervalDays: string;
  qtyRemaining: string;
  refillsRemaining: string;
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

export interface HistoryEvent {
  id: string;
  at: string;
  stage: WorkflowStage;
  action: string;
  actor: string;
  role: string;
  note: string;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  rxNumber: string;
  stage: WorkflowStage;
  action: string;
  details: string;
  performedBy: string;
  role: string;
}

export interface RxRecord {
  id: string;
  sourceImageUrl: string;
  sourceLabel: string;
  stage: WorkflowStage;
  isAutoEntered: boolean;
  promiseTimeCode?: string;
  dueAt?: string;
  dataVerifiedBy?: string;
  clinicalVerifiedBy?: string;
  productCheckedBy?: string;
  pickedUpBy?: string;
  pickupRecipient?: string;
  counselledBy?: string;
  patientProfile: {
    allergies: string[];
    activeMeds: string[];
    renalNote: string;
  };
  groundTruth: RxFields;
  fields: RxFields;
  alerts: ClinicalAlert[];
  history: HistoryEvent[];
}

