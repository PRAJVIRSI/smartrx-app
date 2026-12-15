# SmartRx Defect & Remediation Log

## DEF-001: API Allows Dispense Quantity (`tx_quantity`) Exceeding Prescribed Quantity
- **Severity:** Sev-2 (Critical) | **Status:** Resolved & Verified
- **Component:** FastAPI `/api/v1/prescriptions/validate` (`api/main.py`)
- **Steps to Reproduce:** Send `POST /api/v1/prescriptions/validate` with a valid `X-API-Key`, `prescribed_quantity: 60`, and `tx_quantity: 90`.
- **Expected:** Rejected with HTTP `422` because dispensed quantity cannot exceed prescribed quantity.
- **Actual (Before Fix):** Accepted when `days_supply <= 100`.
- **Resolution:** Enforced cross-field validation in `api/main.py` and added boundary coverage in `qa-automation/test_rx_fastapi.py`.

## DEF-002: Unhandled UI Freeze on Malformed JSON or HTTP 500 Response
- **Severity:** Sev-2 (Critical) | **Status:** Resolved & Verified
- **Component:** Browser Verification Harness (`qa-automation/test_resilience_and_a11y.py`)
- **Steps to Reproduce:** Intercept `/mock-api/parse` via `page.route()` and return HTTP `500` or invalid JSON (`{not-valid-json:::broken`).
- **Expected:** Display a clear error message with retry/manual-entry guidance.
- **Actual (Before Fix):** Uncaught `JSON.parse()` exception left status stuck on `"Parsing prescription..."`.
- **Resolution:** Added `resp.ok` checks, `try/catch` error handling, and `aria-live="polite"` status updates, verified by `test_route_injection_500_timeout_and_malformed_json`.

## DEF-003: Relative `fetch()` Fails on `about:blank` in Test Harness
- **Severity:** Sev-3 (Major) | **Status:** Resolved & Verified
- **Component:** `qa-automation/test_resilience_and_a11y.py`
- **Steps to Reproduce:** Render test HTML with `page.set_content()` and call `fetch("/mock-api/parse")`.
- **Expected:** Route handler intercepts `/mock-api/parse` cleanly.
- **Actual (Before Fix):** `about:blank` origin prevented deterministic route matching and timed out.
- **Resolution:** Served the harness over `http://127.0.0.1:8012/rx-harness` via `page.route()`, bringing runtime down to ~2s.