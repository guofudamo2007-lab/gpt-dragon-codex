<#
.SYNOPSIS
  GPT Dragon Codex — Windows Native Transparent Always-On-Top Companion Pet (WPF)
.DESCRIPTION
  Runs a lightweight, zero-dependency transparent desktop companion window on Windows 10/11.
  Supports dragging, always-on-top toggle, window opacity, head-pat feedback, mouse follow,
  3 forms, 5 activity states (with form-specific motion differences), calibrated Max/Ultra eye glow,
  offline Demo Mode (-Demo without -ServerUrl), and bidirectional sync with local server.mjs.
#>
[CmdletBinding()]
param(
    [string]$ServerUrl = '',
    [ValidateSet('sm', 'md', 'lg')]
    [string]$Size = 'md',
    [switch]$Demo,
    [switch]$NoTopmost,
    [switch]$NoMouseFollow
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Ensure STA apartment state for WPF
if ([System.Threading.Thread]::CurrentThread.ApartmentState -ne [System.Threading.ApartmentState]::STA) {
    $psExe = Join-Path $PSHOME 'powershell.exe'
    if (-not (Test-Path -LiteralPath $psExe -PathType Leaf)) { $psExe = 'powershell.exe' }
    $argsList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', $PSCommandPath, '-Size', $Size)
    if (-not [string]::IsNullOrWhiteSpace($ServerUrl)) { $argsList += @('-ServerUrl', $ServerUrl) }
    if ($Demo) { $argsList += '-Demo' }
    if ($NoTopmost) { $argsList += '-NoTopmost' }
    if ($NoMouseFollow) { $argsList += '-NoMouseFollow' }
    & $psExe @argsList
    exit $LASTEXITCODE
}

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Net.Http

if (-not ([System.Management.Automation.PSTypeName]'DragonNativeMouse').Type) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class DragonNativeMouse {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }
    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);
}
"@
}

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

function Get-SafeProp($obj, [string]$name, $default = $null) {
    if ($null -eq $obj) { return $default }
    $prop = $obj.PSObject.Properties[$name]
    if ($null -eq $prop) { return $default }
    return $prop.Value
}

