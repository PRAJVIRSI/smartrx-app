import json
import os
import time
import uuid
from pathlib import Path
from typing import Dict, Generator
import httpx
import jwt
import pytest

BASE_URL = os.getenv("SMARTRX_API_URL", "http://localhost:8000")
JWT_SECRET = os.getenv("SMARTRX_JWT_SECRET", "change-me-in-production-use-strong-random-secret")
JWT_ALGORITHM = "HS256"
ROLES = ["ADMIN", "PHARMACIST", "TECHNICIAN", "CLERK"]


def mint_jwt(role: str, user_id: str = "test-user-01", expired: bool = False) -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "email": f"{user_id}@smartrx.local",
        "role": role,
        "exp": now - 60 if expired else now + 3600,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


@pytest.fixture(scope="session")
def sample_rx() -> Dict:
    return json.loads((Path(__file__).parent / "fixtures" / "sample_rx.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def role_headers() -> Dict[str, Dict[str, str]]:
    return {role: {"Authorization": f"Bearer {mint_jwt(role, user_id=f'{role.lower()}-01')}"} for role in ROLES}


@pytest.fixture(scope="session")
def expired_headers() -> Dict[str, str]:
    return {"Authorization": f"Bearer {mint_jwt('PHARMACIST', expired=True)}"}


@pytest.fixture()
def api_client() -> Generator[httpx.Client, None, None]:
    with httpx.Client(base_url=BASE_URL, timeout=15.0) as client:
        yield client


@pytest.fixture()
def created_rx(api_client: httpx.Client, role_headers: Dict, sample_rx: Dict) -> Dict:
    payload = dict(sample_rx)
    if "rx_number" in payload:
        payload["rx_number"] = f"{payload['rx_number']}-{uuid.uuid4().hex[:8]}"
    resp = api_client.post("/api/v1/prescriptions", json=payload, headers=role_headers["TECHNICIAN"])
    assert resp.status_code == 201, f"Failed to seed Rx: {resp.text}"
    return resp.json()