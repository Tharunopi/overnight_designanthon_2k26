from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.models.domain import (
    BillLine,
    Claim,
    ClinicalGuideline,
    Hospital,
    Policy,
    PolicyClause,
)

TWO_PLACES = Decimal("0.01")


def q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


@dataclass
class CoverageEvalItem:
    rule_code: str
    rule_name: str
    result: str  # PASS, FAIL, WARNING, UNKNOWN
    explanation: str
    clause_id: str
    clause_text: str
    policy_page_number: Optional[int]
    claim_evidence: str
    confidence: float
    calculation_details: Dict[str, Any] = field(default_factory=dict)
    human_review_required: bool = False


@dataclass
class CoverageSummaryTotals:
    claimed_amount: Decimal
    eligible_before_cost_share: Decimal
    non_medical_deductions: Decimal
    room_rent_excess_deduction: Decimal
    sub_limit_deduction: Decimal
    deductible_applied: Decimal
    copay_applied: Decimal
    estimated_insurer_pay: Decimal
    estimated_patient_pay: Decimal


def retrieve_policy_clauses(
    query_terms: Sequence[str], clauses: Sequence[PolicyClause], top_k: int = 3
) -> List[Tuple[PolicyClause, float]]:
    """Deterministic keyword + overlap scorer retrieving real persisted policy clauses."""
    tokens = {
        tok
        for q in query_terms
        for tok in re.findall(r"[a-z0-9]+", q.lower())
        if len(tok) > 2
    }
    scored: List[Tuple[PolicyClause, float]] = []
    for clause in clauses:
        haystack = " ".join(
            [clause.clause_id, clause.title, clause.section, clause.clause_text]
            + list(clause.keywords or [])
        ).lower()
        clause_tokens = set(re.findall(r"[a-z0-9]+", haystack))
        overlap = len(tokens & clause_tokens)
        keyword_bonus = sum(
            2 for kw in (clause.keywords or []) if any(t in kw.lower() for t in tokens)
        )
        score = float(overlap + keyword_bonus)
        if score > 0:
            scored.append((clause, score))
    scored.sort(key=lambda item: item[1], reverse=True)
    return scored[:top_k]


def _get_clause(
    clauses_by_id: Dict[str, PolicyClause], clause_id: str, fallback_query: str = ""
) -> Optional[PolicyClause]:
    if clause_id in clauses_by_id:
        return clauses_by_id[clause_id]
    if fallback_query and clauses_by_id:
        matches = retrieve_policy_clauses([fallback_query], list(clauses_by_id.values()), top_k=1)
        if matches:
            return matches[0][0]
    return None


def _months_between(start: date, end: date) -> int:
    return (end.year - start.year) * 12 + (end.month - start.month) - (1 if end.day < start.day else 0)