function Clamp-Double([double]$val, [double]$min, [double]$max) {
    if ([double]::IsNaN($val) -or [double]::IsInfinity($val)) { return $min }
    return [Math]::Min($max, [Math]::Max($min, $val))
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
        Width="$($initialPx + 44)" Height="$($initialPx + 70)"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ResizeMode="NoResize" ShowInTaskbar="True">
  <Grid x:Name="RootGrid" Background="Transparent">
    <Grid.RowDefinitions>
      <RowDefinition Height="30"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="30"/>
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
        <Canvas x:Name="EyeLayerCanvas" Width="$initialPx" Height="$initialPx">
          <Canvas.RenderTransform>
            <TranslateTransform x:Name="EyeParallax" X="0" Y="0"/>
          </Canvas.RenderTransform>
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
        </Canvas>

        <Border x:Name="StatusBadge" CornerRadius="99" Padding="7,1" Opacity="0"
                Background="#F0FFF6E8" BorderBrush="#D0AE8046" BorderThickness="1.2">
          <TextBlock x:Name="StatusBadgeText" FontSize="12" FontWeight="Bold" Foreground="#AE8046" Text="!"/>
        </Border>
      </Canvas>
    </Grid>

    <Border x:Name="FooterPill" Grid.Row="2" HorizontalAlignment="Center" VerticalAlignment="Top"
            CornerRadius="99" Padding="10,2" Opacity="0.88"
            Background="#E0FFFFFF" BorderBrush="#CCDAD1EC" BorderThickness="1">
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
$eyeLayerCanvas = $window.FindName('EyeLayerCanvas')
$eyeParallax    = $window.FindName('EyeParallax')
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
$footerPill     = $window.FindName('FooterPill')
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

$previewLevels = @(
    @{ Value = 'sleepy'; Label = '轻度'; Form = 'sleepy' },
    @{ Value = 'drowsy'; Label = '较低'; Form = 'sleepy' },
    @{ Value = 'awake';  Label = '中等'; Form = 'awake' },
    @{ Value = 'max';    Label = 'Max';  Form = 'awakened' },
    @{ Value = 'ultra';  Label = 'Ultra'; Form = 'awakened' }
)

$hasServer = -not [string]::IsNullOrWhiteSpace($ServerUrl) -and -not [string]::IsNullOrWhiteSpace($env:DRAGON_HTTP_TOKEN)
$state = @{
    HasServer           = $hasServer
    DemoMode            = ($Demo.IsPresent -or -not $hasServer)
    DemoForm            = 'auto'    # auto | sleepy | awake | awakened
    EffortIndex         = 2         # 0..4
    Form                = 'awake'   # sleepy | awake | awakened
    EyeLevel            = 'off'     # off | max | ultra
    EyeIntensity        = 0.0
    Activity            = 'idle'    # idle | running | needs_input | completed | failed | interrupted | unknown
    LiveConn            = 'disconnected'
    ServerConn          = if ($hasServer) { 'connecting' } else { 'offline' } # connecting | online | disconnected | offline
    ServerDemoOnly      = $false
    ConsecutiveFailures = 0
    LastSuccessTime     = $null
    LastSyncedRevision  = -1
    PendingDemoPost     = $false
    StatusGetTask       = $null
    DemoGetTask         = $null
    DemoPostTask        = $null
    PatTicks            = 0
    PatCount            = 0
    BubbleTicks         = 0
    Phase               = 0.0
    SpritePx            = $initialPx
    MouseFollow         = (-not $NoMouseFollow)
    FollowShiftX        = 0.0
    FollowShiftY        = 0.0
    FollowTilt          = 0.0
    FollowEyeX          = 0.0
    FollowEyeY          = 0.0
}

$patLinesByForm = @{
    sleepy = @(
        '唔姆…再让我眯五秒钟嘛…',
        '摸头的话…口水会流得更开心哦。',
        '轻轻摸就好，我在蓄力醒过来呢。'
    )
    awake = @(
        '收到摸头！思路更清晰了。',
        '头上的龙角有点敏感，不过你摸没关系。',
        '嗯嗯，随时可以陪你一起写代码。'
    )
    awakened = @(
        '赛博龙角接收到能量充能！',
        '检测到摸头指令，专注度维持最高档。',
        '哼哼，就算在发光也可以摸头哦。'
    )
}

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
    $eyeLayerCanvas.Width = $px; $eyeLayerCanvas.Height = $px
    $window.Width = $px + 44
    $window.Height = $px + 70
    Update-EyeLayout $px
}

function Resolve-VisualFromState([string]$selectedValue, [double]$progress, [bool]$connected, [bool]$isDemo, [string]$demoForm, [string]$rawActivity) {
    $val = if ($selectedValue) { $selectedValue.ToLowerInvariant() } else { '' }
    $p = Clamp-Double $progress 0.0 1.0

    if (-not $isDemo -and -not $connected) {
        $autoForm = 'sleepy'
    } elseif ($val -eq 'ultra' -or $val -eq 'max' -or $p -ge 0.72) {
        $autoForm = 'awakened'
    } elseif ($p -lt 0.35 -and $val -ne 'medium' -and $val -ne 'awake') {
        $autoForm = 'sleepy'
    } else {
        $autoForm = 'awake'
    }

    if ($isDemo -and $demoForm -in @('sleepy', 'awake', 'awakened')) {
        $form = $demoForm
    } else {
        $form = $autoForm
    }

    $eyeLevel = 'off'
    $eyeIntensity = 0.0
    if ($val -eq 'ultra') {
        $eyeLevel = 'ultra'
        $eyeIntensity = 1.0
    } elseif ($val -eq 'max') {
        $eyeLevel = 'max'
        $eyeIntensity = 0.85
    } elseif (-not ($form -eq 'sleepy')) {
        if ($p -ge 0.6) {
            $eyeLevel = 'max'
            $eyeIntensity = [Math]::Pow(($p - 0.6) / 0.4, 1.5)
        }
    }
    if ($form -eq 'sleepy' -and $val -notin @('max', 'ultra')) {
        $eyeLevel = 'off'
        $eyeIntensity = 0.0
    }

    return @{
        Form         = $form
        EyeLevel     = $eyeLevel
        EyeIntensity = $eyeIntensity
        Activity     = $rawActivity
    }
}

