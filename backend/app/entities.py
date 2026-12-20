from __future__ import annotations
from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from uuid import uuid4
from sqlalchemy import Boolean, DateTime, Enum as SAEnum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class UserRole(str, Enum):
    ADMIN = "ADMIN"
    PHARMACIST = "PHARMACIST"
    TECHNICIAN = "TECHNICIAN"
    CLERK = "CLERK"


class WorkflowStage(str, Enum):
    INTAKE = "Intake"
    VERIFICATION = "Verification"
    ADJUDICATION = "Adjudication"
    FULFILLMENT = "Fulfillment"
    QUALITY_CHECK = "QualityCheck"
    PACKAGING = "Packaging"
    COUNSELING = "Counseling"
    OUTBOX = "Outbox"


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(SAEnum(UserRole), nullable=False, default=UserRole.TECHNICIAN)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InventoryItem(Base):
    __tablename__ = "inventory_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    ndc_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    medication_name: Mapped[str] = mapped_column(String(255), nullable=False)
    strength: Mapped[str] = mapped_column(String(64), nullable=False)
    quantity_on_hand: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reorder_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=15)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    @property
    def alert_severity(self) -> Optional[str]:
        if self.quantity_on_hand <= max(1, self.reorder_threshold // 3):
            return "critical"
        if self.quantity_on_hand <= self.reorder_threshold:
            return "low"
        return None


class Prescription(Base):
    __tablename__ = "prescriptions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    rx_number: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    patient_name: Mapped[str] = mapped_column(String(255), nullable=False)
    prescriber_name: Mapped[str] = mapped_column(String(255), nullable=False)
    medication_name: Mapped[str] = mapped_column(String(255), nullable=False)
    dosage: Mapped[str] = mapped_column(String(128), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    ndc_code: Mapped[Optional[str]] = mapped_column(
        String(32), ForeignKey("inventory_items.ndc_code"), nullable=True
    )
    stage: Mapped[WorkflowStage] = mapped_column(
        SAEnum(WorkflowStage), nullable=False, default=WorkflowStage.INTAKE, index=True
    )
    is_urgent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    counseling_required: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    counseling_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    counseling_waived_by: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id"), nullable=True
    )
    counseling_waiver_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    inventory_item: Mapped[Optional[InventoryItem]] = relationship("InventoryItem", lazy="joined")


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    actor_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    actor_email: Mapped[str] = mapped_column(String(255), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(32), nullable=False)
    action: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    previous_stage: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    next_stage: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)