# SmartRx v2.0.1

An **AI-automated Pharmacy Workflow Console** and **Voice/Agent Orchestration System**, modeled on real-world Ontario community pharmacy operations—built with **React 18 (TypeScript)**, **FastAPI (Python 3.12)**, **PostgreSQL 16**, **HL7 FHIR R4 / JSON Schema validation**, **Gemini API (`/api/agent`)**, and automated **Playwright + pytest** verification suites.

**[Launch Live Demo ->](https://smartrx-one.vercel.app)**  
`https://smartrx-one.vercel.app`

> **Legacy Notice:** The original Streamlit v1 prototype (`https://smartrxapp.streamlit.app`) has been retired. The root `app.py` serves a lightweight redirect card pointing visitors from older links directly to SmartRx v2.0.1 on Vercel.

## Automation Highlights
- **Guardrailed AI Agent Routing (`/api/agent`):** Serverless Gemini integration with retry/backoff, model fallback, and role-based scope boundaries that automate Pharmacy Assistant intake tasks while escalating pharmacist-only clinical decisions, dosing/interaction questions, and verbal prescriptions.
- **Hands-Free Voice Automation (`SmartRxVoiceAgentBar`):** Wake-word detection, browser voice locking, echo filtering, and `sessionStorage` persistence across stage transitions.
- **Automated Intake & Validation Pipelines:** Direct stage routing from dashboard rows, second-pass OCR/verification gates with audit logs, and strict `groundTruth` + HL7 FHIR R4 / JSON Schema checks to prevent prescriber-to-patient data bleed.
- **Regression & CI Verification:** Automated Playwright E2E checks (`tests/qa/e2e/`) and pytest API/RBAC/state-machine suites (`tests/qa/api/`) wired into GitHub Actions.

## Why I Built This
Having worked in Toronto community pharmacy operations, I built SmartRx v2.0.1 to replace manual queue friction—from promise-time intake and OHIP/HCN checks to audit-ready handoffs—while respecting Ontario **Pharmacy Assistant vs. Pharmacist (RPh)** scope limits inside an automated workflow.

## Key Features
- **End-to-End Role-Based Workflow:** Multi-stage queue spanning *Intake -> Data Entry -> Adjudication (with Clear Adjudication gate & optional note/intervention code) -> Data Verification -> Clinical Verification -> Filling -> Product Check -> Pickup -> Counselling -> Audit*.
- **Direct Stage Routing:** Dashboard rows and matrix links route straight to each prescription's active workflow stage instead of resetting to Intake.
- **Second-Pass OCR & Clinical Verification:** Independent verification gate with audit logging to prevent unreviewed prescriptions or stale-state approvals from advancing.
- **Live AI Voice Assistant (`SmartRxVoiceAgentBar`):** Hands-free wake-word detection, browser voice locking, echo filtering, and `sessionStorage` persistence across stage navigation.
- **Serverless AI Agent with RPh Scope Guardrails (`/api/agent`):** Handles Pharmacy Assistant stages while blocking and escalating pharmacist-only clinical stages, dosing/interaction advice, and verbal prescriptions to a licensed Pharmacist, with retry/backoff and Gemini model fallback.
- **Data-Integrity & Schema Validation:** Maps OHIP/HCN and optional fields strictly from prescription `groundTruth`, prevents prescriber addresses from overwriting patient records, and validates HL7 FHIR R4 payloads and JSON schemas.
- **Automated QA & CI:**
  - **Playwright E2E (`tests/qa/e2e/`):** Verifies role selection, console rendering, and Intake stage visibility in Chromium.
  - **pytest API Suite (`tests/qa/api/`):** Covers RBAC/JWT (`test_rbac_jwt.py`), state machine rules (`test_state_machine.py`), counselling gates (`test_counseling_gate.py`), KPI metrics (`test_kpi_metrics.py`), and audit logging (`test_audit_logging.py`).
  - **GitHub Actions:** Runs automated checks on push/PR (see `.github/workflows/`) and keeps the legacy Streamlit v1 redirect responsive.

## Architecture Overview
~~~bash
Browser (React 18 + TS + Tailwind CSS + Web Speech API)
   ├── Workflow Console & Stage Routing (Intake -> Audit)
   ├── SmartRxVoiceAgentBar (Wake Word, Echo Filter, sessionStorage Persistence)
   └── POST /api/agent (Vercel Serverless)
           ├── Gemini Model Fallback Chain + Retry/Backoff
           └── RPh-Only Scope Guardrails (Blocks Verification / Counselling)
~~~

## Tech Stack
- **Frontend:** React 18, TypeScript, Tailwind CSS, Vite (hosted on Vercel)
- **Voice & AI:** Web Speech API (`SpeechRecognition` / `SpeechSynthesis`), Gemini API via serverless `/api/agent`
- **Backend & Data:** FastAPI, Python 3.12, PostgreSQL 16, HL7 FHIR R4 / JSON Schema validation
- **QA & Automation:** Playwright, pytest, pytest-bdd, GitHub Actions

## Local Setup

### Backend
~~~bash
cp .env.example .env
cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
~~~

### Frontend
~~~bash
cd frontend
npm install
npm run dev
~~~

### Production Build Check
~~~bash
npm --prefix frontend run build
~~~

### Run QA Suites
~~~bash
# End-to-end UI tests (Playwright)
npx playwright test

# Backend & API tests (pytest)
pytest
~~~