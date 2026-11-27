from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Sequence

from app.core.config import get_settings
from app.models.domain import Claim, ExtractedField
from app.services.anomaly_detector import AnomalyItem
from app.services.completeness import CompletenessResultItem
from app.services.policy_engine import CoverageEvalItem, CoverageSummaryTotals


@dataclass
class AssessmentResult:
    recommended_action: str  # READY_FOR_REVIEW, QUERY_REQUIRED, POSSIBLE_APPROVAL, POSSIBLE_REJECTION
    completeness_score: float
    coverage_confidence: float
    extraction_confidence: float
    anomaly_risk_score: float
    overall_confidence: float
    rationale: str
    supporting_evidence: List[str] = field(default_factory=list)
    policy_citations: List[Dict[str, Any]] = field(default_factory=list)
    unresolved_questions: List[str] = field(default_factory=list)
    required_human_actions: List[str] = field(default_factory=list)
    routing_reasons: List[str] = field(default_factory=list)
    requires_human_review: bool = True
    patient_summary_en: str = ""
    patient_summary_hi: str = ""


def build_explainable_assessment(
    claim: Claim,
    extracted_fields: Sequence[ExtractedField],
    completeness_items: Sequence[CompletenessResultItem],
    coverage_items: Sequence[CoverageEvalItem],
    totals: CoverageSummaryTotals,
    anomalies: Sequence[AnomalyItem],
) -> AssessmentResult:
    settings = get_settings()

    # 1. Completeness score (0..1)
    incomplete_items = [c for c in completeness_items if not c.is_complete]
    if not incomplete_items:
        completeness_score = 1.0
    else:
        penalty = sum(0.22 if c.severity == "HIGH" else 0.12 for c in incomplete_items)
        completeness_score = round(max(0.15, 1.0 - penalty), 2)

    # 2. Extraction confidence (0..1) — penalize low-OCR weakest links so blurry scans trigger threshold
    min_ext = min((f.confidence for f in extracted_fields), default=0.25)
    if extracted_fields:
        avg_ext = sum(f.confidence for f in extracted_fields) / len(extracted_fields)
        extraction_confidence = round((0.40 * avg_ext + 0.60 * min_ext) if min_ext < 0.65 else avg_ext, 2)
    else:
        extraction_confidence = 0.25

    # 3. Coverage confidence (0..1)
    if coverage_items:
        coverage_confidence = round(
            sum(c.confidence for c in coverage_items) / len(coverage_items), 2
        )
    else:
        coverage_confidence = 0.3

    # 4. Anomaly risk score (0..1, higher = riskier)
    if not anomalies:
        anomaly_risk_score = 0.05
    else:
        risk = sum(
            0.35 if a.severity == "HIGH" else (0.18 if a.severity == "MEDIUM" else 0.08)
            for a in anomalies
        )
        anomaly_risk_score = round(min(0.99, risk), 2)

    # 5. Overall confidence
    raw_overall = (
        0.30 * completeness_score
        + 0.30 * coverage_confidence
        + 0.25 * extraction_confidence
        + 0.15 * (1.0 - anomaly_risk_score)
    )
    if min_ext < 0.65:
        raw_overall = min(raw_overall, min_ext + 0.20)
    overall_confidence = round(max(0.10, min(0.99, raw_overall)), 2)

    # 6. Check mandatory routing conditions
    has_missing_evidence = len(incomplete_items) > 0
    has_unknown_rule = any(c.result == "UNKNOWN" for c in coverage_items)
    has_fail_rule = any(c.result == "FAIL" for c in coverage_items)
    has_warning_rule = any(c.result == "WARNING" for c in coverage_items)
    has_high_anomaly = any(a.severity == "HIGH" for a in anomalies)
    has_contradiction = any(
        "MISMATCH" in a.category or "INCONSISTENCY" in a.category for a in anomalies
    )
    below_threshold = overall_confidence < settings.confidence_review_threshold

    routing_reasons: List[str] = []
    if below_threshold:
        routing_reasons.append(
            f"Overall confidence ({round(overall_confidence * 100)}%) is below threshold ({round(settings.confidence_review_threshold * 100)}%)."
        )
    if has_missing_evidence:
        routing_reasons.append("Mandatory claim documents or readable evidence are incomplete.")
    if has_unknown_rule:
        routing_reasons.append("One or more policy rules returned UNKNOWN due to insufficient/ambiguous evidence.")
    if has_contradiction:
        routing_reasons.append("Cross-document contradictions or mismatches were detected.")
    if has_high_anomaly:
        routing_reasons.append("One or more high-severity billing/consistency anomalies require human verification.")
    if has_fail_rule:
        routing_reasons.append("Policy rule failure detected — human reviewer confirmation required before any rejection.")
    if has_warning_rule:
        routing_reasons.append("Benefit limits, deductions, or clinical LOS deviations require reviewer confirmation.")

    # 7. Recommended action (decision-support only, never final approval/rejection)
    if has_fail_rule:
        recommended_action = "POSSIBLE_REJECTION"
    elif has_missing_evidence or has_high_anomaly or has_contradiction:
        recommended_action = "QUERY_REQUIRED"
    elif has_unknown_rule or below_threshold or has_warning_rule:
        recommended_action = "READY_FOR_REVIEW"
    else:
        recommended_action = "POSSIBLE_APPROVAL"

    # Build supporting evidence, citations, questions, and actions
    supporting_evidence: List[str] = []
    policy_citations: List[Dict[str, Any]] = []
    unresolved_questions: List[str] = []
    required_human_actions: List[str] = []

    for c in coverage_items:
        supporting_evidence.append(f"[{c.result}] {c.rule_name}: {c.explanation}")
        policy_citations.append(
            {
                "clause_id": c.clause_id,
                "page_number": c.policy_page_number,
                "rule_name": c.rule_name,
                "result": c.result,
                "clause_text": c.clause_text,
            }
        )
        if c.result in {"UNKNOWN", "WARNING"}:
            unresolved_questions.append(c.explanation)

    for m in incomplete_items:
        unresolved_questions.append(f"Missing/Incomplete: {m.missing_item}")
        required_human_actions.append(m.recommended_action)

    for a in anomalies:
        supporting_evidence.append(f"[{a.severity} ANOMALY] {a.description}")
        required_human_actions.append(a.recommended_action)

    if has_fail_rule:
        required_human_actions.append(
            "Reviewer must confirm policy clause citation and provide written rationale before issuing rejection."
        )
    elif recommended_action == "POSSIBLE_APPROVAL":
        required_human_actions.append(
            f"Reviewer to confirm estimated insurer approval of INR {totals.estimated_insurer_pay:.2f}."
        )

    rationale = (
        f"Decision-support summary ({recommended_action}): Completeness {round(completeness_score * 100)}%, "
        f"Coverage confidence {round(coverage_confidence * 100)}%, Extraction confidence {round(extraction_confidence * 100)}%, "
        f"Anomaly risk {round(anomaly_risk_score * 100)}%. "
        f"Estimated insurer contribution: INR {totals.estimated_insurer_pay:.2f}; estimated patient responsibility: INR {totals.estimated_patient_pay:.2f} (non-binding pending reviewer decision)."
    )

    missing_txt = (
        ", ".join(m.missing_item for m in incomplete_items)
        if incomplete_items
        else "None"
    )
    patient_summary_en = (
        f"Your cashless claim {claim.claim_number} is currently under review ({recommended_action.replace('_', ' ').title()}). "
        f"Estimated insurer coverage is INR {totals.estimated_insurer_pay:.2f} and estimated patient share is INR {totals.estimated_patient_pay:.2f} "
        f"(this is a preliminary estimate, not a final guarantee). Missing items: {missing_txt}."
    )
    patient_summary_hi = (
        f"आपका कैशलेस दावा {claim.claim_number} वर्तमान में समीक्षाधीन है। "
        f"अनुमानित बीमा भुगतान INR {totals.estimated_insurer_pay:.2f} और अनुमानित रोगी हिस्सा INR {totals.estimated_patient_pay:.2f} है "
        f"(यह केवल प्रारंभिक अनुमान है, अंतिम निर्णय समीक्षक द्वारा किया जाएगा)। लंबित दस्तावेज़: {missing_txt}।"
    )

    return AssessmentResult(
        recommended_action=recommended_action,
        completeness_score=completeness_score,
        coverage_confidence=coverage_confidence,
        extraction_confidence=extraction_confidence,
        anomaly_risk_score=anomaly_risk_score,
        overall_confidence=overall_confidence,
        rationale=rationale,
        supporting_evidence=supporting_evidence[:12],
        policy_citations=policy_citations,
        unresolved_questions=list(dict.fromkeys(unresolved_questions))[:10],
        required_human_actions=list(dict.fromkeys(required_human_actions))[:10],
        routing_reasons=routing_reasons,
        requires_human_review=True,  # Always require human sign-off for consequential outcomes
        patient_summary_en=patient_summary_en,
        patient_summary_hi=patient_summary_hi,
    )
