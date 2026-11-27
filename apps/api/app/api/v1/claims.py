from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import assert_claim_access, get_current_user, require_roles
from app.db.session import get_db
from app.models.domain import (
    AIRecommendation,
    Anomaly,
    AuditEvent,
    Bill,
    Claim,
    ClaimDocument,
    ClaimQuery,
    ClaimStatusHistory,
    CompletenessFinding,
    CoverageEvaluation,
    ExtractedField,
    Hospital,
    Insurer,
    Patient,
    Policy,
    PolicyClause,
    ReviewerDecision,
    ReviewTask,
    User,
)
from app.schemas.claim import (
    AIRecommendationOut,
    AnomalyOut,
    AssignClaimRequest,
    AuditEventOut,
    BillLineOut,
    BillOut,
    ClaimCreateRequest,
    ClaimDocumentOut,
    ClaimQueryOut,
    ClaimSummaryOut,
    CompletenessOut,
    CoverageEvaluationOut,
    ExtractedFieldOut,
    FieldCorrectionRequest,
    QueryResponseRequest,
    ReviewerActionRequest,
    ReviewerDecisionOut,
    StatusHistoryOut,
    StatusTransitionRequest,
    VoiceQueryRequest,
    VoiceQueryResponse,
)
from app.services.extraction import extract_document_text
from app.services.processor import get_job_runner, run_coverage_check_for_claim
from app.services.state_machine import (
    create_notification,
    record_audit_event,
    transition_claim_status,
)
from app.services.storage import get_storage_backend
from app.services.vision_agent import get_vision_agent
from app.services.voice_agent import get_voice_agent

router = APIRouter(tags=["Claims & Workflow"])


def _to_claim_summary(db: Session, claim: Claim) -> ClaimSummaryOut:
    rec = (
        db.query(AIRecommendation)
        .filter(AIRecommendation.claim_id == claim.id)
        .order_by(AIRecommendation.created_at.desc())
        .first()
    )
    now = datetime.now(UTC)
    entered = claim.stage_entered_at or claim.submitted_at or now
    if entered.tzinfo is None:
        entered = entered.replace(tzinfo=UTC)
    hours = round(max(0.0, (now - entered).total_seconds() / 3600.0), 1)
    from app.core.security import mask_sensitive_identifier

    return ClaimSummaryOut(
        id=claim.id,
        claim_number=claim.claim_number,
        status=claim.status,
        claim_type=claim.claim_type,
        patient_id=claim.patient_id,
        patient_name=claim.patient.full_name,
        patient_member_masked=mask_sensitive_identifier(claim.patient.member_id) or "****",
        hospital_id=claim.hospital_id,
        hospital_name=claim.hospital.name,
        hospital_is_network=claim.hospital.is_network,
        insurer_name=claim.insurer.name,
        policy_number=claim.policy.policy_number if claim.policy else None,
        admission_date=claim.admission_date,
        discharge_date=claim.discharge_date,
        diagnosis=claim.diagnosis,
        procedure_name=claim.procedure_name,
        room_category=claim.room_category,
        claimed_amount=claim.claimed_amount,
        approved_amount=claim.approved_amount,
        estimated_insurer_pay=claim.estimated_insurer_pay,
        estimated_patient_pay=claim.estimated_patient_pay,
        overall_confidence=rec.overall_confidence if rec else None,
        recommended_action=rec.recommended_action if rec else None,
        anomaly_risk_score=rec.anomaly_risk_score if rec else None,
        current_owner_id=claim.current_owner_id,
        current_owner_name=claim.current_owner.full_name if claim.current_owner else "Unassigned",
        current_queue=claim.current_queue,
        pending_action=claim.pending_action,
        delay_reason=claim.delay_reason,
        time_in_stage_hours=hours,
        submitted_at=claim.submitted_at,
        updated_at=claim.updated_at,
        sla_target_at=claim.sla_target_at,
        scenario_tag=claim.scenario_tag,
        is_demo_seeded=claim.is_demo_seeded,
    )


