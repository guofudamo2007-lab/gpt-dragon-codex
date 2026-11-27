<#
.SYNOPSIS
  GPT Dragon Codex — Windows Native Transparent Always-On-Top Companion Pet (WPF)
.DESCRIPTION
  Runs a lightweight, zero-dependency transparent desktop companion window on Windows 10/11.
  Supports dragging, always-on-top toggle, head-pat feedback, mouse follow, 3 forms,
  5 activity states, and calibrated Max/Ultra eye glow. Works offline in Demo Mode without
  Codex quota, or syncs live status from server.mjs when -ServerUrl is supplied.
#>
[CmdletBinding()]
param(
    [string]$ServerUrl = '',
    [ValidateSet('sm', 'md', 'lg')]
    [string]$Size = 'md',
    [switch]$Demo,
    [switch]$NoTopmost
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Ensure STA apartment state for WPF
if ([System.Threading.Thread]::CurrentThread.ApartmentState -ne [System.Threading.ApartmentState]::STA) {
    $argsList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', $PSCommandPath, '-Size', $Size)
    if ($ServerUrl) { $argsList += @('-ServerUrl', $ServerUrl) }
    if ($Demo) { $argsList += '-Demo' }
    if ($NoTopmost) { $argsList += '-NoTopmost' }
    & powershell.exe @argsList
    exit $LASTEXITCODE
}

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Net.Http

$packageRoot = Split-Path -Parent $PSScriptRoot
$awakePath = Join-Path $packageRoot 'assets\dragon-awake.png'
$idlePath  = Join-Path $packageRoot 'assets\dragon-idle.png'
if (-not (Test-Path -LiteralPath $awakePath) -or -not (Test-Path -LiteralPath $idlePath)) {
    throw 'Missing dragon sprite assets under assets\dragon-awake.png / assets\dragon-idle.png.'
}

function New-BitmapSource([string]$path) {
    $bmp = New-Object System.Windows.Media.Imaging.BitmapImage
    $bmp.BeginInit()
    $bmp.UriSource = New-Object System.Uri($path)
    $bmp.CacheOption = [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    $bmp.EndInit()
    $bmp.Freeze()
    return $bmp
}

$awakeBitmap = New-BitmapSource $awakePath
$idleBitmap  = New-BitmapSource $idlePath

$sizeMap = @{ sm = 200; md = 260; lg = 320 }
$currentSizeKey = $Size
$initialPx = $sizeMap[$currentSizeKey]

$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="龙龙 · 陪伴小窗"
        Width="$($initialPx + 40)" Height="$($initialPx + 64)"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ResizeMode="NoResize" ShowInTaskbar="True">
  <Grid x:Name="RootGrid" Background="Transparent">
    <Grid.RowDefinitions>
      <RowDefinition Height="28"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="28"/>
    </Grid.RowDefinitions>

    <Border x:Name="BubbleBorder" Grid.Row="0" HorizontalAlignment="Center" VerticalAlignment="Bottom"
            CornerRadius="11" Padding="9,3" Visibility="Collapsed"
            Background="#EEFAF7FF" BorderBrush="#CCD6C4EE" BorderThickness="1">
      <TextBlock x:Name="BubbleText" FontSize="11" Foreground="#6C4DA6" FontFamily="Microsoft YaHei UI, Segoe UI" Text=""/>
    </Border>

    <Grid x:Name="StageGrid" Grid.Row="1" Width="$initialPx" Height="$initialPx" HorizontalAlignment="Center" VerticalAlignment="Center" RenderTransformOrigin="0.5,0.84">
      <Grid.RenderTransform>
        <TransformGroup>
          <ScaleTransform x:Name="RigScale" ScaleX="1" ScaleY="1"/>
          <RotateTransform x:Name="RigRotate" Angle="0"/>
          <TranslateTransform x:Name="RigTranslate" X="0" Y="0"/>
        </TransformGroup>
      </Grid.RenderTransform>

      <Image x:Name="IdleImage" Stretch="Uniform" RenderOptions.BitmapScalingMode="HighQuality" Opacity="1"/>
      <Image x:Name="AwakeImage" Stretch="Uniform" RenderOptions.BitmapScalingMode="HighQuality" Opacity="0"/>

      <Canvas x:Name="OverlayCanvas" Width="$initialPx" Height="$initialPx" IsHitTestVisible="False">
        <Ellipse x:Name="LeftEyeHalo" Opacity="0">
          <Ellipse.Effect><BlurEffect Radius="10"/></Ellipse.Effect>
        </Ellipse>
        <Ellipse x:Name="RightEyeHalo" Opacity="0">
          <Ellipse.Effect><BlurEffect Radius="10"/></Ellipse.Effect>
        </Ellipse>

        <Ellipse x:Name="LeftEyeRay" Opacity="0">
          <Ellipse.Effect><BlurEffect Radius="2"/></Ellipse.Effect>
        </Ellipse>
        <Ellipse x:Name="RightEyeRay" Opacity="0">
          <Ellipse.Effect><BlurEffect Radius="2"/></Ellipse.Effect>
        </Ellipse>

        <Ellipse x:Name="LeftEyeCore" Opacity="0">
          <Ellipse.Effect><BlurEffect Radius="2.5"/></Ellipse.Effect>
        </Ellipse>
        <Ellipse x:Name="RightEyeCore" Opacity="0">
          <Ellipse.Effect><BlurEffect Radius="2.5"/></Ellipse.Effect>
        </Ellipse>

        <Border x:Name="StatusBadge" CornerRadius="99" Padding="6,1" Opacity="0"
                Background="#F0FFF6E8" BorderBrush="#D0AE8046" BorderThickness="1.2">
          <TextBlock x:Name="StatusBadgeText" FontSize="12" FontWeight="Bold" Foreground="#AE8046" Text="!"/>
        </Border>
      </Canvas>
    </Grid>

    <Border x:Name="FooterPill" Grid.Row="2" HorizontalAlignment="Center" VerticalAlignment="Top"
            CornerRadius="99" Padding="9,2" Opacity="0.82"
            Background="#D8FFFFFF" BorderBrush="#CCDAD1EC" BorderThickness="1">
      <TextBlock x:Name="FooterText" FontSize="10" Foreground="#5A4F75" FontFamily="Microsoft YaHei UI, Segoe UI" Text="演示 · 清醒 · 待机"/>
    </Border>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader ([xml]$xaml)
$window = [Windows.Markup.XamlReader]::Load($reader)
$window.Topmost = (-not $NoTopmost)

# Position neatly at bottom-right work area
$workArea = [System.Windows.SystemParameters]::WorkArea
$window.Left = [Math]::Max(20, $workArea.Right - $window.Width - 28)
$window.Top  = [Math]::Max(20, $workArea.Bottom - $window.Height - 28)

$stageGrid      = $window.FindName('StageGrid')
$overlayCanvas  = $window.FindName('OverlayCanvas')
$idleImage      = $window.FindName('IdleImage')
$awakeImage     = $window.FindName('AwakeImage')
$rigScale       = $window.FindName('RigScale')
$rigRotate      = $window.FindName('RigRotate')
$rigTranslate   = $window.FindName('RigTranslate')
$leftEyeCore    = $window.FindName('LeftEyeCore')
$rightEyeCore   = $window.FindName('RightEyeCore')
$leftEyeHalo    = $window.FindName('LeftEyeHalo')
$rightEyeHalo   = $window.FindName('RightEyeHalo')
$leftEyeRay     = $window.FindName('LeftEyeRay')
$rightEyeRay    = $window.FindName('RightEyeRay')
$statusBadge    = $window.FindName('StatusBadge')
$statusBadgeTxt = $window.FindName('StatusBadgeText')
$bubbleBorder   = $window.FindName('BubbleBorder')
$bubbleText     = $window.FindName('BubbleText')
$footerText     = $window.FindName('FooterText')

$idleImage.Source = $idleBitmap
$awakeImage.Source = $awakeBitmap

# Brushes for calibrated white-lavender eye glow
$coreBrush = New-Object System.Windows.Media.RadialGradientBrush
$coreBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(255, 255, 255, 255), 0.0)))
$coreBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(255, 245, 232, 255), 0.65)))
$coreBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(210, 194, 146, 255), 1.0)))
$coreBrush.Freeze()

