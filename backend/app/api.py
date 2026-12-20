from __future__ import annotations

import os
from datetime import datetime
from typing import Generator, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.audit import list_audit_logs, record_audit_event
from app.config import settings
from app.entities import (
    AuditLog,
    Base,
    InventoryItem,
    Prescription,
    User,
    UserRole,
    WorkflowStage,
)
from app.kpi import KpiSnapshot, compute_kpi_snapshot
from app.security import (
    CurrentUser,
    create_access_token,
    get_current_user,
    require_roles,
    verify_password,
)
from app.state_machine import (
    CounselingGateError,
    InvalidTransitionError,
    UnauthorizedStageRoleError,
    transition_prescription,
)

# ---------------------------------------------------------------------------
# Database setup
# ---------------------------------------------------------------------------
engine = create_engine(
    settings.database_url,
    connect_args={"check_same_thread": False}
    if settings.database_url.startswith("sqlite")
    else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


router = APIRouter()

# ---------------------------------------------------------------------------
# v1 Dispensing Validation constants & schemas
# ---------------------------------------------------------------------------
EXPECTED_API_KEY = os.getenv("SMARTRX_API_KEY", "smartrx-qa-dev-key")
MAX_DAYS_SUPPLY = 100


class PrescriberPayload(BaseModel):
    doctor_name: str = Field(..., min_length=1)
    cpso_number: str = Field(..., min_length=3)
    phone: str = Field(..., min_length=7)
    clinic_address: str = Field(..., min_length=3)
    fax: str = Field(default="")


class DispensationRequest(BaseModel):
    patient_name: str = Field(..., min_length=1)
    drug_name: str = Field(..., min_length=1)
    sig_shorthand: str = Field(..., min_length=1)
    sig_translated: str = Field(..., min_length=1)
    prescribed_quantity: float = Field(..., gt=0)
    tx_quantity: float = Field(..., gt=0)
    days_supply: float = Field(..., gt=0, le=MAX_DAYS_SUPPLY)
    total_prescribed_qty: float = Field(..., gt=0)
    prescriber: PrescriberPayload

    @model_validator(mode="after")
    def validate_quantities(self) -> "DispensationRequest":
        if self.tx_quantity > self.prescribed_quantity:
            raise ValueError("tx_quantity cannot exceed prescribed_quantity")
        return self


class DispensationResponse(BaseModel):
    status: str
    validated: bool
    patient_name: str
    drug_name: str
    days_supply: float
    tx_quantity: float
    prescribed_quantity: float


# ---------------------------------------------------------------------------
# v2 Auth, Prescription, KPI & Audit schemas
# ---------------------------------------------------------------------------
class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: UserRole
    full_name: str


class PrescriptionCreate(BaseModel):
    rx_number: str = Field(..., min_length=3, max_length=32)
    patient_name: str
    prescriber_name: str
    medication_name: str
    dosage: str
    quantity: int = Field(default=30, ge=1)
    ndc_code: Optional[str] = None
    is_urgent: bool = False
    counseling_required: bool = True


class PrescriptionTransitionRequest(BaseModel):
    target_stage: WorkflowStage
    mark_counseling_completed: bool = False
    waiver_reason: Optional[str] = None


class PrescriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    rx_number: str
    patient_name: str
    prescriber_name: str
    medication_name: str
    dosage: str
    quantity: int
    ndc_code: Optional[str]
    stage: WorkflowStage
    is_urgent: bool
    counseling_required: bool
    counseling_completed: bool
    counseling_waived_by: Optional[str]
    counseling_waiver_reason: Optional[str]
    created_at: datetime
    updated_at: datetime
    completed_at: Optional[datetime]


class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    actor_id: str
    actor_email: str
    actor_role: str
    action: str
    entity_type: str
    entity_id: str
    previous_stage: Optional[str]
    next_stage: Optional[str]
    details: Optional[str]
    timestamp: datetime


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@router.post("/auth/token", response_model=TokenResponse, tags=["Auth"])
def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
) -> TokenResponse:
    user = db.scalar(select(User).where(User.email == form_data.username))
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    token = create_access_token(user.id, user.email, user.full_name, user.role)
    return TokenResponse(access_token=token, role=user.role, full_name=user.full_name)