@router.get("/claims")
def list_claims(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    risk_level: Optional[str] = Query(default=None),
    min_confidence: Optional[float] = Query(default=None),
    max_confidence: Optional[float] = Query(default=None),
    hospital_id: Optional[str] = Query(default=None),
    min_amount: Optional[Decimal] = Query(default=None),
    max_amount: Optional[Decimal] = Query(default=None),
    min_age_hours: Optional[float] = Query(default=None),
    search: Optional[str] = Query(default=None),
    sort_by: str = Query(default="updated_at"),
    sort_dir: str = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    query = db.query(Claim)
    if current_user.role == "patient":
        query = query.filter(Claim.patient_id == current_user.patient_id)
    elif current_user.role == "hospital":
        query = query.filter(Claim.hospital_id == current_user.hospital_id)

    if status_filter:
        query = query.filter(Claim.status == status_filter)
    if hospital_id:
        query = query.filter(Claim.hospital_id == hospital_id)
    if min_amount is not None:
        query = query.filter(Claim.claimed_amount >= min_amount)
    if max_amount is not None:
        query = query.filter(Claim.claimed_amount <= max_amount)

    all_claims = query.all()
    summaries = [_to_claim_summary(db, c) for c in all_claims]

    if search:
        q_l = search.strip().lower()
        summaries = [
            s
            for s in summaries
            if q_l in s.claim_number.lower()
            or q_l in s.patient_name.lower()
            or q_l in s.hospital_name.lower()
            or q_l in (s.diagnosis or "").lower()
            or q_l in (s.procedure_name or "").lower()
        ]
    if min_confidence is not None:
        summaries = [s for s in summaries if (s.overall_confidence or 0.0) >= min_confidence]
    if max_confidence is not None:
        summaries = [s for s in summaries if (s.overall_confidence or 0.0) <= max_confidence]
    if min_age_hours is not None:
        summaries = [s for s in summaries if s.time_in_stage_hours >= min_age_hours]
    if risk_level:
        rl = risk_level.upper()
        if rl == "HIGH":
            summaries = [s for s in summaries if (s.anomaly_risk_score or 0.0) >= 0.35]
        elif rl == "MEDIUM":
            summaries = [s for s in summaries if 0.15 <= (s.anomaly_risk_score or 0.0) < 0.35]
        elif rl == "LOW":
            summaries = [s for s in summaries if (s.anomaly_risk_score or 0.0) < 0.15]

    reverse = sort_dir.lower() != "asc"
    key_map = {
        "updated_at": lambda s: s.updated_at,
        "submitted_at": lambda s: s.submitted_at,
        "claimed_amount": lambda s: s.claimed_amount,
        "overall_confidence": lambda s: s.overall_confidence or 0.0,
        "claim_number": lambda s: s.claim_number,
    }
    summaries.sort(key=key_map.get(sort_by, key_map["updated_at"]), reverse=reverse)

    total = len(summaries)
    start = (page - 1) * page_size
    items = summaries[start : start + page_size]

    return {
        "items": [item.model_dump() for item in items],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


@router.post("/claims", response_model=ClaimSummaryOut, status_code=status.HTTP_201_CREATED)
def create_claim(
    payload: ClaimCreateRequest,
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ClaimSummaryOut:
    # Resolve patient
    patient: Optional[Patient] = None
    if payload.patient_id:
        patient = db.get(Patient, payload.patient_id)
    elif payload.patient_member_id:
        patient = db.query(Patient).filter(Patient.member_id == payload.patient_member_id).first()
    if not patient:
        if not payload.patient_name:
            raise HTTPException(status_code=400, detail="Either patient_id or patient_name is required.")
        patient = Patient(
            member_id=payload.patient_member_id or f"MEM-{int(datetime.now(UTC).timestamp())}",
            full_name=payload.patient_name.strip(),
        )
        db.add(patient)
        db.flush()

    # Resolve hospital (hospital users are restricted to their own hospital)
    if current_user.role == "hospital":
        if not current_user.hospital_id:
            raise HTTPException(status_code=400, detail="Hospital account is not linked to a hospital.")
        hospital = db.get(Hospital, current_user.hospital_id)
    else:
        hospital = db.get(Hospital, payload.hospital_id) if payload.hospital_id else db.query(Hospital).first()
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    policy: Optional[Policy] = None
    if payload.policy_number:
        policy = db.query(Policy).filter(Policy.policy_number == payload.policy_number.strip()).first()
    if not policy:
        policy = db.query(Policy).filter(Policy.patient_id == patient.id).first()

    insurer = (
        db.get(Insurer, policy.insurer_id)
        if policy
        else db.query(Insurer).first()
    )
    if not insurer:
        raise HTTPException(status_code=400, detail="No insurer configured in system.")

    count = db.query(Claim).count() + 1
    claim_number = f"CLM-2026-{1000 + count}"
    while db.query(Claim).filter(Claim.claim_number == claim_number).first():
        count += 1
        claim_number = f"CLM-2026-{1000 + count}"

    now = datetime.now(UTC)
    claim = Claim(
        claim_number=claim_number,
        patient_id=patient.id,
        hospital_id=hospital.id,
        insurer_id=insurer.id,
        policy_id=policy.id if policy else None,
        claim_type=payload.claim_type,
        status="DRAFT",
        admission_date=payload.admission_date,
        discharge_date=payload.discharge_date,
        diagnosis=payload.diagnosis,
        diagnosis_code=payload.diagnosis_code,
        procedure_name=payload.procedure_name,
        procedure_code=payload.procedure_code,
        treating_physician=payload.treating_physician,
        room_category=payload.room_category,
        is_emergency=payload.is_emergency,
        claimed_amount=payload.claimed_amount,
        current_owner_id=current_user.id,
        current_queue="Intake Queue",
        pending_action="Upload claim packet documents and run AI processing",
        sla_target_at=now + timedelta(hours=24),
        created_by_id=current_user.id,
    )
    db.add(claim)
    db.flush()

    db.add(
        ClaimStatusHistory(
            claim_id=claim.id,
            from_status=None,
            to_status="DRAFT",
            changed_by_id=current_user.id,
            owner_name=current_user.full_name,
            reason="Claim intake initialized",
        )
    )
    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="CLAIM_CREATED",
        claim_id=claim.id,
        new_state="DRAFT",
        reason=f"Created claim {claim.claim_number}",
    )
    db.commit()
    db.refresh(claim)
    return _to_claim_summary(db, claim)


@router.get("/claims/{claim_id}")
def get_claim_detail(
    claim_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)

    docs = (
        db.query(ClaimDocument)
        .filter(ClaimDocument.claim_id == claim.id)
        .order_by(ClaimDocument.uploaded_at.asc())
        .all()
    )
    fields = (
        db.query(ExtractedField)
        .filter(ExtractedField.claim_id == claim.id)
        .order_by(ExtractedField.field_name.asc())
        .all()
    )
    bills = db.query(Bill).filter(Bill.claim_id == claim.id).all()
    comp = db.query(CompletenessFinding).filter(CompletenessFinding.claim_id == claim.id).all()
    cov = db.query(CoverageEvaluation).filter(CoverageEvaluation.claim_id == claim.id).all()
    anoms = db.query(Anomaly).filter(Anomaly.claim_id == claim.id).all()
    rec = (
        db.query(AIRecommendation)
        .filter(AIRecommendation.claim_id == claim.id)
        .order_by(AIRecommendation.created_at.desc())
        .first()
    )
    queries = (
        db.query(ClaimQuery)
        .filter(ClaimQuery.claim_id == claim.id)
        .order_by(ClaimQuery.created_at.desc())
        .all()
    )
    history = (
        db.query(ClaimStatusHistory)
        .filter(ClaimStatusHistory.claim_id == claim.id)
        .order_by(ClaimStatusHistory.created_at.asc())
        .all()
    )
    decisions = (
        db.query(ReviewerDecision)
        .filter(ReviewerDecision.claim_id == claim.id)
        .order_by(ReviewerDecision.created_at.desc())
        .all()
    )
    audit = (
        db.query(AuditEvent)
        .filter(AuditEvent.claim_id == claim.id)
        .order_by(AuditEvent.timestamp.desc())
        .all()
    )

    return {
        "claim": _to_claim_summary(db, claim).model_dump(),
        "documents": [
            ClaimDocumentOut(
                id=d.id,
                document_type=d.document_type,
                original_filename=d.original_filename,
                content_type=d.content_type,
                file_size_bytes=d.file_size_bytes,
                page_count=d.page_count,
                ocr_required=d.ocr_required,
                extraction_status=d.extraction_status,
                extracted_text=d.extracted_text,
                vision_metadata=d.vision_metadata or {},
                has_signature=d.has_signature,
                ocr_confidence=d.ocr_confidence,
                uploaded_at=d.uploaded_at,
            ).model_dump()
            for d in docs
        ],
        "extracted_fields": [
            ExtractedFieldOut(
                id=f.id,
                field_name=f.field_name,
                normalized_value=f.normalized_value,
                source_document_id=f.source_document_id,
                source_document_name=f.source_document_name,
                page_number=f.page_number,
                evidence_snippet=f.evidence_snippet,
                confidence=f.confidence,
                manually_corrected=f.manually_corrected,
                correction_history=f.correction_history or [],
            ).model_dump()
            for f in fields
        ],
        "bills": [
            BillOut(
                id=b.id,
                invoice_number=b.invoice_number,
                invoice_date=b.invoice_date,
                subtotal_amount=b.subtotal_amount,
                tax_amount=b.tax_amount,
                discount_amount=b.discount_amount,
                total_claimed_amount=b.total_claimed_amount,
                lines=[
                    BillLineOut(
                        id=line.id,
                        line_number=line.line_number,
                        service_date=line.service_date,
                        category=line.category,
                        description=line.description,
                        quantity=line.quantity,
                        unit_price=line.unit_price,
                        line_total=line.line_total,
                        is_non_medical=line.is_non_medical,
                    )
                    for line in sorted(b.lines, key=lambda x: x.line_number)
                ],
            ).model_dump()
            for b in bills
        ],
        "completeness": [
            CompletenessOut(
                id=c.id,
                is_complete=c.is_complete,
                missing_item=c.missing_item,
                severity=c.severity,
                why_required=c.why_required,
                responsible_party=c.responsible_party,
                recommended_action=c.recommended_action,
                resolved=c.resolved,
            ).model_dump()
            for c in comp
        ],
        "coverage_evaluations": [
            CoverageEvaluationOut(
                id=e.id,
                rule_code=e.rule_code,
                rule_name=e.rule_name,
                result=e.result,
                explanation=e.explanation,
                clause_id=e.clause_id,
                clause_text=e.clause_text,
                policy_page_number=e.policy_page_number,
                claim_evidence=e.claim_evidence,
                confidence=e.confidence,
                calculation_details=e.calculation_details or {},
                human_review_required=e.human_review_required,
            ).model_dump()
            for e in cov
        ],
        "anomalies": [
            AnomalyOut(
                id=a.id,
                severity=a.severity,
                category=a.category,
                description=a.description,
                affected_field_or_line=a.affected_field_or_line,
                supporting_evidence=a.supporting_evidence,
                confidence=a.confidence,
                recommended_action=a.recommended_action,
                is_heuristic=a.is_heuristic,
                is_overridden=a.is_overridden,
                override_reason=a.override_reason,
            ).model_dump()
            for a in anoms
        ],
        "ai_recommendation": (
            AIRecommendationOut(
                id=rec.id,
                provider_name=rec.provider_name,
                recommended_action=rec.recommended_action,
                completeness_score=rec.completeness_score,
                coverage_confidence=rec.coverage_confidence,
                extraction_confidence=rec.extraction_confidence,
                anomaly_risk_score=rec.anomaly_risk_score,
                overall_confidence=rec.overall_confidence,
                rationale=rec.rationale,
                supporting_evidence=rec.supporting_evidence or [],
                policy_citations=rec.policy_citations or [],
                unresolved_questions=rec.unresolved_questions or [],
                required_human_actions=rec.required_human_actions or [],
                routing_reasons=rec.routing_reasons or [],
                requires_human_review=rec.requires_human_review,
                patient_summary_en=rec.patient_summary_en,
                patient_summary_hi=rec.patient_summary_hi,
                created_at=rec.created_at,
            ).model_dump()
            if rec
            else None
        ),
        "queries": [
            ClaimQueryOut(
                id=q.id,
                subject=q.subject,
                question=q.question,
                target_role=q.target_role,
                requested_documents=q.requested_documents or [],
                status=q.status,
                response_text=q.response_text,
                responded_at=q.responded_at,
                created_at=q.created_at,
            ).model_dump()
            for q in queries
        ],
        "status_history": [
            StatusHistoryOut(
                id=h.id,
                from_status=h.from_status,
                to_status=h.to_status,
                owner_name=h.owner_name,
                reason=h.reason,
                created_at=h.created_at,
            ).model_dump()
            for h in history
        ],
        "decisions": [
            ReviewerDecisionOut(
                id=d.id,
                reviewer_id=d.reviewer_id,
                action=d.action,
                comment=d.comment,
                override_reason=d.override_reason,
                cited_clause_id=d.cited_clause_id,
                approved_amount=d.approved_amount,
                created_at=d.created_at,
            ).model_dump()
            for d in decisions
        ],
        "audit_events": [
            AuditEventOut(
                id=ev.id,
                timestamp=ev.timestamp,
                actor_name=ev.actor_name,
                actor_role=ev.actor_role,
                event_type=ev.event_type,
                claim_id=ev.claim_id,
                previous_state=ev.previous_state,
                new_state=ev.new_state,
                reason=ev.reason,
                metadata_json=ev.metadata_json or {},
            ).model_dump()
            for ev in audit
        ],
    }


@router.post("/claims/{claim_id}/documents", response_model=ClaimDocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_claim_document(
    claim_id: str,
    document_type: str = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ClaimDocumentOut:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)

    raw_bytes = await file.read()
    filename = file.filename or "upload.txt"
    storage = get_storage_backend()
    stored_name, storage_path = storage.save_bytes(claim.id, filename, raw_bytes)

    ext = Path(filename).suffix.lower()
    vision_meta: Dict[str, Any] = {}
    if ext in {".png", ".jpg", ".jpeg"}:
        vres = get_vision_agent().analyze_document(raw_bytes, filename, document_type)
        text = vres.raw_transcription
        pages = 1
        ocr_req = True
        ocr_conf = vres.ocr_confidence
        has_sig = vres.has_signature
        vision_meta = vres.model_dump(mode="json")
    else:
        text, pages, ocr_req, ocr_conf, has_sig = extract_document_text(raw_bytes, filename)

    doc = ClaimDocument(
        claim_id=claim.id,
        document_type=document_type.upper(),
        original_filename=filename,
        stored_filename=stored_name,
        storage_path=storage_path,
        content_type=file.content_type or "application/octet-stream",
        file_size_bytes=len(raw_bytes),
        page_count=pages,
        ocr_required=ocr_req,
        extraction_status="COMPLETED" if text.strip() else "EMPTY_OR_UNREADABLE",
        extracted_text=text,
        vision_metadata=vision_meta,
        has_signature=has_sig,
        ocr_confidence=ocr_conf,
        uploaded_by_id=current_user.id,
    )
    db.add(doc)
    db.flush()

    if claim.status in {"DRAFT", "INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING"}:
        transition_claim_status(
            db,
            claim,
            "DOCUMENTS_UPLOADED",
            actor=current_user,
            reason=f"Uploaded {document_type}: {filename}",
            queue_name="AI Processing Pipeline",
            pending_action="Run document extraction and policy validation",
        )

    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="DOCUMENT_UPLOADED",
        claim_id=claim.id,
        new_state=f"{document_type} ({filename})",
        reason="Document uploaded to claim packet",
        metadata_json={"file_size_bytes": len(raw_bytes), "ocr_required": ocr_req},
    )
    db.commit()
    db.refresh(doc)
    return ClaimDocumentOut(
        id=doc.id,
        document_type=doc.document_type,
        original_filename=doc.original_filename,
        content_type=doc.content_type,
        file_size_bytes=doc.file_size_bytes,
        page_count=doc.page_count,
        ocr_required=doc.ocr_required,
        extraction_status=doc.extraction_status,
        extracted_text=doc.extracted_text,
        vision_metadata=doc.vision_metadata or {},
        has_signature=doc.has_signature,
        ocr_confidence=doc.ocr_confidence,
        uploaded_at=doc.uploaded_at,
    )


@router.get("/claims/{claim_id}/documents/{doc_id}/file")
def download_claim_document_file(
    claim_id: str,
    doc_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)
    doc = db.get(ClaimDocument, doc_id)
    if not doc or doc.claim_id != claim.id:
        raise HTTPException(status_code=404, detail="Document not found.")
    raw_bytes = get_storage_backend().read_bytes(doc.storage_path)
    return Response(content=raw_bytes, media_type=doc.content_type or "application/octet-stream")


@router.post("/claims/{claim_id}/coverage-check")
def run_policy_coverage_check(
    claim_id: str,
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)
    evals, totals = run_coverage_check_for_claim(db, claim.id, actor=current_user)
    return {
        "claim_id": claim.id,
        "claim_number": claim.claim_number,
        "estimated_insurer_pay": str(totals.estimated_insurer_pay),
        "estimated_patient_pay": str(totals.estimated_patient_pay),
        "deductible_applied": str(totals.deductible_applied),
        "copay_applied": str(totals.copay_applied),
        "room_rent_excess_deduction": str(totals.room_rent_excess_deduction),
        "sub_limit_deduction": str(totals.sub_limit_deduction),
        "non_medical_deductions": str(totals.non_medical_deductions),
        "evaluations": [
            CoverageEvaluationOut(
                id=e.id,
                rule_code=e.rule_code,
                rule_name=e.rule_name,
                result=e.result,
                explanation=e.explanation,
                clause_id=e.clause_id,
                clause_text=e.clause_text,
                policy_page_number=e.policy_page_number,
                claim_evidence=e.claim_evidence,
                confidence=e.confidence,
                calculation_details=e.calculation_details or {},
                human_review_required=e.human_review_required,
            ).model_dump()
            for e in evals
        ],
    }


@router.post("/claims/{claim_id}/voice-query", response_model=VoiceQueryResponse)
def handle_voice_query(
    claim_id: str,
    payload: VoiceQueryRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VoiceQueryResponse:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)
    evals = db.query(CoverageEvaluation).filter(CoverageEvaluation.claim_id == claim.id).all()
    comp = db.query(CompletenessFinding).filter(CompletenessFinding.claim_id == claim.id).all()
    queries = db.query(ClaimQuery).filter(ClaimQuery.claim_id == claim.id).all()
    resp = get_voice_agent().answer_claim_query(
        claim=claim,
        evaluations=evals,
        completeness=comp,
        queries=queries,
        query_text=payload.query_text,
        language=payload.language,
    )
    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="VOICE_QUERY_HANDLED",
        claim_id=claim.id,
        new_state=f"{resp.language}:{resp.intent}",
        reason="Multilingual voice query answered",
        metadata_json={"language": resp.language, "intent": resp.intent, "provider": resp.provider_name},
    )
    db.commit()
    return resp


@router.post("/claims/{claim_id}/voice-audio", response_model=VoiceQueryResponse)
async def handle_voice_audio_query(
    claim_id: str,
    language: str = Form("en"),
    query_text: str = Form("What is my claim status?"),
    audio: Optional[UploadFile] = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VoiceQueryResponse:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)
    audio_bytes = await audio.read() if audio else None
    audio_mime = audio.content_type if audio else None
    evals = db.query(CoverageEvaluation).filter(CoverageEvaluation.claim_id == claim.id).all()
    comp = db.query(CompletenessFinding).filter(CompletenessFinding.claim_id == claim.id).all()
    queries = db.query(ClaimQuery).filter(ClaimQuery.claim_id == claim.id).all()
    resp = get_voice_agent().answer_claim_query(
        claim=claim,
        evaluations=evals,
        completeness=comp,
        queries=queries,
        query_text=query_text,
        language=language,
        audio_bytes=audio_bytes,
        audio_mime=audio_mime,
    )
    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="VOICE_QUERY_HANDLED",
        claim_id=claim.id,
        new_state=f"{resp.language}:{resp.intent}",
        reason="Multilingual audio/voice query answered",
        metadata_json={"language": resp.language, "intent": resp.intent, "provider": resp.provider_name},
    )
    db.commit()
    return resp


