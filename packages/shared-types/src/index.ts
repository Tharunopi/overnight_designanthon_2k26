export type UserRole = "patient" | "hospital" | "reviewer" | "manager" | "admin";

export type ClaimStatus =
  | "DRAFT"
  | "DOCUMENTS_UPLOADED"
  | "EXTRACTION_IN_PROGRESS"
  | "VALIDATION_IN_PROGRESS"
  | "INFORMATION_REQUIRED"
  | "READY_FOR_REVIEW"
  | "UNDER_REVIEW"
  | "HOSPITAL_RESPONSE_PENDING"
  | "APPROVED"
  | "REJECTED"
  | "SETTLED"
  | "CLOSED";

export type RuleResult = "PASS" | "FAIL" | "WARNING" | "UNKNOWN";
export type AnomalySeverity = "LOW" | "MEDIUM" | "HIGH";
export type RecommendedAction =
  | "READY_FOR_REVIEW"
  | "QUERY_REQUIRED"
  | "POSSIBLE_APPROVAL"
  | "POSSIBLE_REJECTION";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  hospital_id?: string | null;
  patient_id?: string | null;
}

export interface ClaimSummary {
  id: string;
  claim_number: string;
  status: ClaimStatus;
  patient_name: string;
  hospital_name: string;
  insurer_name: string;
  policy_number: string;
  diagnosis: string | null;
  procedure_name: string | null;
  claimed_amount: string;
  approved_amount: string | null;
  overall_confidence: number | null;
  recommended_action: RecommendedAction | null;
  anomaly_risk_score: number | null;
  current_owner_name: string | null;
  current_queue: string | null;
  pending_action: string | null;
  delay_reason: string | null;
  submitted_at: string;
  updated_at: string;
  sla_target_at: string | null;
  is_demo_seeded: boolean;
}
