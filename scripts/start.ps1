[CmdletBinding()]
param(
    [ValidateRange(0, 65535)]
    [int]$Port = 0,
    [string]$CodexPath,
    [string]$NodePath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

try {
    if ([string]::IsNullOrWhiteSpace($NodePath)) {
        $NodePath = (Get-Command node -CommandType Application -ErrorAction Stop).Source
    }
    $nodeExecutable = (Resolve-Path -LiteralPath $NodePath -ErrorAction Stop).Path
    $packageRoot = Split-Path -Parent $PSScriptRoot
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
    if (-not (Test-Path -LiteralPath (Join-Path $packageRoot 'dist/panel.html'))) {
        & $nodeExecutable (Join-Path $PSScriptRoot 'build-ui.mjs')
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    Write-Host 'Starting local browser panel. Open the URL printed below. Press Ctrl+C to stop.'
    & $nodeExecutable (Join-Path $packageRoot 'server.mjs') '--http' '--port' ([string]$Port)
    exit $LASTEXITCODE
} catch {
    Write-Error $_
    exit 1
}
