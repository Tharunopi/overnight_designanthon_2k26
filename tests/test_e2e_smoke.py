"""Top-level end-to-end verification suite entry point.

Run from repo root via:
  apps/api/.venv/Scripts/python.exe -m pytest apps/api/tests tests
"""
from __future__ import annotations

from pathlib import Path


def test_repository_demo_assets_exist():
    root = Path(__file__).resolve().parents[1]
    assert (root / "data" / "policies" / "synthetic_policy.json").exists()
    assert (root / "data" / "guidelines" / "clinical_guidelines.json").exists()
    assert (root / "docker-compose.yml").exists()
    assert (root / ".env.example").exists()
    assert (root / "README.md").exists()
