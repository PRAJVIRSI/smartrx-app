from __future__ import annotations
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.entities import InventoryItem, Prescription, WorkflowStage


class InventoryAlertDTO(BaseModel):
    id: str
    ndc_code: str
    medication_name: str
    strength: str
    quantity_on_hand: int
    reorder_threshold: int
    severity: str


class KpiSnapshot(BaseModel):
    total_prescriptions: int
    stage_counts: dict[str, int]
    urgent_count: int
    avg_cycle_time_minutes: float
    counseling_compliance_rate: float
    inventory_alerts: list[InventoryAlertDTO]


def compute_kpi_snapshot(db: Session) -> KpiSnapshot:
    prescriptions = list(db.scalars(select(Prescription)).all())
    inventory_items = list(db.scalars(select(InventoryItem)).all())

    stage_counts: dict[str, int] = {stage.value: 0 for stage in WorkflowStage}
    urgent_count = 0
    cycle_times: list[float] = []
    counseling_total_required = 0
    counseling_satisfied = 0

    for rx in prescriptions:
        stage_counts[rx.stage.value] = stage_counts.get(rx.stage.value, 0) + 1
        if rx.is_urgent and rx.stage != WorkflowStage.OUTBOX:
            urgent_count += 1
        if rx.completed_at and rx.created_at:
            delta_minutes = (rx.completed_at - rx.created_at).total_seconds() / 60.0
            if delta_minutes >= 0:
                cycle_times.append(delta_minutes)
        if rx.counseling_required and rx.stage == WorkflowStage.OUTBOX:
            counseling_total_required += 1
        if rx.counseling_completed or rx.counseling_waived_by:
            counseling_satisfied += 1

    avg_cycle = round(sum(cycle_times) / len(cycle_times), 1) if cycle_times else 0.0
    compliance_rate = (
        round((counseling_satisfied / counseling_total_required) * 100.0, 1)
        if counseling_total_required > 0
        else 100.0
    )

    alerts: list[InventoryAlertDTO] = []
    for item in inventory_items:
        severity = item.alert_severity
        if severity:
            alerts.append(
                InventoryAlertDTO(
                    id=item.id,
                    ndc_code=item.ndc_code,
                    medication_name=item.medication_name,
                    strength=item.strength,
                    quantity_on_hand=item.quantity_on_hand,
                    reorder_threshold=item.reorder_threshold,
                    severity=severity,
                )
            )

    alerts.sort(key=lambda a: (0 if a.severity == "critical" else 1, a.quantity_on_hand))

    return KpiSnapshot(
        total_prescriptions=len(prescriptions),
        stage_counts=stage_counts,
        urgent_count=urgent_count,
        avg_cycle_time_minutes=avg_cycle,
        counseling_compliance_rate=compliance_rate,
        inventory_alerts=alerts,
    )