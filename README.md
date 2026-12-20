# SmartRx

Enterprise Pharmacy Workflow Console built with FastAPI (Python 3.12), React 18 (TypeScript), and pytest + Playwright QA suites.

## Local Setup

```bash
cp .env.example .env
cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000