from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class UserSummary(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    hospital_id: Optional[str] = None
    patient_id: Optional[str] = None
    is_active: bool = True
    is_demo: bool = True


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserSummary


class ClaimCreateRequest(BaseModel):
    patient_id: Optional[str] = None
    patient_name: Optional[str] = None
    patient_member_id: Optional[str] = None
    hospital_id: Optional[str] = None
    policy_number: Optional[str] = None
    claim_type: str = "CASHLESS_SURGICAL"
    admission_date: Optional[date] = None
    discharge_date: Optional[date] = None
    diagnosis: Optional[str] = None
    diagnosis_code: Optional[str] = None
    procedure_name: Optional[str] = None
    procedure_code: Optional[str] = None
    treating_physician: Optional[str] = None
    room_category: Optional[str] = "Single Private AC"
    is_emergency: bool = False
    claimed_amount: Decimal = Decimal("0.00")


class FieldCorrectionRequest(BaseModel):
    normalized_value: str
    reason: str = Field(min_length=3)


class StatusTransitionRequest(BaseModel):
    to_status: str
    reason: str = Field(min_length=3)
    delay_reason: Optional[str] = None


class AssignClaimRequest(BaseModel):
    assignee_id: str
    queue_name: Optional[str] = None
    reason: str = "Workload assignment"


class ReviewerActionRequest(BaseModel):
    action: str  # APPROVE, RAISE_QUERY, REQUEST_DOCUMENTS, OVERRIDE_AI, REJECT, RETURN_FOR_CORRECTION
    comment: str = ""
    override_reason: Optional[str] = None
    cited_clause_id: Optional[str] = None
    approved_amount: Optional[Decimal] = None
    requested_documents: List[str] = Field(default_factory=list)
    anomaly_id: Optional[str] = None


class QueryResponseRequest(BaseModel):
    response_text: str = Field(min_length=3)


class PolicyRuleUpdateRequest(BaseModel):
    is_enabled: Optional[bool] = None
    config: Optional[Dict[str, Any]] = None


class CreateUserRequest(BaseModel):
    email: str
    full_name: str
    password: str = Field(min_length=6)
    role: str
    hospital_id: Optional[str] = None
    patient_id: Optional[str] = None


class ClaimDocumentOut(BaseModel):
    id: str
    document_type: str
    original_filename: str
    content_type: str
    file_size_bytes: int
    page_count: int
    ocr_required: bool
    extraction_status: str
    extracted_text: str
    vision_metadata: Dict[str, Any] = Field(default_factory=dict)
    has_signature: bool
    ocr_confidence: float
    uploaded_at: datetime


class ExtractedFieldOut(BaseModel):
    id: str
    field_name: str
    normalized_value: str
    source_document_id: Optional[str]
    source_document_name: str
    page_number: Optional[int]
    evidence_snippet: str
    confidence: float
    manually_corrected: bool
    correction_history: List[Dict[str, Any]]


class BillLineOut(BaseModel):
    id: str
    line_number: int
    service_date: Optional[date]
    category: str
    description: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal
    is_non_medical: bool


class BillOut(BaseModel):
    id: str
    invoice_number: str
    invoice_date: Optional[date]
    subtotal_amount: Decimal
    tax_amount: Decimal
    discount_amount: Decimal
    total_claimed_amount: Decimal
    lines: List[BillLineOut]


class CompletenessOut(BaseModel):
    id: str
    is_complete: bool
    missing_item: str
    severity: str
    why_required: str
    responsible_party: str
    recommended_action: str
    resolved: bool


class CoverageEvaluationOut(BaseModel):
    id: str
    rule_code: str
    rule_name: str
    result: str
    explanation: str
    clause_id: str
    clause_text: str
    policy_page_number: Optional[int]
    claim_evidence: str
    confidence: float
    calculation_details: Dict[str, Any]
    human_review_required: bool


class AnomalyOut(BaseModel):
    id: str
    severity: str
    category: str
    description: str
    affected_field_or_line: str
    supporting_evidence: str
    confidence: float
    recommended_action: str
    is_heuristic: bool
    is_overridden: bool
    override_reason: Optional[str]


class AIRecommendationOut(BaseModel):
    id: str
    provider_name: str
    recommended_action: str
    completeness_score: float
    coverage_confidence: float
    extraction_confidence: float
    anomaly_risk_score: float
    overall_confidence: float
    rationale: str
    supporting_evidence: List[str]
    policy_citations: List[Dict[str, Any]]
    unresolved_questions: List[str]
    required_human_actions: List[str]
    routing_reasons: List[str]
    requires_human_review: bool
    patient_summary_en: str
    patient_summary_hi: str
    created_at: datetime


class VoiceQueryRequest(BaseModel):
    query_text: str = Field(min_length=1, max_length=1000)
    language: str = "en"


class VoiceQueryResponse(BaseModel):
    claim_id: str
    claim_number: str
    transcript: str
    language: str
    tts_locale: str
    intent: str
    answer_text: str
    cited_clauses: List[str] = Field(default_factory=list)
    provider_name: str
    disclaimer: str


class ClaimQueryOut(BaseModel):
    id: str
    subject: str
    question: str
    target_role: str
    requested_documents: List[str]
    status: str
    response_text: Optional[str]
    responded_at: Optional[datetime]
    created_at: datetime


class StatusHistoryOut(BaseModel):
    id: str
    from_status: Optional[str]
    to_status: str
    owner_name: str
    reason: str
    created_at: datetime


class AuditEventOut(BaseModel):
    id: str
    timestamp: datetime
    actor_name: str
    actor_role: str
    event_type: str
    claim_id: Optional[str]
    previous_state: Optional[str]
    new_state: Optional[str]
    reason: str
    metadata_json: Dict[str, Any]


class ReviewerDecisionOut(BaseModel):
    id: str
    reviewer_id: str
    action: str
    comment: str
    override_reason: Optional[str]
    cited_clause_id: Optional[str]
    approved_amount: Optional[Decimal]
    created_at: datetime


class ClaimSummaryOut(BaseModel):
    id: str
    claim_number: str
    status: str
    claim_type: str
    patient_id: str
    patient_name: str
    patient_member_masked: str
    hospital_id: str
    hospital_name: str
    hospital_is_network: bool
    insurer_name: str
    policy_number: Optional[str]
    admission_date: Optional[date]
    discharge_date: Optional[date]
    diagnosis: Optional[str]
    procedure_name: Optional[str]
    room_category: Optional[str]
    claimed_amount: Decimal
    approved_amount: Optional[Decimal]
    estimated_insurer_pay: Optional[Decimal]
    estimated_patient_pay: Optional[Decimal]
    overall_confidence: Optional[float]
    recommended_action: Optional[str]
    anomaly_risk_score: Optional[float]
    current_owner_id: Optional[str]
    current_owner_name: Optional[str]
    current_queue: str
    pending_action: str
    delay_reason: Optional[str]
    time_in_stage_hours: float
    submitted_at: datetime
    updated_at: datetime
    sla_target_at: Optional[datetime]
    scenario_tag: Optional[str]
    is_demo_seeded: bool
