$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ApiDir = Join-Path $Root "apps\api"
$WebDir = Join-Path $Root "apps\web"

Write-Host "=== Claims Copilot Local Demo Startup ===" -ForegroundColor Cyan

# Ensure Node is on PATH if installed in default location
if (Test-Path "C:\Program Files\nodejs") {
  $env:Path = "C:\Program Files\nodejs;" + $env:Path
}

# Backend setup
Set-Location $ApiDir
if (-not (Test-Path ".venv")) {
  python -m venv .venv
  .\.venv\Scripts\pip.exe install -r requirements.txt
}
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed

# Start API in background window
Start-Process -FilePath "$ApiDir\.venv\Scripts\uvicorn.exe" -ArgumentList "app.main:app --host 0.0.0.0 --port 8000" -WorkingDirectory $ApiDir

# Start Web
Set-Location $WebDir
if (-not (Test-Path "node_modules")) {
  npm.cmd install
}
Write-Host "API running at http://localhost:8000/docs | Starting Vite UI at http://localhost:5173..." -ForegroundColor Green
npm.cmd run dev
