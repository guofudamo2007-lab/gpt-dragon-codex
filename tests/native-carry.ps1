# Replays screen-space drag samples through the WPF gesture handler. The real
# pointer stays available to the user. Optional PNGs contain only pet-window pixels.
[CmdletBinding(DefaultParameterSetName='Window')]
param([Parameter(Mandatory,ParameterSetName='Window')][string]$Out,
      [Parameter(ParameterSetName='Window')][switch]$Frames,
      [Parameter(ParameterSetName='Window')][string]$Trace,
      [Parameter(Mandatory,ParameterSetName='Logic')][switch]$LogicOnly)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName System.Windows.Forms
function Test-CarryMotion {
    $motion=[DragonCarry]::new()
    $motion.Begin(.5,.3)
    for ($n=1; $n -le 24; $n++) { $motion.Track(0,$n*.035,$n*.024); $motion.Step(.024,$true) }
    $down=$motion.Root('awake',1254).M22
    for ($n=1; $n -le 32; $n++) { $motion.Track(0,.84-$n*.035,(24+$n)*.024); $motion.Step(.024,$true) }
    if ($motion.Root('awake',1254).M22 -lt $down+.03) { throw 'Vertical drag did not stretch and compress' }
    $motion.Step(.024,$false)
    if ($motion.Lift -ne 1 -or $motion.Root('awake',1254).M12 -ne 0) { throw 'Reduced-motion hold is unstable' }
    $motion.Release(); $motion.Step(.024,$false)
    if ($motion.Active) { throw 'Reduced-motion release did not settle immediately' }
    $motion.Begin(.5,.3); $motion.Track(.15,-.05,2.0); $motion.Release(); $motion.Step(.024,$true)
    if (-not $motion.Active -or $motion.Lift -le 0) { throw 'Quick flick skipped its reaction' }
    foreach ($axis in @('x','y')) {
        $shake=[DragonCarry]::new(); $shake.Begin(.5,.3)
        for ($n=0;$n -lt 75;$n++) {
            $v=.03*[Math]::Sin($n)
            $shake.Track($v,-$v,$n*.04); $shake.Step(.04,$true)
            if ($shake.Dizzy) { throw 'Pointer jitter caused dizziness' }
        }
        for ($n=0;$n -lt 180;$n++) {
            $v=.4*[Math]::Sin($n*.04)
            $shake.Track($v,$v,3+$n*.04); $shake.Step(.04,$true)
            if ($shake.Dizzy) { throw 'Slow repositioning caused dizziness' }
        }
        $shake.Begin(.5,.3)
        for ($n=0;$n -lt 32;$n++) {
            $v=.5*[Math]::Sin($n*[Math]::PI/5)
            if ($axis -eq 'x') { $shake.Track($v,0,11+$n*.04) } else { $shake.Track(0,$v,11+$n*.04) }
            $shake.Step(.04,$false)
        }
        if (-not $shake.Dizzy -or $shake.DizzyPhase -ne 0) { throw 'Missing static dizzy pose for reduced motion' }
    }
    $shake.Release()
    for ($n=0;$n -lt 70;$n++) { $shake.Step(.04,$true) }
    if ($shake.Dizzy -or $shake.Active) { throw 'Dizziness survived its recovery interval' }
}
if ($LogicOnly) {
    Add-Type -AssemblyName System.Web.Extensions
    $refs=@([Windows.Controls.Viewport3D].Assembly.Location, [Windows.Media.Media3D.MeshGeometry3D].Assembly.Location,
        [Windows.Point].Assembly.Location, [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location,'System.dll','System.Xaml.dll')
    Add-Type -Path (Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts\BodySkin.cs') -ReferencedAssemblies $refs
    Test-CarryMotion
    return
}
$env:LOCALAPPDATA=Join-Path $Out 'preferences'
[void][IO.Directory]::CreateDirectory($env:LOCALAPPDATA)
$run=@{ frame=0; error=''; x=0; y=0; angles=@{} }
function Save-CarryFrame([int]$index) {
    $visual=$window.Content
    $image=[Windows.Media.Imaging.RenderTargetBitmap]::new([int]($visual.ActualWidth*1.5),[int]($visual.ActualHeight*1.5),144,144,[Windows.Media.PixelFormats]::Pbgra32)
    $image.Render($visual)
    $png=New-Object Windows.Media.Imaging.PngBitmapEncoder
    $png.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($image))
    $stream=[IO.File]::Create((Join-Path $Out ('frame-{0:d3}.png' -f $index)))
    try { $png.Save($stream) } finally { $stream.Dispose() }
}
# Optional 24 Hz trace columns: frame,x,y (centres in screen pixels).
# The reference pet was 300 physical pixels wide. Ship a generated zigzag
# as the default fixture; user recordings are never part of the package.
if ($Trace) {
    $trail=@(Import-Csv -LiteralPath $Trace)
} else {
    $trail=@(for ($j=0;$j -lt 56;$j++) {
        [pscustomobject]@{frame=$j; x=110*[Math]::Sin($j*[Math]::PI/6); y=0}
    })
}
$run.sawDizzy=$false
$run.firstDizzy=-1
$sample=New-Object Windows.Threading.DispatcherTimer
$sample.Interval=[TimeSpan]::FromMilliseconds(45)
$sample.Add_Tick({
    if (-not $window.IsLoaded) { return }
    try {
        $i=$run.frame
        if ($i -eq 0) {
            $window.IsHitTestVisible=$false
            $state.Pass=$true
            [DragonDesktop]::ClickThrough($hwnd,$true)
            Test-CarryMotion
            Set-DemoSelection 'awake' 2 'running'
            Apply-VisualAppearance
            $area=[Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
            Place-Pet ($area.Left+[int]($area.Width*.3)) ($area.Top+[int]($area.Height*.3)) $false
        }
        if ($i -eq 9) {
            $state.StartRect=Get-PetRect
            $state.StartSize=$state.SpritePx
            $state.StartScale=[Windows.PresentationSource]::FromVisual($window).CompositionTarget.TransformToDevice.M22
            $state.GrabPoint=[Windows.Point]::new($state.StartSize*.50,$state.StartSize*.32)
            $state.Sizing=$false
            $state.Dragged=$false
            $state.DragOrigin=[Drawing.Point]::new(0,0)
            Update-PointerGesture ([Drawing.Point]::new(1,1))
            if ($carry.Active) { throw 'A click below threshold triggered a drag pose' }
        }
        if ($i -ge 10 -and $i -le 51) {
            if ($i -le 21) { $run.x+=4 }
            elseif ($i -le 32) { $run.x+=25; $run.y-=4 }
            elseif ($i -le 45) { $run.x-=29 }
            else { $run.y+=15 }
            Update-PointerGesture ([Drawing.Point]::new($run.x,$run.y))
        }
        if ($i -in @(21,32,45,51,67)) {
            $foot=$skin.Grip(0,626,1076)
            $above=$skin.Grip(0,626,700)
            $run.angles[$i]=[Math]::Atan2($above.X-$foot.X,$foot.Y-$above.Y)*180/[Math]::PI
        }
        if ($i -eq 67) {
            if (-not $carry.Held -or $carry.Lift -lt .95) { throw 'Stationary hold lost its raised pose' }
            if ([Windows.SystemParameters]::ClientAreaAnimation -and ($run.angles[32] -lt $run.angles[21]+2 -or $run.angles[45] -gt -3 -or [Math]::Abs($run.angles[67]) -gt 3)) { throw "Unexpected directional angles: $($run.angles.Values)" }
            $state.DragOrigin=$null
            $carry.Release()
        }
        if ($i -eq 99) {
            if ($carry.Active -or $state.Activity -ne 'running' -or $state.PatCount -ne 0) { throw 'Release failed to restore current work' }
            if ($carry.Dizzy) { throw 'A single reversal triggered dizzy mode' }
            $sample.Interval=[TimeSpan]::FromMilliseconds(42)
            $carry.Begin(.5,.32)
            $run.reference=[DragonCarry]::new()
            $run.reference.Begin(.5,.32)
        }
        $k=$i-100
        if ($k -ge 0 -and $k -lt $trail.Count) {
            $row=$trail[$k]
            $x=([double]$row.x-[double]$trail[0].x)/300
            $y=([double]$row.y-[double]$trail[0].y)/300
            $seconds=([int]$row.frame)/24.0
            if (!$carry.Held) { throw "Replay lost its grab at input $k" }
            $carry.Track($x,$y,$seconds)
            $run.reference.Track($x,$y,$seconds)
            if ($carry.Dizzy -and !$run.reference.Dizzy) { throw "Unexpected shake at input $k" }
            if ($carry.DizzyStrength -gt .5 -and !$run.sawDizzy) { $run.sawDizzy=$true; $run.firstDizzy=[int]$row.frame }
        }
        if ($k -eq $trail.Count) { $carry.Release() }
        if ($k -eq $trail.Count+75) {
            if (!$run.sawDizzy -or $carry.Dizzy -or $carry.Active -or $state.Activity -ne 'running' -or $state.PatCount -ne 0) { throw 'Shake failed to trigger, clear, or restore the task pose' }
            $sample.Stop(); $window.Close(); return
        }
        if ($Frames -and (!$Trace -or $k -ge 0)) { Save-CarryFrame $i }
        $run.frame++
    } catch {
        $run.error="Frame $($run.frame): $($_.Exception.Message)"
        $sample.Stop(); $window.Close()
    }
})
$sample.Start()
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts\pet.ps1') -Demo -NoTopmost -NoMouseFollow
if ($run.error) { throw $run.error }
'PASS slow={0:N1}, fast={1:N1}, reverse={2:N1}, held={3:N1} degrees; released to work' -f $run.angles[21],$run.angles[32],$run.angles[45],$run.angles[67]

'PASS shake triggered at input frame {0}; stationary recovery completed' -f $run.firstDizzy
