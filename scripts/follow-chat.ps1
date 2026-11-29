# Loaded by pet.ps1 only for a pinned, read-only native chat.
$chatRoot = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$threadKey = ([guid]$FollowThreadId).ToString()
$sessionDir = Join-Path $chatRoot 'sessions'
$matchesForChat = @(Get-ChildItem -LiteralPath $sessionDir -Recurse -File -Filter "rollout-*-$threadKey.jsonl")
if ($matchesForChat.Count -ne 1) { throw "找不到唯一的当前聊天事件文件：$threadKey" }
Add-Type -Path (Join-Path $PSScriptRoot 'ChatFollower.cs') -ReferencedAssemblies @('System.dll','System.Core.dll',[System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location)
$chatReader = New-Object DragonChatFollower($matchesForChat[0].FullName, $threadKey)
$state.ChatSignature = $null
$state.ChatLabel = '等待聊天状态'
$chatTimer = New-Object Windows.Threading.DispatcherTimer
$chatTimer.Interval = [TimeSpan]::FromMilliseconds(160)
$chatTimer.Add_Tick({
    $chat = $chatReader.Snapshot
    $key = "$($chat.Available)|$($chat.Model)|$($chat.Effort)|$($chat.Activity)"
    if ($key -eq $state.ChatSignature) { return }
    $state.ChatSignature = $key
    $state.Activity = $chat.Activity
    $progress = switch ($chat.Effort) {
        'none' { 0.0 } 'minimal' { 0.08 } 'low' { 0.2 } 'medium' { 0.45 }
        'high' { 0.68 } 'xhigh' { 0.84 } 'max' { 0.94 } 'ultra' { 1.0 } default { 0.45 }
    }
    $vis = Resolve-VisualFromState $chat.Effort $progress $chat.Available $false 'auto' $chat.Activity
    $state.Form=$vis.Form
    $state.EyeLevel=$vis.EyeLevel
    $state.EyeIntensity=$vis.EyeIntensity
    $state.ChatLabel = if (-not $chat.Available) { '等待读取聊天' } elseif ($chat.Effort) { $chat.Effort } else { '默认档位' }
    Apply-VisualAppearance
    $window.Title = "龙龙 · 陪伴小窗 · $($footerText.Text)"
    $window.ToolTip = "$($footerText.Text) · $($chat.Model)"
    $state.FooterUntil = $clock.ElapsedMilliseconds + 3500
    if ($state.Sound -and $chat.Activity -in @('completed','failed')) { [Media.SystemSounds]::Asterisk.Play() }
})
$chatTimer.Start()
