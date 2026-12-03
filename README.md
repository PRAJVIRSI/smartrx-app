# SmartRx

Pharmacy data entry and data verification (DV) prototype built with Python, Streamlit, and PostgreSQL.

## Overview

- **Data Entry (`app.py`):** Upload a prescription image, extract fields into the form, translate SIG shorthand into label text, and validate quantities and the 100-day supply cap before queueing.
- **Data Verification (`app.py`, `agent.py`):** Review entered fields next to the source image, run deterministic math/cap checks and patient fill history lookups, generate a triage brief, run vision auto-audit, and accept or return items with flagged fields and notes.
- **Database & Audit Log (`db.py`):** Persists records in PostgreSQL (`patients`, `dispensations`, `verification_logs`) and generates draft HL7 FHIR R4 `MedicationDispense` payloads.

## Tech Stack

- Python, Streamlit, Pillow
- `google-genai` (`gemini-3.8-flash` primary, `gemini-3.5-flash-lite` fallback on transient errors/rate limits)
- PostgreSQL with `psycopg`

## Setup

```
pip install streamlit pillow psycopg[binary] google-genai

```

Add `GEMINI_API_KEY` and `DATABASE_URL` to `.streamlit/secrets.toml` or your environment variables, then run:

```
streamlit run app.py

```

## Notes

- Use sample or synthetic prescription images only.
- AI output and triage briefs are meant to assist review, not replace clinical judgment.