# SmartRx QA Test Plan

## 1. Objective & Scope
Verify data sanitization, deterministic business rules, payload validation, database/audit persistence, and end-to-end UI error handling across releases.

## 2. Test Layers & Markers
- **Unit & Rule Boundary (`test_clinical_and_db.py`):** Tests numeric/token parsing (`extract_numeric_str`, `clean_empty_str`), clinical limits (100-day supply cap, `Tx Qty <= Prescribed Qty`), and HL7 FHIR payload generation.
- **API / Payload Contract (`test_api_contract_and_schema.py`):** Validates required fields, positive numeric bounds, cap limits, and malformed/empty values (`@smoke`, `@regression`, `@api`).
- **Database & Audit Trail (`test_postgres_dispensation_and_audit_trail`):** Verifies dispensation record creation, status transitions, and audit log entries when `DATABASE_URL` is configured (`@db`).
- **End-to-End UI & BDD (`test_rx_ui_playwright.py` + `features/rx_entry_workflow.feature`):** Validates browser navigation, form submission blocking, and error messaging using Page Object Model (`DataEntryPage`) and Playwright (`@e2e`, `@regression`).

## 3. Environment & Test Data Strategy
- Configuration is centralized in `qa-automation/config.py` via environment variables (`QA_ENV`, `APP_URL`, `API_BASE_URL`, `QA_TIMEOUT_MS`, `QA_HEADLESS`).
- Tests use deterministic synthetic fixtures and parameterized boundary/negative datasets rather than hardcoded mutable production data.

## 4. Defect Triage & Release Gate
- Any failed assertion in CI blocks release readiness.
- Failures are triaged into: (a) application/validation defect, (b) test data/environment mismatch, or (c) locator/timing issue in test automation.