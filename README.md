# SmartRx v2

An enterprise **Pharmacy Workflow Console** modeled on real-world Ontario community pharmacy operations—built with **React 18 (TypeScript)**, **FastAPI (Python 3.12)**, and automated **Playwright + pytest** QA suites.

**[Launch Live Demo →](https://smartrx-one.vercel.app)**  
`https://smartrx-one.vercel.app`

> **Legacy Notice:** The original Streamlit v1 prototype (`https://smartrxapp.streamlit.app`) has been retired. The root `app.py` serves a lightweight redirect card pointing visitors from older links directly to SmartRx v2 on Vercel.

---

## Why I Built This
Having worked full-time as a Pharmacy Assistant in Toronto, I built SmartRx v2 to mirror actual dispensing workflows—from promise-time intake queues and OHIP/HCN validation to preventing prescriber details from bleeding into patient records.

## Key Features
- **End-to-End Role-Based Workflow:** Multi-stage queue spanning *Intake → Data Entry → Data Verification → Clinical Verification → Adjudication → Filling → Product Check → Pickup → Counselling → Audit*.
- **Direct Stage Routing:** Dashboard rows and matrix links route straight to each prescription's active workflow stage instead of resetting to Intake.
- **Data-Integrity Extraction Rules:**
  - Auto Intake and Auto Data Entry map optional fields (including 10-digit + 2-letter Ontario OHIP/HCN numbers) strictly from prescription `groundTruth` without hardcoded fallbacks.
  - Guard rails prevent prescriber addresses from overwriting patient address fields.
- **Automated QA & CI:**
  - **Playwright E2E (`tests/qa/e2e/`):** Verifies role selection, console rendering, and Intake stage visibility in Chromium.
  - **pytest:** Covers backend validation and API logic.
  - **GitHub Actions:** Runs automated checks on push/PR and keeps the legacy Streamlit v1 redirect responsive.

## Tech Stack
- **Frontend:** React 18, TypeScript, Tailwind CSS (hosted on Vercel)
- **Backend:** FastAPI, Python 3.12
- **QA & Automation:** Playwright, pytest, GitHub Actions

## Local Setup

### Backend
```bash
cp .env.example .env
cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

### Run QA Suites
```bash
# End-to-end UI tests (Playwright)
npx playwright test

# Backend tests (pytest)
pytest
```
