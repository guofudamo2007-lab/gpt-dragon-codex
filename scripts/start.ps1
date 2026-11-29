<#
.SYNOPSIS
  GPT Dragon Codex — Windows 启动入口（浏览器控制台、Web 陪伴小窗、Windows 原生透明桌宠）
#>
[CmdletBinding()]
param(
    [ValidateRange(0, 65535)]
    [int]$Port = 0,
    [string]$CodexPath,
    [string]$FollowThreadId,
    [string]$NodePath,
    [switch]$Demo,
    [switch]$Pet,
    [switch]$PetOnly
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

function Format-WinArg([string]$value) {
    if ($null -eq $value -or $value.Length -eq 0) {
        return '""'
    }
    if ($value -notmatch '[\s"]') {
        return $value
    }
    $escaped = $value -replace '(\\*)"', '$1$1\"'
    $escaped = $escaped -replace '(\\+)$', '$1$1'
    return '"' + $escaped + '"'
}

function Join-WinArgs([string[]]$items) {
    return (($items | ForEach-Object { Format-WinArg $_ }) -join ' ')
}

try {
    $packageRoot = Split-Path -Parent $PSScriptRoot
    $petScript = Join-Path $PSScriptRoot 'pet.ps1'

    if (-not $FollowThreadId -and $env:CODEX_THREAD_ID -and -not $Demo -and -not $PSBoundParameters.ContainsKey('Port') -and ($Pet -or $PetOnly -or $PSBoundParameters.Count -eq 0)) {
        $FollowThreadId = $env:CODEX_THREAD_ID
    }
    if ($FollowThreadId) {
        if ($Demo -or $PSBoundParameters.ContainsKey('Port')) { throw '当前聊天跟随无需演示服务或端口。' }
        $id = ([guid]$FollowThreadId).ToString()
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File $petScript -FollowThreadId $id
        exit $LASTEXITCODE
    }
    if ($PetOnly) {
        $psExe = Join-Path $PSHOME 'powershell.exe'
        if (-not (Test-Path -LiteralPath $psExe -PathType Leaf)) {
            $psExe = 'powershell.exe'
        }
        & $psExe -NoProfile -ExecutionPolicy Bypass -STA -File $petScript -Demo
        exit $LASTEXITCODE
    }

    $nodeExecutable = Resolve-NodeExecutable $NodePath

    if ($CodexPath) {
        $env:CODEX_DRAGON_CODEX_BIN = $CodexPath
    } elseif (-not $env:CODEX_DRAGON_CODEX_BIN) {
        $mcpPath = Join-Path $packageRoot 'mcp.json'
        if (Test-Path -LiteralPath $mcpPath -PathType Leaf) {
            $mcpConfig = Get-Content -LiteralPath $mcpPath -Raw -Encoding UTF8 | ConvertFrom-Json
            $serverConfig = $mcpConfig.mcpServers.'gpt-dragon'
            $environmentProperty = $serverConfig.PSObject.Properties['env']
            if ($null -ne $environmentProperty -and $null -ne $environmentProperty.Value) {
                $binaryProperty = $environmentProperty.Value.PSObject.Properties['CODEX_DRAGON_CODEX_BIN']
                if ($null -ne $binaryProperty -and -not [string]::IsNullOrWhiteSpace([string]$binaryProperty.Value)) {
                    $env:CODEX_DRAGON_CODEX_BIN = [string]$binaryProperty.Value
                }
            }
        }
    }

    $buildScript = Join-Path $PSScriptRoot 'build-ui.mjs'
    $distOk = $true
    if (-not (Test-Path -LiteralPath (Join-Path $packageRoot 'dist\panel.html')) -or -not (Test-Path -LiteralPath (Join-Path $packageRoot 'dist\pet.html'))) {
        $distOk = $false
    } else {
        & $nodeExecutable $buildScript '--check' | Out-Null
        if ($LASTEXITCODE -ne 0) { $distOk = $false }
    }
    if (-not $distOk) {
        & $nodeExecutable $buildScript
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    $serverScript = Join-Path $packageRoot 'server.mjs'
    if (-not $Pet) {
        $serverArgs = @($serverScript, '--http', '--port', ([string]$Port))
        if ($Demo) { $serverArgs += '--demo' }
        Write-Host '正在启动本机回环浏览器控制台与陪伴小窗接口，请访问下方打印的 127.0.0.1 地址，按 Ctrl+C 停止。'
        & $nodeExecutable @serverArgs
        exit $LASTEXITCODE
    }

    $readyFile = Join-Path ([System.IO.Path]::GetTempPath()) ("gpt-dragon-ready-" + [guid]::NewGuid().ToString('N') + '.json')
    $serverProc = $null
    $prevReady = $env:DRAGON_READY_FILE
    $prevToken = $env:DRAGON_HTTP_TOKEN
    try {
        $serverArgs = @($serverScript, '--http', '--port', ([string]$Port), '--ready-file', $readyFile)
        if ($Demo) { $serverArgs += '--demo' }
        $serverArgLine = Join-WinArgs $serverArgs
        Write-Host '正在启动本机服务并连接 Windows 原生透明桌宠，请等待控制台地址输出。按 Ctrl+C 停止服务。'
        $serverProc = Start-Process -FilePath $nodeExecutable -ArgumentList $serverArgLine -WorkingDirectory $packageRoot -NoNewWindow -PassThru

        $deadline = [DateTime]::UtcNow.AddSeconds(12)
        while (-not (Test-Path -LiteralPath $readyFile -PathType Leaf)) {
            if ($serverProc.HasExited) {
                throw "本地服务启动后提前退出（退出码：$($serverProc.ExitCode)）。"
            }
            if ([DateTime]::UtcNow -gt $deadline) {
                throw '等待本地服务就绪超时。'
            }
            Start-Sleep -Milliseconds 100
        }

        $readyJson = Get-Content -LiteralPath $readyFile -Raw -Encoding UTF8 | ConvertFrom-Json
        $serverUrl = [string]$readyJson.url
        $serverToken = [string]$readyJson.token
        if ([string]::IsNullOrWhiteSpace($serverUrl) -or [string]::IsNullOrWhiteSpace($serverToken)) {
            throw '服务就绪文件缺少有效的访问地址或令牌。'
        }

        $psExe = Join-Path $PSHOME 'powershell.exe'
        if (-not (Test-Path -LiteralPath $psExe -PathType Leaf)) {
            $psExe = 'powershell.exe'
        }
        $petArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', $petScript, '-ServerUrl', $serverUrl)
        if ($Demo) { $petArgs += '-Demo' }
        $petArgLine = Join-WinArgs $petArgs

        $env:DRAGON_READY_FILE = $readyFile
        $env:DRAGON_HTTP_TOKEN = $serverToken
        $null = Start-Process -WindowStyle Hidden -FilePath $psExe -ArgumentList $petArgLine -WorkingDirectory $packageRoot -PassThru
        if ($null -eq $prevToken) {
            Remove-Item Env:DRAGON_HTTP_TOKEN -ErrorAction SilentlyContinue
        } else {
            $env:DRAGON_HTTP_TOKEN = $prevToken
        }

        $env:DRAGON_READY_FILE = $prevReady
        while ($true) {
            $serverProc.WaitForExit()
            if ($serverProc.ExitCode -eq 0) { break }
            Start-Sleep -Milliseconds 350
            $serverProc = Start-Process -FilePath $nodeExecutable -ArgumentList $serverArgLine -WorkingDirectory $packageRoot -NoNewWindow -PassThru
            Start-Sleep -Milliseconds 550
            if ($serverProc.HasExited) { throw '本地服务重启失败，请检查上方错误。' }
        }
        exit 0
    } finally {
        $env:DRAGON_READY_FILE = $prevReady
        if ($null -eq $prevToken) {
            Remove-Item Env:DRAGON_HTTP_TOKEN -ErrorAction SilentlyContinue
        } else {
            $env:DRAGON_HTTP_TOKEN = $prevToken
        }
        if ($null -ne $serverProc -and -not $serverProc.HasExited) {
            try { $serverProc.Kill() } catch {}
        }
        if (Test-Path -LiteralPath $readyFile) {
            Remove-Item -LiteralPath $readyFile -Force -ErrorAction SilentlyContinue
        }
    }
} catch {
    Write-Error $_
    exit 1
}