@router.post("/claims/{claim_id}/process")
def process_claim(
    claim_id: str,
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)
    runner = get_job_runner()
    return runner.enqueue_claim_processing(db, claim.id, actor=current_user)


@router.patch("/claims/{claim_id}/extracted-fields/{field_id}", response_model=ExtractedFieldOut)
def correct_extracted_field(
    claim_id: str,
    field_id: str,
    payload: FieldCorrectionRequest,
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ExtractedFieldOut:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)

    field = db.get(ExtractedField, field_id)
    if not field or field.claim_id != claim.id:
        raise HTTPException(status_code=404, detail="Extracted field not found.")

    old_val = field.normalized_value
    history = list(field.correction_history or [])
    history.append(
        {
            "old_value": old_val,
            "new_value": payload.normalized_value,
            "corrected_by": current_user.full_name,
            "reason": payload.reason,
            "timestamp": datetime.now(UTC).isoformat(),
        }
    )
    field.normalized_value = payload.normalized_value
    field.manually_corrected = True
    field.correction_history = history
    field.confidence = 1.0

    # Sync scalar field back onto claim if applicable
    if hasattr(claim, field.field_name) and field.field_name in {
        "diagnosis",
        "diagnosis_code",
        "procedure_name",
        "procedure_code",
        "treating_physician",
        "room_category",
    }:
        setattr(claim, field.field_name, payload.normalized_value)

    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="FIELD_CORRECTED",
        claim_id=claim.id,
        previous_state=f"{field.field_name}={old_val}",
        new_state=f"{field.field_name}={payload.normalized_value}",
        reason=payload.reason,
    )
    db.commit()
    db.refresh(field)
    return ExtractedFieldOut(
        id=field.id,
        field_name=field.field_name,
        normalized_value=field.normalized_value,
        source_document_id=field.source_document_id,
        source_document_name=field.source_document_name,
        page_number=field.page_number,
        evidence_snippet=field.evidence_snippet,
        confidence=field.confidence,
        manually_corrected=field.manually_corrected,
        correction_history=field.correction_history or [],
    )


