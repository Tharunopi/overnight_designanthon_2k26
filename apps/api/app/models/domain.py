from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, generate_uuid, utc_now


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(255), default="")

    users: Mapped[List[User]] = relationship("User", back_populates="role_rel")


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    email: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role_id: Mapped[str] = mapped_column(ForeignKey("roles.id"), nullable=False)
    role: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    hospital_id: Mapped[Optional[str]] = mapped_column(ForeignKey("hospitals.id"), nullable=True)
    patient_id: Mapped[Optional[str]] = mapped_column(ForeignKey("patients.id"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    role_rel: Mapped[Role] = relationship("Role", back_populates="users")


class Insurer(Base):
    __tablename__ = "insurers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    support_email: Mapped[str] = mapped_column(String(120), default="claims-support@example.invalid")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Hospital(Base):
    __tablename__ = "hospitals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    city: Mapped[str] = mapped_column(String(100), default="Bengaluru")
    is_network: Mapped[bool] = mapped_column(Boolean, default=True)
    rohini_id: Mapped[str] = mapped_column(String(50), default="ROH-DEMO-001")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Patient(Base):
    __tablename__ = "patients"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    member_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    gender: Mapped[str] = mapped_column(String(20), default="Unspecified")
    phone_masked: Mapped[str] = mapped_column(String(30), default="******0000")
    preferred_language: Mapped[str] = mapped_column(String(20), default="en")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Policy(Base):
    __tablename__ = "policies"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    policy_number: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    policy_code: Mapped[str] = mapped_column(String(80), nullable=False)
    plan_name: Mapped[str] = mapped_column(String(180), nullable=False)
    insurer_id: Mapped[str] = mapped_column(ForeignKey("insurers.id"), nullable=False)
    patient_id: Mapped[Optional[str]] = mapped_column(ForeignKey("patients.id"), nullable=True)
    inception_date: Mapped[date] = mapped_column(Date, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    effective_to: Mapped[date] = mapped_column(Date, nullable=False)
    sum_insured: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    remaining_coverage: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    annual_deductible: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("5000.00"))
    deductible_remaining: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("5000.00"))
    copay_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("10.00"))
    room_rent_daily_limit: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("5000.00"))
    initial_waiting_days: Mapped[int] = mapped_column(Integer, default=30)
    ped_waiting_months: Mapped[int] = mapped_column(Integer, default=24)
    has_pre_existing_conditions: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    clauses: Mapped[List[PolicyClause]] = relationship(
        "PolicyClause", back_populates="policy", cascade="all, delete-orphan"
    )
    rules: Mapped[List[PolicyRule]] = relationship(
        "PolicyRule", back_populates="policy", cascade="all, delete-orphan"
    )


class PolicyClause(Base):
    __tablename__ = "policy_clauses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    policy_id: Mapped[str] = mapped_column(ForeignKey("policies.id"), nullable=False, index=True)
    clause_id: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    section: Mapped[str] = mapped_column(String(120), default="")
    page_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    clause_text: Mapped[str] = mapped_column(Text, nullable=False)
    keywords: Mapped[List[str]] = mapped_column(JSON, default=list)

    policy: Mapped[Policy] = relationship("Policy", back_populates="clauses")


class PolicyRule(Base):
    __tablename__ = "policy_rules"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    policy_id: Mapped[str] = mapped_column(ForeignKey("policies.id"), nullable=False, index=True)
    rule_code: Mapped[str] = mapped_column(String(80), nullable=False)
    rule_name: Mapped[str] = mapped_column(String(180), nullable=False)
    rule_type: Mapped[str] = mapped_column(String(60), nullable=False)
    clause_id: Mapped[str] = mapped_column(String(80), nullable=False)
    config: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True)

    policy: Mapped[Policy] = relationship("Policy", back_populates="rules")


