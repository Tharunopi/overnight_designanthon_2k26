from __future__ import annotations

from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Claims Copilot"
    app_env: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"

    database_url: str = "sqlite:///./claims_copilot.db"
    secret_key: str = "dev-only-change-before-production-secret-key-32bytes"
    access_token_expire_minutes: int = 480
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,https://tharunopi.github.io"

    storage_dir: str = "./storage/claims"
    max_upload_size_mb: int = 10
    allowed_extensions: List[str] = Field(
        default_factory=lambda: [".pdf", ".png", ".jpg", ".jpeg", ".txt", ".json"]
    )

    ai_provider: str = "mock"
    ocr_provider: str = "mock"
    vision_provider: str = "mock"
    voice_provider: str = "mock"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    confidence_review_threshold: float = 0.75
    high_charge_reference_amount: Decimal = Decimal("150000.00")

    rate_limit_requests_per_minute: int = 240

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    def validate_production_safety(self) -> None:
        if not self.is_production:
            return
        if (
            self.secret_key == "dev-only-change-before-production-secret-key-32bytes"
            or len(self.secret_key.encode("utf-8")) < 32
        ):
            raise RuntimeError(
                "SECRET_KEY must be overridden with at least 32 bytes of entropy when APP_ENV=production."
            )
        if self.debug:
            raise RuntimeError("DEBUG must be false when APP_ENV=production.")
        if "*" in self.cors_origin_list:
            raise RuntimeError("Wildcard CORS origins are disallowed when APP_ENV=production.")

    @property
    def repo_root(self) -> Path:
        # apps/api/app/core/config.py -> repo root is 4 levels up
        return Path(__file__).resolve().parents[4]

    @property
    def data_dir(self) -> Path:
        candidate = self.repo_root / "data"
        if candidate.exists():
            return candidate
        return Path("/app/data")


@lru_cache
def get_settings() -> Settings:
    return Settings()
