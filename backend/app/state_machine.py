from __future__ import annotations
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, Set
from app.entities import Prescription, UserRole, WorkflowStage


class InvalidTransitionError(ValueError):
    """Raised when a workflow stage transition violates state machine rules."""


class CounselingGateError(InvalidTransitionError):
    """Raised when moving to Outbox without satisfying counseling enforcement."""


class UnauthorizedStageRoleError(PermissionError):
    """Raised when the acting user role cannot perform the target transition."""


ALLOWED_TRANSITIONS: Dict[WorkflowStage, Set[WorkflowStage]] = {
    WorkflowStage.INTAKE: {WorkflowStage.VERIFICATION},
    WorkflowStage.VERIFICATION: {WorkflowStage.ADJUDICATION, WorkflowStage.INTAKE},
    WorkflowStage.ADJUDICATION: {WorkflowStage.FULFILLMENT, WorkflowStage.VERIFICATION},
    WorkflowStage.FULFILLMENT: {WorkflowStage.QUALITY_CHECK, WorkflowStage.ADJUDICATION},
    WorkflowStage.QUALITY_CHECK: {WorkflowStage.PACKAGING, WorkflowStage.FULFILLMENT},
    WorkflowStage.PACKAGING: {WorkflowStage.COUNSELING, WorkflowStage.OUTBOX},
    WorkflowStage.COUNSELING: {WorkflowStage.OUTBOX},
    WorkflowStage.OUTBOX: set(),
}

STAGE_ROLE_PERMISSIONS: Dict[WorkflowStage, Set[UserRole]] = {
    WorkflowStage.INTAKE: {UserRole.ADMIN, UserRole.PHARMACIST, UserRole.TECHNICIAN, UserRole.CLERK},
    WorkflowStage.VERIFICATION: {UserRole.ADMIN, UserRole.PHARMACIST},
    WorkflowStage.ADJUDICATION: {UserRole.ADMIN, UserRole.PHARMACIST, UserRole.TECHNICIAN},
    WorkflowStage.FULFILLMENT: {UserRole.ADMIN, UserRole.PHARMACIST, UserRole.TECHNICIAN},
    WorkflowStage.QUALITY_CHECK: {UserRole.ADMIN, UserRole.PHARMACIST},
    WorkflowStage.PACKAGING: {UserRole.ADMIN, UserRole.PHARMACIST, UserRole.TECHNICIAN},
    WorkflowStage.COUNSELING: {UserRole.ADMIN, UserRole.PHARMACIST},
    WorkflowStage.OUTBOX: {UserRole.ADMIN, UserRole.PHARMACIST, UserRole.TECHNICIAN, UserRole.CLERK},
}


@dataclass(frozen=True)
class TransitionResult:
    previous_stage: WorkflowStage
    next_stage: WorkflowStage
    waiver_recorded: bool = False


def can_enter_outbox(rx: Prescription) -> bool:
    if not rx.counseling_required:
        return True
    if rx.counseling_completed:
        return True
    if rx.counseling_waived_by and rx.counseling_waiver_reason:
        return True
    return False


def transition_prescription(
    rx: Prescription,
    target_stage: WorkflowStage,
    actor_id: str,
    actor_role: UserRole,
    *,
    mark_counseling_completed: bool = False,
    waiver_reason: str | None = None,
) -> TransitionResult:
    current_stage = rx.stage
    if target_stage not in ALLOWED_TRANSITIONS[current_stage]:
        raise InvalidTransitionError(
            f"Invalid transition from '{current_stage.value}' to '{target_stage.value}'."
        )

    if actor_role not in STAGE_ROLE_PERMISSIONS[target_stage]:
        raise UnauthorizedStageRoleError(
            f"Role '{actor_role.value}' cannot move prescription to '{target_stage.value}'."
        )

    waiver_recorded = False
    if mark_counseling_completed and actor_role in {UserRole.PHARMACIST, UserRole.ADMIN}:
        rx.counseling_completed = True
    if waiver_reason:
        if actor_role not in {UserRole.PHARMACIST, UserRole.ADMIN}:
            raise UnauthorizedStageRoleError(
                f"Role '{actor_role.value}' cannot authorize a counseling waiver."
            )
        rx.counseling_waived_by = actor_id
        rx.counseling_waiver_reason = waiver_reason.strip()
        waiver_recorded = True

    if target_stage == WorkflowStage.OUTBOX and not can_enter_outbox(rx):
        raise CounselingGateError(
            "Counseling enforcement gate blocked transition to Outbox. "
            "Complete patient counseling or record a pharmacist-signed waiver first."
        )

    rx.stage = target_stage
    if target_stage == WorkflowStage.OUTBOX:
        rx.completed_at = datetime.now(timezone.utc)

    return TransitionResult(
        previous_stage=current_stage,
        next_stage=target_stage,
        waiver_recorded=waiver_recorded,
    )