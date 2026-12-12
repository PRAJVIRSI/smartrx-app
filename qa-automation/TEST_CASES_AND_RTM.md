# STLC Test Cases & Regulatory Traceability Matrix (RTM)

## 1. Requirements Traceability Matrix (RTM)

| Req ID | Business / Regulatory Rule | Test Level | Automated Suite | Release Tag |
|---|---|---|---|---|
| **REQ-01** | Dispensed quantity (`tx_quantity`) must never exceed prescribed quantity (`rx_quantity`). | White-Box Unit + BDD | `test_clinical_and_db.py` | `@regression` |
| **REQ-02** | Per-fill days supply must be `> 0` and `<= 100` days (provincial pharmacy dispensing cap). | Boundary Value Unit | `test_clinical_and_db.py`, `test_prod_smoke.py` | `@smoke` `@regression` |
| **REQ-03** | Every prescription intake payload must satisfy mandatory schema types before persistence. | API / Contract | `test_api_contract_and_schema.py` | `@smoke` `@regression` |
| **REQ-04** | Every dispense status transition must write an immutable audit record in PostgreSQL. | DB Integration | `test_clinical_and_db.py` | `@regression` |
| **REQ-05** | Clinical output must serialize cleanly to HL7 FHIR R4 `MedicationDispense` structure. | Contract / Interop | `test_clinical_and_db.py` | `@regression` |
| **REQ-06** | Post-release smoke checks must verify live availability without mutating production data. | Prod Support Smoke | `test_prod_smoke.py` | `@smoke` |

---

## 2. Detailed Manual & Automated Test Case Catalog

| TC ID | Scenario Title | Preconditions | Test Steps | Expected Result | Priority | Automation Status |
|---|---|---|---|---|---|---|
| **TC-001** | Valid 30-day maintenance dispensation | Valid Rx payload (`rx=30`, `tx=30`, `days=30`) | 1. Submit dispense payload.<br>2. Execute clinical math check.<br>3. Commit to PostgreSQL. | Validation returns `True`; `dispensations` row committed with `VERIFIED` status. | P1 - Critical | Automated |
| **TC-002** | Boundary: 100-day maximum supply accepted | Valid Rx (`rx=100`, `tx=100`, `days=100`) | 1. Submit payload at upper boundary (`days_supply=100`). | Validation returns `True`; accepted under 100-day regulatory cap. | P1 - Critical | Automated |
| **TC-003** | Boundary: 101-day supply rejected | Rx with `days_supply=101` | 1. Submit payload exceeding 100-day cap by 1 day. | Validation returns `False` with `100-day per-fill cap` error; zero DB rows written. | P1 - Critical | Automated |
| **TC-004** | Over-dispensing prevention (`tx > rx`) | Rx with `rx=30`, `tx=45` | 1. Attempt to dispense 45 units against 30 prescribed. | Rejected with `exceeds prescribed quantity`; transaction blocked. | P1 - Critical | Automated |
| **TC-005** | PostgreSQL audit trail persistence on status update | Existing dispensation ID in DB | 1. Create dispensation.<br>2. Update status.<br>3. Query `audit_logs` table. | Audit row exists with matching dispensation ID, action, and timestamp. | P1 - Critical | Automated (CI Postgres 16) |
| **TC-006** | Production support non-destructive smoke check | Live deployment at `smartrxapp.streamlit.app` | 1. Set `QA_ENV=prod_smoke`.<br>2. Verify DB write flag is `False`.<br>3. Execute HTTP 200 health check. | Endpoint responds `200 OK`; zero synthetic rows written to prod DB. | P2 - High | Automated |