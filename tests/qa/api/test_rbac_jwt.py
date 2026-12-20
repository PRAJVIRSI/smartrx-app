import pytest


@pytest.mark.rbac
def test_missing_jwt_returns_401(api_client):
    assert api_client.get("/api/v1/prescriptions").status_code == 401


@pytest.mark.rbac
def test_expired_jwt_returns_401(api_client, expired_headers):
    assert api_client.get("/api/v1/prescriptions", headers=expired_headers).status_code == 401


@pytest.mark.rbac
@pytest.mark.parametrize("unauthorized_role", ["TECHNICIAN", "CLERK"])
def test_non_pharmacist_cannot_access_audit_logs(api_client, role_headers, unauthorized_role):
    resp = api_client.get("/api/v1/audit-logs", headers=role_headers[unauthorized_role])
    assert resp.status_code == 403