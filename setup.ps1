$ErrorActionPreference = 'Stop'
$AgentSetupScript = Join-Path $PSScriptRoot 'setup.py'
$AgentPythonLauncher = Get-Command py.exe -ErrorAction SilentlyContinue

if ($AgentPythonLauncher) {
    & $AgentPythonLauncher.Source -3 $AgentSetupScript
} else {
    & python.exe $AgentSetupScript
}

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
