import pytest


@pytest.mark.state_machine
def test_rx_starts_at_intake(created_rx):
    assert created_rx["stage"] == "Intake"


@pytest.mark.state_machine
def test_full_valid_8_stage_progression(api_client, role_headers, created_rx):
    rx_id = created_rx["id"]
    stage_progression = [
        ("Verification", "PHARMACIST", False),
        ("Adjudication", "TECHNICIAN", False),
        ("Fulfillment", "TECHNICIAN", False),
        ("QualityCheck", "PHARMACIST", False),
        ("Packaging", "TECHNICIAN", False),
        ("Counseling", "PHARMACIST", False),
        ("Outbox", "PHARMACIST", True),
    ]
    for next_stage, role, mark_counseling in stage_progression:
        body = {"target_stage": next_stage}
        if mark_counseling:
            body["mark_counseling_completed"] = True
        resp = api_client.post(f"/api/v1/prescriptions/{rx_id}/transition", json=body, headers=role_headers[role])
        assert resp.status_code == 200, f"Failed transitioning to {next_stage}: {resp.text}"
        assert resp.json()["stage"] == next_stage


@pytest.mark.state_machine
@pytest.mark.parametrize("invalid_target", ["Adjudication", "Fulfillment", "QualityCheck", "Packaging", "Counseling", "Outbox"])
def test_rejects_stage_skipping_from_intake(api_client, role_headers, created_rx, invalid_target):
    rx_id = created_rx["id"]
    resp = api_client.post(
        f"/api/v1/prescriptions/{rx_id}/transition",
        json={"target_stage": invalid_target},
        headers=role_headers["PHARMACIST"],
    )
    assert resp.status_code == 409