from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Sequence

from app.models.domain import Claim, ClaimDocument, Policy


@dataclass
class CompletenessResultItem:
    is_complete: bool
    missing_item: str
    severity: str
    why_required: str
    responsible_party: str
    recommended_action: str


# Configurable checklist keyed by claim_type
CHECKLIST_CONFIG: Dict[str, List[Dict[str, str]]] = {
    "CASHLESS_SURGICAL": [
        {
            "doc_type": "HOSPITAL_BILL",
            "label": "Itemized Hospital Bill",
            "severity": "HIGH",
            "why": "Required to verify itemized medical charges, room rent, and non-payable exclusions.",
            "party": "Hospital",
            "action": "Request itemized hospital bill with line-by-line breakup and invoice number.",
        },
        {
            "doc_type": "DISCHARGE_SUMMARY",
            "label": "Signed Discharge Summary",
            "severity": "HIGH",
            "why": "Required to confirm admission/discharge dates, final diagnosis, procedure performed, and treating physician.",
            "party": "Hospital",
            "action": "Request signed discharge summary from the hospital medical records team.",
        },
        {
            "doc_type": "PRESCRIPTION",
            "label": "Treating Doctor Prescription / Clinical Notes",
            "severity": "MEDIUM",
            "why": "Supports medical necessity and validates prescribed inpatient treatment.",
            "party": "Hospital",
            "action": "Upload treating physician advice/prescription supporting hospitalization.",
        },
        {
            "doc_type": "DIAGNOSTIC_REPORT",
            "label": "Diagnostic & Lab Reports",
            "severity": "MEDIUM",
            "why": "Corroborates the primary diagnosis before surgical/medical intervention.",
            "party": "Hospital",
            "action": "Upload supporting imaging/pathology/lab diagnostic report.",
        },
        {
            "doc_type": "IDENTITY",
            "label": "Patient Identity / Health Card",
            "severity": "HIGH",
            "why": "Prevents identity mismatch and confirms insured member eligibility.",
            "party": "Patient / Hospital",
            "action": "Provide government ID or insurer membership card matching policy holder.",
        },
    ],
    "CASHLESS_MEDICAL": [
        {
            "doc_type": "HOSPITAL_BILL",
            "label": "Itemized Hospital Bill",
            "severity": "HIGH",
            "why": "Required to verify itemized inpatient charges.",
            "party": "Hospital",
            "action": "Request itemized hospital bill.",
        },
        {
            "doc_type": "DISCHARGE_SUMMARY",
            "label": "Signed Discharge Summary",
            "severity": "HIGH",
            "why": "Required to confirm diagnosis, dates, and inpatient clinical course.",
            "party": "Hospital",
            "action": "Request signed discharge summary.",
        },
        {
            "doc_type": "DIAGNOSTIC_REPORT",
            "label": "Diagnostic & Lab Reports",
            "severity": "MEDIUM",
            "why": "Required to substantiate inpatient medical management.",
            "party": "Hospital",
            "action": "Upload relevant diagnostic reports.",
        },
    ],
}


def evaluate_completeness(
    claim: Claim,
    documents: Sequence[ClaimDocument],
    policy: Policy | None,
    has_bill_lines: bool,
) -> List[CompletenessResultItem]:
    findings: List[CompletenessResultItem] = []
    checklist = CHECKLIST_CONFIG.get(claim.claim_type, CHECKLIST_CONFIG["CASHLESS_SURGICAL"])

    docs_by_type: Dict[str, List[ClaimDocument]] = {}
    for doc in documents:
        docs_by_type.setdefault(doc.document_type.upper(), []).append(doc)

    # 1. Check mandatory document checklist
    for item in checklist:
        matching_docs = docs_by_type.get(item["doc_type"], [])
        if not matching_docs:
            findings.append(
                CompletenessResultItem(
                    is_complete=False,
                    missing_item=item["label"],
                    severity=item["severity"],
                    why_required=item["why"],
                    responsible_party=item["party"],
                    recommended_action=item["action"],
                )
            )
            continue

        # Check readability / empty content / missing signature / low OCR clarity
        for doc in matching_docs:
            if not (doc.extracted_text or "").strip():
                findings.append(
                    CompletenessResultItem(
                        is_complete=False,
                        missing_item=f"Unreadable or empty {item['label']} ({doc.original_filename})",
                        severity="HIGH",
                        why_required="Document contains no extractable text for automated or reviewer audit.",
                        responsible_party="Hospital",
                        recommended_action=f"Re-upload a clear, machine-readable copy of {doc.original_filename}.",
                    )
                )
            elif not doc.has_signature and item["doc_type"] in {"DISCHARGE_SUMMARY", "PRESCRIPTION", "HOSPITAL_BILL"}:
                findings.append(
                    CompletenessResultItem(
                        is_complete=False,
                        missing_item=f"Missing signature on {item['label']} ({doc.original_filename})",
                        severity="MEDIUM",
                        why_required="Hospital bills and discharge summaries require authorized physician/billing signature.",
                        responsible_party="Hospital",
                        recommended_action=f"Obtain signed and stamped {doc.original_filename} from hospital.",
                    )
                )
            elif doc.ocr_confidence < 0.65:
                findings.append(
                    CompletenessResultItem(
                        is_complete=False,
                        missing_item=f"Low-clarity scanned {item['label']} ({doc.original_filename})",
                        severity="MEDIUM",
                        why_required=f"OCR confidence is {round(doc.ocr_confidence * 100)}%, below safe verification threshold.",
                        responsible_party="Hospital",
                        recommended_action="Request higher-resolution scan or manually verify extracted values.",
                    )
                )

    # 2. Itemized bill check
    if docs_by_type.get("HOSPITAL_BILL") and not has_bill_lines:
        findings.append(
            CompletenessResultItem(
                is_complete=False,
                missing_item="Itemized Bill Line-Item Breakup",
                severity="HIGH",
                why_required="Summary totals alone cannot validate room rent caps or non-medical exclusions.",
                responsible_party="Hospital",
                recommended_action="Upload itemized bill showing date, service description, quantity, and unit cost.",
            )
        )

    # 3. Prescription or diagnostic support (at least one clinical support doc)
    if not docs_by_type.get("PRESCRIPTION") and not docs_by_type.get("DIAGNOSTIC_REPORT"):
        findings.append(
            CompletenessResultItem(
                is_complete=False,
                missing_item="Clinical Support (Prescription or Diagnostic Report)",
                severity="HIGH",
                why_required="Clinical necessity requires either physician prescription or diagnostic confirmation.",
                responsible_party="Hospital",
                recommended_action="Upload prescription or diagnostic test reports.",
            )
        )

    # 4. Incomplete policy information
    if policy is None:
        findings.append(
            CompletenessResultItem(
                is_complete=False,
                missing_item="Verified Policy Schedule / Policy Number",
                severity="HIGH",
                why_required="Coverage rules, waiting periods, and sum insured cannot be verified without an active policy record.",
                responsible_party="Patient / Insurer",
                recommended_action="Upload policy document or verify policy number in claim intake.",
            )
        )

    if not findings:
        findings.append(
            CompletenessResultItem(
                is_complete=True,
                missing_item="All mandatory claim documents verified",
                severity="LOW",
                why_required="Packet satisfies checklist requirements under POL-2026-SEC-6.1.",
                responsible_party="None",
                recommended_action="Proceed to coverage validation and reviewer decision.",
            )
        )

    return findings
