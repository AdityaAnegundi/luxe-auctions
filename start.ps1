param(
    [switch]$Reset
)

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

$pythonExe = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    Write-Error "Virtual environment not found at $pythonExe"
    exit 1
}

$argsList = @("run.py")
if ($Reset) {
    $argsList += "--reset"
}

& $pythonExe @argsList
exit $LASTEXITCODE
