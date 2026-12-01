from __future__ import annotations

import time
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.deps import enforce_rate_limit
from app.api.v1 import auth, claims, policies
from app.core.config import get_settings
from app.core.logging import configure_logging, correlation_id_ctx, get_logger
from app.db.base import Base
from app.db.session import SessionLocal, engine

configure_logging()
logger = get_logger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_safety()
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description=(
        "Decision-support API for cashless health-insurance claim intake, extraction, "
        "deterministic policy rule evaluation, billing anomaly audit, and human review."
    ),
    openapi_url=None if settings.is_production else f"{settings.api_v1_prefix}/openapi.json",
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_private_network=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Correlation-ID"],
    expose_headers=["X-Correlation-ID"],
)


@app.middleware("http")
async def correlation_and_timing_middleware(request: Request, call_next):
    corr_id = request.headers.get("X-Correlation-ID") or uuid4().hex[:16]
    token = correlation_id_ctx.set(corr_id)
    started = time.perf_counter()
    try:
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000, 1)
        response.headers["X-Correlation-ID"] = corr_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), geolocation=()"
        if request.url.path.startswith(settings.api_v1_prefix):
            response.headers["Cache-Control"] = "no-store"
        logger.info(
            "HTTP request completed",
            extra={
                "extra_fields": {
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                }
            },
        )
        return response
    except Exception as exc:
        logger.exception(
            "Unhandled API error",
            extra={"extra_fields": {"path": request.url.path, "error": type(exc).__name__}},
        )
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error", "correlation_id": corr_id},
            headers={
                "X-Correlation-ID": corr_id,
                "X-Content-Type-Options": "nosniff",
            },
        )
    finally:
        correlation_id_ctx.reset(token)


@app.get("/health", tags=["Observability"])
def health() -> dict:
    return {
        "status": "healthy",
        "app": settings.app_name,
        "environment": settings.app_env,
        "ai_provider": settings.ai_provider,
        "ocr_provider": settings.ocr_provider,
    }


@app.get("/ready", tags=["Observability"])
def ready():
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "connected"}
    except Exception:
        return JSONResponse(
            status_code=503,
            content={"status": "unhealthy", "database": "unavailable"},
        )
    finally:
        db.close()


app.include_router(
    auth.router,
    prefix=settings.api_v1_prefix,
    dependencies=[Depends(enforce_rate_limit)],
)
app.include_router(
    claims.router,
    prefix=settings.api_v1_prefix,
    dependencies=[Depends(enforce_rate_limit)],
)
app.include_router(
    policies.router,
    prefix=settings.api_v1_prefix,
    dependencies=[Depends(enforce_rate_limit)],
)
