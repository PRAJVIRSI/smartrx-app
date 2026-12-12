"""
Non-destructive Production Support & Post-Release Smoke Suite.
Designed to validate live deployment health, configuration boundaries,
and Test Data Factory integrity without mutating production databases.
"""
from __future__ import annotations

import os
import urllib.request

import pytest

from agent import verify_clinical_math_and_caps
from test_api_contract_and_schema import validate_dispense_request
from test_data_factory import build_boundary_matrix, build_dispense_payload, get_env_config


@pytest.mark.smoke
@pytest.mark.regression
def test_environment_safety_guardrails():
    """Ensures prod_smoke mode strictly disables destructive DB writes."""
    os.environ["QA_ENV"] = "prod_smoke"
    try:
        cfg = get_env_config()
        assert cfg.name == "prod_smoke"
        assert cfg.allow_db_writes is False
        assert cfg.app_url.startswith("https://")
    finally:
        os.environ.pop("QA_ENV", None)


@pytest.mark.smoke
@pytest.mark.regression
def test_factory_boundary_matrix_integrity():
    """Verifies boundary & equivalence data factory cases match clinical & contract rules."""
    for case_id, payload, expected in build_boundary_matrix():
        if not payload["patient_name"]:
            is_contract_valid, errors = validate_dispense_request(payload)
            assert is_contract_valid is False
            assert any(expected in err for err in errors)
            continue

        result = verify_clinical_math_and_caps(
            prescribed_quantity=payload["rx_quantity"],
            tx_quantity=payload["tx_quantity"],
            days_supply=payload["days_supply"],
        )
        if expected == "VALID":
            assert result["passed_deterministic_checks"] is True, (
                f"{case_id} unexpectedly failed: {result['issues']}"
            )
            assert result["issues"] == []
        else:
            assert result["passed_deterministic_checks"] is False, (
                f"{case_id} unexpectedly passed"
            )
            assert any(
                expected.lower() in issue.lower() for issue in result["issues"]
            ), f"{case_id} unexpected issues: {result['issues']}"


@pytest.mark.smoke
@pytest.mark.skipif(not os.environ.get("RUN_LIVE_SMOKE"), reason="RUN_LIVE_SMOKE not enabled")
def test_live_production_endpoint_health():
    """Non-destructive HTTP check for post-release production support sign-off."""
    payload = build_dispense_payload()
    assert payload["patient_name"].startswith("QA_TEST_")
    url = os.environ.get("APP_URL", "https://smartrxapp.streamlit.app/")
    req = urllib.request.Request(url, headers={"User-Agent": "SmartRx-QA-Smoke/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        assert resp.status == 200