$haloBrush = New-Object System.Windows.Media.RadialGradientBrush
$haloBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(200, 234, 206, 255), 0.0)))
$haloBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(145, 174, 114, 255), 0.45)))
$haloBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(0, 146, 84, 242), 1.0)))
$haloBrush.Freeze()

$rayBrush = New-Object System.Windows.Media.LinearGradientBrush
$rayBrush.StartPoint = New-Object System.Windows.Point(0, 0.5)
$rayBrush.EndPoint   = New-Object System.Windows.Point(1, 0.5)
$rayBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(0, 174, 114, 255), 0.0)))
$rayBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(190, 224, 186, 255), 0.25)))
$rayBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(255, 255, 255, 255), 0.5)))
$rayBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(190, 224, 186, 255), 0.75)))
$rayBrush.GradientStops.Add((New-Object System.Windows.Media.GradientStop([System.Windows.Media.Color]::FromArgb(0, 174, 114, 255), 1.0)))
$rayBrush.Freeze()

$leftEyeCore.Fill  = $coreBrush
$rightEyeCore.Fill = $coreBrush
$leftEyeHalo.Fill  = $haloBrush
$rightEyeHalo.Fill = $haloBrush
$leftEyeRay.Fill   = $rayBrush
$rightEyeRay.Fill  = $rayBrush

