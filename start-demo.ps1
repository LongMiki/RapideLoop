param(
  [int]$Port = 4173,
  [int]$WorkerPort = 8790
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

if (-not (Test-Path (Join-Path $root 'frontend\dist\index.html'))) {
  Write-Host 'frontend/dist is missing; installing and building the frontend...'
  Push-Location (Join-Path $root 'frontend')
  try {
    npm install
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }
  } finally {
    Pop-Location
  }
}

& node (Join-Path $root 'start-demo.cjs') --port $Port --worker-port $WorkerPort
exit $LASTEXITCODE