@router.post(
    "/prescriptions/validate",
    response_model=DispensationResponse,
    status_code=status.HTTP_200_OK,
    tags=["Prescriptions"],
)
def validate_prescription(
    payload: DispensationRequest,
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> DispensationResponse:
    if not x_api_key or x_api_key != EXPECTED_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header",
        )
    return DispensationResponse(
        status="ELIGIBLE_FOR_DV",
        validated=True,
        patient_name=payload.patient_name.strip(),
        drug_name=payload.drug_name.strip(),
        days_supply=payload.days_supply,
        tx_quantity=payload.tx_quantity,
        prescribed_quantity=payload.prescribed_quantity,
    )


@router.get(
    "/prescriptions",
    response_model=list[PrescriptionResponse],
    tags=["Prescriptions"],
)
def get_prescriptions(
    stage: Optional[WorkflowStage] = None,
    db: Session = Depends(get_db),
    _: CurrentUser = Depends(get_current_user),
) -> list[Prescription]:
    stmt = select(Prescription).order_by(Prescription.created_at.desc())
    if stage is not None:
        stmt = stmt.where(Prescription.stage == stage)
    return list(db.scalars(stmt).all())


@router.post(
    "/prescriptions",
    response_model=PrescriptionResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Prescriptions"],
)
def create_prescription(
    payload: PrescriptionCreate,
    db: Session = Depends(get_db),
    actor: CurrentUser = Depends(
        require_roles(
            UserRole.ADMIN,
            UserRole.PHARMACIST,
            UserRole.TECHNICIAN,
            UserRole.CLERK,
        )
    ),
) -> Prescription:
    if db.scalar(
        select(Prescription).where(Prescription.rx_number == payload.rx_number)
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Rx number already exists.",
        )
    rx = Prescription(**payload.model_dump(), stage=WorkflowStage.INTAKE)
    db.add(rx)
    db.flush()
    record_audit_event(
        db,
        actor=actor,
        action="PRESCRIPTION_CREATED",
        entity_type="Prescription",
        entity_id=rx.id,
        previous_stage=None,
        next_stage=WorkflowStage.INTAKE.value,
        details=f"Created {rx.rx_number} for {rx.patient_name}",
    )
    db.commit()
    db.refresh(rx)
    return rx


@router.post(
    "/prescriptions/{prescription_id}/transition",
    response_model=PrescriptionResponse,
    tags=["Prescriptions"],
)
def transition_rx(
    prescription_id: str,
    payload: PrescriptionTransitionRequest,
    db: Session = Depends(get_db),
    actor: CurrentUser = Depends(get_current_user),
) -> Prescription:
    rx = db.get(Prescription, prescription_id)
    if not rx:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Prescription not found.",
        )
    try:
        result = transition_prescription(
            rx,
            payload.target_stage,
            actor.id,
            actor.role,
            mark_counseling_completed=payload.mark_counseling_completed,
            waiver_reason=payload.waiver_reason,
        )
    except UnauthorizedStageRoleError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)
        ) from exc
    except (CounselingGateError, InvalidTransitionError) as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc

    record_audit_event(
        db,
        actor=actor,
        action="PRESCRIPTION_STAGE_TRANSITION",
        entity_type="Prescription",
        entity_id=rx.id,
        previous_stage=result.previous_stage.value,
        next_stage=result.next_stage.value,
        details="Counseling waiver recorded" if result.waiver_recorded else None,
    )
    db.commit()
    db.refresh(rx)
    return rx


@router.get("/kpi", response_model=KpiSnapshot, tags=["KPI"])
def get_kpi_dashboard(
    db: Session = Depends(get_db),
    _: CurrentUser = Depends(get_current_user),
) -> KpiSnapshot:
    return compute_kpi_snapshot(db)


@router.get("/audit-logs", response_model=list[AuditLogResponse], tags=["Audit"])
def get_audit_logs(
    entity_id: Optional[str] = None,
    action: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    _: CurrentUser = Depends(require_roles(UserRole.ADMIN, UserRole.PHARMACIST)),
) -> list[AuditLog]:
    return list_audit_logs(db, entity_id=entity_id, action=action, limit=limit)