# QE Engineering Playbook & Onboarding Standards

This playbook defines the quality engineering standards used in `smartrx-app` to onboard junior QEs, maintain release stability, and enforce shift-left testing across Agile sprints.

## 1. Test Pyramid & Release Execution Strategy
- **Unit & Boundary Layer (< 2s):** Pure Python assertions on business rules, regex parsers, and clinical calculations (`test_clinical_and_db.py`). Runs on every commit.
- **Contract & Schema Layer (< 2s):** Strict payload validation and HL7 FHIR serialization checks (`test_api_contract_and_schema.py`). Prevents breaking upstream/downstream interfaces.
- **Database Integration Layer (< 5s):** Real PostgreSQL 16 container in GitHub Actions verifying transactional integrity and audit logging.
- **BDD & E2E Layer:** Gherkin `.feature` files (`pytest-bdd`) paired with Playwright Page Object Models (`pages/`) for user acceptance testing.
- **Production Support Smoke (`@smoke`):** Non-destructive checks (`test_prod_smoke.py`) run immediately after release deployment.

## 2. Automation Standards for Junior QEs
1. **Never hardcode raw test data inside test functions:** Always use `test_data_factory.py` with `QA_TEST_` prefixes so test data is traceable and isolated.
2. **Keep locators inside Page Objects (`pages/`):** Test files assert business outcomes, never raw CSS/XPath selectors.
3. **One logical assertion group per test:** Every failure message must clearly state *what* rule broke and *why* (no bare `assert False`).
4. **No `time.sleep()` in UI tests:** Use Playwright auto-waiting assertions (`expect(locator).to_be_visible()`).

## 3. Defect Triage & Severity Matrix (Agile / Jira Workflow)
- **Sev-1 (Blocker):** Data corruption, missing audit log, over-dispensing bypass, or production outage. *Blocks release immediately.*
- **Sev-2 (Critical):** Valid transaction rejected or schema contract failure on primary workflow. *Must fix before sprint sign-off.*
- **Sev-3 (Major):** Non-blocking UI misalignment or edge-case warning message text defect. *Scheduled in next sprint.*
- **Sev-4 (Minor):** Cosmetic copy or minor formatting issue.

## 4. Pull Request Review Checklist (Mentoring Gate)
- [ ] New feature includes both positive path and boundary/negative test cases.
- [ ] Traceability ID (`REQ-XX`) updated in `TEST_CASES_AND_RTM.md`.
- [ ] All tests pass locally and in GitHub Actions CI (`junit-qa.xml` artifact generated).