class Claim(Base):
    __tablename__ = "claims"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_number: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    hospital_id: Mapped[str] = mapped_column(ForeignKey("hospitals.id"), nullable=False, index=True)
    insurer_id: Mapped[str] = mapped_column(ForeignKey("insurers.id"), nullable=False)
    policy_id: Mapped[Optional[str]] = mapped_column(ForeignKey("policies.id"), nullable=True)
    claim_type: Mapped[str] = mapped_column(String(50), default="CASHLESS_SURGICAL")
    status: Mapped[str] = mapped_column(String(40), default="DRAFT", index=True)

    admission_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    discharge_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    diagnosis: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    diagnosis_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    procedure_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    procedure_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    treating_physician: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    room_category: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    is_emergency: Mapped[bool] = mapped_column(Boolean, default=False)

    claimed_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    approved_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    estimated_insurer_pay: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    estimated_patient_pay: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)

    current_owner_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)
    current_queue: Mapped[str] = mapped_column(String(80), default="Intake Queue")
    pending_action: Mapped[str] = mapped_column(String(255), default="Upload claim documents")
    delay_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    stage_entered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )
    sla_target_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    scenario_tag: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    is_demo_seeded: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)

    patient: Mapped[Patient] = relationship("Patient")
    hospital: Mapped[Hospital] = relationship("Hospital")
    insurer: Mapped[Insurer] = relationship("Insurer")
    policy: Mapped[Optional[Policy]] = relationship("Policy")
    current_owner: Mapped[Optional[User]] = relationship("User", foreign_keys=[current_owner_id])


class ClaimDocument(Base):
    __tablename__ = "claim_documents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    document_type: Mapped[str] = mapped_column(String(60), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_path: Mapped[str] = mapped_column(String(500), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, default=1)
    ocr_required: Mapped[bool] = mapped_column(Boolean, default=False)
    extraction_status: Mapped[str] = mapped_column(String(40), default="PENDING")
    extracted_text: Mapped[str] = mapped_column(Text, default="")
    vision_metadata: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, default=dict, nullable=True)
    has_signature: Mapped[bool] = mapped_column(Boolean, default=True)
    ocr_confidence: Mapped[float] = mapped_column(Float, default=0.95)
    uploaded_by_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ExtractedField(Base):
    __tablename__ = "extracted_fields"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    field_name: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    normalized_value: Mapped[str] = mapped_column(Text, default="")
    source_document_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("claim_documents.id"), nullable=True
    )
    source_document_name: Mapped[str] = mapped_column(String(255), default="")
    page_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    evidence_snippet: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    manually_corrected: Mapped[bool] = mapped_column(Boolean, default=False)
    correction_history: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )


class Bill(Base):
    __tablename__ = "bills"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    document_id: Mapped[Optional[str]] = mapped_column(ForeignKey("claim_documents.id"), nullable=True)
    invoice_number: Mapped[str] = mapped_column(String(80), nullable=False)
    invoice_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    subtotal_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    tax_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    total_claimed_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    lines: Mapped[List[BillLine]] = relationship(
        "BillLine", back_populates="bill", cascade="all, delete-orphan"
    )


class BillLine(Base):
    __tablename__ = "bill_lines"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    bill_id: Mapped[str] = mapped_column(ForeignKey("bills.id"), nullable=False, index=True)
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    service_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    category: Mapped[str] = mapped_column(String(80), default="Medical")
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    is_non_medical: Mapped[bool] = mapped_column(Boolean, default=False)

    bill: Mapped[Bill] = relationship("Bill", back_populates="lines")