$state = @{
    DemoMode    = ($Demo.IsPresent -or [string]::IsNullOrWhiteSpace($ServerUrl))
    Form        = 'awake'      # sleepy | awake | awakened
    EyeLevel    = 'off'        # off | max | ultra
    Activity    = 'idle'       # idle | running | needs_input | completed | failed
    LiveStatus  = 'idle'
    LiveConn    = 'disconnected'
    PatTicks    = 0
    PatCount    = 0
    BubbleTicks = 0
    Phase       = 0.0
    SpritePx    = $initialPx
}

$patLines = @(
    '收到摸头！思路更清晰了。',
    '头上的龙角有点敏感，不过你摸没关系。',
    '赛博龙角正在充能中～',
    '嗯嗯，一直在这里陪你写代码哦。'
)

function Update-EyeLayout([double]$px) {
    # Exact measured iris coordinates from assets/dragon-awake.png (1254x1254)
    $lx = $px * 0.4237
    $rx = $px * 0.5681
    $ey = $px * 0.3989
    $cw = $px * 0.056
    $ch = $px * 0.051
    $hw = $cw * 2.85
    $hh = $ch * 1.65
    $rw = $cw * 5.3
    $rh = [Math]::Max(2.5, $ch * 0.22)

    foreach ($pair in @(@($leftEyeCore, $lx), @($rightEyeCore, $rx))) {
        $pair[0].Width = $cw; $pair[0].Height = $ch
        [System.Windows.Controls.Canvas]::SetLeft($pair[0], $pair[1] - $cw / 2)
        [System.Windows.Controls.Canvas]::SetTop($pair[0],  $ey - $ch / 2)
    }
    foreach ($pair in @(@($leftEyeHalo, $lx), @($rightEyeHalo, $rx))) {
        $pair[0].Width = $hw; $pair[0].Height = $hh
        [System.Windows.Controls.Canvas]::SetLeft($pair[0], $pair[1] - $hw / 2)
        [System.Windows.Controls.Canvas]::SetTop($pair[0],  $ey - $hh / 2)
    }
    foreach ($pair in @(@($leftEyeRay, $lx), @($rightEyeRay, $rx))) {
        $pair[0].Width = $rw; $pair[0].Height = $rh
        [System.Windows.Controls.Canvas]::SetLeft($pair[0], $pair[1] - $rw / 2)
        [System.Windows.Controls.Canvas]::SetTop($pair[0],  $ey - $rh / 2)
    }
    [System.Windows.Controls.Canvas]::SetLeft($statusBadge, $px * 0.74)
    [System.Windows.Controls.Canvas]::SetTop($statusBadge,  $px * 0.12)
}

