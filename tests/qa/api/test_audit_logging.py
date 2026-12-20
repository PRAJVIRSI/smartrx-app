import pytest


@pytest.mark.audit
def test_state_transition_creates_audit_entry(api_client, role_headers, created_rx):
    rx_id = created_rx["id"]
    transition_resp = api_client.post(
        f"/api/v1/prescriptions/{rx_id}/transition",
        json={"target_stage": "Verification"},
        headers=role_headers["PHARMACIST"],
    )
    assert transition_resp.status_code == 200
    resp = api_client.get(f"/api/v1/audit-logs?entity_id={rx_id}", headers=role_headers["ADMIN"])
    assert resp.status_code == 200
    entries = resp.json()
    assert len(entries) >= 1
    assert any(e["action"] == "PRESCRIPTION_STAGE_TRANSITION" for e in entries)