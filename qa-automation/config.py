import os
from dataclasses import dataclass


@dataclass(frozen=True)
class QAConfig:
    env: str
    app_url: str
    api_base_url: str
    default_timeout_ms: int
    headless: bool


def load_config() -> QAConfig:
    env = os.environ.get("QA_ENV", "local").lower()
    app_url = os.environ.get("APP_URL", "http://localhost:8501")
    api_base_url = os.environ.get("API_BASE_URL", app_url)
    timeout_ms = int(os.environ.get("QA_TIMEOUT_MS", "15000"))
    headless = os.environ.get("QA_HEADLESS", "true").lower() in ("1", "true", "yes")
    return QAConfig(
        env=env,
        app_url=app_url,
        api_base_url=api_base_url,
        default_timeout_ms=timeout_ms,
        headless=headless,
    )


SAMPLE_VALID_DISPENSE_PAYLOAD = {
    "patient_name": "Jane Doe",
    "drug_name": "Atorvastatin 20 mg",
    "sig_translated": "Take 1 tablet by mouth once daily",
    "tx_quantity": 30.0,
    "days_supply": 30.0,
    "prescriber_name": "Dr. Smith",
    "date_service": "2026-12-11",
}