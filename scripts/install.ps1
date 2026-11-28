[CmdletBinding()]
param(
    [string]$Destination,
    [string]$CodexPath,
    [string]$NodePath,
    [switch]$PrepareOnly,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Resolve-NodeExecutable([string]$explicitPath) {
    if (-not [string]::IsNullOrWhiteSpace($explicitPath)) {
        return (Resolve-Path -LiteralPath $explicitPath -ErrorAction Stop).Path
    }
    $cmd = Get-Command node -CommandType Application -ErrorAction SilentlyContinue
    if ($null -ne $cmd) {
        return $cmd.Source
    }
    $candidates = @(
        (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
    )
    foreach ($candidate in $candidates) {
        if (-not [string]::IsNullOrWhiteSpace($candidate) -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
            return $candidate
        }
    }
    throw '找不到 Node.js 可执行文件（需要 Node.js >= 20）。请安装 Node.js 或通过 -NodePath 显式指定 node.exe 路径。'
}

try {
    $nodeExecutable = Resolve-NodeExecutable $NodePath
    $installer = Join-Path $PSScriptRoot 'install.mjs'
    $nodeArguments = @($installer)
    if ($Destination) { $nodeArguments += @('--dest', $Destination) }
    if ($CodexPath) { $nodeArguments += @('--codex', $CodexPath) }
    if ($PrepareOnly) { $nodeArguments += '--prepare-only' }
    if ($DryRun) { $nodeArguments += '--dry-run' }
    & $nodeExecutable @nodeArguments
    exit $LASTEXITCODE
} catch {
    Write-Error $_
    exit 1
}
