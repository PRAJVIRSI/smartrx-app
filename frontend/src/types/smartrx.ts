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
  | 'Fulfillment'
  | 'QualityCheck'
  | 'Packaging'
  | 'Counseling'
  | 'Outbox';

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

export interface AuditEvent {
  id: string;
  timestamp: string;
  rxNumber: string;
  action: string;
  details: string;
  performedBy: string;
  role: UserRole;
}

export interface ClinicalAlert {
  severity: 'High' | 'Moderate' | 'Info';
  category: 'DDI' | 'Allergy' | 'Dose' | 'Duplicate' | 'Quantity' | 'Counseling';
  title: string;
  detail: string;
}

export interface RxRecord {
  id: string;
  rxNumber: string;
  clinicName: string;
  clinicAddress: string;
  prescriberName: string;
  cpsoLicense: string;
  phone: string;
  fax: string;
  patientName: string;
  dob: string;
  gender: string;
  patientAddress: string;
  allergies: string[];
  existingMeds: string[];
  drugName: string;
  din: string;
  strength: string;
  dosageForm: string;
  sigShorthand: string;
  sigTranslated: string;
  prescribedQty: number;
  refills: number;
  txQty: number;
  daysSupply: number;
  totalQty: number;
  qtyRemaining: number;
  refillsRemaining: number;
  intervalDays: number;
  imageUrl?: string;
  isUploadedImage?: boolean;
  stage: WorkflowStage;
  dataEnteredBy?: string;
  dataVerifiedBy?: string;
  clinicalVerifiedBy?: string;
  counselingCompletedBy?: string;
  alerts: ClinicalAlert[];
  history: { at: string; stage: string; actor: string; role: string; note: string }[];
}
