from __future__ import annotations
from typing import Optional
from sqlalchemy import desc, select
from sqlalchemy.orm import Session
from app.entities import AuditLog
from app.security import CurrentUser


def record_audit_event(
    db: Session,
    *,
    actor: CurrentUser,
    action: str,
    entity_type: str,
    entity_id: str,
    previous_stage: Optional[str] = None,
    next_stage: Optional[str] = None,
    details: Optional[str] = None,
) -> AuditLog:
    entry = AuditLog(
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role.value,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        previous_stage=previous_stage,
        next_stage=next_stage,
        details=details,
    )
    db.add(entry)
    return entry


def list_audit_logs(
    db: Session,
    *,
    entity_id: Optional[str] = None,
    action: Optional[str] = None,
    limit: int = 100,
) -> list[AuditLog]:
    stmt = select(AuditLog).order_by(desc(AuditLog.timestamp)).limit(min(max(limit, 1), 500))
    if entity_id:
        stmt = stmt.where(AuditLog.entity_id == entity_id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    return list(db.scalars(stmt).all())