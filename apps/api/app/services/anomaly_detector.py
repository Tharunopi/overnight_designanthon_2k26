from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
from typing import Dict, List, Optional, Sequence, Tuple

from app.core.config import get_settings
from app.models.domain import (
    Bill,
    BillLine,
    Claim,
    ClaimDocument,
    ClinicalGuideline,
    ExtractedField,
    Patient,
    Policy,
)


@dataclass
class AnomalyItem:
    severity: str  # LOW, MEDIUM, HIGH
    category: str
    description: str
    affected_field_or_line: str
    supporting_evidence: str
    confidence: float
    recommended_action: str
    is_heuristic: bool = False


# Basic diagnosis-to-procedure compatibility heuristics (labeled heuristic!)
_DIAG_PROC_INCOMPATIBLE: List[Tuple[str, str]] = [
    ("cataract", "appendectomy"),
    ("appendicitis", "cataract"),
    ("appendicitis", "knee replacement"),
    ("fracture", "cataract"),
    ("pneumonia", "rhinoplasty"),
]


def detect_anomalies(
    claim: Claim,
    patient: Patient,
    policy: Optional[Policy],
    documents: Sequence[ClaimDocument],
    extracted_fields: Sequence[ExtractedField],
    bills: Sequence[Bill],
    bill_lines: Sequence[BillLine],
    other_claims: Sequence[Claim],
    guidelines: Sequence[ClinicalGuideline],
) -> List[AnomalyItem]:
    anomalies: List[AnomalyItem] = []
    settings = get_settings()

    # 1. Duplicate bill lines (exact description + price + date or identical desc+amount within same bill)
    seen_lines: Dict[Tuple[str, str, str], BillLine] = {}
    same_charge_dates: Dict[Tuple[str, str], List[str]] = defaultdict(list)

    for line in bill_lines:
        sdate = line.service_date.isoformat() if line.service_date else "UNSPECIFIED"
        key = (line.description.strip().lower(), str(line.line_total), sdate)
        if key in seen_lines:
            prev = seen_lines[key]
            anomalies.append(
                AnomalyItem(
                    severity="HIGH",
                    category="DUPLICATE_BILL_LINE",
                    description=f"Duplicate charge detected for '{line.description}' (INR {line.line_total}) on {sdate}.",
                    affected_field_or_line=f"Bill Line #{line.line_number} (matches Line #{prev.line_number})",
                    supporting_evidence=f"Line #{prev.line_number} and Line #{line.line_number} both bill '{line.description}' for INR {line.line_total} on {sdate}.",
                    confidence=0.97,
                    recommended_action="Verify with hospital billing whether duplicate entry occurred; deduct duplicate line if unsubstantiated.",
                    is_heuristic=False,
                )
            )
        else:
            seen_lines[key] = line

        if "room" not in line.description.lower() and "bed" not in line.description.lower():
            same_charge_dates[(line.description.strip().lower(), str(line.line_total))].append(sdate)

    # 2. Same non-room charge repeated across multiple dates (heuristic signal)
    for (desc_lower, amt_str), dates in same_charge_dates.items():
        unique_dates = {d for d in dates if d != "UNSPECIFIED"}
        if len(unique_dates) >= 2 and Decimal(amt_str) >= Decimal("3000.00"):
            anomalies.append(
                AnomalyItem(
                    severity="MEDIUM",
                    category="REPEATED_CHARGE_MULTIPLE_DATES",
                    description=f"Heuristic signal: High-value non-room charge '{desc_lower}' (INR {amt_str}) appears on multiple dates ({', '.join(sorted(unique_dates))}).",
                    affected_field_or_line=desc_lower,
                    supporting_evidence=f"Dates billed: {', '.join(sorted(unique_dates))}",
                    confidence=0.78,
                    recommended_action="Review clinical notes to confirm whether repeat procedure/imaging was medically performed on each date.",
                    is_heuristic=True,
                )
            )

    # 3. Duplicate invoice numbers across bills/claims
    seen_invoices: Dict[str, str] = {}
    for bill in bills:
        inv = bill.invoice_number.strip().upper()
        if inv in seen_invoices:
            anomalies.append(
                AnomalyItem(
                    severity="HIGH",
                    category="DUPLICATE_INVOICE_NUMBER",
                    description=f"Duplicate invoice number '{bill.invoice_number}' found in claim packet.",
                    affected_field_or_line=f"Invoice {bill.invoice_number}",
                    supporting_evidence=f"Invoice {bill.invoice_number} appears multiple times.",
                    confidence=0.98,
                    recommended_action="Confirm whether duplicate bill PDF was uploaded twice.",
                    is_heuristic=False,
                )
            )
        seen_invoices[inv] = bill.id

    # 4. Claimed total mismatch vs line-item totals
    if bill_lines:
        lines_sum = sum((Decimal(str(line.line_total)) for line in bill_lines), Decimal("0.00"))
        taxes = sum((Decimal(str(b.tax_amount)) for b in bills), Decimal("0.00"))
        discounts = sum((Decimal(str(b.discount_amount)) for b in bills), Decimal("0.00"))
        computed_total = lines_sum + taxes - discounts
        claimed = Decimal(str(claim.claimed_amount or "0.00"))
        diff = abs(claimed - computed_total)
        if diff > Decimal("1.00"):
            anomalies.append(
                AnomalyItem(
                    severity="HIGH",
                    category="TOTAL_AMOUNT_MISMATCH",
                    description=f"Claimed total (INR {claimed:.2f}) does not match itemized bill sum + taxes - discounts (INR {computed_total:.2f}); discrepancy of INR {diff:.2f}.",
                    affected_field_or_line="claimed_amount",
                    supporting_evidence=f"Line items sum=INR {lines_sum:.2f}, Taxes=INR {taxes:.2f}, Discounts=INR {discounts:.2f}, Claimed=INR {claimed:.2f}.",
                    confidence=0.99,
                    recommended_action="Request corrected itemized bill or reconciliation statement from hospital billing.",
                    is_heuristic=False,
                )
            )

    # 5. Charges outside hospitalization dates
    if claim.admission_date and claim.discharge_date:
        for line in bill_lines:
            if line.service_date and (
                line.service_date < claim.admission_date or line.service_date > claim.discharge_date
            ):
                anomalies.append(
                    AnomalyItem(
                        severity="MEDIUM",
                        category="CHARGE_OUTSIDE_HOSPITALIZATION_DATES",
                        description=f"Line #{line.line_number} ('{line.description}') is dated {line.service_date.isoformat()}, outside admission ({claim.admission_date.isoformat()}) to discharge ({claim.discharge_date.isoformat()}).",
                        affected_field_or_line=f"Bill Line #{line.line_number}",
                        supporting_evidence=f"Service Date: {line.service_date.isoformat()}; Stay: {claim.admission_date.isoformat()} to {claim.discharge_date.isoformat()}.",
                        confidence=0.94,
                        recommended_action="Verify if pre/post-hospitalization charge was erroneously bundled into inpatient cashless bill.",
                        is_heuristic=False,
                    )
                )

    # 6. Admission or discharge date mismatches across extracted documents
    adm_vals = {
        f.normalized_value.strip()
        for f in extracted_fields
        if f.field_name == "admission_date" and f.normalized_value.strip()
    }
    dis_vals = {
        f.normalized_value.strip()
        for f in extracted_fields
        if f.field_name == "discharge_date" and f.normalized_value.strip()
    }
    if len(adm_vals) > 1 or len(dis_vals) > 1:
        anomalies.append(
            AnomalyItem(
                severity="HIGH",
                category="DATE_MISMATCH",
                description="Conflicting admission or discharge dates found across uploaded documents.",
                affected_field_or_line="admission_date / discharge_date",
                supporting_evidence=f"Admission dates seen: {sorted(adm_vals)}; Discharge dates seen: {sorted(dis_vals)}",
                confidence=0.95,
                recommended_action="Verify authoritative dates against hospital admission register and signed discharge summary.",
                is_heuristic=False,
            )
        )

    # 7. Patient-name or policy-number mismatches
    extracted_names = {
        f.normalized_value.strip().lower()
        for f in extracted_fields
        if f.field_name == "patient_name" and f.normalized_value.strip()
    }
    expected_name = patient.full_name.strip().lower()
    mismatched_names = [n for n in extracted_names if n != expected_name]
    if mismatched_names or len(extracted_names) > 1:
        anomalies.append(
            AnomalyItem(
                severity="HIGH",
                category="PATIENT_NAME_MISMATCH",
                description=f"Patient name mismatch detected: Policy member is '{patient.full_name}', while documents list {', '.join(sorted(extracted_names))}.",
                affected_field_or_line="patient_name",
                supporting_evidence=f"Expected '{patient.full_name}', extracted {sorted(extracted_names)}.",
                confidence=0.96,
                recommended_action="Verify patient identity documents and confirm whether typographical error or wrong patient record was uploaded.",
                is_heuristic=False,
            )
        )

    extracted_policies = {
        f.normalized_value.strip().upper()
        for f in extracted_fields
        if f.field_name == "policy_number" and f.normalized_value.strip()
    }
    if policy and any(p != policy.policy_number.upper() for p in extracted_policies):
        anomalies.append(
            AnomalyItem(
                severity="HIGH",
                category="POLICY_NUMBER_MISMATCH",
                description=f"Extracted policy number(s) {sorted(extracted_policies)} conflict with policy record {policy.policy_number}.",
                affected_field_or_line="policy_number",
                supporting_evidence=f"Attached policy: {policy.policy_number}, Extracted: {sorted(extracted_policies)}",
                confidence=0.97,
                recommended_action="Confirm correct policy number with patient or hospital TPA desk.",
                is_heuristic=False,
            )
        )

    # 8. Procedure inconsistent with diagnosis (heuristic)
    diag_l = (claim.diagnosis or "").lower()
    proc_l = (claim.procedure_name or "").lower()
    for d_kw, p_kw in _DIAG_PROC_INCOMPATIBLE:
        if d_kw in diag_l and p_kw in proc_l:
            anomalies.append(
                AnomalyItem(
                    severity="HIGH",
                    category="DIAGNOSIS_PROCEDURE_INCONSISTENCY",
                    description=f"Heuristic clinical flag: Procedure '{claim.procedure_name}' appears inconsistent with primary diagnosis '{claim.diagnosis}'.",
                    affected_field_or_line="procedure_name / diagnosis",
                    supporting_evidence=f"Diagnosis='{claim.diagnosis}', Procedure='{claim.procedure_name}'",
                    confidence=0.82,
                    recommended_action="Route to medical reviewer to verify clinical indication or coding error.",
                    is_heuristic=True,
                )
            )

    # 9. Charge exceeding configurable reference amount
    claimed_amt = Decimal(str(claim.claimed_amount or "0.00"))
    ref_limit = settings.high_charge_reference_amount
    matched_guideline = next(
        (g for g in guidelines if g.procedure_keyword.lower() in f"{diag_l} {proc_l}"),
        None,
    )
    effective_ref = Decimal(str(matched_guideline.reference_cost)) if matched_guideline else ref_limit
    if claimed_amt > effective_ref * Decimal("1.25"):
        anomalies.append(
            AnomalyItem(
                severity="MEDIUM",
                category="HIGH_CHARGE_THRESHOLD_EXCEEDED",
                description=f"Heuristic signal: Claimed amount INR {claimed_amt:.2f} exceeds reference benchmark INR {effective_ref:.2f} by more than 25%.",
                affected_field_or_line="claimed_amount",
                supporting_evidence=f"Claimed INR {claimed_amt:.2f} vs reference INR {effective_ref:.2f}.",
                confidence=0.8,
                recommended_action="Inspect high-cost consumables, implants, or ICU duration for justification.",
                is_heuristic=True,
            )
        )

    # 10. Room charge exceeding policy eligibility
    if policy:
        daily_cap = Decimal(str(policy.room_rent_daily_limit))
        for line in bill_lines:
            if ("room" in line.category.lower() or "room" in line.description.lower()) and Decimal(str(line.unit_price)) > daily_cap:
                anomalies.append(
                    AnomalyItem(
                        severity="MEDIUM",
                        category="ROOM_CHARGE_EXCEEDS_ELIGIBILITY",
                        description=f"Room charge INR {line.unit_price}/day exceeds policy room limit INR {daily_cap:.2f}/day.",
                        affected_field_or_line=f"Bill Line #{line.line_number}",
                        supporting_evidence=f"Line #{line.line_number}: {line.description} @ INR {line.unit_price}/day",
                        confidence=0.97,
                        recommended_action="Apply policy room-rent sub-limit cap under POL-2026-SEC-4.1.",
                        is_heuristic=False,
                    )
                )

    # 11. Unsupported miscellaneous charges
    for line in bill_lines:
        if any(k in line.description.lower() for k in ("miscellaneous", "misc charges", "sundry", "unitemized")):
            anomalies.append(
                AnomalyItem(
                    severity="MEDIUM",
                    category="UNSUPPORTED_MISCELLANEOUS_CHARGE",
                    description=f"Unsupported miscellaneous charge '{line.description}' (INR {line.line_total}) lacks itemization.",
                    affected_field_or_line=f"Bill Line #{line.line_number}",
                    supporting_evidence=f"Line #{line.line_number}: {line.description}, INR {line.line_total}",
                    confidence=0.91,
                    recommended_action="Request itemized breakup from hospital or exclude under POL-2026-EXC-5.2.",
                    is_heuristic=False,
                )
            )

    # 12. Duplicate claim reference / Potential duplicate claim packet across existing claims
    extracted_refs = {
        f.normalized_value.strip().upper()
        for f in extracted_fields
        if f.field_name == "claim_number" and f.normalized_value.strip()
    }
    for other in other_claims:
        if other.id == claim.id:
            continue
        if other.claim_number.upper() in extracted_refs:
            anomalies.append(
                AnomalyItem(
                    severity="HIGH",
                    category="DUPLICATE_CLAIM_REFERENCE",
                    description=f"Document references claim number {other.claim_number}, which belongs to another existing claim.",
                    affected_field_or_line="claim_number",
                    supporting_evidence=f"Matches existing claim {other.claim_number} ({other.status}).",
                    confidence=0.95,
                    recommended_action="Verify whether documents were cross-filed or resubmitted under a new claim ID.",
                    is_heuristic=False,
                )
            )
        same_patient = other.patient_id == claim.patient_id
        same_adm = claim.admission_date is not None and other.admission_date == claim.admission_date
        same_hospital = other.hospital_id == claim.hospital_id
        if same_patient and same_adm and same_hospital and claim.admission_date is not None:
            anomalies.append(
                AnomalyItem(
                    severity="HIGH",
                    category="POTENTIAL_DUPLICATE_CLAIM_PACKET",
                    description=f"Heuristic signal: Potential duplicate claim packet matching existing claim {other.claim_number} (same patient, hospital, and admission date {claim.admission_date.isoformat()}).",
                    affected_field_or_line="claim_packet",
                    supporting_evidence=f"Existing claim {other.claim_number} (Status: {other.status}, Claimed: INR {other.claimed_amount}).",
                    confidence=0.91,
                    recommended_action="Investigate before settlement — do not label as confirmed fraud without manual verification.",
                    is_heuristic=True,
                )
            )

    return anomalies
