# Starts SmartSpeak: the FastAPI backend (port 8000) and the Vite frontend
# (port 5173), each in its own window, then opens the app in the browser.
#
#   .\start.ps1            backend + frontend, browser opens
#   .\start.ps1 -NoBrowser
#
# First run installs nothing; run `pip install -r backend/requirements.txt`
# and `npm install` in frontend/ once beforehand.

param([switch]$NoBrowser)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'

if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
    Write-Host 'frontend/node_modules is missing. Run "npm install" in frontend first.' -ForegroundColor Yellow
    exit 1
}

Start-Process powershell -WorkingDirectory $backend -ArgumentList @(
    '-NoExit', '-Command',
    '$host.UI.RawUI.WindowTitle = "SmartSpeak backend"; python -m uvicorn app.main:app --host 0.0.0.0 --port 8000'
)
Start-Process powershell -WorkingDirectory $frontend -ArgumentList @(
    '-NoExit', '-Command',
    '$host.UI.RawUI.WindowTitle = "SmartSpeak frontend"; npm run dev'
)

if (-not $NoBrowser) {
    # Give the backend time to load its models before the first page load.
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        try {
            Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 2 | Out-Null
            break
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    Start-Process 'http://localhost:5173'
}

Write-Host 'SmartSpeak is starting in two windows. Close them to stop.'
