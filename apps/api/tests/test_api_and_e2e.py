from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings


def _login(client: TestClient, email: str) -> str:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": "Claims@2026!"})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_health_and_seeded_12_scenarios(client: TestClient):
    h = client.get("/health")
    assert h.status_code == 200
    assert h.headers.get("x-content-type-options") == "nosniff"
    assert h.headers.get("x-frame-options") == "DENY"
    assert client.get("/ready").status_code == 200

    token = _login(client, "reviewer@claimscopilot.ai")
    resp = client.get("/api/v1/claims?page_size=20", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    assert resp.headers.get("cache-control") == "no-store"
    data = resp.json()
    assert data["total"] >= 12


def test_production_config_safety_guards(client: TestClient):
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        Settings(app_env="production").validate_production_safety()

    safe = Settings(
        app_env="production",
        debug=False,
        secret_key="prod-secret-key-with-more-than-32-bytes-entropy-here",
        cors_origins="https://claims.example.com",
    )
    safe.validate_production_safety()

    pna_resp = client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://tharunopi.github.io",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert pna_resp.status_code == 200
    assert pna_resp.headers.get("access-control-allow-origin") == "https://tharunopi.github.io"
    assert pna_resp.headers.get("access-control-allow-private-network") == "true"


def test_rbac_authorization_boundaries(client: TestClient):
    patient_token = _login(client, "patient@claimscopilot.ai")
    hospital_token = _login(client, "hospital@claimscopilot.ai")

    # Patient only sees their own claims
    p_claims = client.get("/api/v1/claims", headers={"Authorization": f"Bearer {patient_token}"}).json()["items"]
    assert len(p_claims) >= 1
    assert all("Ananya Sharma" in c["patient_name"] for c in p_claims)

    # Patient cannot access global audit trail, other patient's policy clauses, or reviewer actions
    assert client.get("/api/v1/audit-events", headers={"Authorization": f"Bearer {patient_token}"}).status_code == 403
    reviewer_token = _login(client, "reviewer@claimscopilot.ai")
    all_policies = client.get("/api/v1/policies", headers={"Authorization": f"Bearer {reviewer_token}"}).json()
    other_policy = next(p for p in all_policies if p["policy_number"] == "POL-SYNTH-2026-102")
    assert (
        client.get(
            f"/api/v1/policies/{other_policy['id']}/clauses",
            headers={"Authorization": f"Bearer {patient_token}"},
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"/api/v1/policies/{other_policy['id']}/rules",
            headers={"Authorization": f"Bearer {patient_token}"},
        ).status_code
        == 403
    )

    # Hospital cannot approve or reject claims
    claim_id = p_claims[0]["id"]
    rej_resp = client.post(
        f"/api/v1/claims/{claim_id}/reviewer-action",
        headers={"Authorization": f"Bearer {hospital_token}"},
        json={"action": "APPROVE", "comment": "Unauthorized attempt"},
    )
    assert rej_resp.status_code == 403


def test_end_to_end_claim_lifecycle_and_audit(client: TestClient):
    hospital_token = _login(client, "hospital@claimscopilot.ai")
    reviewer_token = _login(client, "reviewer@claimscopilot.ai")
    patient_token = _login(client, "patient@claimscopilot.ai")

    # 1. Hospital creates a new claim (missing discharge summary initially)
    create_resp = client.post(
        "/api/v1/claims",
        headers={"Authorization": f"Bearer {hospital_token}"},
        json={
            "patient_name": "Ananya Sharma",
            "policy_number": "POL-SYNTH-2026-101",
            "admission_date": "2026-11-21",
            "discharge_date": "2026-11-23",
            "diagnosis": "Acute Appendicitis",
            "procedure_name": "Laparoscopic Appendectomy",
            "room_category": "Single Private AC",
            "claimed_amount": "62000.00",
        },
    )
    assert create_resp.status_code == 201
    claim_id = create_resp.json()["id"]

    # 2. Upload hospital bill with a duplicate line to verify anomaly detection
    bill_text = (
        b"Claim Number: NEW-E2E-1\n"
        b"Patient Name: Ananya Sharma\n"
        b"Policy Number: POL-SYNTH-2026-101\n"
        b"Admission Date: 2026-11-21\n"
        b"Discharge Date: 2026-11-23\n"
        b"Total Claimed Amount: INR 62000.00\n"
        b"LINE | 2026-11-21 | Room Rent | Single Room | 2 | 4500.00 | 9000.00\n"
        b"LINE | 2026-11-22 | Surgery | Appendectomy | 1 | 43000.00 | 43000.00\n"
        b"LINE | 2026-11-22 | Diagnostics | Lab Panel | 1 | 5000.00 | 5000.00\n"
        b"LINE | 2026-11-22 | Diagnostics | Lab Panel | 1 | 5000.00 | 5000.00\n"
    )

    up_resp = client.post(
        f"/api/v1/claims/{claim_id}/documents",
        headers={"Authorization": f"Bearer {hospital_token}"},
        data={"document_type": "HOSPITAL_BILL"},
        files={"file": ("e2e_bill.txt", bill_text, "text/plain")},
    )
    assert up_resp.status_code == 201

    # 3. Process packet -> detects missing discharge summary + duplicate bill line + policy citations
    proc_resp = client.post(
        f"/api/v1/claims/{claim_id}/process",
        headers={"Authorization": f"Bearer {hospital_token}"},
    )
    assert proc_resp.status_code == 200
    assert proc_resp.json()["claim_status"] == "INFORMATION_REQUIRED"

    detail = client.get(
        f"/api/v1/claims/{claim_id}",
        headers={"Authorization": f"Bearer {reviewer_token}"},
    ).json()
    assert any(not c["is_complete"] and "Discharge Summary" in c["missing_item"] for c in detail["completeness"])
    assert any(a["category"] == "DUPLICATE_BILL_LINE" for a in detail["anomalies"])
    assert len(detail["coverage_evaluations"]) >= 5
    assert all(e["clause_id"] for e in detail["coverage_evaluations"])

    # 4. Correct an extracted field & verify correction history
    field_id = detail["extracted_fields"][0]["id"]
    corr_resp = client.patch(
        f"/api/v1/claims/{claim_id}/extracted-fields/{field_id}",
        headers={"Authorization": f"Bearer {reviewer_token}"},
        json={"normalized_value": "Verified Field Value", "reason": "Verified against bill"},
    )
    assert corr_resp.status_code == 200
    assert corr_resp.json()["manually_corrected"] is True

    # 5. Reviewer raises a query (requires comment), hospital responds
    q_resp = client.post(
        f"/api/v1/claims/{claim_id}/reviewer-action",
        headers={"Authorization": f"Bearer {reviewer_token}"},
        json={"action": "RAISE_QUERY", "comment": "Please clarify duplicate Lab Panel line and upload discharge summary."},
    )
    assert q_resp.status_code == 200
    assert q_resp.json()["status"] == "HOSPITAL_RESPONSE_PENDING"

    detail_after_q = client.get(f"/api/v1/claims/{claim_id}", headers={"Authorization": f"Bearer {hospital_token}"}).json()
    query_id = detail_after_q["queries"][0]["id"]
    h_reply = client.post(
        f"/api/v1/claims/{claim_id}/queries/{query_id}/respond",
        headers={"Authorization": f"Bearer {hospital_token}"},
        json={"response_text": "Second Lab Panel was an accidental double-billing; adjusted."},
    )
    assert h_reply.status_code == 200
    assert h_reply.json()["status"] == "RESPONDED"

    # 6. Reviewer rejection requires policy clause & comment
    bad_rej = client.post(
        f"/api/v1/claims/{claim_id}/reviewer-action",
        headers={"Authorization": f"Bearer {reviewer_token}"},
        json={"action": "REJECT", "comment": "Missing clause"},
    )
    assert bad_rej.status_code == 400

    # 7. Reviewer approves claim
    app_resp = client.post(
        f"/api/v1/claims/{claim_id}/reviewer-action",
        headers={"Authorization": f"Bearer {reviewer_token}"},
        json={"action": "APPROVE", "comment": "Approved after duplicate deduction", "approved_amount": "45000.00"},
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["status"] == "APPROVED"

    # 8. Audit trail & patient-friendly summary
    final_detail = client.get(f"/api/v1/claims/{claim_id}", headers={"Authorization": f"Bearer {reviewer_token}"}).json()
    event_types = {e["event_type"] for e in final_detail["audit_events"]}
    assert {"CLAIM_CREATED", "DOCUMENT_UPLOADED", "FIELD_CORRECTED", "REVIEWER_RAISE_QUERY", "QUERY_RESPONDED", "REVIEWER_APPROVE"} <= event_types

    # Check seeded rejection scenario with exact policy clause on CLM-2026-1004
    claims_list = client.get("/api/v1/claims?search=CLM-2026-1004", headers={"Authorization": f"Bearer {reviewer_token}"}).json()["items"]
    cosmetic_id = claims_list[0]["id"]
    rej_ok = client.post(
        f"/api/v1/claims/{cosmetic_id}/reviewer-action",
        headers={"Authorization": f"Bearer {reviewer_token}"},
        json={"action": "REJECT", "comment": "Cosmetic rhinoplasty permanently excluded.", "cited_clause_id": "POL-2026-EXC-5.1"},
    )
    assert rej_ok.status_code == 200
    assert rej_ok.json()["status"] == "REJECTED"

    # Check patient-friendly status
    p_claims = client.get("/api/v1/claims", headers={"Authorization": f"Bearer {patient_token}"}).json()["items"]
    p_view = client.get(f"/api/v1/claims/{p_claims[0]['id']}/patient-view", headers={"Authorization": f"Bearer {patient_token}"})
    assert p_view.status_code == 200
    assert "disclaimer" in p_view.json()

    # Check low-confidence scan scenario (CLM-2026-1011) triggers < 0.75 threshold & human review
    low_conf_list = client.get("/api/v1/claims?search=CLM-2026-1011", headers={"Authorization": f"Bearer {reviewer_token}"}).json()["items"]
    low_conf_detail = client.get(f"/api/v1/claims/{low_conf_list[0]['id']}", headers={"Authorization": f"Bearer {reviewer_token}"}).json()
    assert low_conf_detail["ai_recommendation"]["overall_confidence"] < 0.75
    assert low_conf_detail["ai_recommendation"]["requires_human_review"] is True
    assert any("Low-clarity scanned" in c["missing_item"] for c in low_conf_detail["completeness"])
