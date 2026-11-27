from __future__ import annotations

import re
from pathlib import Path
from typing import Protocol, Tuple
from uuid import uuid4

from fastapi import HTTPException, status

from app.core.config import get_settings

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


class StorageBackend(Protocol):
    def save_bytes(self, claim_id: str, original_filename: str, data: bytes) -> Tuple[str, str]:
        ...

    def read_bytes(self, storage_path: str) -> bytes:
        ...


class LocalStorageBackend:
    """Local filesystem storage behind an abstraction for demo portability."""

    def __init__(self, base_dir: str | None = None) -> None:
        settings = get_settings()
        self.base_path = Path(base_dir or settings.storage_dir).resolve()
        self.base_path.mkdir(parents=True, exist_ok=True)

    def validate_upload(self, filename: str, size_bytes: int) -> str:
        settings = get_settings()
        ext = Path(filename).suffix.lower()
        if ext not in settings.allowed_extensions:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(settings.allowed_extensions)}",
            )
        if size_bytes <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is empty (0 bytes).",
            )
        if size_bytes > settings.max_upload_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File exceeds maximum allowed size of {settings.max_upload_size_mb} MB.",
            )
        return ext

    def save_bytes(self, claim_id: str, original_filename: str, data: bytes) -> Tuple[str, str]:
        ext = self.validate_upload(original_filename, len(data))
        safe_claim = _SAFE_NAME_RE.sub("_", claim_id)
        claim_dir = (self.base_path / safe_claim).resolve()
        if not str(claim_dir).startswith(str(self.base_path)):
            raise HTTPException(status_code=400, detail="Invalid claim storage path.")
        claim_dir.mkdir(parents=True, exist_ok=True)
        stored_filename = f"{uuid4().hex}{ext}"
        target = (claim_dir / stored_filename).resolve()
        if not str(target).startswith(str(claim_dir)):
            raise HTTPException(status_code=400, detail="Invalid filename.")
        target.write_bytes(data)
        return stored_filename, str(target)

    def read_bytes(self, storage_path: str) -> bytes:
        target = Path(storage_path).resolve()
        if not target.exists():
            raise HTTPException(status_code=404, detail="Stored document file not found.")
        return target.read_bytes()


def get_storage_backend() -> LocalStorageBackend:
    return LocalStorageBackend()
