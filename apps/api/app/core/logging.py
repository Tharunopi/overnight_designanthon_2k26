from __future__ import annotations

import contextvars
import json
import logging
import re
from datetime import UTC, datetime
from typing import Any, Dict

correlation_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar(
    "correlation_id", default="-"
)

_SENSITIVE_PATTERN = re.compile(
    r"(password|secret|token|authorization|api_key)\s*[:=]\s*[^\s,;]+",
    re.IGNORECASE,
)


def sanitize_log_text(text: str) -> str:
    return _SENSITIVE_PATTERN.sub(r"\1=[REDACTED]", text)


class StructuredFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: Dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "correlation_id": correlation_id_ctx.get("-"),
            "message": sanitize_log_text(record.getMessage()),
        }
        extra_fields = getattr(record, "extra_fields", None)
        if isinstance(extra_fields, dict):
            for k, v in extra_fields.items():
                if k.lower() in {"password", "token", "secret", "document_body", "raw_text"}:
                    payload[k] = "[REDACTED]"
                else:
                    payload[k] = v
        return json.dumps(payload, default=str)


_LOGGING_CONFIGURED = False


def configure_logging() -> None:
    global _LOGGING_CONFIGURED
    if _LOGGING_CONFIGURED:
        return
    root = logging.getLogger()
    handler = logging.StreamHandler()
    handler.setFormatter(StructuredFormatter())
    root.handlers = [handler]
    root.setLevel(logging.INFO)
    _LOGGING_CONFIGURED = True


def get_logger(name: str) -> logging.Logger:
    configure_logging()
    return logging.getLogger(name)