def evaluate_policy_coverage(
    claim: Claim,
    hospital: Hospital,
    policy: Optional[Policy],
    bill_lines: Sequence[BillLine],
    guidelines: Sequence[ClinicalGuideline],
) -> Tuple[List[CoverageEvalItem], CoverageSummaryTotals]:
    evaluations: List[CoverageEvalItem] = []
    claimed = q2(Decimal(str(claim.claimed_amount or "0.00")))

    if policy is None:
        evaluations.append(
            CoverageEvalItem(
                rule_code="POLICY_RECORD_MISSING",
                rule_name="Policy Verification",
                result="UNKNOWN",
                explanation="No active policy record found for the submitted policy number; coverage cannot be computed deterministically.",
                clause_id="POL-UNAVAILABLE",
                clause_text="Policy wording unavailable because no matching policy record was attached.",
                policy_page_number=None,
                claim_evidence=f"Claim {claim.claim_number}",
                confidence=0.0,
                calculation_details={},
                human_review_required=True,
            )
        )
        totals = CoverageSummaryTotals(
            claimed_amount=claimed,
            eligible_before_cost_share=Decimal("0.00"),
            non_medical_deductions=Decimal("0.00"),
            room_rent_excess_deduction=Decimal("0.00"),
            sub_limit_deduction=Decimal("0.00"),
            deductible_applied=Decimal("0.00"),
            copay_applied=Decimal("0.00"),
            estimated_insurer_pay=Decimal("0.00"),
            estimated_patient_pay=claimed,
        )
        return evaluations, totals

    clauses_by_id = {c.clause_id: c for c in policy.clauses}
    rules_by_code = {r.rule_code: r for r in policy.rules if r.is_enabled}
    adm_date = claim.admission_date
    dis_date = claim.discharge_date or adm_date
    diag_proc_text = f"{claim.diagnosis or ''} {claim.procedure_name or ''}".lower()

    # 1. Policy Active Dates
    if "POLICY_ACTIVE_DATES" in rules_by_code:
        rule = rules_by_code["POLICY_ACTIVE_DATES"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "effective date policy period")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        if not adm_date:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="UNKNOWN",
                    explanation="Admission date is missing; cannot verify policy effective dates.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence="Admission date missing",
                    confidence=0.4,
                    human_review_required=True,
                )
            )
        elif policy.is_active and policy.effective_from <= adm_date <= policy.effective_to:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="PASS",
                    explanation=f"Admission date {adm_date.isoformat()} falls within active policy period ({policy.effective_from.isoformat()} to {policy.effective_to.isoformat()}).",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Admission Date: {adm_date.isoformat()}; Policy: {policy.policy_number}",
                    confidence=0.98,
                    calculation_details={
                        "admission_date": adm_date.isoformat(),
                        "effective_from": policy.effective_from.isoformat(),
                        "effective_to": policy.effective_to.isoformat(),
                    },
                )
            )
        else:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="FAIL",
                    explanation=f"Admission date {adm_date.isoformat()} is outside active policy dates ({policy.effective_from.isoformat()} to {policy.effective_to.isoformat()}).",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Admission Date: {adm_date.isoformat()}",
                    confidence=0.98,
                    human_review_required=True,
                )
            )

    # 2. 30-Day Initial Waiting Period
    if "INITIAL_WAITING_PERIOD" in rules_by_code:
        rule = rules_by_code["INITIAL_WAITING_PERIOD"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "30-day waiting period")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        wait_days = int(rule.config.get("days", policy.initial_waiting_days))
        exempt_accident = bool(rule.config.get("exempt_emergency_accident", True))
        is_accident = "accident" in diag_proc_text or "trauma" in diag_proc_text or "fracture" in diag_proc_text

        if not adm_date:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="UNKNOWN",
                    explanation="Admission date unavailable; cannot compute initial waiting period.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence="Admission date missing",
                    confidence=0.4,
                    human_review_required=True,
                )
            )
        else:
            days_elapsed = (adm_date - policy.inception_date).days
            if days_elapsed >= wait_days:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="PASS",
                        explanation=f"Policy has been active for {days_elapsed} days (>= {wait_days}-day waiting period).",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Inception: {policy.inception_date.isoformat()}, Admission: {adm_date.isoformat()}",
                        confidence=0.98,
                        calculation_details={"days_elapsed": days_elapsed, "required_days": wait_days},
                    )
                )
            elif exempt_accident and is_accident and claim.is_emergency:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="PASS",
                        explanation=f"Accident/emergency hospitalization ({days_elapsed} days since inception) is exempt from the {wait_days}-day initial waiting period.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Emergency accident diagnosis: {claim.diagnosis}",
                        confidence=0.9,
                        calculation_details={"days_elapsed": days_elapsed, "accident_exempt": True},
                        human_review_required=True,
                    )
                )
            else:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="FAIL",
                        explanation=f"Admission occurred {days_elapsed} days after policy inception ({policy.inception_date.isoformat()}), within the {wait_days}-day initial waiting period without documented accident exemption.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Inception: {policy.inception_date.isoformat()}, Admission: {adm_date.isoformat()}",
                        confidence=0.97,
                        calculation_details={"days_elapsed": days_elapsed, "required_days": wait_days},
                        human_review_required=True,
                    )
                )

    # 3. Pre-Existing Disease (PED) Waiting Period
    if "PED_WAITING_PERIOD" in rules_by_code:
        rule = rules_by_code["PED_WAITING_PERIOD"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "pre-existing disease waiting period")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        ped_months = int(rule.config.get("months", policy.ped_waiting_months))
        ped_keywords = [k.lower() for k in rule.config.get("ped_keywords", ["hypertension", "diabetes", "chronic"])]
        mentions_ped = any(k in diag_proc_text for k in ped_keywords)

        if not adm_date:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="UNKNOWN",
                    explanation="Admission date unavailable; cannot determine pre-existing disease waiting period.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence="Admission date missing",
                    confidence=0.4,
                    human_review_required=True,
                )
            )
        else:
            months_elapsed = _months_between(policy.inception_date, adm_date)
            if mentions_ped and months_elapsed < ped_months:
                if policy.has_pre_existing_conditions:
                    evaluations.append(
                        CoverageEvalItem(
                            rule_code=rule.rule_code,
                            rule_name=rule.rule_name,
                            result="FAIL",
                            explanation=f"Diagnosis references a declared pre-existing condition ({claim.diagnosis}) within the {ped_months}-month PED waiting period ({months_elapsed} months elapsed).",
                            clause_id=rule.clause_id,
                            clause_text=c_text,
                            policy_page_number=c_page,
                            claim_evidence=f"Diagnosis: {claim.diagnosis}; Months elapsed: {months_elapsed}",
                            confidence=0.9,
                            calculation_details={"months_elapsed": months_elapsed, "required_months": ped_months},
                            human_review_required=True,
                        )
                    )
                else:
                    evaluations.append(
                        CoverageEvalItem(
                            rule_code=rule.rule_code,
                            rule_name=rule.rule_name,
                            result="UNKNOWN",
                            explanation=f"Diagnosis/clinical notes mention chronic terms ({claim.diagnosis}) within {months_elapsed} months of inception (< {ped_months} months), but prior history before inception is ambiguous.",
                            clause_id=rule.clause_id,
                            clause_text=c_text,
                            policy_page_number=c_page,
                            claim_evidence=f"Diagnosis: {claim.diagnosis}; Inception: {policy.inception_date.isoformat()}",
                            confidence=0.55,
                            calculation_details={"months_elapsed": months_elapsed, "required_months": ped_months},
                            human_review_required=True,
                        )
                    )
            else:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="PASS",
                        explanation="No applicable pre-existing disease waiting period restriction triggered.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Diagnosis: {claim.diagnosis or 'N/A'}; Months elapsed: {months_elapsed}",
                        confidence=0.92,
                        calculation_details={"months_elapsed": months_elapsed, "required_months": ped_months},
                    )
                )

    # 4. General / Procedure Exclusions
    if "GENERAL_EXCLUSION_CHECK" in rules_by_code:
        rule = rules_by_code["GENERAL_EXCLUSION_CHECK"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "cosmetic exclusion")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        excluded_kws = [k.lower() for k in rule.config.get("excluded_keywords", ["cosmetic", "rhinoplasty"])]
        matched = [k for k in excluded_kws if k in diag_proc_text]
        if matched:
            is_trauma = "trauma" in diag_proc_text or "accident" in diag_proc_text
            if is_trauma:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="UNKNOWN",
                        explanation=f"Procedure references '{', '.join(matched)}' alongside trauma/accident context; reconstructive medical necessity requires clinical review.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Procedure: {claim.procedure_name}; Diagnosis: {claim.diagnosis}",
                        confidence=0.55,
                        human_review_required=True,
                    )
                )
            else:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="FAIL",
                        explanation=f"Requested procedure ({claim.procedure_name}) falls under permanent exclusion keywords: {', '.join(matched)}.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Procedure: {claim.procedure_name}; Diagnosis: {claim.diagnosis}",
                        confidence=0.96,
                        human_review_required=True,
                    )
                )
        else:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="PASS",
                    explanation="Procedure and diagnosis do not match listed permanent exclusions.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Procedure: {claim.procedure_name or 'N/A'}",
                    confidence=0.94,
                )
            )

    # 5. Network Hospital Eligibility
    if "NETWORK_HOSPITAL_CHECK" in rules_by_code:
        rule = rules_by_code["NETWORK_HOSPITAL_CHECK"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "network hospital cashless")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        if hospital.is_network:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="PASS",
                    explanation=f"{hospital.name} is an empanelled network hospital ({hospital.rohini_id}).",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Hospital: {hospital.name} (Network: True)",
                    confidence=0.99,
                )
            )
        elif claim.is_emergency:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="WARNING",
                    explanation=f"{hospital.name} is non-network, but claim is flagged as emergency; requires reviewer verification of stabilization criteria.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Hospital: {hospital.name} (Non-Network, Emergency=True)",
                    confidence=0.72,
                    human_review_required=True,
                )
            )
        else:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="FAIL",
                    explanation=f"{hospital.name} is not in the insurer's cashless network and admission is non-emergency.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Hospital: {hospital.name} (is_network=False, is_emergency=False)",
                    confidence=0.98,
                    human_review_required=True,
                )
            )

    # 6. Non-Medical Item Deductions (Deterministic Decimal math)
    non_medical_deductions = Decimal("0.00")
    non_medical_items: List[str] = []
    for line in bill_lines:
        if line.is_non_medical:
            non_medical_deductions += Decimal(str(line.line_total))
            non_medical_items.append(f"{line.description} (INR {q2(Decimal(str(line.line_total)))})")
    non_medical_deductions = q2(non_medical_deductions)

    if "NON_MEDICAL_EXCLUSION" in rules_by_code:
        rule = rules_by_code["NON_MEDICAL_EXCLUSION"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "non-medical consumables")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        if non_medical_deductions > 0:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="WARNING",
                    explanation=f"Identified non-medical/consumable charges totaling INR {non_medical_deductions} excluded from payable amount.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence="; ".join(non_medical_items),
                    confidence=0.95,
                    calculation_details={"non_medical_deduction": str(non_medical_deductions), "items": non_medical_items},
                    human_review_required=False,
                )
            )
        else:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="PASS",
                    explanation="No non-medical consumable items flagged on itemized bill.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence="Bill lines inspected",
                    confidence=0.92,
                )
            )

    # 7. Room Rent Sub-Limit Check
    room_excess = Decimal("0.00")
    room_limit = q2(Decimal(str(policy.room_rent_daily_limit)))
    room_lines = [line for line in bill_lines if "room" in line.category.lower() or "room" in line.description.lower()]
    if "ROOM_RENT_LIMIT" in rules_by_code:
        rule = rules_by_code["ROOM_RENT_LIMIT"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "room rent limit")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        excess_notes: List[str] = []
        for rl in room_lines:
            unit = q2(Decimal(str(rl.unit_price)))
            if unit > room_limit:
                line_excess = q2((unit - room_limit) * rl.quantity)
                room_excess += line_excess
                excess_notes.append(
                    f"{rl.description}: billed INR {unit}/day vs limit INR {room_limit}/day (excess INR {line_excess})"
                )
        room_excess = q2(room_excess)
        room_cat_lower = (claim.room_category or "").lower()
        category_exceeds = any(k in room_cat_lower for k in ("deluxe", "suite", "executive", "vip"))

        if room_excess > 0 or category_exceeds:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="WARNING",
                    explanation=f"Room category '{claim.room_category or 'Unspecified'}' exceeds eligible daily limit of INR {room_limit}/day. Excess room charges of INR {room_excess} deducted.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence="; ".join(excess_notes) if excess_notes else f"Room category: {claim.room_category}",
                    confidence=0.94,
                    calculation_details={
                        "daily_limit": str(room_limit),
                        "room_rent_excess": str(room_excess),
                    },
                    human_review_required=True,
                )
            )
        else:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="PASS",
                    explanation=f"Room category '{claim.room_category or 'Standard'}' is within eligible INR {room_limit}/day limit.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Room category: {claim.room_category or 'N/A'}",
                    confidence=0.95,
                )
            )

    # 8. Procedure Sub-Limit Check
    sub_limit_deduction = Decimal("0.00")
    after_basic = max(Decimal("0.00"), claimed - non_medical_deductions - room_excess)
    if "PROCEDURE_SUB_LIMIT" in rules_by_code:
        rule = rules_by_code["PROCEDURE_SUB_LIMIT"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "procedure sub-limit")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        limits: Dict[str, Any] = rule.config.get("limits", {})
        matched_proc: Optional[Tuple[str, Decimal]] = None
        for kw, lim_str in limits.items():
            if kw.lower() in diag_proc_text:
                matched_proc = (kw, q2(Decimal(str(lim_str))))
                break
        if matched_proc:
            kw, sub_lim = matched_proc
            if after_basic > sub_lim:
                sub_limit_deduction = q2(after_basic - sub_lim)
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="WARNING",
                        explanation=f"Procedure '{kw}' is capped at sub-limit INR {sub_lim}; excess INR {sub_limit_deduction} is patient responsibility.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Procedure: {claim.procedure_name}, Eligible before sub-limit: INR {after_basic}",
                        confidence=0.96,
                        calculation_details={"sub_limit": str(sub_lim), "deduction": str(sub_limit_deduction)},
                        human_review_required=True,
                    )
                )
            else:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code=rule.rule_code,
                        rule_name=rule.rule_name,
                        result="PASS",
                        explanation=f"Admissible amount INR {after_basic} is within '{kw}' sub-limit of INR {sub_lim}.",
                        clause_id=rule.clause_id,
                        clause_text=c_text,
                        policy_page_number=c_page,
                        claim_evidence=f"Procedure: {claim.procedure_name}",
                        confidence=0.96,
                        calculation_details={"sub_limit": str(sub_lim)},
                    )
                )

    # 9. Sum Insured & Remaining Coverage
    after_sublimit = max(Decimal("0.00"), after_basic - sub_limit_deduction)
    remaining_cov = q2(Decimal(str(policy.remaining_coverage)))
    if "SUM_INSURED_CHECK" in rules_by_code:
        rule = rules_by_code["SUM_INSURED_CHECK"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "sum insured remaining coverage")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        if after_sublimit > remaining_cov:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="WARNING",
                    explanation=f"Admissible amount INR {after_sublimit} exceeds remaining Sum Insured INR {remaining_cov}.",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Remaining coverage: INR {remaining_cov}",
                    confidence=0.98,
                    calculation_details={"remaining_coverage": str(remaining_cov)},
                    human_review_required=True,
                )
            )
            after_sublimit = remaining_cov
        else:
            evaluations.append(
                CoverageEvalItem(
                    rule_code=rule.rule_code,
                    rule_name=rule.rule_name,
                    result="PASS",
                    explanation=f"Remaining Sum Insured (INR {remaining_cov}) covers admissible amount (INR {after_sublimit}).",
                    clause_id=rule.clause_id,
                    clause_text=c_text,
                    policy_page_number=c_page,
                    claim_evidence=f"Sum Insured: INR {policy.sum_insured}, Remaining: INR {remaining_cov}",
                    confidence=0.99,
                    calculation_details={"remaining_coverage": str(remaining_cov)},
                )
            )

    # 10. Deductible & Co-payment (Deterministic Decimal calculation)
    has_hard_fail = any(e.result == "FAIL" for e in evaluations)
    if has_hard_fail:
        deductible_applied = Decimal("0.00")
        copay_applied = Decimal("0.00")
        insurer_pay = Decimal("0.00")
        patient_pay = claimed
    else:
        ded_rem = q2(Decimal(str(policy.deductible_remaining)))
        deductible_applied = q2(min(after_sublimit, ded_rem))
        after_deductible = max(Decimal("0.00"), after_sublimit - deductible_applied)
        copay_pct = Decimal(str(policy.copay_percent)) / Decimal("100")
        copay_applied = q2(after_deductible * copay_pct)
        insurer_pay = q2(max(Decimal("0.00"), after_deductible - copay_applied))
        patient_pay = q2(max(Decimal("0.00"), claimed - insurer_pay))

    if "COST_SHARE_CALCULATION" in rules_by_code:
        rule = rules_by_code["COST_SHARE_CALCULATION"]
        clause = _get_clause(clauses_by_id, rule.clause_id, "deductible co-payment")
        c_text = clause.clause_text if clause else "Clause unavailable."
        c_page = clause.page_number if clause else None
        evaluations.append(
            CoverageEvalItem(
                rule_code=rule.rule_code,
                rule_name=rule.rule_name,
                result="FAIL" if has_hard_fail else "PASS",
                explanation=(
                    "Claim has blocking policy exclusion/eligibility failure; estimated insurer payout is INR 0.00 pending human review."
                    if has_hard_fail
                    else f"Applied deductible INR {deductible_applied} and {policy.copay_percent}% co-payment (INR {copay_applied}). Estimated insurer share: INR {insurer_pay}; patient share: INR {patient_pay}."
                ),
                clause_id=rule.clause_id,
                clause_text=c_text,
                policy_page_number=c_page,
                claim_evidence=f"Claimed: INR {claimed}, Eligible before cost-share: INR {after_sublimit}",
                confidence=0.99,
                calculation_details={
                    "claimed_amount": str(claimed),
                    "non_medical_deductions": str(non_medical_deductions),
                    "room_rent_excess": str(room_excess),
                    "sub_limit_deduction": str(sub_limit_deduction),
                    "deductible_applied": str(deductible_applied),
                    "copay_applied": str(copay_applied),
                    "estimated_insurer_pay": str(insurer_pay),
                    "estimated_patient_pay": str(patient_pay),
                },
            )
        )

    # 11. Bonus: Clinical Length-of-Stay (LOS) Guideline Validation (review signal only)
    if adm_date and dis_date and claim.procedure_name:
        los_days = max(0, (dis_date - adm_date).days)
        matched_g = next(
            (g for g in guidelines if g.procedure_keyword.lower() in diag_proc_text),
            None,
        )
        if matched_g:
            if los_days < matched_g.expected_min_los_days or los_days > matched_g.expected_max_los_days:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code="CLINICAL_LOS_GUIDELINE",
                        rule_name="Length-of-Stay Clinical Guideline",
                        result="WARNING",
                        explanation=f"Observed length of stay ({los_days} days) falls outside seeded clinical guideline ({matched_g.expected_min_los_days}-{matched_g.expected_max_los_days} days for {matched_g.procedure_keyword}). Review clinical justification before adjustment.",
                        clause_id="POL-2026-SEC-2.1",
                        clause_text=matched_g.clinical_notes,
                        policy_page_number=2,
                        claim_evidence=f"Admission {adm_date.isoformat()} to Discharge {dis_date.isoformat()} ({los_days} days)",
                        confidence=0.82,
                        calculation_details={
                            "observed_los_days": los_days,
                            "expected_min_days": matched_g.expected_min_los_days,
                            "expected_max_days": matched_g.expected_max_los_days,
                        },
                        human_review_required=True,
                    )
                )
            else:
                evaluations.append(
                    CoverageEvalItem(
                        rule_code="CLINICAL_LOS_GUIDELINE",
                        rule_name="Length-of-Stay Clinical Guideline",
                        result="PASS",
                        explanation=f"Observed length of stay ({los_days} days) aligns with clinical guideline ({matched_g.expected_min_los_days}-{matched_g.expected_max_los_days} days).",
                        clause_id="POL-2026-SEC-2.1",
                        clause_text=matched_g.clinical_notes,
                        policy_page_number=2,
                        claim_evidence=f"LOS: {los_days} days",
                        confidence=0.93,
                    )
                )

    totals = CoverageSummaryTotals(
        claimed_amount=claimed,
        eligible_before_cost_share=q2(after_sublimit),
        non_medical_deductions=non_medical_deductions,
        room_rent_excess_deduction=room_excess,
        sub_limit_deduction=sub_limit_deduction,
        deductible_applied=deductible_applied,
        copay_applied=copay_applied,
        estimated_insurer_pay=insurer_pay,
        estimated_patient_pay=patient_pay,
    )
    return evaluations, totals


