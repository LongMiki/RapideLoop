param(
    [string]$HostAddress = "127.0.0.1",
    [int]$Port = 8790
)

$ErrorActionPreference = "Stop"
$workerRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $workerRoot
$venvPython = Join-Path $repoRoot ".venv\Scripts\python.exe"
$python = if ($env:PYTHON) { $env:PYTHON } elseif (Test-Path $venvPython) { $venvPython } else { "python" }
Set-Location $workerRoot
Write-Host "Starting RapideLoop floor-plan worker on http://${HostAddress}:${Port} (health: /health, recognize: /recognize)"
& $python -m uvicorn app:app --host $HostAddress --port $Port
