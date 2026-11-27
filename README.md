# Claims Copilot — Cashless Health Insurance Decision-Support Demo

> **Disclaimer**: Claims Copilot is a **decision-support demonstration** using 100% synthetic data and a deterministic Mock AI/OCR provider by default. It is **not** an autonomous medical or insurance adjudication system and never issues an automated final rejection.

## 1. Overview & Architecture

Claims Copilot accelerates cashless hospitalization claim processing across hospitals, insurers, reviewers, operations managers, and patients:

- **Zero-Key Local Demo**: Runs out of the box with SQLite (`claims_copilot.db`) and a deterministic `MockAIProvider` + `MockOCRAdapter`, with optional PostgreSQL (`docker-compose.yml`) and optional Gemini (`AI_PROVIDER=gemini`, `GEMINI_API_KEY`).
- **AI vs. Deterministic Boundary**:
  - **AI / Extraction Layer**: Extracts structured claim fields with source document, page number, and evidence snippet; neutralizes prompt-injection directives via `<UNTRUSTED_CLAIM_DOCUMENT>` isolation; computes explainable confidence scores and plain-language English/Hindi summaries.
  - **Deterministic Policy & Financial Engine**: Retrieves real persisted `PolicyClause` wordings and uses Python `Decimal` arithmetic (`Numeric(12, 2)` in SQL) to evaluate effective dates, waiting periods, exclusions, room-rent caps, procedure sub-limits, non-medical deductions, remaining sum insured, deductibles, and co-payments. Unknown or contradictory evidence always yields `UNKNOWN` and routes to human review.
- **Immutable State Machine & Audit Trail**: Backend state transitions are strictly validated; every upload, extraction, field correction, rule run, query, override, and decision writes an append-only `AuditEvent`.

## 2. Repository Structure

```text
overnight_designanthon_2k26/
  apps/
    api/                  # FastAPI + SQLAlchemy 2.x + Alembic + Pytest
      alembic/            # Database migrations
      app/
        api/v1/           # Versioned REST endpoints (/api/v1)
        core/             # Config, structured logging, PBKDF2/JWT security
        db/               # SQLAlchemy base & session
        models/           # 24 normalized domain models
        schemas/          # Pydantic request/response contracts
        services/         # Storage, Extraction/OCR, Completeness, Policy Engine, Anomaly Detector, State Machine
      tests/              # Unit, integration, RBAC & E2E lifecycle tests
    web/                  # React 18 + TypeScript + Vite + Tailwind + TanStack Query + RHF/Zod + Recharts
      src/
        api/              # Typed API client & formatting
        components/       # Layout, accessible StatusBadge, ConfidenceMeter
        context/          # AuthContext
        pages/            # Login, Dashboard, Reviewer Queue, New Claim Wizard, Claim Workspace, Patient/Hospital Portals, Policies, Audit, Admin
        test/             # Vitest + React Testing Library tests
  packages/
    shared-types/         # Shared TypeScript domain contracts
  data/
    policies/             # Synthetic policy clauses & structured rules
    guidelines/           # Clinical length-of-stay reference table
    synthetic-claims/     # Generated synthetic claim packet files (12 scenarios)
  infrastructure/         # Nginx config for containerized frontend
  scripts/                # One-command demo startup scripts (start-demo.ps1 / start-demo.sh)
  tests/                  # Top-level repository smoke tests
  docker-compose.yml      # PostgreSQL + FastAPI + Nginx web stack
  .env.example            # Environment variable template
```

## 3. Quick Start (Local Zero-Setup Demo)

### Option A: One-Command Startup (Windows PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-demo.ps1
```

### Option B: Manual Startup

#### Backend (Python 3.12 + SQLite fallback)

```powershell
cd apps\api
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

#### Frontend (React + Vite)

```powershell
cd apps\web
npm.cmd install
npm.cmd run dev
```

Open:
- **Web App**: `http://localhost:5173`
- **OpenAPI / Swagger Docs**: `http://localhost:8000/docs`
- **Health / Readiness**: `http://localhost:8000/health` and `http://localhost:8000/ready`

### Option C: Docker Compose (PostgreSQL + API + Web)

```bash
docker compose up --build
```

## 4. Demo User Credentials (Demo-Only)