@router.post("/claims/{claim_id}/assign", response_model=ClaimSummaryOut)
def assign_claim(
    claim_id: str,
    payload: AssignClaimRequest,
    current_user: User = Depends(require_roles(["reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ClaimSummaryOut:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assignee = db.get(User, payload.assignee_id)
    if not assignee:
        raise HTTPException(status_code=404, detail="Assignee user not found.")

    prev_owner = claim.current_owner.full_name if claim.current_owner else "Unassigned"
    claim.current_owner_id = assignee.id
    if payload.queue_name:
        claim.current_queue = payload.queue_name

    for task in db.query(ReviewTask).filter(ReviewTask.claim_id == claim.id, ReviewTask.status == "OPEN").all():
        task.assigned_to_id = assignee.id

    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="ASSIGNMENT_CHANGED",
        claim_id=claim.id,
        previous_state=prev_owner,
        new_state=assignee.full_name,
        reason=payload.reason,
    )
    create_notification(
        db,
        claim_id=claim.id,
        recipient_role=assignee.role,
        recipient_user_id=assignee.id,
        subject=f"Claim {claim.claim_number} assigned to you",
        message=payload.reason,
    )
    db.commit()
    db.refresh(claim)
    return _to_claim_summary(db, claim)


@router.post("/claims/{claim_id}/transition", response_model=ClaimSummaryOut)
def transition_claim(
    claim_id: str,
    payload: StatusTransitionRequest,
    current_user: User = Depends(require_roles(["reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ClaimSummaryOut:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    transition_claim_status(
        db,
        claim,
        payload.to_status,
        actor=current_user,
        reason=payload.reason,
        delay_reason=payload.delay_reason,
    )
    db.commit()
    db.refresh(claim)
    return _to_claim_summary(db, claim)


@router.post("/claims/{claim_id}/reviewer-action", response_model=ClaimSummaryOut)
def execute_reviewer_action(
    claim_id: str,
    payload: ReviewerActionRequest,
    current_user: User = Depends(require_roles(["reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ClaimSummaryOut:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")

    action = payload.action.upper()
    if action in {"RAISE_QUERY", "REQUEST_DOCUMENTS", "REJECT"} and not payload.comment.strip():
        raise HTTPException(status_code=400, detail=f"Comment is required for {action}.")
    if action == "OVERRIDE_AI" and not (payload.override_reason or "").strip():
        raise HTTPException(status_code=400, detail="An override_reason is required when overriding AI findings.")
    if action == "REJECT" and not (payload.cited_clause_id or "").strip():
        raise HTTPException(status_code=400, detail="Exact policy clause ID (cited_clause_id) is required for rejection.")

    if payload.cited_clause_id and claim.policy_id:
        clause_exists = (
            db.query(PolicyClause)
            .filter(
                PolicyClause.policy_id == claim.policy_id,
                PolicyClause.clause_id == payload.cited_clause_id.strip(),
            )
            .first()
        )
        if not clause_exists:
            raise HTTPException(
                status_code=400,
                detail=f"Policy clause '{payload.cited_clause_id}' does not exist in attached policy.",
            )

    decision = ReviewerDecision(
        claim_id=claim.id,
        reviewer_id=current_user.id,
        action=action,
        comment=payload.comment,
        override_reason=payload.override_reason,
        cited_clause_id=payload.cited_clause_id,
        approved_amount=payload.approved_amount,
    )
    db.add(decision)

    if action == "APPROVE":
        claim.approved_amount = (
            payload.approved_amount
            if payload.approved_amount is not None
            else (claim.estimated_insurer_pay if claim.estimated_insurer_pay is not None else claim.claimed_amount)
        )
        if claim.status in {"READY_FOR_REVIEW", "INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING"}:
            transition_claim_status(db, claim, "UNDER_REVIEW", actor=current_user, reason="Reviewer opened claim for decision")
        transition_claim_status(
            db,
            claim,
            "APPROVED",
            actor=current_user,
            reason=payload.comment or f"Approved by {current_user.full_name}",
            queue_name="Settlement Queue",
            pending_action="Proceed to cashless settlement disbursement",
            delay_reason="",
        )
        create_notification(
            db,
            claim_id=claim.id,
            recipient_role="patient",
            channel="MOCK_EMAIL",
            subject=f"Cashless Claim {claim.claim_number} Approved",
            message=f"Your cashless claim has been approved for INR {claim.approved_amount}.",
        )

    elif action == "REJECT":
        claim.approved_amount = Decimal("0.00")
        if claim.status in {"READY_FOR_REVIEW", "INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING"}:
            transition_claim_status(db, claim, "UNDER_REVIEW", actor=current_user, reason="Reviewer opened claim for decision")
        transition_claim_status(
            db,
            claim,
            "REJECTED",
            actor=current_user,
            reason=f"[{payload.cited_clause_id}] {payload.comment}",
            queue_name="Closed / Appeals",
            pending_action="Rejection notice issued; appeal window open",
            delay_reason=f"Rejected under {payload.cited_clause_id}: {payload.comment}",
        )
        create_notification(
            db,
            claim_id=claim.id,
            recipient_role="patient",
            channel="MOCK_EMAIL",
            subject=f"Update on Cashless Claim {claim.claim_number}",
            message=f"Claim was not approved under policy clause {payload.cited_clause_id}. Reason: {payload.comment}",
        )

    elif action in {"RAISE_QUERY", "REQUEST_DOCUMENTS", "RETURN_FOR_CORRECTION"}:
        q_subject = (
            "Additional Documents Requested"
            if action == "REQUEST_DOCUMENTS"
            else ("Returned for Correction" if action == "RETURN_FOR_CORRECTION" else "Reviewer Clarification Query")
        )
        db.add(
            ClaimQuery(
                claim_id=claim.id,
                raised_by_id=current_user.id,
                target_role="hospital",
                subject=q_subject,
                question=payload.comment,
                requested_documents=payload.requested_documents,
            )
        )
        target_status = "INFORMATION_REQUIRED" if action == "REQUEST_DOCUMENTS" else "HOSPITAL_RESPONSE_PENDING"
        transition_claim_status(
            db,
            claim,
            target_status,
            actor=current_user,
            reason=payload.comment,
            queue_name="Hospital Response Pending",
            pending_action=f"Hospital to respond: {payload.comment[:120]}",
            delay_reason=payload.comment,
        )
        create_notification(
            db,
            claim_id=claim.id,
            recipient_role="hospital",
            channel="MOCK_EMAIL",
            subject=f"Action Required on Claim {claim.claim_number}: {q_subject}",
            message=payload.comment,
        )

    elif action == "OVERRIDE_AI":
        if payload.anomaly_id:
            anom = db.get(Anomaly, payload.anomaly_id)
            if anom and anom.claim_id == claim.id:
                anom.is_overridden = True
                anom.override_reason = payload.override_reason
        record_audit_event(
            db,
            actor_id=current_user.id,
            actor_name=current_user.full_name,
            actor_role=current_user.role,
            event_type="AI_OVERRIDE",
            claim_id=claim.id,
            previous_state="AI Recommendation / Flag",
            new_state="Reviewer Override Recorded",
            reason=payload.override_reason or "",
            metadata_json={"comment": payload.comment, "anomaly_id": payload.anomaly_id},
        )
        if claim.status == "READY_FOR_REVIEW":
            transition_claim_status(
                db,
                claim,
                "UNDER_REVIEW",
                actor=current_user,
                reason=f"AI override recorded: {payload.override_reason}",
                queue_name="Claims Reviewer Queue",
                pending_action="Complete final decision after override",
            )
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported reviewer action '{action}'.")

    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type=f"REVIEWER_{action}",
        claim_id=claim.id,
        new_state=claim.status,
        reason=payload.comment or payload.override_reason or action,
        metadata_json={"cited_clause_id": payload.cited_clause_id},
    )
    db.commit()
    db.refresh(claim)
    return _to_claim_summary(db, claim)


@router.post("/claims/{claim_id}/queries/{query_id}/respond", response_model=ClaimQueryOut)
def respond_to_query(
    claim_id: str,
    query_id: str,
    payload: QueryResponseRequest,
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> ClaimQueryOut:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)
    q = db.get(ClaimQuery, query_id)
    if not q or q.claim_id != claim.id:
        raise HTTPException(status_code=404, detail="Query not found.")

    q.status = "RESPONDED"
    q.response_text = payload.response_text
    q.responded_by_id = current_user.id
    q.responded_at = datetime.now(UTC)

    if claim.status in {"INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING"}:
        transition_claim_status(
            db,
            claim,
            "READY_FOR_REVIEW",
            actor=current_user,
            reason=f"Hospital responded to query: {payload.response_text[:100]}",
            queue_name="Claims Reviewer Queue",
            pending_action="Reviewer to evaluate hospital response",
            delay_reason="",
        )

    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="QUERY_RESPONDED",
        claim_id=claim.id,
        new_state="RESPONDED",
        reason=payload.response_text,
    )
    db.commit()
    db.refresh(q)
    return ClaimQueryOut(
        id=q.id,
        subject=q.subject,
        question=q.question,
        target_role=q.target_role,
        requested_documents=q.requested_documents or [],
        status=q.status,
        response_text=q.response_text,
        responded_at=q.responded_at,
        created_at=q.created_at,
    )


@router.get("/claims/{claim_id}/patient-view")
def get_patient_view(
    claim_id: str,
    lang: str = Query(default="en"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)

    cov = db.query(CoverageEvaluation).filter(CoverageEvaluation.claim_id == claim.id).all()
    comp = db.query(CompletenessFinding).filter(CompletenessFinding.claim_id == claim.id, CompletenessFinding.is_complete.is_(False)).all()
    rec = db.query(AIRecommendation).filter(AIRecommendation.claim_id == claim.id).order_by(AIRecommendation.created_at.desc()).first()

    covered_items = [c.rule_name for c in cov if c.result == "PASS"]
    may_not_be_covered = [f"{c.rule_name}: {c.explanation}" for c in cov if c.result in {"FAIL", "WARNING", "UNKNOWN"}]
    summary_text = (
        rec.patient_summary_hi if (rec and lang == "hi") else (rec.patient_summary_en if rec else f"Claim {claim.claim_number} is in status {claim.status}.")
    )

    return {
        "claim_number": claim.claim_number,
        "status": claim.status,
        "hospital_name": claim.hospital.name,
        "procedure_name": claim.procedure_name,
        "summary": summary_text,
        "covered_items": covered_items,
        "may_not_be_covered": may_not_be_covered,
        "estimated_insurer_contribution": str(claim.estimated_insurer_pay or Decimal("0.00")),
        "estimated_patient_responsibility": str(claim.estimated_patient_pay or claim.claimed_amount),
        "missing_documents": [
            {"item": m.missing_item, "who_provides": m.responsible_party, "action": m.recommended_action}
            for m in comp
        ],
        "pending_action": claim.pending_action,
        "delay_reason": claim.delay_reason or "Standard processing in progress",
        "next_expected_step": claim.pending_action,
        "disclaimer": "Preliminary decision-support estimate only. Final coverage is determined by the claims reviewer and policy terms. Not medical advice.",
    }


@router.get("/claims/{claim_id}/hospital-view")
def get_hospital_view(
    claim_id: str,
    current_user: User = Depends(require_roles(["hospital", "reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claim = db.get(Claim, claim_id)
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found.")
    assert_claim_access(current_user, claim)

    queries = db.query(ClaimQuery).filter(ClaimQuery.claim_id == claim.id).order_by(ClaimQuery.created_at.desc()).all()
    comp = db.query(CompletenessFinding).filter(CompletenessFinding.claim_id == claim.id, CompletenessFinding.is_complete.is_(False)).all()
    history = db.query(ClaimStatusHistory).filter(ClaimStatusHistory.claim_id == claim.id).order_by(ClaimStatusHistory.created_at.asc()).all()

    return {
        "claim_number": claim.claim_number,
        "status": claim.status,
        "current_owner": claim.current_owner.full_name if claim.current_owner else "Unassigned",
        "current_queue": claim.current_queue,
        "pending_action": claim.pending_action,
        "delay_reason": claim.delay_reason,
        "expected_next_step": claim.pending_action,
        "documents_required": [
            {"item": m.missing_item, "why": m.why_required, "action": m.recommended_action}
            for m in comp
        ],
        "queries": [
            {
                "id": q.id,
                "subject": q.subject,
                "question": q.question,
                "status": q.status,
                "response_text": q.response_text,
                "created_at": q.created_at.isoformat(),
            }
            for q in queries
        ],
        "submission_history": [
            {
                "from_status": h.from_status,
                "to_status": h.to_status,
                "owner_name": h.owner_name,
                "reason": h.reason,
                "created_at": h.created_at.isoformat(),
            }
            for h in history
        ],
    }


@router.get("/analytics/summary")
def get_analytics_summary(
    current_user: User = Depends(require_roles(["reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    claims = db.query(Claim).all()
    by_status: Dict[str, int] = {}
    total_claimed = Decimal("0.00")
    total_estimated_insurer = Decimal("0.00")
    aging_buckets = {"< 4h": 0, "4h - 24h": 0, "24h+": 0}
    now = datetime.now(UTC)

    for c in claims:
        by_status[c.status] = by_status.get(c.status, 0) + 1
        total_claimed += Decimal(str(c.claimed_amount or "0.00"))
        total_estimated_insurer += Decimal(str(c.estimated_insurer_pay or "0.00"))
        entered = c.stage_entered_at or c.submitted_at or now
        if entered.tzinfo is None:
            entered = entered.replace(tzinfo=UTC)
        hrs = (now - entered).total_seconds() / 3600.0
        if hrs < 4:
            aging_buckets["< 4h"] += 1
        elif hrs < 24:
            aging_buckets["4h - 24h"] += 1
        else:
            aging_buckets["24h+"] += 1

    return {
        "total_claims": len(claims),
        "total_claimed_amount": str(total_claimed),
        "total_estimated_insurer_pay": str(total_estimated_insurer),
        "status_breakdown": [{"status": k, "count": v} for k, v in by_status.items()],
        "aging_buckets": [{"bucket": k, "count": v} for k, v in aging_buckets.items()],
    }
