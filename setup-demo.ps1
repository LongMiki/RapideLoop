param(
    [string]$Python = "python"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host "Creating the project virtual environment (.venv)..."
& $Python -m venv .venv
if ($LASTEXITCODE -ne 0) { throw "Could not create .venv. Install Python 3.13 and try again." }

$venvPython = Join-Path $root ".venv\Scripts\python.exe"
& $venvPython -m pip install -r worker\requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Worker runtime dependency install failed." }
& $venvPython -m pip install -r worker\requirements-vector.txt
if ($LASTEXITCODE -ne 0) { throw "Worker vector dependency install failed." }

Write-Host ""
Write-Host "Worker dependencies installed into .venv."
Write-Host "Now run: .\start-demo.ps1"
Write-Host "start-demo prefers .venv automatically."
