# SmartRx QA Test Plan

## 1. Objective & Scope
Verify data sanitization, deterministic clinical business rules, REST API payload validation, database/audit persistence, resilience under network faults, and accessibility compliance across releases.

## 2. Test Layers & Suites
- **Unit & Rule Boundary (`test_clinical_and_db.py`):** Tests numeric/token parsing (`extract_numeric_str`, `clean_empty_str`), clinical limits (100-day supply cap, `Tx Qty <= Prescribed Qty`), and HL7 FHIR payload generation.
- **API & Contract Validation (`test_api_contract_and_schema.py` & `test_rx_fastapi.py`):** Validates required fields, positive numeric bounds, 100-day supply cap, `X-API-Key` authentication (`401`), schema keys, and malformed/boundary payloads (`422`).
- **Database & Audit Trail (`test_postgres_dispensation_and_audit_trail`):** Verifies dispensation record creation, status transitions, and audit log entries when `DATABASE_URL` is configured (`@db`).
- **UI Resilience & Accessibility (`test_resilience_and_a11y.py`):** Uses Playwright `page.route()` to inject HTTP `500`, network `timedout` aborts, and malformed JSON responses, plus runs WCAG accessibility checks (`axe-core` with DOM fallback).
- **End-to-End UI & BDD (`test_rx_ui_playwright.py` + `features/rx_entry_workflow.feature`):** Validates browser navigation, form submission blocking, and error messaging using Page Object Model (`DataEntryPage`) and Playwright (`@e2e`, `@regression`).

## 3. Environment & Test Data Strategy
- Configuration is centralized in `qa-automation/config.py` via environment variables (`QA_ENV`, `APP_URL`, `API_BASE_URL`, `QA_TIMEOUT_MS`, `QA_HEADLESS`).
- Tests use deterministic synthetic fixtures, `Demo_Prescription.jpeg`, and parameterized boundary/negative datasets rather than hardcoded mutable production data.

## 4. Defect Triage & Release Gate
- Any failed assertion in CI blocks release readiness.
- Failures are triaged into: (a) application/validation defect, (b) test data/environment mismatch, or (c) locator/timing issue in test automation.