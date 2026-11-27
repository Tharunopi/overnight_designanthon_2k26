from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models.domain import Hospital, Insurer, Patient, Role, User
from app.schemas.claim import CreateUserRequest, LoginRequest, TokenResponse, UserSummary
from app.services.state_machine import record_audit_event

router = APIRouter(tags=["Authentication & Users"])


@router.post("/auth/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )
    token = create_access_token(
        subject=user.id,
        role=user.role,
        extra={"email": user.email, "name": user.full_name},
    )
    record_audit_event(
        db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        event_type="USER_LOGIN",
        reason="Authenticated via password token login",
    )
    db.commit()
    return TokenResponse(
        access_token=token,
        user=UserSummary(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=user.role,
            hospital_id=user.hospital_id,
            patient_id=user.patient_id,
            is_active=user.is_active,
            is_demo=user.is_demo,
        ),
    )


@router.get("/auth/me", response_model=UserSummary)
def get_me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return UserSummary(
        id=current_user.id,
        email=current_user.email,
        full_name=current_user.full_name,
        role=current_user.role,
        hospital_id=current_user.hospital_id,
        patient_id=current_user.patient_id,
        is_active=current_user.is_active,
        is_demo=current_user.is_demo,
    )


@router.get("/auth/demo-accounts")
def list_demo_accounts(db: Session = Depends(get_db)) -> List[dict]:
    users = db.query(User).filter(User.is_demo.is_(True)).order_by(User.role.asc()).all()
    return [
        {
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role,
            "demo_password_hint": "DemoPass@2026 (demo-only)",
        }
        for u in users
    ]


@router.get("/users", response_model=List[UserSummary])
def list_users(
    current_user: User = Depends(require_roles(["reviewer", "manager", "admin"])),
    db: Session = Depends(get_db),
) -> List[UserSummary]:
    users = db.query(User).order_by(User.role.asc(), User.full_name.asc()).all()
    return [
        UserSummary(
            id=u.id,
            email=u.email,
            full_name=u.full_name,
            role=u.role,
            hospital_id=u.hospital_id,
            patient_id=u.patient_id,
            is_active=u.is_active,
            is_demo=u.is_demo,
        )
        for u in users
    ]


@router.post("/users", response_model=UserSummary, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: CreateUserRequest,
    current_user: User = Depends(require_roles(["admin"])),
    db: Session = Depends(get_db),
) -> UserSummary:
    email_norm = payload.email.strip().lower()
    if db.query(User).filter(User.email == email_norm).first():
        raise HTTPException(status_code=409, detail="Email already registered.")
    role_obj = db.query(Role).filter(Role.name == payload.role).first()
    if not role_obj:
        raise HTTPException(status_code=400, detail=f"Unknown role '{payload.role}'.")
    user = User(
        email=email_norm,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role_id=role_obj.id,
        role=role_obj.name,
        hospital_id=payload.hospital_id,
        patient_id=payload.patient_id,
        is_demo=True,
    )
    db.add(user)
    record_audit_event(
        db,
        actor_id=current_user.id,
        actor_name=current_user.full_name,
        actor_role=current_user.role,
        event_type="USER_CREATED",
        new_state=f"{user.email} ({user.role})",
        reason="Created via admin user management",
    )
    db.commit()
    db.refresh(user)
    return UserSummary(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        hospital_id=user.hospital_id,
        patient_id=user.patient_id,
        is_active=user.is_active,
        is_demo=user.is_demo,
    )


@router.get("/roles")
def list_roles(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[dict]:
    roles = db.query(Role).order_by(Role.name.asc()).all()
    return [{"id": r.id, "name": r.name, "description": r.description} for r in roles]


@router.get("/reference-data")
def get_reference_data(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    hospitals = db.query(Hospital).order_by(Hospital.name.asc()).all()
    insurers = db.query(Insurer).order_by(Insurer.name.asc()).all()
    patients = db.query(Patient).order_by(Patient.full_name.asc()).all()
    if current_user.role == "patient":
        patients = [p for p in patients if p.id == current_user.patient_id]
    return {
        "hospitals": [
            {"id": h.id, "code": h.code, "name": h.name, "city": h.city, "is_network": h.is_network}
            for h in hospitals
        ],
        "insurers": [{"id": i.id, "code": i.code, "name": i.name} for i in insurers],
        "patients": [
            {"id": p.id, "member_id": p.member_id, "full_name": p.full_name}
            for p in patients
        ],
    }