function Set-DemoSelection([string]$demoForm, [int]$effortIdx, [string]$activity) {
    $level = $previewLevels[[Math]::Min($previewLevels.Count - 1, [Math]::Max(0, $effortIdx))]
    $progress = if ($previewLevels.Count -gt 1) { $effortIdx / [double]($previewLevels.Count - 1) } else { 0.0 }
    $vis = Resolve-VisualFromState $level.Value $progress $true $true $demoForm $activity
    $state.DemoMode = $true
    $state.DemoForm = $demoForm
    $state.EffortIndex = $effortIdx
    $state.Form = $vis.Form
    $state.EyeLevel = $vis.EyeLevel
    $state.EyeIntensity = $vis.EyeIntensity
    $state.Activity = $vis.Activity
}

function Apply-VisualAppearance {
    $useIdle = ($state.Form -eq 'sleepy' -and $state.EyeIntensity -eq 0.0)
    $idleImage.Opacity  = if ($useIdle) { 1.0 } else { 0.0 }
    $awakeImage.Opacity = if ($useIdle) { 0.0 } else { 1.0 }

    $intensity = Clamp-Double ([double]$state.EyeIntensity) 0.0 1.0
    if ($state.EyeLevel -eq 'ultra') {
        $leftEyeCore.Opacity = 1.0; $rightEyeCore.Opacity = 1.0
        $leftEyeHalo.Opacity = 0.85; $rightEyeHalo.Opacity = 0.85
        $leftEyeRay.Opacity  = 0.96; $rightEyeRay.Opacity  = 0.96
    } elseif ($state.EyeLevel -eq 'max') {
        $coreOp = if ($intensity -gt 0.0) { [Math]::Max(0.45, $intensity) } else { 0.88 }
        $leftEyeCore.Opacity = $coreOp; $rightEyeCore.Opacity = $coreOp
        $leftEyeHalo.Opacity = 0.36 * $coreOp; $rightEyeHalo.Opacity = 0.36 * $coreOp
        $leftEyeRay.Opacity  = 0.0;  $rightEyeRay.Opacity  = 0.0
    } else {
        $leftEyeCore.Opacity = 0.0; $rightEyeCore.Opacity = 0.0
        $leftEyeHalo.Opacity = 0.0; $rightEyeHalo.Opacity = 0.0
        $leftEyeRay.Opacity  = 0.0; $rightEyeRay.Opacity  = 0.0
    }

    switch ($state.Activity) {
        'needs_input' { $statusBadgeTxt.Text = '!'; $statusBadgeTxt.Foreground = '#AE8046'; $statusBadge.BorderBrush = '#D0AE8046'; $statusBadge.Opacity = 1.0 }
        'completed'   { $statusBadgeTxt.Text = '★'; $statusBadgeTxt.Foreground = '#568B75'; $statusBadge.BorderBrush = '#D0568B75'; $statusBadge.Opacity = 1.0 }
        'failed'      { $statusBadgeTxt.Text = '×'; $statusBadgeTxt.Foreground = '#B66774'; $statusBadge.BorderBrush = '#D0B66774'; $statusBadge.Opacity = 1.0 }
        'running'     { $statusBadgeTxt.Text = '✦'; $statusBadgeTxt.Foreground = '#7556AE'; $statusBadge.BorderBrush = '#D08C72C3'; $statusBadge.Opacity = 0.95 }
        'unknown'     { $statusBadgeTxt.Text = '?'; $statusBadgeTxt.Foreground = '#AE8046'; $statusBadge.BorderBrush = '#D0AE8046'; $statusBadge.Opacity = 1.0 }
        default       { $statusBadge.Opacity = 0.0 }
    }

    $formCn = switch ($state.Form) { 'sleepy' { '呆萌' } 'awakened' { '觉醒' } default { '清醒' } }
    $actCn  = switch ($state.Activity) { 'running' { '工作中' } 'needs_input' { '等确认' } 'completed' { '已完成' } 'failed' { '出错' } 'interrupted' { '已停止' } 'unknown' { '待确认' } default { '待机' } }
    $glowCn = switch ($state.EyeLevel) { 'ultra' { ' · Ultra' } 'max' { ' · Max' } default { '' } }

    if ($state.HasServer -and $state.ServerConn -eq 'disconnected') {
        $footerPill.BorderBrush = '#D0B66774'
        $footerText.Foreground = '#9B4857'
        if ($state.DemoMode) {
            $footerText.Text = "演示(服务失联) · $formCn · $actCn$glowCn"
        } else {
            $timeHint = if ($null -ne $state.LastSuccessTime) { " · $($state.LastSuccessTime.ToString('HH:mm:ss'))" } else { '' }
            $footerText.Text = "服务已失联 · 状态待确认$timeHint"
        }
        $window.ToolTip = if ($null -ne $state.LastSuccessTime) { "与本地服务断开，上次同步时间：$($state.LastSuccessTime.ToString('HH:mm:ss'))" } else { '暂未连接到底层本地服务' }
    } else {
        $footerPill.BorderBrush = '#CCDAD1EC'
        $footerText.Foreground = '#5A4F75'
        $prefix = if (-not $state.HasServer) {
            '离线演示'
        } elseif ($state.DemoMode) {
            '演示同步'
        } elseif ($state.LiveConn -eq 'connected') {
            '真实'
        } else {
            '未连接 Codex'
        }
        $footerText.Text = "$prefix · $formCn · $actCn$glowCn"
        $window.ToolTip = $null
    }
}