function Apply-Size([string]$key) {
    $px = $sizeMap[$key]
    $state.SpritePx = $px
    $stageGrid.Width = $px; $stageGrid.Height = $px
    $overlayCanvas.Width = $px; $overlayCanvas.Height = $px
    $window.Width = $px + 40
    $window.Height = $px + 64
    Update-EyeLayout $px
}

function Apply-VisualAppearance {
    $useIdle = ($state.Form -eq 'sleepy' -and $state.EyeLevel -eq 'off')
    $idleImage.Opacity  = if ($useIdle) { 1.0 } else { 0.0 }
    $awakeImage.Opacity = if ($useIdle) { 0.0 } else { 1.0 }

    if ($state.EyeLevel -eq 'ultra') {
        $leftEyeCore.Opacity = 1.0; $rightEyeCore.Opacity = 1.0
        $leftEyeHalo.Opacity = 0.85; $rightEyeHalo.Opacity = 0.85
        $leftEyeRay.Opacity  = 0.96; $rightEyeRay.Opacity  = 0.96
    } elseif ($state.EyeLevel -eq 'max') {
        $leftEyeCore.Opacity = 0.92; $rightEyeCore.Opacity = 0.92
        $leftEyeHalo.Opacity = 0.35; $rightEyeHalo.Opacity = 0.35
        $leftEyeRay.Opacity  = 0.0;  $rightEyeRay.Opacity  = 0.0
    } else {
        $leftEyeCore.Opacity = 0.0; $rightEyeCore.Opacity = 0.0
        $leftEyeHalo.Opacity = 0.0; $rightEyeHalo.Opacity = 0.0
        $leftEyeRay.Opacity  = 0.0; $rightEyeRay.Opacity  = 0.0
    }

    switch ($state.Activity) {
        'needs_input' { $statusBadgeTxt.Text = '!'; $statusBadge.Opacity = 1.0 }
        'completed'   { $statusBadgeTxt.Text = '★'; $statusBadge.Opacity = 1.0 }
        'failed'      { $statusBadgeTxt.Text = '×'; $statusBadge.Opacity = 1.0 }
        'running'     { $statusBadgeTxt.Text = '✦'; $statusBadge.Opacity = 0.9 }
        default       { $statusBadge.Opacity = 0.0 }
    }

    $formCn = switch ($state.Form) { 'sleepy' { '呆萌' } 'awakened' { '觉醒' } default { '清醒' } }
    $actCn  = switch ($state.Activity) { 'running' { '工作中' } 'needs_input' { '等确认' } 'completed' { '已完成' } 'failed' { '出错' } default { '待机' } }
    $glowCn = switch ($state.EyeLevel) { 'ultra' { ' · Ultra' } 'max' { ' · Max' } default { '' } }
    $prefix = if ($state.DemoMode) { '演示' } elseif ($state.LiveConn -eq 'connected') { '真实' } else { '未连接' }
    $footerText.Text = "$prefix · $formCn · $actCn$glowCn"
}

function Trigger-Pat {
    $state.PatTicks = 18
    $state.BubbleTicks = 72
    $bubbleText.Text = $patLines[$state.PatCount % $patLines.Count]
    $bubbleBorder.Visibility = [System.Windows.Visibility]::Visible
    $state.PatCount++
}

# Build Native Right-Click Context Menu
$menu = New-Object System.Windows.Controls.ContextMenu

function Add-MenuAction([System.Windows.Controls.ItemsControl]$parent, [string]$header, [scriptblock]$action) {
    $item = New-Object System.Windows.Controls.MenuItem
    $item.Header = $header
    $item.Add_Click($action)
    [void]$parent.Items.Add($item)
    return $item
}

