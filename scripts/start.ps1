[CmdletBinding()]
param(
    [ValidateRange(0, 65535)]
    [int]$Port = 0,
    [string]$CodexPath,
    [string]$NodePath,
    [switch]$Demo,
    [switch]$Pet,
    [switch]$PetOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

try {
    $packageRoot = Split-Path -Parent $PSScriptRoot
    if ($PetOnly) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File (Join-Path $PSScriptRoot 'pet.ps1') -Demo
        exit $LASTEXITCODE
    }
    if ([string]::IsNullOrWhiteSpace($NodePath)) {
        $NodePath = (Get-Command node -CommandType Application -ErrorAction Stop).Source
    }
    $nodeExecutable = (Resolve-Path -LiteralPath $NodePath -ErrorAction Stop).Path
    if ($CodexPath) {
        $env:CODEX_DRAGON_CODEX_BIN = $CodexPath
    } elseif (-not $env:CODEX_DRAGON_CODEX_BIN) {
        $mcpConfig = Get-Content -LiteralPath (Join-Path $packageRoot 'mcp.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        $serverConfig = $mcpConfig.mcpServers.'gpt-dragon'
        $environmentProperty = $serverConfig.PSObject.Properties['env']
        if ($null -ne $environmentProperty) {
            $binaryProperty = $environmentProperty.Value.PSObject.Properties['CODEX_DRAGON_CODEX_BIN']
            if ($null -ne $binaryProperty) {
                $env:CODEX_DRAGON_CODEX_BIN = [string]$binaryProperty.Value
            }
        }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $packageRoot 'dist/panel.html')) -or -not (Test-Path -LiteralPath (Join-Path $packageRoot 'dist/pet.html'))) {
        & $nodeExecutable (Join-Path $PSScriptRoot 'build-ui.mjs')
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    if ($Pet) {
        Start-Process powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', (Join-Path $PSScriptRoot 'pet.ps1'), '-Demo')
    }
    $serverArgs = @((Join-Path $packageRoot 'server.mjs'), '--http', '--port', ([string]$Port))
    if ($Demo) { $serverArgs += '--demo' }
    Write-Host 'Starting local browser panel & companion pet endpoints. Open the URL printed below. Press Ctrl+C to stop.'
    & $nodeExecutable @serverArgs
    exit $LASTEXITCODE
} catch {
    Write-Error $_
    exit 1
}
