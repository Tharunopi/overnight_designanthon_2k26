# Claims Copilot — Cashless Health Insurance Decision Support

> **Clinical Governance Notice**: Claims Copilot is a human-in-the-loop **decision-support platform** for cashless health insurance pre-authorization and settlement. Every automated extraction, billing audit finding, and policy evaluation cites underlying source documents and policy clauses and requires qualified human reviewer confirmation before final claim disposition.

## 1. Overview & Architecture

Claims Copilot streamlines cashless hospitalization claim review across hospitals, insurers, reviewers, operations managers, and patients:

- **Configurable Deployment Modes**: Runs locally with SQLite (`claims_copilot.db`) or in production with PostgreSQL (`docker-compose.yml`), supporting deterministic offline AI/OCR/Vision/Voice adapters or Google Gemini (`AI_PROVIDER=gemini`, `VISION_PROVIDER=gemini`, `VOICE_PROVIDER=gemini`, `GEMINI_API_KEY`).
- **AI vs. Deterministic Boundary**:
  - **Extraction & Vision Layer**: Extracts structured claim fields, handwritten prescriptions, and scanned bills with source document, page number, and evidence snippets; neutralizes prompt-injection directives via `<UNTRUSTED_CLAIM_DOCUMENT>` isolation; computes explainable confidence scores and multilingual patient summaries.
  - **Deterministic Policy & Financial Engine**: Retrieves persisted `PolicyClause` wordings and uses Python `Decimal` arithmetic (`Numeric(12, 2)` in SQL) to evaluate effective dates, waiting periods, exclusions, room-rent caps, procedure sub-limits, non-medical deductions, remaining sum insured, deductibles, and co-payments. Unknown or contradictory evidence always yields `UNKNOWN` and routes to human review.
- **Immutable State Machine & Audit Trail**: Backend state transitions are strictly validated; every upload, extraction, field correction, rule run, voice interaction, query, override, and decision writes an append-only `AuditEvent`.

## 2. Repository Structure

```text
overnight_designanthon_2k26/
  apps/
    api/                  # FastAPI + SQLAlchemy 2.x + Alembic + Pytest
      alembic/            # Database migrations
      app/
        api/v1/           # Versioned REST endpoints (/api/v1)
        core/             # Config, structured logging, PBKDF2/JWT security, rate limiter
        db/               # SQLAlchemy base & session
        models/           # Normalized domain models
        schemas/          # Pydantic request/response contracts
        services/         # Storage, Extraction/OCR, Vision, Voice, Completeness, Policy Engine, Anomaly Detector
      tests/              # Unit, integration, RBAC & E2E lifecycle tests
    web/                  # React 18 + TypeScript + Vite + Tailwind + TanStack Query + RHF/Zod + Recharts
      src/
        api/              # Typed API client & formatting
        components/       # Layout, Glassmorphism cards, StatusBadge, ConfidenceMeter, VoiceAssistantWidget
        context/          # AuthContext
        pages/            # Login, Dashboard, Reviewer Queue, New Claim Wizard, Claim Workspace, Patient/Hospital Portals, Policies, Audit, Admin
        test/             # Vitest + React Testing Library tests
  packages/
    shared-types/         # Shared TypeScript domain contracts
  data/
    policies/             # Policy clauses & structured rules
    guidelines/           # Clinical length-of-stay reference table
    synthetic-claims/     # Seeded claim packet files (12 scenarios)
  infrastructure/         # Production Nginx configuration for containerized frontend
  scripts/                # Startup scripts (start.ps1 / start.sh)
  tests/                  # Top-level repository smoke tests
  docker-compose.yml      # PostgreSQL + FastAPI + Nginx web stack
  .env.example            # Environment variable template
```

## 3. Quick Start

### Option A: One-Command Local Startup (Windows PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

### Option B: Manual Startup

#### Backend (Python 3.12)

```powershell
cd apps\api
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000
```

#### Frontend (React + Vite)

```powershell
cd apps\web
npm.cmd install
npm.cmd run dev
```

Open:
- **Web App**: `http://localhost:5173`
- **OpenAPI / Swagger Docs** (`APP_ENV=development` only): `http://localhost:8000/docs`
- **Health / Readiness**: `http://localhost:8000/health` and `http://localhost:8000/ready`

### Option C: Containerized Stack (PostgreSQL + API + Nginx)

```bash
export SECRET_KEY="<32-plus-byte-random-secret>"
docker compose up --build
```

## 4. Seeded Role Accounts (Local Development)

When initialized with `python -m app.seed`, local development accounts use password `Claims@2026!` (override via `SEED_DEFAULT_PASSWORD` before seeding):

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| **Claims Reviewer** | `reviewer@claimscopilot.ai` | Work queue, evidence inspection, policy citations, approve/query/override/reject |
| **Hospital TPA Desk** | `hospital@claimscopilot.ai` | Create claims, upload packets, respond to insurer queries |
| **Patient** | `patient@claimscopilot.ai` | Simplified English/Hindi status view & multilingual voice status agent (scoped to own claims) |
| **Operations Manager** | `manager@claimscopilot.ai` | Queue analytics, stage aging, workload reassignment |
| **Administrator** | `admin@claimscopilot.ai` | Rule toggling, clinical guidelines, user provisioning |

## 5. Seeded Adjudication Scenarios (`CLM-2026-1001` – `CLM-2026-1012`)

- `CLM-2026-1001`: Complete & covered Appendectomy (`POSSIBLE_APPROVAL`) with prompt-injection neutralization and handwritten prescription analysis.
- `CLM-2026-1002`: Missing Discharge Summary (`INFORMATION_REQUIRED`).
- `CLM-2026-1003`: 30-day Waiting Period Failure citing `POL-2026-SEC-3.1`.
- `CLM-2026-1004`: Cosmetic Rhinoplasty Exclusion citing `POL-2026-EXC-5.1`.
- `CLM-2026-1005`: Deluxe Room-Rent Sub-Limit Exceeded (`WARNING` + deduction breakdown).
- `CLM-2026-1006`: Duplicate Bill Line (`HIGH` severity anomaly).
- `CLM-2026-1007`: Claimed Total Amount Mismatch (`HIGH` severity anomaly).
- `CLM-2026-1008`: Patient Name Mismatch across documents.
- `CLM-2026-1009`: Out-of-Network Non-Emergency Hospital (`POL-2026-SEC-4.4`).
- `CLM-2026-1010`: Potential Duplicate Claim Packet matching `CLM-2026-1001`.
- `CLM-2026-1011`: Low-confidence scanned PNG bill (`48%` OCR confidence + handwritten prescription + unsupported miscellaneous charge).
- `CLM-2026-1012`: Ambiguous PED / Extended LOS (`UNKNOWN` rule + clinical guideline signal routed to review).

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

## 7. Production Deployment Requirements

1. Set `APP_ENV=production`, `DEBUG=false`, explicit `CORS_ORIGINS`, and a cryptographically random 32+ byte `SECRET_KEY` (`validate_production_safety()` enforces these at startup and disables Swagger/OpenAPI docs in production).
2. Provision PostgreSQL via `DATABASE_URL`, manage passwords/secrets via a secrets manager, and terminate TLS at ingress.
3. Back `StorageBackend` with KMS-encrypted object storage (S3/GCS) and malware scanning, replace `InMemoryRateLimiter` with Redis for multi-replica deployments, and connect an OIDC/SAML identity provider alongside durable background workers (`JobRunner`).
