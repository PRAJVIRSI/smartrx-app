# SmartRx

[![SmartRx QA Suite](https://github.com/PRAJVIRSI/smartrx-app/actions/workflows/qa-suite.yml/badge.svg)](https://github.com/PRAJVIRSI/smartrx-app/actions/workflows/qa-suite.yml)

Pharmacy data entry and data verification (DV) prototype and QA automation suite built with Python, Streamlit, FastAPI, Playwright, and PostgreSQL.

## Architecture

- **Streamlit UI (`app.py`, `Demo_Prescription.jpeg`):** Prescription intake, 1-click demo load, SIG translation, and verification workspace.
- **Gemini Vision Agent (`agent.py`):** Extracts prescription fields, runs vision auto-audit, and generates clinical triage briefs (`gemini-3.8-flash` primary with `gemini-3.5-flash-lite` fallback).
- **Validation API (`api/main.py`):** FastAPI service enforcing `X-API-Key` authentication (`401`) and clinical boundary/quantity rules (`422`).
- **Database & Audit Store (`db.py`):** Persists records in PostgreSQL (`patients`, `dispensations`, `verification_logs`) and builds draft HL7 FHIR R4 `MedicationDispense` payloads.
- **QA Automation Suite (`qa-automation/`):** Pytest, `pytest-bdd`, Playwright (`APIRequestContext`, `page.route()`, POM), and `axe-core` accessibility checks.

## Setup

Install dependencies into your environment:

```bash
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip install -r qa-automation/requirements-qa.txt
.\.venv\Scripts\python.exe -m pip install fastapi uvicorn pytest pytest-bdd playwright axe-playwright-python
.\.venv\Scripts\playwright install chromium
```

Set `GEMINI_API_KEY` and `DATABASE_URL` in `.streamlit/secrets.toml` or environment variables, then run:

```bash
streamlit run app.py
```

## Running Tests

```bash
pytest qa-automation/test_rx_fastapi.py -v
pytest qa-automation/test_resilience_and_a11y.py -v
```

## Notes

- Use sample or synthetic prescription images only.
- AI output and triage briefs assist review and do not replace clinical judgment.