_CLAUSE_LINE_RE = re.compile(
    r"CLAUSE\s*\|\s*(?P<cid>[^|\n]+)\|\s*(?:Page\s*)?(?P<page>\d+)?\s*\|\s*(?P<title>[^|\n]+)\|\s*(?P<text>[^\n]+)",
    re.IGNORECASE,
)


def parse_uploaded_policy_clauses(raw_text: str) -> List[Dict[str, Any]]:
    """Parse structured clauses from an uploaded POLICY_DOCUMENT (JSON or CLAUSE | ... lines)."""
    import json

    stripped = (raw_text or "").strip()
    if not stripped:
        return []
    if stripped.startswith("{"):
        try:
            parsed = json.loads(stripped)
            if isinstance(parsed, dict) and isinstance(parsed.get("clauses"), list):
                out: List[Dict[str, Any]] = []
                for c in parsed["clauses"]:
                    if isinstance(c, dict) and c.get("clause_id") and c.get("clause_text"):
                        out.append(
                            {
                                "clause_id": str(c["clause_id"]).strip(),
                                "title": str(c.get("title", "Uploaded Policy Clause")).strip(),
                                "section": str(c.get("section", "Uploaded Schedule")).strip(),
                                "page_number": int(c["page_number"]) if c.get("page_number") else 1,
                                "clause_text": str(c["clause_text"]).strip(),
                                "keywords": list(c.get("keywords", [])),
                            }
                        )
                return out
        except (json.JSONDecodeError, ValueError, TypeError):
            pass

    results: List[Dict[str, Any]] = []
    for match in _CLAUSE_LINE_RE.finditer(stripped):
        results.append(
            {
                "clause_id": match.group("cid").strip(),
                "title": match.group("title").strip(),
                "section": "Uploaded Policy Document",
                "page_number": int(match.group("page")) if match.group("page") else 1,
                "clause_text": match.group("text").strip(),
                "keywords": re.findall(r"[a-z0-9]{4,}", match.group("text").lower())[:8],
            }
        )
    return results
