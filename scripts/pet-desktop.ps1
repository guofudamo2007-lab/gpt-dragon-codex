# Native shell integration. Loaded once after the shared WPF menu is built.
$hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($window)).EnsureHandle()
$clock = [Diagnostics.Stopwatch]::StartNew()
$state.Pure = $true
$state.Sound = $false
$state.Pass = $false
$state.NoticeUntil = 0
$state.FooterUntil = 2800
$state.FooterVisible = $true
$state.NextBlink = 2800
$state.OpenEyesAt = 0
$state.DoubleBlink = $false
$state.LastAlert = ''
$state.LastAppearance = ''
$state.SizeKey = $Size
$state.LastTick = 0
$state.NextScreenCheck = 5000
$state.Face = ''
$state.DragOrigin = $null
$state.WheelRemainder = 0
$state.LastPointer = [Windows.Forms.Cursor]::Position

$hash = [Security.Cryptography.SHA256]::Create()
try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($packageRoot.ToLowerInvariant())
    $profileKey = ([BitConverter]::ToString($hash.ComputeHash($bytes))).Replace('-','').Substring(0,24).ToLowerInvariant()
} finally { $hash.Dispose() }
$profileDir = Join-Path $env:LOCALAPPDATA 'GPTDragonCompanion'
$profilePath = Join-Path $profileDir ("pet-" + $profileKey + ".json")
$prefs = $null
try {
    if (Test-Path -LiteralPath $profilePath) {
        $prefs = Get-Content -LiteralPath $profilePath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ((Get-SafeProp $prefs 'version' 0) -ne 1) { $prefs = $null }
    }
} catch { $prefs = $null }

function Get-PetRect {
    $rect = New-Object DragonDesktop+Rect
    [void][DragonDesktop]::GetWindowRect($hwnd,[ref]$rect)
    return $rect
}

function Place-Pet([int]$x, [int]$y, [bool]$snap) {
    $rect = Get-PetRect
    $w = $rect.Right - $rect.Left
    $h = $rect.Bottom - $rect.Top
    $bounds = New-Object Drawing.Rectangle($x,$y,$w,$h)
    $area = [Windows.Forms.Screen]::FromRectangle($bounds).WorkingArea
    $margin = if ($snap) { [Math]::Round(12 * $w / $window.Width) } else { 0 }
    $x = [DragonDesktop]::Snap($x,$w,$area.Left,$area.Right,$margin)
    $y = [DragonDesktop]::Snap($y,$h,$area.Top,$area.Bottom,$margin)
    if ($x -ne $rect.Left -or $y -ne $rect.Top) { [DragonDesktop]::Move($hwnd,$x,$y) }
}

