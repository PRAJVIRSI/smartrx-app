import pytest


@pytest.mark.kpi
def test_kpi_summary_reflects_stage_counts(api_client, role_headers, created_rx):
    resp = api_client.get("/api/v1/kpi", headers=role_headers["PHARMACIST"])
    assert resp.status_code == 200
    data = resp.json()
    assert "stage_counts" in data
    assert "avg_cycle_time_minutes" in data
    assert data["stage_counts"]["Intake"] >= 1


@pytest.mark.kpi
def test_kpi_inventory_alerts(api_client, role_headers):
    resp = api_client.get("/api/v1/kpi", headers=role_headers["PHARMACIST"])
    assert resp.status_code == 200
    assert isinstance(resp.json()["inventory_alerts"], list)