from __future__ import annotations

import time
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

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description=(
        "Decision-support API for cashless health-insurance claim intake, extraction, "
        "deterministic policy rule evaluation, billing anomaly audit, and human review."
    ),
    openapi_url=f"{settings.api_v1_prefix}/openapi.json",
    docs_url="/docs",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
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
            headers={"X-Correlation-ID": corr_id},
        )
    finally:
        correlation_id_ctx.reset(token)


@app.on_event("startup")
def on_startup() -> None:
    # Ensure tables exist for zero-setup SQLite demo runs if migrations haven't been invoked manually
    Base.metadata.create_all(bind=engine)


@app.get("/health", tags=["Observability"])
def health() -> dict:
    return {
        "status": "healthy",
        "app": settings.app_name,
        "ai_provider": settings.ai_provider,
        "ocr_provider": settings.ocr_provider,
    }


@app.get("/ready", tags=["Observability"])
def ready() -> dict:
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "connected"}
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