All demo accounts share the password **`DemoPass@2026`** (clearly labeled demo-only; quick-fill buttons are available on `/login`):

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| **Claims Reviewer** | `reviewer@claimscopilot.demo` | Work queue, evidence inspection, policy citations, approve/query/override/reject |
| **Hospital TPA Desk** | `hospital@claimscopilot.demo` | Create claims, upload packets, respond to insurer queries |
| **Patient** | `patient@claimscopilot.demo` | Simplified English/Hindi status view (scoped strictly to own claims) |
| **Operations Manager** | `manager@claimscopilot.demo` | Queue analytics, stage aging, workload reassignment |
| **Administrator** | `admin@claimscopilot.demo` | Rule toggling, clinical guidelines, user management, dev demo reset |

## 5. Five-Minute Demo Walkthrough

1. **Sign In**: Go to `http://localhost:5173/login` and click **Claims Reviewer** quick-fill (`reviewer@claimscopilot.demo`).
2. **Dashboard & Analytics**: Inspect KPI cards, workflow status bar chart, and stage aging buckets.
3. **Explore Seeded Scenarios in Reviewer Queue (`/queue`)**:
   - `CLM-2026-1001`: Complete & clearly covered Appendectomy (`POSSIBLE_APPROVAL`) — note prompt-injection text inside the bill is safely neutralized.
   - `CLM-2026-1002`: Missing Discharge Summary (`INFORMATION_REQUIRED`).
   - `CLM-2026-1003`: 30-day Waiting Period Failure citing `POL-2026-SEC-3.1`.
   - `CLM-2026-1004`: Cosmetic Rhinoplasty Exclusion citing `POL-2026-EXC-5.1`.
   - `CLM-2026-1005`: Deluxe Room-Rent Sub-Limit Exceeded (`WARNING` + deduction breakdown).
   - `CLM-2026-1006`: Duplicate Bill Line (`HIGH` severity anomaly).
   - `CLM-2026-1007`: Claimed Total Amount Mismatch (`HIGH` severity anomaly).
   - `CLM-2026-1008`: Patient Name Mismatch across documents.
   - `CLM-2026-1009`: Out-of-Network Non-Emergency Hospital (`POL-2026-SEC-4.4`).
   - `CLM-2026-1010`: Potential Duplicate Claim Packet matching `CLM-2026-1001`.
   - `CLM-2026-1011`: Low-confidence scanned PNG bill (`48%` OCR confidence + unsupported miscellaneous charge).
   - `CLM-2026-1012`: Ambiguous PED / Extended LOS (`UNKNOWN` rule + clinical guideline signal routed to review).
4. **Claim Workspace & Evidence Traceability**: Open `CLM-2026-1006`, go to **Documents & Evidence**, click any source citation to highlight the snippet, edit a field with a mandatory reason, then inspect **Policy Coverage** and **Billing & Anomalies**.
5. **Human-in-the-Loop Decision & Audit**: In **Overview & Reviewer Decision**, raise a query or approve/reject (rejection enforces selecting an exact policy clause + comment + confirmation dialog). Verify the immutable entry in **Audit Trail**.
6. **Patient & Hospital Views**: Switch to `/patient` (toggle English / Hindi summary) or log in as `hospital@claimscopilot.demo` to reply to open queries under `/hospital`.

## 6. Running Tests, Linting & Type Checks

```powershell
# Backend tests + top-level smoke tests
cd apps\api
.\.venv\Scripts\python.exe -m pytest tests ..\..\tests -v
.\.venv\Scripts\ruff.exe check app tests
.\.venv\Scripts\mypy.exe app

# Frontend typecheck, build & unit tests
cd ..\web
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

## 7. Security Considerations Before Production

Before deploying beyond a local demo:
1. Replace demo `SECRET_KEY` and demo passwords with strong secrets managed via a secrets vault (AWS Secrets Manager / GCP Secret Manager) and rotate signing keys.
2. Replace in-memory rate limiting with distributed Redis-backed rate limiting and enforce HTTPS/TLS termination at ingress.
3. Replace local filesystem upload storage (`./storage/claims`) with encrypted object storage (S3/GCS with KMS), malware/AV scanning on uploads, and strict signed short-lived URLs.
4. Enforce real identity provider SSO / OIDC + MFA and strict row-level encryption for Protected Health Information (PHI).
5. Replace the in-process `InProcessJobRunner` with a durable task queue (Celery/Temporal/Cloud Tasks) with dead-letter queues and retries.

## 8. Known Limitations

- The default `MockOCRAdapter` reads embedded PNG metadata or deterministic demo cues rather than running a native Tesseract/Cloud Vision binary.
- Gemini extraction (`AI_PROVIDER=gemini`) is optional and falls back safely to deterministic extraction if no API key is configured.
- Demo reset (`POST /api/v1/demo/reset-seed`) is restricted to `APP_ENV=development` and `admin` role.
