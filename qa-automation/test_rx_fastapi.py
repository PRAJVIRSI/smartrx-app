import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request
import pytest
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
API_HOST = "127.0.0.1"
API_PORT = 8011
BASE_URL = f"http://{API_HOST}:{API_PORT}"
API_KEY = "smartrx-qa-dev-key"


def _wait_for_health(url: str, proc: subprocess.Popen, timeout_s: float = 15.0) -> None:
    deadline = time.time() + timeout_s
    last_err = None
    while time.time() < deadline:
        if proc.poll() is not None:
            err_out = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
            raise RuntimeError(f"uvicorn exited early with code {proc.returncode}:\n{err_out}")

        try:
            with socket.create_connection((API_HOST, API_PORT), timeout=0.5):
                with urllib.request.urlopen(f"{url}/health", timeout=1.5) as resp:
                    if resp.status == 200:
                        return
        except Exception as exc:
            last_err = exc
            time.sleep(0.25)

    err_out = ""
    if proc.poll() is None:
        proc.terminate()
    if proc.stderr:
        err_out = proc.stderr.read().decode("utf-8", errors="replace")
    raise RuntimeError(
        f"FastAPI server did not become healthy at {url} within {timeout_s}s: {last_err}\n{err_out}"
    )


@pytest.fixture(scope="module")
def api_server():
    env = os.environ.copy()
    env["SMARTRX_API_KEY"] = API_KEY
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "api.main:app",
            "--host",
            API_HOST,
            "--port",
            str(API_PORT),
        ],
        cwd=str(REPO_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        _wait_for_health(BASE_URL, proc)
        yield BASE_URL
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=5)


@pytest.fixture
def api_context(api_server):
    with sync_playwright() as p:
        ctx = p.request.new_context(base_url=api_server)
        yield ctx
        ctx.dispose()


def _valid_rx_payload() -> dict:
    return {
        "patient_name": "Alex Morgan",
        "drug_name": "Atorvastatin 20 mg Oral Tablet",
        "sig_shorthand": "1 tab po bid",
        "sig_translated": "Take 1 tablet by mouth twice daily",
        "prescribed_quantity": 60,
        "tx_quantity": 60,
        "days_supply": 30,
        "total_prescribed_qty": 180,
        "prescriber": {
            "doctor_name": "Dr. Jordan Patel, MD",
            "cpso_number": "98412",
            "phone": "416-555-0148",
            "clinic_address": "450 Queen St W, Toronto, ON M5V 2A9",
            "fax": "416-555-0192",
        },
    }


def test_health_endpoint_contract(api_context):
    resp = api_context.get("/health")
    assert resp.status == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "smartrx-api"
    assert isinstance(body["max_days_supply"], int)


def test_valid_prescription_200_and_schema(api_context):
    resp = api_context.post(
        "/api/v1/prescriptions/validate",
        headers={"X-API-Key": API_KEY},
        data=_valid_rx_payload(),
    )
    assert resp.status == 200
    body = resp.json()
    expected_keys = {
        "status",
        "validated",
        "patient_name",
        "drug_name",
        "days_supply",
        "tx_quantity",
        "prescribed_quantity",
    }
    assert set(body.keys()) == expected_keys
    assert body["validated"] is True
    assert body["status"] == "ELIGIBLE_FOR_DV"
    assert body["patient_name"] == "Alex Morgan"


def test_missing_or_invalid_api_key_returns_401(api_context):
    no_key_resp = api_context.post(
        "/api/v1/prescriptions/validate",
        data=_valid_rx_payload(),
    )
    assert no_key_resp.status == 401

    bad_key_resp = api_context.post(
        "/api/v1/prescriptions/validate",
        headers={"X-API-Key": "wrong-key"},
        data=_valid_rx_payload(),
    )
    assert bad_key_resp.status == 401


@pytest.mark.parametrize(
    "mutator",
    [
        lambda d: d.update({"days_supply": 101}),          # Exceeds 100-day cap
        lambda d: d.update({"tx_quantity": 90}),           # Exceeds prescribed_quantity (60)
        lambda d: d.update({"prescribed_quantity": 0}),    # Non-positive quantity
        lambda d: d.pop("drug_name"),                      # Missing required field
    ],
)
def test_invalid_payloads_return_422(api_context, mutator):
    payload = _valid_rx_payload()
    mutator(payload)
    resp = api_context.post(
        "/api/v1/prescriptions/validate",
        headers={"X-API-Key": API_KEY},
        data=payload,
    )
    assert resp.status == 422