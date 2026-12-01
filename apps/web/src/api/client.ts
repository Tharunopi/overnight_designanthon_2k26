export type UserRole = "patient" | "hospital" | "reviewer" | "manager" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  hospital_id?: string | null;
  patient_id?: string | null;
  is_active: boolean;
  is_seeded: boolean;
}

export interface ClaimSummary {
  id: string;
  claim_number: string;
  status: string;
  claim_type: string;
  patient_id: string;
  patient_name: string;
  patient_member_masked: string;
  hospital_id: string;
  hospital_name: string;
  hospital_is_network: boolean;
  insurer_name: string;
  policy_number: string | null;
  admission_date: string | null;
  discharge_date: string | null;
  diagnosis: string | null;
  procedure_name: string | null;
  room_category: string | null;
  claimed_amount: string;
  approved_amount: string | null;
  estimated_insurer_pay: string | null;
  estimated_patient_pay: string | null;
  overall_confidence: number | null;
  recommended_action: string | null;
  anomaly_risk_score: number | null;
  current_owner_id: string | null;
  current_owner_name: string | null;
  current_queue: string;
  pending_action: string;
  delay_reason: string | null;
  time_in_stage_hours: number;
  submitted_at: string;
  updated_at: string;
  sla_target_at: string | null;
  scenario_tag: string | null;
  is_seeded: boolean;
}

export interface ClaimDetail {
  claim: ClaimSummary;
  documents: Array<{
    id: string;
    document_type: string;
    original_filename: string;
    content_type: string;
    file_size_bytes: number;
    page_count: number;
    ocr_required: boolean;
    extraction_status: string;
    extracted_text: string;
    vision_metadata?: {
      provider_name?: string;
      document_subtype?: string;
      handwriting_detected?: boolean;
      raw_transcription?: string;
      ocr_confidence?: number;
      has_signature?: boolean;
      image_dimensions?: string;
      legibility_warnings?: string[];
      prescription_items?: Array<{
        medication: string;
        dosage: string;
        frequency: string;
        duration: string;
        legibility_confidence: number;
        notes?: string;
      }>;
    };
    has_signature: boolean;
    ocr_confidence: number;
    uploaded_at: string;
  }>;
  extracted_fields: Array<{
    id: string;
    field_name: string;
    normalized_value: string;
    source_document_id: string | null;
    source_document_name: string;
    page_number: number | null;
    evidence_snippet: string;
    confidence: number;
    manually_corrected: boolean;
    correction_history: Array<{
      old_value: string;
      new_value: string;
      corrected_by: string;
      reason: string;
      timestamp: string;
    }>;
  }>;
  bills: Array<{
    id: string;
    invoice_number: string;
    invoice_date: string | null;
    subtotal_amount: string;
    tax_amount: string;
    discount_amount: string;
    total_claimed_amount: string;
    lines: Array<{
      id: string;
      line_number: number;
      service_date: string | null;
      category: string;
      description: string;
      quantity: number;
      unit_price: string;
      line_total: string;
      is_non_medical: boolean;
    }>;
  }>;
  completeness: Array<{
    id: string;
    is_complete: boolean;
    missing_item: string;
    severity: string;
    why_required: string;
    responsible_party: string;
    recommended_action: string;
    resolved: boolean;
  }>;
  coverage_evaluations: Array<{
    id: string;
    rule_code: string;
    rule_name: string;
    result: "PASS" | "FAIL" | "WARNING" | "UNKNOWN";
    explanation: string;
    clause_id: string;
    clause_text: string;
    policy_page_number: number | null;
    claim_evidence: string;
    confidence: number;
    calculation_details: Record<string, unknown>;
    human_review_required: boolean;
  }>;
  anomalies: Array<{
    id: string;
    severity: "LOW" | "MEDIUM" | "HIGH";
    category: string;
    description: string;
    affected_field_or_line: string;
    supporting_evidence: string;
    confidence: number;
    recommended_action: string;
    is_heuristic: boolean;
    is_overridden: boolean;
    override_reason: string | null;
  }>;
  ai_recommendation: {
    id: string;
    provider_name: string;
    recommended_action: string;
    completeness_score: number;
    coverage_confidence: number;
    extraction_confidence: number;
    anomaly_risk_score: number;
    overall_confidence: number;
    rationale: string;
    supporting_evidence: string[];
    policy_citations: Array<{
      clause_id: string;
      page_number: number | null;
      rule_name: string;
      result: string;
      clause_text: string;
    }>;
    unresolved_questions: string[];
    required_human_actions: string[];
    routing_reasons: string[];
    requires_human_review: boolean;
    patient_summary_en: string;
    patient_summary_hi: string;
    created_at: string;
  } | null;
  queries: Array<{
    id: string;
    subject: string;
    question: string;
    target_role: string;
    requested_documents: string[];
    status: string;
    response_text: string | null;
    responded_at: string | null;
    created_at: string;
  }>;
  status_history: Array<{
    id: string;
    from_status: string | null;
    to_status: string;
    owner_name: string;
    reason: string;
    created_at: string;
  }>;
  decisions: Array<{
    id: string;
    reviewer_id: string;
    action: string;
    comment: string;
    override_reason: string | null;
    cited_clause_id: string | null;
    approved_amount: string | null;
    created_at: string;
  }>;
  audit_events: Array<{
    id: string;
    timestamp: string;
    actor_name: string;
    actor_role: string;
    event_type: string;
    claim_id: string | null;
    previous_state: string | null;
    new_state: string | null;
    reason: string;
    metadata_json: Record<string, unknown>;
  }>;
}

const DEFAULT_API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ||
  "http://localhost:8000/api/v1";

const TOKEN_KEY = "claims_copilot_token";
const API_BASE_KEY = "claims_copilot_api_base";

export function getApiBaseUrl(): string {
  const override = localStorage.getItem(API_BASE_KEY)?.trim();
  return override || DEFAULT_API_BASE;
}

export function setApiBaseUrl(url: string | null): void {
  const clean = url?.trim().replace(/\/+$/, "");
  if (clean) {
    localStorage.setItem(API_BASE_KEY, clean);
  } else {
    localStorage.removeItem(API_BASE_KEY);
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const apiBase = getApiBaseUrl();
  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, { ...init, headers });
  } catch {
    throw new Error(
      `Cannot reach backend API at ${apiBase}. Ensure the FastAPI server is running or update the API Endpoint below.`
    );
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      detail = errBody.detail || detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export interface VoiceQueryResponse {
  claim_id: string;
  claim_number: string;
  transcript: string;
  language: string;
  tts_locale: string;
  intent: string;
  answer_text: string;
  cited_clauses: string[];
  provider_name: string;
  disclaimer: string;
}

export async function fetchAuthorizedFileUrl(path: string): Promise<string> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`${getApiBaseUrl()}${path}`, { headers });
  if (!res.ok) throw new Error("Failed to load document preview");
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function formatINR(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(num)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