function Save-PetPreferences {
    if (-not $window.IsLoaded) { return }
    $rect = Get-PetRect
    $data = @{version=1; x=$rect.Left; y=$rect.Top; size=$state.SizeKey; sizeDip=$state.SpritePx; opacity=$window.Opacity
        topmost=$window.Topmost; follow=$state.MouseFollow; pure=$state.Pure; sound=$state.Sound
        pass=$state.Pass; taskbar=$window.ShowInTaskbar}
    $tmp = $null
    try {
        [void][IO.Directory]::CreateDirectory($profileDir)
        $tmp = "$profilePath.$PID.tmp"
        [IO.File]::WriteAllText($tmp,($data | ConvertTo-Json -Compress))
        if ([IO.File]::Exists($profilePath)) { [IO.File]::Replace($tmp,$profilePath,[System.Management.Automation.Language.NullString]::Value) }
        else { [IO.File]::Move($tmp,$profilePath) }
    } catch { Write-Warning "桌宠偏好保存失败：$($_.Exception.Message)" }
    finally { if ($tmp -and [IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
}

function Open-DragonPanel {
    if ($FollowThreadId) {
        Start-Process ("codex://threads/" + ([guid]$FollowThreadId).ToString())
        return
    }
    if ($state.HasServer) { Start-Process ($ServerUrl.TrimEnd('/') + '/') }
    else { Start-Process (Join-Path $packageRoot 'dist\panel.html') }
}

# Keep the grip reachable when the pointer crosses the transparent gap below the feet.
$window.Add_MouseLeave({ $state.FooterUntil = [Math]::Max([long]$state.FooterUntil, $clock.ElapsedMilliseconds + 900L) })
function Update-Footer {
    $visible = -not $state.Pure -or $window.IsMouseOver -or $clock.ElapsedMilliseconds -lt $state.FooterUntil -or $state.ServerConn -eq 'disconnected'
    if ($visible -eq $state.FooterVisible) { return }
    $state.FooterVisible = $visible
    $target = if ($visible) { 0.94 } else { 0.0 }
    $footerPill.IsHitTestVisible = $visible
    $animation = New-Object Windows.Media.Animation.DoubleAnimation
    $animation.To = $target
    $animation.Duration = [TimeSpan]::FromMilliseconds(170)
    $footerPill.BeginAnimation([Windows.UIElement]::OpacityProperty,$animation)
}

function Notify-Task($snapshot) {
    if ($state.ServerDemoOnly) { return }
    $activity = [string](Get-SafeProp $snapshot 'status' '')
    $turn = [string](Get-SafeProp $snapshot 'turnId' '')
    $thread = [string](Get-SafeProp $snapshot 'threadId' '')
    $key = "$thread/$turn/$activity"
    if ($key -eq $state.LastAlert) { return }
    $state.LastAlert = $key
    if (-not $thread -or $activity -notin @('needs_input','completed','failed')) { return }
    $label = @{needs_input='等待你的审批';completed='任务已完成';failed='任务出错'}[$activity]
    $alertButton.Content = "$label · 打开控制台 ↗"
    [Windows.Automation.AutomationProperties]::SetName($alertButton,$label)
    $alertPopup.IsOpen = $true
    $state.NoticeUntil = $clock.ElapsedMilliseconds + 9000
    $state.FooterUntil = $state.NoticeUntil
    if ($state.Sound) { [Media.SystemSounds]::Asterisk.Play() }
}

$tray = New-Object Windows.Forms.NotifyIcon
$trayIcon = New-Object Drawing.Icon((Join-Path $packageRoot 'assets\tray.ico'))
$tray.Icon = $trayIcon
$tray.Text = 'GPT 龙娘 · 双击控制台，右键菜单'
if ($FollowThreadId) { $tray.Text = 'GPT 龙娘 · 当前聊天只读跟随' }
$tray.Visible = $true
$tray.Add_MouseClick({
    param($sender,$eventArgs)
    if ($eventArgs.Button -eq [Windows.Forms.MouseButtons]::Right) {
        $menu.Placement = 'MousePoint'
        $menu.IsOpen = $true
    } elseif ($eventArgs.Button -eq [Windows.Forms.MouseButtons]::Left) {
        $window.Show()
        $window.Topmost = $true
        $topmostItem.IsChecked = $true
        [void]$window.Activate()
    }
})
$tray.Add_MouseDoubleClick({param($sender,$eventArgs)
    if ($eventArgs.Button -eq [Windows.Forms.MouseButtons]::Left) { Open-DragonPanel }
})
# Popup owns its HWND, so approval/result links still work in click-through mode.
$alertPopup = New-Object Windows.Controls.Primitives.Popup
$alertPopup.AllowsTransparency = $true
$alertPopup.PlacementTarget = $stageGrid
$alertPopup.Placement = 'Top'
$alertPopup.StaysOpen = $true
$alertButton = New-Object Windows.Controls.Button
$alertButton.Padding = New-Object Windows.Thickness(12,6,12,6)
$alertButton.Background = '#FFFCF9FF'
$alertButton.Foreground = '#FF583784'
$alertButton.BorderBrush = '#FFAD8DD3'
$alertButton.Cursor = [Windows.Input.Cursors]::Hand
$alertButton.MaxWidth = 290
$alertButton.Add_Click({
    try {
        Open-DragonPanel
        if ($FollowThreadId -and $state.ChatNotice -in @('completed','failed')) {
            [IO.File]::WriteAllText($receiptPath,$state.NoticeKey)
        }
        $alertPopup.IsOpen = $false
    } catch { $alertButton.ToolTip = "未能打开聊天：$($_.Exception.Message)" }
})
$alertPopup.Child = $alertButton
foreach ($spec in @(@('pure','纯净陪伴模式'),@('pass','鼠标穿透（写代码免打扰）'),@('sound','任务轻提示音'),@('taskbar','显示任务栏图标'))) {
    $item = New-Object Windows.Controls.MenuItem
    $item.Header = $spec[1]
    $item.Tag = $spec[0]
    $item.IsCheckable = $true
    $enabled = [bool](Get-SafeProp $prefs $spec[0] ($spec[0] -eq 'pure'))
    if ($spec[0] -eq 'taskbar') { $window.ShowInTaskbar = $enabled }
    else { $state[$spec[0]] = $enabled }
    $item.IsChecked = $enabled
    $item.Add_Click({param($sender,$eventArgs)
        switch ($sender.Tag) {
            'taskbar' { $window.ShowInTaskbar = $sender.IsChecked }
            'pass' { $state.Pass = $sender.IsChecked; [DragonDesktop]::ClickThrough($hwnd,$state.Pass) }
            'pure' { $state.Pure = $sender.IsChecked; Update-Footer }
            'sound' { $state.Sound = $sender.IsChecked }
        }
    })
    $menu.Items.Insert($menu.Items.Count-1,$item)
}
$window.Add_ContentRendered({
    $savedSize = Get-SafeProp $prefs 'size' $Size
    $savedDip = 0
    if ($savedSize -eq 'custom' -and [int]::TryParse([string](Get-SafeProp $prefs 'sizeDip' 0), [ref]$savedDip) -and $savedDip -ge 140 -and $savedDip -le 560) {
        Apply-Size 'custom' $savedDip
    } else {
        if (-not $sizeMap.ContainsKey([string]$savedSize)) { $savedSize = $Size }
        Apply-Size $savedSize
    }
    $window.UpdateLayout()
    $window.Topmost = -not $NoTopmost -and [bool](Get-SafeProp $prefs 'topmost' $true)
    $state.MouseFollow = -not $NoMouseFollow -and [bool](Get-SafeProp $prefs 'follow' $true)
    $followItem.IsChecked = $state.MouseFollow
    $topmostItem.IsChecked = $window.Topmost
    $window.Opacity = Clamp-Double ([double](Get-SafeProp $prefs 'opacity' 1)) 0.55 1
    $rect = Get-PetRect
    Place-Pet (Get-SafeProp $prefs 'x' $rect.Left) (Get-SafeProp $prefs 'y' $rect.Top) $false
    [DragonDesktop]::ClickThrough($hwnd,$state.Pass)
})
$menu.Add_Closed({ Save-PetPreferences })
$window.Add_Closing({ Save-PetPreferences })
$window.Add_Closed({ $alertPopup.IsOpen = $false; $tray.Visible = $false; $tray.Dispose(); $trayIcon.Dispose() })
