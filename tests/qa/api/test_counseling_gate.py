import pytest


def _advance_to_counseling(api_client, role_headers, rx_id: str) -> None:
    plan = [
        ("Verification", "PHARMACIST"),
        ("Adjudication", "TECHNICIAN"),
        ("Fulfillment", "TECHNICIAN"),
        ("QualityCheck", "PHARMACIST"),
        ("Packaging", "TECHNICIAN"),
        ("Counseling", "PHARMACIST"),
    ]
    for stage, role in plan:
        resp = api_client.post(f"/api/v1/prescriptions/{rx_id}/transition", json={"target_stage": stage}, headers=role_headers[role])
        assert resp.status_code == 200, f"Setup transition to {stage} failed: {resp.text}"


@pytest.mark.counseling
def test_blocks_outbox_without_counseling_completion(api_client, role_headers, created_rx):
    rx_id = created_rx["id"]
    _advance_to_counseling(api_client, role_headers, rx_id)
    resp = api_client.post(f"/api/v1/prescriptions/{rx_id}/transition", json={"target_stage": "Outbox"}, headers=role_headers["PHARMACIST"])
    assert resp.status_code == 409
    assert "Counseling enforcement gate" in resp.text


@pytest.mark.counseling
def test_technician_cannot_authorize_counseling_waiver(api_client, role_headers, created_rx):
    rx_id = created_rx["id"]
    _advance_to_counseling(api_client, role_headers, rx_id)
    resp = api_client.post(
        f"/api/v1/prescriptions/{rx_id}/transition",
        json={"target_stage": "Outbox", "waiver_reason": "Patient refused counseling"},
        headers=role_headers["TECHNICIAN"],
    )
    assert resp.status_code == 403


@pytest.mark.counseling
def test_allows_outbox_after_pharmacist_counseling(api_client, role_headers, created_rx):
    rx_id = created_rx["id"]
    _advance_to_counseling(api_client, role_headers, rx_id)
    resp = api_client.post(
        f"/api/v1/prescriptions/{rx_id}/transition",
        json={"target_stage": "Outbox", "mark_counseling_completed": True},
        headers=role_headers["PHARMACIST"],
    )
    assert resp.status_code == 200
    assert resp.json()["stage"] == "Outbox"