$httpClient = $null

function Send-DemoSync {
    if (-not $state.HasServer -or $null -eq $httpClient) { return }
    try {
        $base = $ServerUrl.TrimEnd('/')
        $payload = @{
            active      = [bool]$state.DemoMode
            form        = [string]$state.DemoForm
            effortIndex = [int]$state.EffortIndex
            activity    = [string]$state.Activity
            patCount    = [int]$state.PatCount
        } | ConvertTo-Json -Compress
        $content = New-Object System.Net.Http.StringContent($payload, [System.Text.Encoding]::UTF8, 'application/json')
        $state.PendingDemoPost = $true
        $state.DemoPostTask = $httpClient.PostAsync("$base/api/demo", $content)
    } catch {}
}

function Trigger-Pat([bool]$broadcast = $true) {
    $state.PatTicks = 18
    $state.BubbleTicks = 78
    $lines = $patLinesByForm[$state.Form]
    if ($null -eq $lines) { $lines = $patLinesByForm['awake'] }
    $bubbleText.Text = $lines[$state.PatCount % $lines.Count]
    $bubbleBorder.Visibility = [System.Windows.Visibility]::Visible
    if ($broadcast) {
        $state.PatCount++
        Send-DemoSync
    }
}

# Initialize default demo appearance when starting in Demo mode
if ($state.DemoMode) {
    Set-DemoSelection $state.DemoForm $state.EffortIndex 'idle'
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

$effortMenu = New-Object System.Windows.Controls.MenuItem; $effortMenu.Header = '演示档位'
for ($i = 0; $i -lt $previewLevels.Count; $i++) {
    $idx = $i
    $lvl = $previewLevels[$i]
    Add-MenuAction $effortMenu "$($lvl.Label) ($($lvl.Value))" {
        Set-DemoSelection $state.DemoForm $idx $state.Activity
        Apply-VisualAppearance
        Send-DemoSync
    }.GetNewClosure() | Out-Null
}
[void]$menu.Items.Add($effortMenu)

$formMenu = New-Object System.Windows.Controls.MenuItem; $formMenu.Header = '切换形态'
Add-MenuAction $formMenu '自动跟随档位' { Set-DemoSelection 'auto' $state.EffortIndex $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $formMenu '呆萌态（白眼）' { Set-DemoSelection 'sleepy' $state.EffortIndex $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $formMenu '清醒态（紫瞳）' { Set-DemoSelection 'awake' $state.EffortIndex $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $formMenu '觉醒态（悬浮）' { Set-DemoSelection 'awakened' $state.EffortIndex $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
[void]$menu.Items.Add($formMenu)

$glowMenu = New-Object System.Windows.Controls.MenuItem; $glowMenu.Header = '眼部光效 (Max / Ultra)'
Add-MenuAction $glowMenu '关闭发光（中等）' { Set-DemoSelection 'auto' 2 $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $glowMenu 'Max 明显发光'     { Set-DemoSelection 'awakened' 3 $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $glowMenu 'Ultra 爆发光芒'   { Set-DemoSelection 'awakened' 4 $state.Activity; Apply-VisualAppearance; Send-DemoSync } | Out-Null
[void]$menu.Items.Add($glowMenu)

$actMenu = New-Object System.Windows.Controls.MenuItem; $actMenu.Header = '演示动作状态'
Add-MenuAction $actMenu '待机'     { Set-DemoSelection $state.DemoForm $state.EffortIndex 'idle'; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $actMenu '工作中'   { Set-DemoSelection $state.DemoForm $state.EffortIndex 'running'; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $actMenu '等待确认' { Set-DemoSelection $state.DemoForm $state.EffortIndex 'needs_input'; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $actMenu '已完成'   { Set-DemoSelection $state.DemoForm $state.EffortIndex 'completed'; Apply-VisualAppearance; Send-DemoSync } | Out-Null
Add-MenuAction $actMenu '出错'     { Set-DemoSelection $state.DemoForm $state.EffortIndex 'failed'; Apply-VisualAppearance; Send-DemoSync } | Out-Null
[void]$menu.Items.Add($actMenu)

$sizeMenu = New-Object System.Windows.Controls.MenuItem; $sizeMenu.Header = '窗口尺寸'
Add-MenuAction $sizeMenu '小号 (200px)' { Apply-Size 'sm' } | Out-Null
Add-MenuAction $sizeMenu '中号 (260px)' { Apply-Size 'md' } | Out-Null
Add-MenuAction $sizeMenu '大号 (320px)' { Apply-Size 'lg' } | Out-Null
[void]$menu.Items.Add($sizeMenu)

$opacityMenu = New-Object System.Windows.Controls.MenuItem; $opacityMenu.Header = '窗口透明度'
$opacityItems = @()
foreach ($opt in @(
    @{ Label = '100% 不透明'; Value = 1.0 },
    @{ Label = '85% 微透'; Value = 0.85 },
    @{ Label = '70% 半透'; Value = 0.70 },
    @{ Label = '55% 轻透'; Value = 0.55 }
)) {
    $val = [double]$opt.Value
    $opItem = New-Object System.Windows.Controls.MenuItem
    $opItem.Header = $opt.Label
    $opItem.IsCheckable = $true
    $opItem.IsChecked = ($val -eq 1.0)
    $opItem.Add_Click({
        $window.Opacity = $val
        foreach ($other in $opacityItems) { $other.IsChecked = ($other -eq $opItem) }
    }.GetNewClosure())
    [void]$opacityMenu.Items.Add($opItem)
    $opacityItems += $opItem
}
[void]$menu.Items.Add($opacityMenu)

[void]$menu.Items.Add((New-Object System.Windows.Controls.Separator))
Add-MenuAction $menu '摸摸龙娘的头' { Trigger-Pat $true } | Out-Null

$followItem = New-Object System.Windows.Controls.MenuItem
$followItem.Header = '鼠标跟随'
$followItem.IsCheckable = $true
$followItem.IsChecked = $state.MouseFollow
$followItem.Add_Click({ $state.MouseFollow = $followItem.IsChecked })
[void]$menu.Items.Add($followItem)

$topmostItem = New-Object System.Windows.Controls.MenuItem
$topmostItem.Header = '始终置顶'
$topmostItem.IsCheckable = $true
$topmostItem.IsChecked = $window.Topmost
$topmostItem.Add_Click({ $window.Topmost = $topmostItem.IsChecked })
[void]$menu.Items.Add($topmostItem)

if ($state.HasServer) {
    Add-MenuAction $menu '切回真实 Codex 状态' {
        if ($state.ServerDemoOnly) {
            $bubbleText.Text = '当前服务处于演示隔离模式，请使用不带 -Demo 的普通启动以连接真实 Codex。'
            $bubbleBorder.Visibility = [System.Windows.Visibility]::Visible
            $state.BubbleTicks = 110
            return
        }
        $state.DemoMode = $false
        Send-DemoSync
        Apply-VisualAppearance
    } | Out-Null
    Add-MenuAction $menu '打开 Web 陪伴小窗' {
        $base = $ServerUrl.TrimEnd('/')
        $target = if ($state.DemoMode) { "$base/pet?demo=1" } else { "$base/pet" }
        Start-Process $target
    } | Out-Null
}

Add-MenuAction $menu '打开控制台面板' {
    $target = if ($state.HasServer) {
        $base = $ServerUrl.TrimEnd('/')
        if ($state.DemoMode) { "$base/?demo=1" } else { "$base/" }
    } else {
        Join-Path $packageRoot 'dist\panel.html'
    }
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
        if ($startPos.Y -lt ($window.Height * 0.60)) { Trigger-Pat $true }
    }
})

# Lightweight 30 FPS Procedural Animation & Damped Mouse Follow Timer
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(33)
$timer.Add_Tick({
    $state.Phase += 0.085
    $t = $state.Phase
    $tx = 0.0; $ty = 0.0; $rot = 0.0; $sx = 1.0; $sy = 1.0

    # Form × Activity differentiated motion
    switch ($state.Activity) {
        'running' {
            if ($state.Form -eq 'awakened') {
                $ty  = -9.5 + [Math]::Sin($t * 2.9) * 4.5
                $rot = [Math]::Sin($t * 1.9) * 1.3
            } elseif ($state.Form -eq 'sleepy') {
                $ty  = -1.5 + [Math]::Sin($t * 1.5) * 2.0
                $rot = [Math]::Sin($t * 1.2) * 1.6
            } else {
                $ty  = -3.5 + [Math]::Sin($t * 2.2) * 3.2
                $rot = [Math]::Sin($t * 1.5) * 1.8
            }
        }
        'needs_input' {
            if ($state.Form -eq 'awakened') {
                $ty  = -5.0 - [Math]::Abs([Math]::Sin($t * 2.3)) * 7.0
                $rot = [Math]::Sin($t * 2.3) * 3.2
            } elseif ($state.Form -eq 'sleepy') {
                $ty  = -[Math]::Abs([Math]::Sin($t * 1.5)) * 3.0
                $rot = [Math]::Sin($t * 1.5) * 3.0
            } else {
                $ty  = -[Math]::Abs([Math]::Sin($t * 2.0)) * 5.8
                $rot = [Math]::Sin($t * 2.0) * 2.6
            }
        }
        'completed' {
            $hop = [Math]::Abs([Math]::Sin($t * 2.4))
            if ($state.Form -eq 'awakened') {
                $ty  = -6.0 - $hop * 12.0
                $sx  = 1.0 + (1.0 - $hop) * 0.035
                $sy  = 1.0 - (1.0 - $hop) * 0.035
            } elseif ($state.Form -eq 'sleepy') {
                $ty  = -$hop * 5.0
                $rot = [Math]::Sin($t * 1.4) * 1.2
            } else {
                $ty  = -$hop * 10.0
                $sx  = 1.0 + (1.0 - $hop) * 0.03
                $sy  = 1.0 - (1.0 - $hop) * 0.03
            }
        }
        'failed' {
            if ($state.Form -eq 'awakened') {
                $ty  = -2.5
                $rot = [Math]::Sin($t * 5.6) * 2.5
                $tx  = [Math]::Sin($t * 5.6) * 3.5
            } elseif ($state.Form -eq 'sleepy') {
                $ty  = 3.5
                $rot = [Math]::Sin($t * 3.2) * 1.6
                $tx  = [Math]::Sin($t * 3.2) * 1.6
            } else {
                $ty  = 2.0
                $rot = [Math]::Sin($t * 5.0) * 1.8
                $tx  = [Math]::Sin($t * 5.0) * 2.2
            }
        }
        'unknown' {
            $ty  = [Math]::Sin($t * 0.9) * 2.0
            $rot = [Math]::Sin($t * 0.7) * 1.2
        }
        default {
            if ($state.Form -eq 'awakened') {
                $ty  = -6.0 + [Math]::Sin($t * 1.3) * 4.2
                $rot = [Math]::Sin($t * 0.85) * 0.8
            } elseif ($state.Form -eq 'sleepy') {
                $ty  = [Math]::Sin($t * 0.7) * 2.0
                $rot = [Math]::Sin($t * 0.6) * 1.4
            } else {
                $ty  = [Math]::Sin($t * 0.9) * 3.0
                $rot = [Math]::Sin($t * 0.7) * 0.5
            }
        }
    }

    # Damped mouse follow
    $targetFX = 0.0; $targetFY = 0.0; $targetTilt = 0.0; $targetEyeX = 0.0; $targetEyeY = 0.0
    if ($state.MouseFollow -and $window.IsVisible) {
        $pt = New-Object DragonNativeMouse+POINT
        if ([DragonNativeMouse]::GetCursorPos([ref]$pt)) {
            $src = [System.Windows.PresentationSource]::FromVisual($window)
            $dipX = [double]$pt.X
            $dipY = [double]$pt.Y
            if ($null -ne $src -and $null -ne $src.CompositionTarget) {
                $dipPt = $src.CompositionTarget.TransformFromDevice.Transform((New-Object System.Windows.Point($pt.X, $pt.Y)))
                $dipX = $dipPt.X
                $dipY = $dipPt.Y
            }
            $cx = $window.Left + ($window.Width / 2.0)
            $cy = $window.Top + ($window.Height * 0.44)
            $dx = $dipX - $cx
            $dy = $dipY - $cy
            $dist = [Math]::Sqrt($dx * $dx + $dy * $dy)
            if ($dist -lt 620.0) {
                $nx = Clamp-Double ($dx / 240.0) -1.0 1.0
                $ny = Clamp-Double ($dy / 240.0) -1.0 1.0
                $targetFX = $nx * 4.5
                $targetFY = $ny * 3.2
                $targetTilt = $nx * 3.8
                $targetEyeX = $nx * ($state.SpritePx * 0.0042)
                $targetEyeY = $ny * ($state.SpritePx * 0.0032)
            }
        }
    }
    $state.FollowShiftX += ($targetFX - $state.FollowShiftX) * 0.16
    $state.FollowShiftY += ($targetFY - $state.FollowShiftY) * 0.16
    $state.FollowTilt   += ($targetTilt - $state.FollowTilt) * 0.16
    $state.FollowEyeX   += ($targetEyeX - $state.FollowEyeX) * 0.16
    $state.FollowEyeY   += ($targetEyeY - $state.FollowEyeY) * 0.16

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

    $rigTranslate.X = $tx + $state.FollowShiftX
    $rigTranslate.Y = $ty + $state.FollowShiftY
    $rigRotate.Angle = $rot + $state.FollowTilt
    $rigScale.ScaleX = $sx
    $rigScale.ScaleY = $sy
    $eyeParallax.X = $state.FollowEyeX
    $eyeParallax.Y = $state.FollowEyeY
})

# Non-blocking async polling when paired with local server.mjs
$pollStartTimer = $null
$pollCheckTimer = $null
if ($state.HasServer) {
    $httpClient = New-Object System.Net.Http.HttpClient
    $httpClient.Timeout = [TimeSpan]::FromSeconds(3)
    $httpClient.DefaultRequestHeaders.Add('X-Dragon-Token', $env:DRAGON_HTTP_TOKEN)
    $baseUrl = $ServerUrl.TrimEnd('/')

    $startPollCycle = {
        if ($null -eq $state.StatusGetTask) {
            try { $state.StatusGetTask = $httpClient.GetStringAsync("$baseUrl/api/status") } catch {}
        }
        if ($null -eq $state.DemoGetTask) {
            try { $state.DemoGetTask = $httpClient.GetStringAsync("$baseUrl/api/demo") } catch {}
        }
    }

    $pollCheckTimer = New-Object System.Windows.Threading.DispatcherTimer
    $pollCheckTimer.Interval = [TimeSpan]::FromMilliseconds(180)
    $pollCheckTimer.Add_Tick({
        if ($null -ne $state.DemoPostTask -and $state.DemoPostTask.IsCompleted) {
            try {
                $postResp = $state.DemoPostTask.GetAwaiter().GetResult()
                if ($postResp.IsSuccessStatusCode) {
                    $postBody = $postResp.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
                    $rev = Get-SafeProp $postBody 'revision' -1
                    if ($null -ne $rev -and [int]$rev -gt $state.LastSyncedRevision) {
                        $state.LastSyncedRevision = [int]$rev
                    }
                }
            } catch {}
            $state.DemoPostTask = $null
            $state.PendingDemoPost = $false
        }

        if ($null -ne $state.StatusGetTask -and $null -ne $state.DemoGetTask -and $state.StatusGetTask.IsCompleted -and $state.DemoGetTask.IsCompleted) {
            try {
                $statusRaw = $state.StatusGetTask.GetAwaiter().GetResult()
                $demoRaw   = $state.DemoGetTask.GetAwaiter().GetResult()
                $snap = $statusRaw | ConvertFrom-Json
                $demoPayload = $demoRaw | ConvertFrom-Json

                $state.ConsecutiveFailures = 0
                $state.ServerConn = 'online'
                $state.LastSuccessTime = [DateTime]::Now
                $state.ServerDemoOnly = [bool](Get-SafeProp $snap 'demoOnly' $false)
                $state.LiveConn = [string](Get-SafeProp $snap 'connection' 'disconnected')

                $demoActive = [bool](Get-SafeProp $demoPayload 'active' $false)
                if ($state.ServerDemoOnly) { $demoActive = $true }
                $rev = [int](Get-SafeProp $demoPayload 'revision' 0)

                if (-not $state.PendingDemoPost -and $rev -gt $state.LastSyncedRevision -and ($rev -gt 0 -or $null -ne (Get-SafeProp $demoPayload 'updatedAt' $null))) {
                    $state.LastSyncedRevision = $rev
                    $incomingPat = [int](Get-SafeProp $demoPayload 'patCount' $state.PatCount)
                    $patIncreased = $incomingPat -gt $state.PatCount
                    $state.PatCount = $incomingPat
                    $state.DemoMode = $demoActive
                    $state.DemoForm = [string](Get-SafeProp $demoPayload 'form' 'auto')
                    $state.EffortIndex = [int](Get-SafeProp $demoPayload 'effortIndex' 2)
                    $incomingAct = [string](Get-SafeProp $demoPayload 'activity' 'idle')
                    if ($demoActive) {
                        Set-DemoSelection $state.DemoForm $state.EffortIndex $incomingAct
                    }
                    if ($patIncreased) { Trigger-Pat $false }
                } else {
                    if ($state.ServerDemoOnly) { $state.DemoMode = $true }
                }

                if (-not $state.DemoMode) {
                    $liveAct = [string](Get-SafeProp $snap 'status' 'idle')
                    $liveEff = [string](Get-SafeProp $snap 'effort' '')
                    $liveModel = [string](Get-SafeProp $snap 'model' '')
                    $modelsList = Get-SafeProp $snap 'models' @()
                    $liveProgress = 0.0
                    if ($modelsList -and $liveModel) {
                        $mObj = $modelsList | Where-Object { (Get-SafeProp $_ 'model' '') -eq $liveModel -or (Get-SafeProp $_ 'id' '') -eq $liveModel } | Select-Object -First 1
                        if ($null -ne $mObj) {
                            $effortsRaw = Get-SafeProp $mObj 'supportedReasoningEfforts' @()
                            $effValues = @()
                            foreach ($e in $effortsRaw) {
                                if ($e -is [string]) { $effValues += $e }
                                else {
                                    $ev = Get-SafeProp $e 'reasoningEffort' (Get-SafeProp $e 'effort' '')
                                    if ($ev) { $effValues += [string]$ev }
                                }
                            }
                            $idx = [Array]::IndexOf($effValues, $liveEff)
                            if ($effValues.Count -gt 1 -and $idx -ge 0) {
                                $liveProgress = $idx / [double]($effValues.Count - 1)
                            }
                        }
                    }
                    $vis = Resolve-VisualFromState $liveEff $liveProgress ($state.LiveConn -eq 'connected') $false 'auto' $liveAct
                    $state.Form = $vis.Form
                    $state.EyeLevel = $vis.EyeLevel
                    $state.EyeIntensity = $vis.EyeIntensity
                    $state.Activity = $vis.Activity
                }
                Apply-VisualAppearance
            } catch {
                $state.ConsecutiveFailures++
                $elapsedMs = if ($null -ne $state.LastSuccessTime) { ([DateTime]::Now - $state.LastSuccessTime).TotalMilliseconds } else { 99999 }
                if ($state.ConsecutiveFailures -ge 2 -or $null -eq $state.LastSuccessTime -or $elapsedMs -gt 4000) {
                    $state.ServerConn = 'disconnected'
                    $state.LiveConn = 'disconnected'
                    if (-not $state.DemoMode) {
                        $state.Activity = 'unknown'
                    }
                    Apply-VisualAppearance
                }
            } finally {
                $state.StatusGetTask = $null
                $state.DemoGetTask = $null
            }
        }
    })

    $pollStartTimer = New-Object System.Windows.Threading.DispatcherTimer
    $pollStartTimer.Interval = [TimeSpan]::FromMilliseconds(1000)
    $pollStartTimer.Add_Tick($startPollCycle)
    $pollCheckTimer.Start()
    $pollStartTimer.Start()
    & $startPollCycle
}

$window.Add_Closed({
    $timer.Stop()
    if ($pollStartTimer) { $pollStartTimer.Stop() }
    if ($pollCheckTimer) { $pollCheckTimer.Stop() }
    if ($httpClient) { $httpClient.Dispose() }
})

Update-EyeLayout $initialPx
Apply-VisualAppearance
$timer.Start()
[void]$window.ShowDialog()
