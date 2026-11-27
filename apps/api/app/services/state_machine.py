from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Dict, List, Optional, Set

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.domain import AuditEvent, Claim, ClaimStatusHistory, Notification, User

VALID_CLAIM_STATUSES: List[str] = [
    "DRAFT",
    "DOCUMENTS_UPLOADED",
    "EXTRACTION_IN_PROGRESS",
    "VALIDATION_IN_PROGRESS",
    "INFORMATION_REQUIRED",
    "READY_FOR_REVIEW",
    "UNDER_REVIEW",
    "HOSPITAL_RESPONSE_PENDING",
    "APPROVED",
    "REJECTED",
    "SETTLED",
    "CLOSED",
]

ALLOWED_TRANSITIONS: Dict[str, Set[str]] = {
    "DRAFT": {"DOCUMENTS_UPLOADED", "EXTRACTION_IN_PROGRESS", "CLOSED"},
    "DOCUMENTS_UPLOADED": {"EXTRACTION_IN_PROGRESS", "VALIDATION_IN_PROGRESS", "INFORMATION_REQUIRED", "READY_FOR_REVIEW"},
    "EXTRACTION_IN_PROGRESS": {"VALIDATION_IN_PROGRESS", "INFORMATION_REQUIRED", "READY_FOR_REVIEW"},
    "VALIDATION_IN_PROGRESS": {"INFORMATION_REQUIRED", "READY_FOR_REVIEW", "UNDER_REVIEW"},
    "INFORMATION_REQUIRED": {"DOCUMENTS_UPLOADED", "EXTRACTION_IN_PROGRESS", "VALIDATION_IN_PROGRESS", "HOSPITAL_RESPONSE_PENDING", "READY_FOR_REVIEW", "UNDER_REVIEW", "CLOSED"},
    "HOSPITAL_RESPONSE_PENDING": {"DOCUMENTS_UPLOADED", "EXTRACTION_IN_PROGRESS", "VALIDATION_IN_PROGRESS", "READY_FOR_REVIEW", "UNDER_REVIEW", "INFORMATION_REQUIRED", "CLOSED"},
    "READY_FOR_REVIEW": {"UNDER_REVIEW", "INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING", "APPROVED", "REJECTED"},
    "UNDER_REVIEW": {"READY_FOR_REVIEW", "INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING", "APPROVED", "REJECTED"},
    "APPROVED": {"SETTLED", "CLOSED", "UNDER_REVIEW"},
    "REJECTED": {"CLOSED", "UNDER_REVIEW"},
    "SETTLED": {"CLOSED"},
    "CLOSED": set(),
}


def validate_transition(from_status: str, to_status: str) -> None:
    if to_status not in VALID_CLAIM_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid claim status '{to_status}'.",
        )
    if from_status == to_status:
        return
    allowed = ALLOWED_TRANSITIONS.get(from_status, set())
    if to_status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid status transition from '{from_status}' to '{to_status}'. Allowed: {sorted(allowed)}",
        )


def record_audit_event(
    db: Session,
    *,
    actor_id: Optional[str],
    actor_name: str,
    actor_role: str,
    event_type: str,
    claim_id: Optional[str] = None,
    previous_state: Optional[str] = None,
    new_state: Optional[str] = None,
    reason: str = "",
    metadata_json: Optional[Dict[str, Any]] = None,
) -> AuditEvent:
    ev = AuditEvent(
        actor_id=actor_id,
        actor_name=actor_name,
        actor_role=actor_role,
        event_type=event_type,
        claim_id=claim_id,
        previous_state=previous_state,
        new_state=new_state,
        reason=reason,
        metadata_json=metadata_json or {},
    )
    db.add(ev)
    return ev


def create_notification(
    db: Session,
    *,
    claim_id: Optional[str],
    recipient_role: str,
    subject: str,
    message: str,
    channel: str = "IN_APP",
    recipient_user_id: Optional[str] = None,
) -> Notification:
    notif = Notification(
        claim_id=claim_id,
        recipient_role=recipient_role,
        recipient_user_id=recipient_user_id,
        channel=channel,
        subject=subject,
        message=message,
    )
    db.add(notif)
    return notif


def transition_claim_status(
    db: Session,
    claim: Claim,
    to_status: str,
    *,
    actor: Optional[User],
    actor_name: str = "System",
    actor_role: str = "system",
    reason: str = "",
    queue_name: Optional[str] = None,
    pending_action: Optional[str] = None,
    delay_reason: Optional[str] = None,
) -> None:
    from_status = claim.status
    validate_transition(from_status, to_status)
    now = datetime.now(UTC)

    claim.status = to_status
    claim.stage_entered_at = now
    claim.updated_at = now
    if queue_name is not None:
        claim.current_queue = queue_name
    if pending_action is not None:
        claim.pending_action = pending_action
    if delay_reason is not None:
        claim.delay_reason = delay_reason

    owner_label = claim.current_owner.full_name if claim.current_owner else actor_name
    db.add(
        ClaimStatusHistory(
            claim_id=claim.id,
            from_status=from_status,
            to_status=to_status,
            changed_by_id=actor.id if actor else None,
            owner_name=owner_label,
            reason=reason,
        )
    )
    record_audit_event(
        db,
        actor_id=actor.id if actor else None,
        actor_name=actor.full_name if actor else actor_name,
        actor_role=actor.role if actor else actor_role,
        event_type="STATUS_TRANSITION",
        claim_id=claim.id,
        previous_state=from_status,
        new_state=to_status,
        reason=reason,
        metadata_json={"queue": claim.current_queue, "pending_action": claim.pending_action},
    )
