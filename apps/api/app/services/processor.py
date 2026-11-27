from __future__ import annotations

import time
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional, Protocol, Tuple

from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.models.domain import (
    AIRecommendation,
    Anomaly,
    Bill,
    BillLine,
    Claim,
    ClaimDocument,
    ClinicalGuideline,
    CompletenessFinding,
    CoverageEvaluation,
    ExtractedField,
    Hospital,
    Patient,
    Policy,
    PolicyClause,
    PolicyRule,
    ReviewTask,
    User,
)
from app.services.anomaly_detector import detect_anomalies
from app.services.completeness import evaluate_completeness
from app.services.extraction import (
    extract_document_text,
    get_ai_provider,
    parse_iso_date,
)
from app.services.policy_engine import (
    CoverageSummaryTotals,
    evaluate_policy_coverage,
    parse_uploaded_policy_clauses,
)
from app.services.recommendation import build_explainable_assessment
from app.services.state_machine import (
    create_notification,
    record_audit_event,
    transition_claim_status,
)
from app.services.storage import get_storage_backend
from app.services.vision_agent import get_vision_agent

logger = get_logger(__name__)


class JobRunner(Protocol):
    """Replaceable job execution interface (in-process for demo, queue-ready)."""

    def enqueue_claim_processing(self, db: Session, claim_id: str, actor: Optional[User]) -> Dict[str, Any]:
        ...


