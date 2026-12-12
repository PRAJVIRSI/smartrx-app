"""
Deterministic Test Data Factory & Environment Configuration.
Demonstrates Test Data Management (TDM) best practices:
- Synthetic, non-PHI payloads with explicit QA prefixes for safe cleanup
- Boundary value & equivalence partitioning builders
- Environment-aware configuration (local, ci, prod_smoke)
"""
from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from datetime import date
from typing import Any


@dataclass(frozen=True)
class EnvironmentConfig:
    name: str
    app_url: str
    db_url: str | None
    allow_db_writes: bool


def get_env_config() -> EnvironmentConfig:
    env = os.environ.get("QA_ENV", "ci").strip().lower()
    if env == "prod_smoke":
        return EnvironmentConfig(
            name="prod_smoke",
            app_url=os.environ.get("APP_URL", "https://smartrxapp.streamlit.app/"),
            db_url=None,
            allow_db_writes=False,
        )
    return EnvironmentConfig(
        name=env,
        app_url=os.environ.get("APP_URL", "http://localhost:8501"),
        db_url=os.environ.get("DATABASE_URL"),
        allow_db_writes=bool(os.environ.get("DATABASE_URL")),
    )


def build_dispense_payload(
    *,
    patient_name: str | None = None,
    drug_name: str = "Atorvastatin 20mg Tablet",
    rx_quantity: float = 30.0,
    tx_quantity: float = 30.0,
    days_supply: float = 30.0,
    date_service: str | None = None,
    status: str = "VERIFIED",
) -> dict[str, Any]:
    """Builds a clean, traceable synthetic payload tagged with QA_TEST_ prefix."""
    tag = uuid.uuid4().hex[:8].upper()
    return {
        "patient_name": patient_name if patient_name is not None else f"QA_TEST_PATIENT_{tag}",
        "drug_name": drug_name,
        "rx_quantity": rx_quantity,
        "tx_quantity": tx_quantity,
        "days_supply": days_supply,
        "date_service": date_service or date.today().isoformat(),
        "status": status,
    }


def build_boundary_matrix() -> list[tuple[str, dict[str, Any], str]]:
    """Equivalence partitions & boundary values for clinical/regulatory rules."""
    return [
        ("BVA_MAX_DAYS_100_PASS", build_dispense_payload(days_supply=100.0), "VALID"),
        ("BVA_OVER_MAX_DAYS_101_FAIL", build_dispense_payload(days_supply=101.0), "100-day"),
        ("BVA_ZERO_DAYS_FAIL", build_dispense_payload(days_supply=0.0), "Days supply"),
        ("BVA_OVER_DISPENSE_FAIL", build_dispense_payload(rx_quantity=30.0, tx_quantity=30.5), "exceeds"),
        ("NEG_MISSING_PATIENT", build_dispense_payload(patient_name=""), "patient_name"),
    ]