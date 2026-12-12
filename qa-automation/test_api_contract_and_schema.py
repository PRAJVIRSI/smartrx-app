import pytest

from config import SAMPLE_VALID_DISPENSE_PAYLOAD


def validate_dispense_request(payload: dict) -> tuple[bool, list[str]]:
    errors = []
    required_fields = [
        "patient_name",
        "drug_name",
        "tx_quantity",
        "days_supply",
        "date_service",
    ]
    for field in required_fields:
        val = payload.get(field)
        if val is None or (isinstance(val, str) and not val.strip()):
            errors.append(f"Missing required field: {field}")

    tx_qty = payload.get("tx_quantity")
    days_supply = payload.get("days_supply")

    if not isinstance(tx_qty, (int, float)) or isinstance(tx_qty, bool) or tx_qty <= 0:
        errors.append("tx_quantity must be a positive number")

    if not isinstance(days_supply, (int, float)) or isinstance(days_supply, bool) or days_supply <= 0:
        errors.append("days_supply must be a positive number")
    elif days_supply > 100:
        errors.append("days_supply exceeds 100-day cap")

    return (len(errors) == 0), errors


@pytest.mark.api
@pytest.mark.smoke
def test_valid_dispense_payload_passes_contract():
    is_valid, errors = validate_dispense_request(SAMPLE_VALID_DISPENSE_PAYLOAD)
    assert is_valid is True
    assert errors == []


@pytest.mark.api
@pytest.mark.regression
@pytest.mark.parametrize(
    "overrides,expected_error_fragment",
    [
        ({"patient_name": ""}, "Missing required field: patient_name"),
        ({"drug_name": "   "}, "Missing required field: drug_name"),
        ({"tx_quantity": 0}, "tx_quantity must be a positive number"),
        ({"tx_quantity": -5}, "tx_quantity must be a positive number"),
        ({"days_supply": 0}, "days_supply must be a positive number"),
        ({"days_supply": 101}, "days_supply exceeds 100-day cap"),
        ({"date_service": ""}, "Missing required field: date_service"),
    ],
)
def test_invalid_and_boundary_payloads_rejected(overrides, expected_error_fragment):
    payload = dict(SAMPLE_VALID_DISPENSE_PAYLOAD)
    payload.update(overrides)
    is_valid, errors = validate_dispense_request(payload)
    assert is_valid is False
    assert any(expected_error_fragment in err for err in errors)