def run_claim_pipeline(db: Session, claim_id: str, actor: Optional[User] = None) -> Claim:
    started = time.perf_counter()
    claim = db.get(Claim, claim_id)
    if not claim:
        raise ValueError(f"Claim {claim_id} not found")

    patient = db.get(Patient, claim.patient_id)
    hospital = db.get(Hospital, claim.hospital_id)
    if not patient or not hospital:
        raise ValueError("Claim missing patient or hospital reference")

    documents = (
        db.query(ClaimDocument)
        .filter(ClaimDocument.claim_id == claim.id)
        .order_by(ClaimDocument.uploaded_at.asc())
        .all()
    )
    storage = get_storage_backend()

    # Transition to EXTRACTION_IN_PROGRESS if starting from DRAFT or DOCUMENTS_UPLOADED
    if claim.status in {"DRAFT", "DOCUMENTS_UPLOADED", "INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING"}:
        transition_claim_status(
            db,
            claim,
            "EXTRACTION_IN_PROGRESS",
            actor=actor,
            reason="Document extraction pipeline started",
            queue_name="AI Processing Pipeline",
            pending_action="Extracting text and normalizing claim fields",
        )

    # 1. Extract text/OCR + Vision Agent analysis for images & scanned documents
    doc_dicts: List[Dict[str, Any]] = []
    vision_agent = get_vision_agent()
    vision_rx_fields: List[Dict[str, Any]] = []
    vision_bill_lines: List[Any] = []

    for doc in documents:
        ext = Path(doc.original_filename).suffix.lower()
        is_image_or_scan = ext in {".png", ".jpg", ".jpeg"} or (
            ext == ".pdf" and (doc.ocr_required or "scan" in doc.original_filename.lower())
        )
        if doc.storage_path and (not doc.extracted_text or (is_image_or_scan and not doc.vision_metadata)):
            try:
                raw_bytes = storage.read_bytes(doc.storage_path)
                if is_image_or_scan:
                    vres = vision_agent.analyze_document(raw_bytes, doc.original_filename, doc.document_type)
                    doc.extracted_text = vres.raw_transcription
                    doc.page_count = 1
                    doc.ocr_required = True
                    doc.ocr_confidence = vres.ocr_confidence
                    doc.has_signature = vres.has_signature
                    doc.vision_metadata = vres.model_dump(mode="json")
                    doc.extraction_status = "COMPLETED" if vres.raw_transcription.strip() else "EMPTY_OR_UNREADABLE"
                else:
                    text, pages, ocr_req, ocr_conf, has_sig = extract_document_text(
                        raw_bytes, doc.original_filename
                    )
                    doc.extracted_text = text
                    doc.page_count = pages
                    doc.ocr_required = ocr_req
                    doc.ocr_confidence = ocr_conf
                    doc.has_signature = has_sig
                    doc.extraction_status = "COMPLETED" if text.strip() else "EMPTY_OR_UNREADABLE"
            except Exception as exc:
                doc.extraction_status = "FAILED"
                logger.warning(
                    "Document text extraction failed",
                    extra={"extra_fields": {"doc_id": doc.id, "error": str(exc)}},
                )
        else:
            doc.extraction_status = "COMPLETED" if (doc.extracted_text or "").strip() else "EMPTY_OR_UNREADABLE"

        vmeta = doc.vision_metadata or {}
        if vmeta.get("prescription_items"):
            meds = ", ".join(
                f"{p.get('medication')} {p.get('dosage')} ({p.get('frequency')})"
                for p in vmeta["prescription_items"]
            )
            vision_rx_fields.append(
                {
                    "field_name": "prescribed_medications",
                    "normalized_value": meds,
                    "source_document_id": doc.id,
                    "source_document_name": doc.original_filename,
                    "evidence_snippet": f"Vision ({vmeta.get('provider_name', 'mock-vision')}): {meds}"[:240],
                    "confidence": float(vmeta.get("ocr_confidence", doc.ocr_confidence)),
                }
            )
        if vmeta.get("bill_lines"):
            vision_bill_lines.extend(vmeta["bill_lines"])

        doc_dicts.append(
            {
                "id": doc.id,
                "document_type": doc.document_type,
                "original_filename": doc.original_filename,
                "extracted_text": doc.extracted_text,
                "ocr_confidence": doc.ocr_confidence,
                "has_signature": doc.has_signature,
            }
        )

    # 2. Structured AI extraction into validated Pydantic payload
    ai_provider = get_ai_provider()
    fallback_ctx = {
        "claim_number": claim.claim_number,
        "patient_name": patient.full_name,
        "patient_identifier": patient.member_id,
        "hospital_name": hospital.name,
        "hospital_network_status": "Network" if hospital.is_network else "Non-Network",
        "admission_date": claim.admission_date.isoformat() if claim.admission_date else None,
        "discharge_date": claim.discharge_date.isoformat() if claim.discharge_date else None,
        "diagnosis": claim.diagnosis,
        "diagnosis_code": claim.diagnosis_code,
        "procedure_name": claim.procedure_name,
        "procedure_code": claim.procedure_code,
        "treating_physician": claim.treating_physician,
        "room_category": claim.room_category,
    }
    payload = ai_provider.extract_claim_data(doc_dicts, fallback_context=fallback_ctx)

    # Preserve manually corrected fields; replace AI-extracted ones
    existing_fields = db.query(ExtractedField).filter(ExtractedField.claim_id == claim.id).all()
    manual_fields = {f.field_name: f for f in existing_fields if f.manually_corrected}
    for f in existing_fields:
        if not f.manually_corrected:
            db.delete(f)
    db.flush()

    doc_id_by_name = {d.original_filename: d.id for d in documents}
    for item in payload.fields:
        if item.field_name in manual_fields:
            continue
        db.add(
            ExtractedField(
                claim_id=claim.id,
                field_name=item.field_name,
                normalized_value=item.normalized_value,
                source_document_id=doc_id_by_name.get(item.source_document_name),
                source_document_name=item.source_document_name,
                page_number=item.page_number,
                evidence_snippet=item.evidence_snippet,
                confidence=item.confidence,
            )
        )

    for vfield in vision_rx_fields:
        if vfield["field_name"] in manual_fields:
            continue
        db.add(
            ExtractedField(
                claim_id=claim.id,
                field_name=vfield["field_name"],
                normalized_value=vfield["normalized_value"],
                source_document_id=vfield["source_document_id"],
                source_document_name=vfield["source_document_name"],
                page_number=1,
                evidence_snippet=vfield["evidence_snippet"],
                confidence=vfield["confidence"],
            )
        )

    # Update normalized claim fields if not already overridden manually
    if "admission_date" not in manual_fields and payload.admission_date:
        parsed_adm = parse_iso_date(payload.admission_date)
        if parsed_adm:
            claim.admission_date = parsed_adm
    if "discharge_date" not in manual_fields and payload.discharge_date:
        parsed_dis = parse_iso_date(payload.discharge_date)
        if parsed_dis:
            claim.discharge_date = parsed_dis
    if "diagnosis" not in manual_fields and payload.diagnosis:
        claim.diagnosis = payload.diagnosis
    if "diagnosis_code" not in manual_fields and payload.diagnosis_code:
        claim.diagnosis_code = payload.diagnosis_code
    if "procedure_name" not in manual_fields and payload.procedure_name:
        claim.procedure_name = payload.procedure_name
    if "procedure_code" not in manual_fields and payload.procedure_code:
        claim.procedure_code = payload.procedure_code
    if "treating_physician" not in manual_fields and payload.treating_physician:
        claim.treating_physician = payload.treating_physician
    if "room_category" not in manual_fields and payload.room_category:
        claim.room_category = payload.room_category
    if payload.claimed_amount is not None and (claim.claimed_amount or Decimal("0.00")) == Decimal("0.00"):
        claim.claimed_amount = payload.claimed_amount

    # Match policy if extracted policy_number exists, or ingest uploaded POLICY_DOCUMENT clauses
    policy: Optional[Policy] = db.get(Policy, claim.policy_id) if claim.policy_id else None
    if policy is None and payload.policy_number:
        policy = (
            db.query(Policy)
            .filter(Policy.policy_number == payload.policy_number.strip())
            .first()
        )
        if policy:
            claim.policy_id = policy.id

    uploaded_policy_docs = [d for d in documents if d.document_type == "POLICY_DOCUMENT"]
    for pdoc in uploaded_policy_docs:
        parsed_clauses = parse_uploaded_policy_clauses(pdoc.extracted_text or "")
        if not parsed_clauses:
            continue
        if policy is None:
            pol_num = payload.policy_number or f"POL-UPL-{claim.claim_number}"
            policy = Policy(
                policy_number=pol_num,
                policy_code="UPLOADED-POLICY",
                plan_name=f"Uploaded Policy ({pdoc.original_filename})",
                insurer_id=claim.insurer_id,
                patient_id=claim.patient_id,
                inception_date=date(2024, 1, 1),
                effective_from=date(2026, 1, 1),
                effective_to=date(2027, 12, 31),
                sum_insured=Decimal("500000.00"),
                remaining_coverage=Decimal("500000.00"),
                annual_deductible=Decimal("5000.00"),
                deductible_remaining=Decimal("5000.00"),
                copay_percent=Decimal("10.00"),
                room_rent_daily_limit=Decimal("5000.00"),
                is_active=True,
            )
            db.add(policy)
            db.flush()
            claim.policy_id = policy.id
            for r_code, r_name, r_type, c_id in [
                ("POLICY_ACTIVE_DATES", "Policy Effective Date Check", "DATE_RANGE", parsed_clauses[0]["clause_id"]),
                ("NETWORK_HOSPITAL_CHECK", "Network Hospital Eligibility", "NETWORK_REQUIREMENT", parsed_clauses[0]["clause_id"]),
                ("COST_SHARE_CALCULATION", "Deductible & Co-Payment Application", "COST_SHARE", parsed_clauses[0]["clause_id"]),
            ]:
                db.add(
                    PolicyRule(
                        policy_id=policy.id,
                        rule_code=r_code,
                        rule_name=r_name,
                        rule_type=r_type,
                        clause_id=c_id,
                        config={},
                        is_enabled=True,
                    )
                )
        existing_cids = {c.clause_id for c in policy.clauses}
        for pc in parsed_clauses:
            if pc["clause_id"] not in existing_cids:
                db.add(PolicyClause(policy_id=policy.id, **pc))
        db.flush()

    # Replace auto-parsed bills if bill lines were extracted and no bills exist yet
    existing_bills = db.query(Bill).filter(Bill.claim_id == claim.id).all()
    if payload.bill_lines and not existing_bills:
        bill_doc = next((d for d in documents if d.document_type == "HOSPITAL_BILL"), None)
        subtotal = sum((line.line_total for line in payload.bill_lines), Decimal("0.00"))
        bill = Bill(
            claim_id=claim.id,
            document_id=bill_doc.id if bill_doc else None,
            invoice_number=payload.invoice_number or f"INV-{claim.claim_number}",
            invoice_date=claim.discharge_date or claim.admission_date,
            subtotal_amount=subtotal,
            tax_amount=payload.taxes or Decimal("0.00"),
            discount_amount=payload.discounts or Decimal("0.00"),
            total_claimed_amount=payload.claimed_amount or claim.claimed_amount or subtotal,
        )
        db.add(bill)
        db.flush()
        for bl in payload.bill_lines:
            db.add(
                BillLine(
                    bill_id=bill.id,
                    line_number=bl.line_number,
                    service_date=parse_iso_date(bl.service_date),
                    category=bl.category,
                    description=bl.description,
                    quantity=bl.quantity,
                    unit_price=bl.unit_price,
                    line_total=bl.line_total,
                    is_non_medical=bl.is_non_medical,
                )
            )
    db.flush()

    record_audit_event(
        db,
        actor_id=actor.id if actor else None,
        actor_name=actor.full_name if actor else "AI Extraction Service",
        actor_role=actor.role if actor else "system",
        event_type="EXTRACTION_COMPLETED",
        claim_id=claim.id,
        new_state=f"Extracted {len(payload.fields)} fields via {ai_provider.provider_name}",
        reason="Document extraction and normalization completed",
    )

    # 3. Validation phase
    if claim.status == "EXTRACTION_IN_PROGRESS":
        transition_claim_status(
            db,
            claim,
            "VALIDATION_IN_PROGRESS",
            actor=actor,
            reason="Running completeness, deterministic policy rules, and anomaly audit",
            queue_name="Validation Engine",
            pending_action="Evaluating completeness and policy coverage",
        )

    all_extracted = db.query(ExtractedField).filter(ExtractedField.claim_id == claim.id).all()
    all_bills = db.query(Bill).filter(Bill.claim_id == claim.id).all()
    all_lines = (
        db.query(BillLine)
        .join(Bill, BillLine.bill_id == Bill.id)
        .filter(Bill.claim_id == claim.id)
        .order_by(BillLine.line_number.asc())
        .all()
    )
    guidelines = db.query(ClinicalGuideline).all()
    other_claims = db.query(Claim).filter(Claim.id != claim.id).all()

    # Clear previous evaluation outputs
    db.query(CompletenessFinding).filter(CompletenessFinding.claim_id == claim.id).delete()
    db.query(CoverageEvaluation).filter(CoverageEvaluation.claim_id == claim.id).delete()
    db.query(Anomaly).filter(Anomaly.claim_id == claim.id).delete()
    db.query(AIRecommendation).filter(AIRecommendation.claim_id == claim.id).delete()
    db.flush()

    comp_items = evaluate_completeness(claim, documents, policy, has_bill_lines=len(all_lines) > 0)
    for c in comp_items:
        db.add(
            CompletenessFinding(
                claim_id=claim.id,
                is_complete=c.is_complete,
                missing_item=c.missing_item,
                severity=c.severity,
                why_required=c.why_required,
                responsible_party=c.responsible_party,
                recommended_action=c.recommended_action,
            )
        )

    cov_items, totals = evaluate_policy_coverage(claim, hospital, policy, all_lines, guidelines)
    for ev in cov_items:
        db.add(
            CoverageEvaluation(
                claim_id=claim.id,
                rule_code=ev.rule_code,
                rule_name=ev.rule_name,
                result=ev.result,
                explanation=ev.explanation,
                clause_id=ev.clause_id,
                clause_text=ev.clause_text,
                policy_page_number=ev.policy_page_number,
                claim_evidence=ev.claim_evidence,
                confidence=ev.confidence,
                calculation_details=ev.calculation_details,
                human_review_required=ev.human_review_required,
            )
        )

    claim.estimated_insurer_pay = totals.estimated_insurer_pay
    claim.estimated_patient_pay = totals.estimated_patient_pay

    anomaly_items = detect_anomalies(
        claim=claim,
        patient=patient,
        policy=policy,
        documents=documents,
        extracted_fields=all_extracted,
        bills=all_bills,
        bill_lines=all_lines,
        other_claims=other_claims,
        guidelines=guidelines,
    )
    for a in anomaly_items:
        db.add(
            Anomaly(
                claim_id=claim.id,
                severity=a.severity,
                category=a.category,
                description=a.description,
                affected_field_or_line=a.affected_field_or_line,
                supporting_evidence=a.supporting_evidence,
                confidence=a.confidence,
                recommended_action=a.recommended_action,
                is_heuristic=a.is_heuristic,
            )
        )

    assessment = build_explainable_assessment(
        claim=claim,
        extracted_fields=all_extracted,
        completeness_items=comp_items,
        coverage_items=cov_items,
        totals=totals,
        anomalies=anomaly_items,
    )
    db.add(
        AIRecommendation(
            claim_id=claim.id,
            provider_name=ai_provider.provider_name,
            recommended_action=assessment.recommended_action,
            completeness_score=assessment.completeness_score,
            coverage_confidence=assessment.coverage_confidence,
            extraction_confidence=assessment.extraction_confidence,
            anomaly_risk_score=assessment.anomaly_risk_score,
            overall_confidence=assessment.overall_confidence,
            rationale=assessment.rationale,
            supporting_evidence=assessment.supporting_evidence,
            policy_citations=assessment.policy_citations,
            unresolved_questions=assessment.unresolved_questions,
            required_human_actions=assessment.required_human_actions,
            routing_reasons=assessment.routing_reasons,
            requires_human_review=assessment.requires_human_review,
            patient_summary_en=assessment.patient_summary_en,
            patient_summary_hi=assessment.patient_summary_hi,
        )
    )

    record_audit_event(
        db,
        actor_id=actor.id if actor else None,
        actor_name="Deterministic Rule & AI Engine",
        actor_role="system",
        event_type="RULE_AND_AI_EVALUATION",
        claim_id=claim.id,
        new_state=assessment.recommended_action,
        reason=f"Evaluated {len(cov_items)} policy rules, {len(anomaly_items)} anomalies; overall confidence {assessment.overall_confidence:.2f}",
        metadata_json={
            "overall_confidence": assessment.overall_confidence,
            "estimated_insurer_pay": str(totals.estimated_insurer_pay),
        },
    )

    # Route status cleanly (never auto-approve or auto-reject!)
    incomplete_high = [c for c in comp_items if not c.is_complete and c.severity == "HIGH"]
    reviewer = db.query(User).filter(User.role == "reviewer", User.is_active.is_(True)).first()
    if claim.current_owner_id is None and reviewer:
        claim.current_owner_id = reviewer.id

    if incomplete_high:
        next_status = "INFORMATION_REQUIRED"
        queue_name = "Hospital Query & Missing Docs Queue"
        pending_action = f"Obtain missing item(s): {', '.join(c.missing_item for c in incomplete_high[:2])}"
        delay_reason = f"Missing mandatory documentation ({incomplete_high[0].missing_item})"
    else:
        next_status = "READY_FOR_REVIEW"
        queue_name = (
            "Senior Medical & Anomaly Review"
            if any(a.severity == "HIGH" for a in anomaly_items) or any(c.result == "FAIL" for c in cov_items)
            else "Claims Reviewer Queue"
        )
        pending_action = "Human reviewer decision required (Approve, Query, or Reject with clause)"
        delay_reason = (
            assessment.routing_reasons[0]
            if assessment.routing_reasons
            else "Awaiting assigned claims reviewer sign-off"
        )

    if claim.status == "VALIDATION_IN_PROGRESS":
        transition_claim_status(
            db,
            claim,
            next_status,
            actor=actor,
            reason="Automated validation complete; routed for human action",
            queue_name=queue_name,
            pending_action=pending_action,
            delay_reason=delay_reason,
        )

    # Ensure open ReviewTask exists
    existing_task = (
        db.query(ReviewTask)
        .filter(ReviewTask.claim_id == claim.id, ReviewTask.status == "OPEN")
        .first()
    )
    if not existing_task:
        priority = (
            "HIGH"
            if any(a.severity == "HIGH" for a in anomaly_items) or assessment.overall_confidence < 0.75
            else "NORMAL"
        )
        db.add(
            ReviewTask(
                claim_id=claim.id,
                assigned_to_id=claim.current_owner_id,
                queue_name=queue_name,
                priority=priority,
                due_at=claim.sla_target_at,
            )
        )

    create_notification(
        db,
        claim_id=claim.id,
        recipient_role="reviewer",
        recipient_user_id=claim.current_owner_id,
        channel="IN_APP",
        subject=f"Claim {claim.claim_number} processed ({assessment.recommended_action})",
        message=f"Routed to {queue_name}. {pending_action}",
    )

    duration_ms = round((time.perf_counter() - started) * 1000, 1)
    logger.info(
        "Claim processing pipeline finished",
        extra={
            "extra_fields": {
                "claim_id": claim.id,
                "claim_number": claim.claim_number,
                "duration_ms": duration_ms,
                "recommended_action": assessment.recommended_action,
                "status": claim.status,
            }
        },
    )
    db.commit()
    db.refresh(claim)
    return claim


