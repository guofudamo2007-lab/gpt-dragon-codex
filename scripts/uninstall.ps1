[CmdletBinding()]
param(
    [string]$Destination,
    [string]$CodexPath,
    [string]$NodePath,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

try {
    if ([string]::IsNullOrWhiteSpace($NodePath)) {
        $NodePath = (Get-Command node -CommandType Application -ErrorAction Stop).Source
    }
    $nodeExecutable = (Resolve-Path -LiteralPath $NodePath -ErrorAction Stop).Path
    $installer = Join-Path $PSScriptRoot 'install.mjs'
    $nodeArguments = @($installer, '--uninstall')
    if ($Destination) { $nodeArguments += @('--dest', $Destination) }
    if ($CodexPath) { $nodeArguments += @('--codex', $CodexPath) }
    if ($DryRun) { $nodeArguments += '--dry-run' }
    & $nodeExecutable @nodeArguments
    exit $LASTEXITCODE
} catch {
    Write-Error $_
    exit 1
}
