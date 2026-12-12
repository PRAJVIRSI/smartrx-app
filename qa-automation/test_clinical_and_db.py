import os
import sys
from pathlib import Path
import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from agent import (
    clean_empty_str,
    extract_numeric_str,
    generate_fhir_medication_dispense,
    verify_clinical_math_and_caps,
)


@pytest.mark.parametrize(
    "raw_val,expected",
    [
        ("20 tablets", "20"),
        ("10 days", "10"),
        ("2.5 mL", "2.5"),
        ("None", ""),
        ("N/A", ""),
        ("", ""),
    ],
)
def test_extract_numeric_str_and_empty_tokens(raw_val, expected):
    assert extract_numeric_str(raw_val) == expected
    if raw_val in ("None", "N/A", ""):
        assert clean_empty_str(raw_val) == ""


def test_clinical_math_valid_30_day_fill():
    result = verify_clinical_math_and_caps(
        prescribed_quantity=90.0,
        tx_quantity=30.0,
        days_supply=30.0,
        sig_shorthand="1 tab po daily",
    )
    assert result["passed_deterministic_checks"] is True
    assert result["average_daily_units"] == 1.0
    assert result["issues"] == []


@pytest.mark.parametrize(
    "p_qty,tx_qty,days_supply,expected_fragment",
    [
        (30.0, 30.0, 101.0, "100-day per-fill cap"),
        (30.0, 30.0, 0.0, "Days supply must be > 0"),
        (30.0, 45.0, 30.0, "exceeds prescribed quantity"),
        (0.0, 10.0, 10.0, "Prescribed quantity must be > 0"),
    ],
)
def test_clinical_math_boundary_and_negative_cases(p_qty, tx_qty, days_supply, expected_fragment):
    result = verify_clinical_math_and_caps(
        prescribed_quantity=p_qty,
        tx_quantity=tx_qty,
        days_supply=days_supply,
    )
    assert result["passed_deterministic_checks"] is False
    assert any(expected_fragment in issue for issue in result["issues"])


def test_fhir_medication_dispense_structure():
    fhir = generate_fhir_medication_dispense(
        patient_name="Jane Doe",
        drug_name="Atorvastatin 20 mg",
        sig_translated="Take 1 tablet by mouth once daily",
        tx_quantity=30.0,
        days_supply=30.0,
        prescriber_name="Dr. Smith",
        date_service="2026-12-11",
    )
    assert fhir["resourceType"] == "MedicationDispense"
    assert fhir["subject"]["display"] == "Jane Doe"
    assert fhir["quantity"]["value"] == 30.0
    assert fhir["daysSupply"]["value"] == 30.0
    assert fhir["whenHandedOver"] == "2026-12-11"


@pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="DATABASE_URL not set")
def test_postgres_dispensation_and_audit_trail():
    from db import (
        create_dispensation,
        get_patient_medication_history,
        get_recent_audit_rows,
        init_db,
        update_dispensation_status,
    )

    init_db()
    disp_id = create_dispensation(
        patient_dict={
            "name": "QA Smoke Patient",
            "dob": "1990-01-01",
            "gender": "F",
            "address": "100 King St W, Toronto",
        },
        rx_data={
            "prescriber": {"doctor_name": "Dr. Test", "cpso_number": "99999"},
            "drug_name": "Metformin 500 mg",
            "sig_shorthand": "1 tab bid",
            "sig_translated": "Take 1 tablet by mouth twice daily",
            "prescribed_quantity": "60",
            "refills": "2",
            "tx_quantity": "30",
            "days_supply": "30",
            "total_prescribed_qty": "180",
            "refills_remaining": "2",
            "qty_remaining": "150",
        },
        status="QUEUED_FOR_DV",
    )
    assert isinstance(disp_id, int) and disp_id > 0

    history = get_patient_medication_history("QA Smoke Patient", "Metformin")
    assert any(row["dispensation_id"] == disp_id for row in history)

    update_dispensation_status(
        dispensation_id=disp_id,
        new_status="RETURNED_TO_ENTRY",
        action_type="DECLINED",
        flagged_fields=["days_supply"],
        notes="Automated QA decline check",
    )
    logs = get_recent_audit_rows(limit=10)
    matched = [row for row in logs if row["dispensation_id"] == disp_id and row["action_type"] == "DECLINED"]
    assert len(matched) == 1
    assert matched[0]["rx_status"] == "RETURNED_TO_ENTRY"
    assert "days_supply" in matched[0]["flagged_fields_json"]