$formMenu = New-Object System.Windows.Controls.MenuItem; $formMenu.Header = '切换形态'
Add-MenuAction $formMenu '呆萌态（白眼）' { $state.DemoMode = $true; $state.Form = 'sleepy'; $state.EyeLevel = 'off'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $formMenu '清醒态（紫瞳）' { $state.DemoMode = $true; $state.Form = 'awake'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $formMenu '觉醒态（悬浮）' { $state.DemoMode = $true; $state.Form = 'awakened'; Apply-VisualAppearance } | Out-Null
[void]$menu.Items.Add($formMenu)

$glowMenu = New-Object System.Windows.Controls.MenuItem; $glowMenu.Header = '眼部光效 (Max / Ultra)'
Add-MenuAction $glowMenu '关闭发光'   { $state.DemoMode = $true; $state.EyeLevel = 'off'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $glowMenu 'Max 明显发光' { $state.DemoMode = $true; $state.Form = 'awakened'; $state.EyeLevel = 'max'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $glowMenu 'Ultra 爆发光芒' { $state.DemoMode = $true; $state.Form = 'awakened'; $state.EyeLevel = 'ultra'; Apply-VisualAppearance } | Out-Null
[void]$menu.Items.Add($glowMenu)

$actMenu = New-Object System.Windows.Controls.MenuItem; $actMenu.Header = '演示动作状态'
Add-MenuAction $actMenu '待机'     { $state.DemoMode = $true; $state.Activity = 'idle'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $actMenu '工作中'   { $state.DemoMode = $true; $state.Activity = 'running'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $actMenu '等待确认' { $state.DemoMode = $true; $state.Activity = 'needs_input'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $actMenu '已完成'   { $state.DemoMode = $true; $state.Activity = 'completed'; Apply-VisualAppearance } | Out-Null
Add-MenuAction $actMenu '出错'     { $state.DemoMode = $true; $state.Activity = 'failed'; Apply-VisualAppearance } | Out-Null
[void]$menu.Items.Add($actMenu)

$sizeMenu = New-Object System.Windows.Controls.MenuItem; $sizeMenu.Header = '窗口尺寸'
Add-MenuAction $sizeMenu '小号 (200px)' { Apply-Size 'sm' } | Out-Null
Add-MenuAction $sizeMenu '中号 (260px)' { Apply-Size 'md' } | Out-Null
Add-MenuAction $sizeMenu '大号 (320px)' { Apply-Size 'lg' } | Out-Null
[void]$menu.Items.Add($sizeMenu)

[void]$menu.Items.Add((New-Object System.Windows.Controls.Separator))
Add-MenuAction $menu '摸摸龙娘的头' { Trigger-Pat } | Out-Null

$topmostItem = New-Object System.Windows.Controls.MenuItem
$topmostItem.Header = '始终置顶'
$topmostItem.IsCheckable = $true
$topmostItem.IsChecked = $window.Topmost
$topmostItem.Add_Click({ $window.Topmost = $topmostItem.IsChecked })
[void]$menu.Items.Add($topmostItem)

if (-not [string]::IsNullOrWhiteSpace($ServerUrl)) {
    Add-MenuAction $menu '同步真实 Codex 状态' { $state.DemoMode = $false; Apply-VisualAppearance } | Out-Null
}
Add-MenuAction $menu '打开控制台面板' {
    $target = if (-not [string]::IsNullOrWhiteSpace($ServerUrl)) { $ServerUrl } else { Join-Path $packageRoot 'dist\panel.html' }
    Start-Process $target
} | Out-Null
[void]$menu.Items.Add((New-Object System.Windows.Controls.Separator))
Add-MenuAction $menu '退出陪伴小窗' { $window.Close() } | Out-Null
$window.ContextMenu = $menu

# Drag vs Head-Pat click handling
$window.Add_MouseLeftButtonDown({
    param($sender, $e)
    $startPos = [System.Windows.Point]$e.GetPosition($window)
    try { $window.DragMove() } catch {}
    $endPos = [System.Windows.Point]$e.GetPosition($window)
    if ([Math]::Abs($endPos.X - $startPos.X) -lt 4 -and [Math]::Abs($endPos.Y - $startPos.Y) -lt 4) {
        if ($startPos.Y -lt ($window.Height * 0.55)) { Trigger-Pat }
    }
})

# Lightweight 30 FPS Procedural Animation Timer
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(33)
$timer.Add_Tick({
    $state.Phase += 0.085
    $t = $state.Phase
    $tx = 0.0; $ty = 0.0; $rot = 0.0; $sx = 1.0; $sy = 1.0

    switch ($state.Activity) {
        'running' {
            $ty  = -3.0 + [Math]::Sin($t * 2.2) * 3.5
            $rot = [Math]::Sin($t * 1.4) * 1.8
        }
        'needs_input' {
            $ty  = -Math.Abs([Math]::Sin($t * 2.0)) * 6.0
            $rot = [Math]::Sin($t * 2.0) * 2.6
        }
        'completed' {
            $hop = [Math]::Abs([Math]::Sin($t * 2.4))
            $ty  = -$hop * 10.0
            $sx  = 1.0 + (1.0 - $hop) * 0.03
            $sy  = 1.0 - (1.0 - $hop) * 0.03
        }
        'failed' {
            $ty  = 2.0
            $rot = [Math]::Sin($t * 5.0) * 1.8
            $tx  = [Math]::Sin($t * 5.0) * 2.2
        }
        default {
            if ($state.Form -eq 'awakened') {
                $ty  = -5.0 + [Math]::Sin($t * 1.2) * 4.0
                $rot = [Math]::Sin($t * 0.8) * 0.7
            } elseif ($state.Form -eq 'sleepy') {
                $ty  = [Math]::Sin($t * 0.7) * 2.0
                $rot = [Math]::Sin($t * 0.6) * 1.4
            } else {
                $ty  = [Math]::Sin($t * 0.9) * 3.0
                $rot = [Math]::Sin($t * 0.7) * 0.5
            }
        }
    }

    if ($state.PatTicks -gt 0) {
        $p = $state.PatTicks / 18.0
        $squish = [Math]::Sin($p * [Math]::PI) * 0.08
        $sx += $squish
        $sy -= $squish
        $state.PatTicks--
    }
    if ($state.BubbleTicks -gt 0) {
        $state.BubbleTicks--
        if ($state.BubbleTicks -eq 0) { $bubbleBorder.Visibility = [System.Windows.Visibility]::Collapsed }
    }
    if ($state.EyeLevel -eq 'ultra') {
        $pulse = 0.84 + 0.16 * [Math]::Sin($t * 2.1)
        $leftEyeHalo.Opacity = $pulse
        $rightEyeHalo.Opacity = $pulse
    }

    $rigTranslate.X = $tx
    $rigTranslate.Y = $ty
    $rigRotate.Angle = $rot
    $rigScale.ScaleX = $sx
    $rigScale.ScaleY = $sy
})

# Optional live status polling when paired with local server.mjs
$httpClient = $null
$pollTimer = $null
$token = $env:DRAGON_HTTP_TOKEN
if (-not [string]::IsNullOrWhiteSpace($ServerUrl) -and -not [string]::IsNullOrWhiteSpace($token)) {
    $httpClient = New-Object System.Net.Http.HttpClient
    $httpClient.Timeout = [TimeSpan]::FromSeconds(3)
    $httpClient.DefaultRequestHeaders.Add('X-Dragon-Token', $token)
    $pollTimer = New-Object System.Windows.Threading.DispatcherTimer
    $pollTimer.Interval = [TimeSpan]::FromMilliseconds(1500)
    $pollTimer.Add_Tick({
        if ($state.DemoMode) { return }
        try {
            $base = $ServerUrl.TrimEnd('/')
            $raw = $httpClient.GetStringAsync("$base/api/status").GetAwaiter().GetResult()
            $snap = $raw | ConvertFrom-Json
            $state.LiveConn = [string]$snap.connection
            $state.Activity = if ($snap.status) { [string]$snap.status } else { 'idle' }
            $eff = [string]$snap.effort
            if ($eff -eq 'ultra') { $state.Form = 'awakened'; $state.EyeLevel = 'ultra' }
            elseif ($eff -eq 'max') { $state.Form = 'awakened'; $state.EyeLevel = 'max' }
            elseif ($state.LiveConn -eq 'connected') { $state.Form = 'awake'; $state.EyeLevel = 'off' }
            else { $state.Form = 'sleepy'; $state.EyeLevel = 'off' }
            Apply-VisualAppearance
        } catch {}
    })
    $pollTimer.Start()
}

$window.Add_Closed({
    $timer.Stop()
    if ($pollTimer) { $pollTimer.Stop() }
    if ($httpClient) { $httpClient.Dispose() }
})

Update-EyeLayout $initialPx
Apply-VisualAppearance
$timer.Start()
[void]$window.ShowDialog()