class InProcessJobRunner:
    """In-process implementation of JobRunner; easily swappable for Celery/RQ."""

    def enqueue_claim_processing(
        self, db: Session, claim_id: str, actor: Optional[User] = None
    ) -> Dict[str, Any]:
        claim = run_claim_pipeline(db, claim_id, actor=actor)
        return {"job_status": "COMPLETED", "claim_id": claim.id, "claim_status": claim.status}


def run_coverage_check_for_claim(
    db: Session, claim_id: str, actor: Optional[User] = None
) -> Tuple[List[CoverageEvaluation], CoverageSummaryTotals]:
    """Run deterministic policy coverage check standalone and persist updated citations."""
    claim = db.get(Claim, claim_id)
    if not claim:
        raise ValueError(f"Claim {claim_id} not found")
    hospital = db.get(Hospital, claim.hospital_id)
    if not hospital:
        raise ValueError("Claim missing hospital reference")
    policy = db.get(Policy, claim.policy_id) if claim.policy_id else None
    all_lines = (
        db.query(BillLine)
        .join(Bill, BillLine.bill_id == Bill.id)
        .filter(Bill.claim_id == claim.id)
        .order_by(BillLine.line_number.asc())
        .all()
    )
    guidelines = db.query(ClinicalGuideline).all()

    db.query(CoverageEvaluation).filter(CoverageEvaluation.claim_id == claim.id).delete()
    db.flush()

    cov_items, totals = evaluate_policy_coverage(claim, hospital, policy, all_lines, guidelines)
    saved: List[CoverageEvaluation] = []
    for ev in cov_items:
        row = CoverageEvaluation(
            claim_id=claim.id,
            rule_code=ev.rule_code,
            rule_name=ev.rule_name,
            result=ev.result,
            explanation=ev.explanation,
            clause_id=ev.clause_id,
            clause_text=ev.clause_text,
            policy_page_number=ev.policy_page_number,
            claim_evidence=ev.claim_evidence,
            confidence=ev.confidence,
            calculation_details=ev.calculation_details,
            human_review_required=ev.human_review_required,
        )
        db.add(row)
        saved.append(row)

    claim.estimated_insurer_pay = totals.estimated_insurer_pay
    claim.estimated_patient_pay = totals.estimated_patient_pay
    record_audit_event(
        db,
        actor_id=actor.id if actor else None,
        actor_name=actor.full_name if actor else "Policy Coverage Engine",
        actor_role=actor.role if actor else "system",
        event_type="COVERAGE_CHECK_EXECUTED",
        claim_id=claim.id,
        new_state=f"{len(saved)} rules evaluated",
        reason="Deterministic policy coverage check executed",
        metadata_json={"estimated_insurer_pay": str(totals.estimated_insurer_pay)},
    )
    db.commit()
    for row in saved:
        db.refresh(row)
    return saved, totals


def get_job_runner() -> InProcessJobRunner:
    return InProcessJobRunner()
