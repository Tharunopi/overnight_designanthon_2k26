from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import get_settings
from app.db.session import get_db
from app.models.domain import (
    AuditEvent,
    ClinicalGuideline,
    Notification,
    Policy,
    PolicyRule,
    User,
)
from app.schemas.claim import AuditEventOut, PolicyRuleUpdateRequest
from app.services.policy_engine import retrieve_policy_clauses
from app.services.state_machine import record_audit_event

router = APIRouter(tags=["Policies, Guidelines & Admin"])


@router.get("/policies")
def list_policies(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    query = db.query(Policy)
    if current_user.role == "patient" and current_user.patient_id:
        query = query.filter(Policy.patient_id == current_user.patient_id)
    policies = query.order_by(Policy.policy_number.asc()).all()
    return [
        {
            "id": p.id,
            "policy_number": p.policy_number,
            "policy_code": p.policy_code,
            "plan_name": p.plan_name,
            "inception_date": p.inception_date.isoformat(),
            "effective_from": p.effective_from.isoformat(),
            "effective_to": p.effective_to.isoformat(),
            "sum_insured": str(p.sum_insured),
            "remaining_coverage": str(p.remaining_coverage),
            "annual_deductible": str(p.annual_deductible),
            "copay_percent": str(p.copay_percent),
            "room_rent_daily_limit": str(p.room_rent_daily_limit),
            "is_active": p.is_active,
            "clause_count": len(p.clauses),
            "rule_count": len(p.rules),
        }
        for p in policies
    ]


@router.get("/policies/{policy_id}/clauses")
def list_policy_clauses(
    policy_id: str,
    q: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    policy = db.get(Policy, policy_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found.")
    if current_user.role == "patient" and policy.patient_id != current_user.patient_id:
        raise HTTPException(status_code=403, detail="Not authorized to access this policy.")
    clauses = policy.clauses
    if q:
        matches = retrieve_policy_clauses([q], clauses, top_k=20)
        clauses = [c for c, _ in matches]
    return [
        {
            "id": c.id,
            "clause_id": c.clause_id,
            "title": c.title,
            "section": c.section,
            "page_number": c.page_number,
            "clause_text": c.clause_text,
            "keywords": c.keywords,
        }
        for c in clauses
    ]


@router.get("/policies/{policy_id}/rules")
def list_policy_rules(
    policy_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    policy = db.get(Policy, policy_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found.")
    if current_user.role == "patient" and policy.patient_id != current_user.patient_id:
        raise HTTPException(status_code=403, detail="Not authorized to access this policy.")
    return [
        {
            "id": r.id,
            "rule_code": r.rule_code,
            "rule_name": r.rule_name,
            "rule_type": r.rule_type,
            "clause_id": r.clause_id,
            "config": r.config,
            "is_enabled": r.is_enabled,
        }
        for r in policy.rules
    ]


@router.patch("/policy-rules/{rule_id}")
def update_policy_rule(
    rule_id: str,
    payload: PolicyRuleUpdateRequest,
    current_user: User = Depends(require_roles(["admin"])),
    db: Session = Depends(get_db),
) -> dict:
    rule = db.get(PolicyRule, rule_id)
    if not rule:
        raise HTTPException(status_code=404, detail="Policy rule not found.")
    prev = {"is_enabled": rule.is_enabled, "config": rule.config}
    if payload.is_enabled is not None:
        rule.is_enabled = payload.is_enabled
    if payload.config is not None:
        rule.config = payload.config
    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="POLICY_RULE_UPDATED",
        previous_state=str(prev),
        new_state=str({"is_enabled": rule.is_enabled, "config": rule.config}),
        reason=f"Admin updated policy rule {rule.rule_code}",
    )
    db.commit()
    db.refresh(rule)
    return {
        "id": rule.id,
        "rule_code": rule.rule_code,
        "rule_name": rule.rule_name,
        "is_enabled": rule.is_enabled,
        "config": rule.config,
    }


@router.get("/guidelines")
def list_guidelines(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    items = db.query(ClinicalGuideline).order_by(ClinicalGuideline.procedure_keyword.asc()).all()
    return [
        {
            "id": g.id,
            "procedure_keyword": g.procedure_keyword,
            "procedure_code": g.procedure_code,
            "expected_min_los_days": g.expected_min_los_days,
            "expected_max_los_days": g.expected_max_los_days,
            "reference_cost": str(g.reference_cost),
            "clinical_notes": g.clinical_notes,
        }
        for g in items
    ]


@router.get("/audit-events", response_model=List[AuditEventOut])
def list_global_audit_events(
    claim_id: Optional[str] = Query(default=None),
    event_type: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(require_roles(["reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> List[AuditEventOut]:
    query = db.query(AuditEvent)
    if claim_id:
        query = query.filter(AuditEvent.claim_id == claim_id)
    if event_type:
        query = query.filter(AuditEvent.event_type == event_type)
    events = query.order_by(AuditEvent.timestamp.desc()).limit(limit).all()
    return [
        AuditEventOut(
            id=e.id,
            timestamp=e.timestamp,
            actor_name=e.actor_name,
            actor_role=e.actor_role,
            event_type=e.event_type,
            claim_id=e.claim_id,
            previous_state=e.previous_state,
            new_state=e.new_state,
            reason=e.reason,
            metadata_json=e.metadata_json or {},
        )
        for e in events
    ]


@router.get("/notifications")
def list_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    query = db.query(Notification).filter(
        (Notification.recipient_user_id == current_user.id)
        | (Notification.recipient_role == current_user.role)
    )
    items = query.order_by(Notification.created_at.desc()).limit(30).all()
    return [
        {
            "id": n.id,
            "claim_id": n.claim_id,
            "channel": n.channel,
            "subject": n.subject,
            "message": n.message,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat(),
        }
        for n in items
    ]


@router.post("/admin/seed-reset")
def reset_and_seed_data(
    current_user: User = Depends(require_roles(["admin"])),
    db: Session = Depends(get_db),
) -> dict:
    settings = get_settings()
    if settings.app_env.lower() != "development":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seed reset endpoint is restricted to development mode.",
        )
    from app.seed import seed_database

    summary = seed_database(db, reset=True)
    return {"status": "ok", "message": "Reference dataset reset and re-initialized.", "summary": summary}