class CompletenessFinding(Base):
    __tablename__ = "completeness_findings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    is_complete: Mapped[bool] = mapped_column(Boolean, default=False)
    missing_item: Mapped[str] = mapped_column(String(160), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), default="HIGH")
    why_required: Mapped[str] = mapped_column(Text, nullable=False)
    responsible_party: Mapped[str] = mapped_column(String(80), default="Hospital")
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class CoverageEvaluation(Base):
    __tablename__ = "coverage_evaluations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    rule_code: Mapped[str] = mapped_column(String(80), nullable=False)
    rule_name: Mapped[str] = mapped_column(String(180), nullable=False)
    result: Mapped[str] = mapped_column(String(20), nullable=False)  # PASS, FAIL, WARNING, UNKNOWN
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    clause_id: Mapped[str] = mapped_column(String(80), nullable=False)
    clause_text: Mapped[str] = mapped_column(Text, nullable=False)
    policy_page_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    claim_evidence: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[float] = mapped_column(Float, default=1.0)
    calculation_details: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict)
    human_review_required: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Anomaly(Base):
    __tablename__ = "anomalies"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)  # LOW, MEDIUM, HIGH
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    affected_field_or_line: Mapped[str] = mapped_column(String(180), default="")
    supporting_evidence: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[float] = mapped_column(Float, default=0.9)
    recommended_action: Mapped[str] = mapped_column(Text, default="")
    is_heuristic: Mapped[bool] = mapped_column(Boolean, default=False)
    is_overridden: Mapped[bool] = mapped_column(Boolean, default=False)
    override_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class AIRecommendation(Base):
    __tablename__ = "ai_recommendations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    provider_name: Mapped[str] = mapped_column(String(60), default="mock")
    recommended_action: Mapped[str] = mapped_column(String(40), nullable=False)
    completeness_score: Mapped[float] = mapped_column(Float, default=0.0)
    coverage_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    extraction_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    anomaly_risk_score: Mapped[float] = mapped_column(Float, default=0.0)
    overall_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    supporting_evidence: Mapped[List[str]] = mapped_column(JSON, default=list)
    policy_citations: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list)
    unresolved_questions: Mapped[List[str]] = mapped_column(JSON, default=list)
    required_human_actions: Mapped[List[str]] = mapped_column(JSON, default=list)
    routing_reasons: Mapped[List[str]] = mapped_column(JSON, default=list)
    requires_human_review: Mapped[bool] = mapped_column(Boolean, default=True)
    patient_summary_en: Mapped[str] = mapped_column(Text, default="")
    patient_summary_hi: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ReviewTask(Base):
    __tablename__ = "review_tasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    assigned_to_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)
    queue_name: Mapped[str] = mapped_column(String(80), default="General Review Queue")
    priority: Mapped[str] = mapped_column(String(20), default="NORMAL")
    status: Mapped[str] = mapped_column(String(30), default="OPEN")
    due_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ReviewerDecision(Base):
    __tablename__ = "reviewer_decisions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    reviewer_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    comment: Mapped[str] = mapped_column(Text, default="")
    override_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    cited_clause_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    approved_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ClaimQuery(Base):
    __tablename__ = "claim_queries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    raised_by_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    target_role: Mapped[str] = mapped_column(String(40), default="hospital")
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    requested_documents: Mapped[List[str]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(30), default="OPEN")
    response_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    responded_by_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)
    responded_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ClaimStatusHistory(Base):
    __tablename__ = "claim_status_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[str] = mapped_column(ForeignKey("claims.id"), nullable=False, index=True)
    from_status: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    to_status: Mapped[str] = mapped_column(String(40), nullable=False)
    changed_by_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)
    owner_name: Mapped[str] = mapped_column(String(120), default="System")
    reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, index=True)
    actor_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    actor_name: Mapped[str] = mapped_column(String(120), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(50), nullable=False)
    event_type: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    claim_id: Mapped[Optional[str]] = mapped_column(ForeignKey("claims.id"), nullable=True, index=True)
    previous_state: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    new_state: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    metadata_json: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict)


class ClinicalGuideline(Base):
    __tablename__ = "clinical_guidelines"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    procedure_keyword: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    procedure_code: Mapped[str] = mapped_column(String(40), default="")
    expected_min_los_days: Mapped[int] = mapped_column(Integer, default=1)
    expected_max_los_days: Mapped[int] = mapped_column(Integer, default=5)
    reference_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("100000.00"))
    clinical_notes: Mapped[str] = mapped_column(Text, default="")


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    claim_id: Mapped[Optional[str]] = mapped_column(ForeignKey("claims.id"), nullable=True, index=True)
    recipient_role: Mapped[str] = mapped_column(String(40), nullable=False)
    recipient_user_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"), nullable=True)
    channel: Mapped[str] = mapped_column(String(30), default="IN_APP")  # IN_APP, MOCK_EMAIL, MOCK_SMS
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
