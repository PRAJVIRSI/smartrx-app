# SmartRx v2 (v2.0.1)

An enterprise **Pharmacy Workflow Console** with a live **AI Voice Assistant**, modeled on real-world Ontario community pharmacy operations—built with **React 18 (TypeScript)**, **FastAPI (Python 3.12)**, **PostgreSQL 16**, **Gemini API (`/api/agent`)**, and automated **Playwright + pytest** QA suites.

**[Launch Live Demo ->](https://smartrx-one.vercel.app)**  
`https://smartrx-one.vercel.app`

> **Legacy Notice:** The original Streamlit v1 prototype (`https://smartrxapp.streamlit.app`) has been retired. The root `app.py` serves a lightweight redirect card pointing visitors from older links directly to SmartRx v2 on Vercel.

---

## Why I Built This
Having worked full-time as a Pharmacy Assistant in Toronto, I built SmartRx v2 to mirror actual dispensing workflows—from promise-time intake queues and OHIP/HCN validation to preventing prescriber details from bleeding into patient records, while strictly enforcing Ontario **Pharmacy Assistant vs. Pharmacist (RPh)** scope boundaries inside an AI-assisted workflow.

## Key Features
- **End-to-End Role-Based Workflow:** Multi-stage queue spanning *Intake -> Data Entry -> Adjudication (with Clear Adjudication gate & optional note/intervention code) -> Data Verification -> Clinical Verification -> Filling -> Product Check -> Pickup -> Counselling -> Audit*.
- **Direct Stage Routing:** Dashboard rows and matrix links route straight to each prescription's active workflow stage instead of resetting to Intake.
- **Second-Pass OCR & Clinical Verification:** Independent verification gate with audit logging to prevent unreviewed prescriptions or stale-state approvals from advancing.
- **Live AI Voice Assistant (`SmartRxVoiceAgentBar`):**
  - **Two-Column Command Center:** Prominent **Talk to Agent** button paired with an interactive, clickable SVG AI robot avatar featuring state-based glow rings (emerald when idle/listening, amber when speaking or escalating to an RPh).
  - **Hands-Free Wake Word & Natural End-Call Detection:** Expanded regex matching for daily natural wake phrases (*"Hey SmartRx"*, *"Hi Agent"*, *"Okay SmartRx"*) and call-ending phrases (*"okay bye"*, *"bye bye"*, *"see you later"*, *"that's all"*, *"hang up"*).
  - **Browser Voice Stability:** `voiceschanged` locking for consistent female voice selection, wake-word cool-down deduplication (`2500ms`), self-echo barge-in filtering, and `sessionStorage` persistence so active calls stay connected across stage navigation.
- **Serverless AI Agent with RPh Scope Guardrails (`/api/agent`):**
  - Handles allowed Pharmacy Assistant stages (`Intake`, `Data Entry`, `Adjudication`, `Filling`, `Pickup`, `Audit`, `Home`) and queue/general inquiries.
  - **Explicitly blocks and escalates** pharmacist-only clinical stages (`Data Verification`, `Clinical Verification`, `Product Check`, `Counselling`), dosing/interaction advice, and verbal prescriptions to a licensed Pharmacist.
  - Built-in retry/backoff and Gemini model fallback chain (`gemini-3.5-flash-lite` -> `gemini-2.5-flash-lite` -> `gemini-2.5-flash`) with tuned low-latency generation settings (`temperature: 0.35`, `maxOutputTokens: 140`).
- **Data-Integrity Extraction Rules:**
  - Auto Intake and Auto Data Entry map optional fields (including 10-digit + 2-letter Ontario OHIP/HCN numbers) strictly from prescription `groundTruth` without hardcoded fallbacks.
  - Guard rails prevent prescriber addresses from overwriting patient address fields.
- **Automated QA & CI:**
  - **Playwright E2E (`tests/qa/e2e/`):** Verifies role selection, console rendering, and Intake stage visibility in Chromium.
  - **pytest API Suite (`tests/qa/api/`):** Covers RBAC/JWT (`test_rbac_jwt.py`), state machine rules (`test_state_machine.py`), counselling gates (`test_counseling_gate.py`), KPI metrics (`test_kpi_metrics.py`), and audit logging (`test_audit_logging.py`).
  - **GitHub Actions:** Runs automated checks on push/PR and keeps the legacy Streamlit v1 redirect responsive.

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
- **Backend & Data:** FastAPI, Python 3.12, PostgreSQL 16
- **QA & Automation:** Playwright, pytest, GitHub Actions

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