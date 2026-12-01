# Loaded by pet.ps1 only for a pinned, read-only native chat.
$chatRoot = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$threadKey = ([guid]$FollowThreadId).ToString()
$sessionDir = Join-Path $chatRoot 'sessions'
$matchesForChat = @(Get-ChildItem -LiteralPath $sessionDir -Recurse -File -Filter "rollout-*-$threadKey.jsonl")
if ($matchesForChat.Count -ne 1) { throw "找不到唯一的当前聊天事件文件：$threadKey" }
Add-Type -Path (Join-Path $PSScriptRoot 'ChatFollower.cs') -ReferencedAssemblies @('System.dll','System.Core.dll',[System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location)
$signalDir = Join-Path $profileDir ("follow\" + $threadKey)
[void][IO.Directory]::CreateDirectory($signalDir)
$watchPath = Join-Path $signalDir "$PID.watch"
[IO.File]::WriteAllText($watchPath,'')
$receiptPath = Join-Path $signalDir 'last-opened.txt'
$chatReader = [DragonChatFollower]::new($matchesForChat[0].FullName, $threadKey, $signalDir)
$chatName = "聊天 " + $threadKey.Substring(0,8)
$indexPath = Join-Path $chatRoot 'session_index.jsonl'
if ([IO.File]::Exists($indexPath)) {
    try {
        foreach ($line in [IO.File]::ReadLines($indexPath)) {
            if (!$line.Contains($threadKey)) { continue }
            $row = $line | ConvertFrom-Json
            if ($row.id -eq $threadKey -and $row.thread_name) { $chatName = [string]$row.thread_name }
        }
    } catch { Write-Verbose "聊天标题暂不可用" }
}
$shortName = ($chatName -replace '\s+',' ').Trim()
if ($shortName.Length -gt 16) { $shortName = $shortName.Substring(0,15)+'…' }
$state.Work = ''
$state.NoticeKey = ''
$state.ChatNotice = ''
$state.ChatSignature = $null
$state.ChatLabel = '等待聊天状态'
$chatTimer = New-Object Windows.Threading.DispatcherTimer
$chatTimer.Interval = [TimeSpan]::FromMilliseconds(160)
$chatTimer.Add_Tick({
    $chat = $chatReader.Snapshot
    $key = "$($chat.Available)|$($chat.Model)|$($chat.Effort)|$($chat.Activity)|$($chat.Work)|$($chat.Turn)|$($chat.Notice)"
    if ($key -eq $state.ChatSignature) { return }
    $state.ChatSignature = $key
    $state.Activity = $chat.Activity
    $state.Work = $chat.Work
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
    $workLabel = switch ($chat.Work) { 'reading' {'看卷'} 'writing' {'落笔'} default {''} }
    if ($workLabel -and $chat.Activity -eq 'running') { $footerText.Text += " · $workLabel" }
    $window.Title = "龙龙 · 陪伴小窗 · $($footerText.Text)"
    $window.ToolTip = "$($footerText.Text) · $($chat.Model)"
    $state.FooterUntil = $clock.ElapsedMilliseconds + 3500
    $noticeKey = "$($chat.Turn)/$($chat.Notice)"
    if ($noticeKey -ne $state.NoticeKey) {
        $state.NoticeKey = $noticeKey
        $state.ChatNotice = $chat.Notice
        $label = switch ($chat.Notice) {
            'completed' {'已完成'} 'failed' {'任务出错'} 'permission' {'等你确认权限'} 'question' {'等你回答'} default {''}
        }
        $seen = [IO.File]::Exists($receiptPath) -and [IO.File]::ReadAllText($receiptPath) -eq $noticeKey
        $alertPopup.IsOpen = $false
        if ($label -and !$seen) {
            $alertButton.Content = "$shortName · $label ↗"
            $alertButton.ToolTip = "$chatName · 返回这条聊天"
            [Windows.Automation.AutomationProperties]::SetName($alertButton,"$chatName · $label")
            $state.NoticeUntil = 0
            $alertPopup.IsOpen = $true
            if ($state.Sound) { [Media.SystemSounds]::Asterisk.Play() }
        }
    }
})
$chatTimer.Start()
