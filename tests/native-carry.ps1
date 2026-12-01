# Replays screen-space drag samples through the WPF gesture handler. The real
# pointer stays available to the user. Optional PNGs contain only pet-window pixels.
param([Parameter(Mandatory)][string]$Out,[switch]$Frames)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName System.Windows.Forms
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
$sample=New-Object Windows.Threading.DispatcherTimer
$sample.Interval=[TimeSpan]::FromMilliseconds(45)
$sample.Add_Tick({
    if (-not $window.IsLoaded) { return }
    try {
        $i=$run.frame
        if ($i -eq 0) {
            $motion=[DragonCarry]::new()
            $motion.Begin(.5,.3)
            for ($n=1; $n -le 24; $n++) { $motion.Track(0,$n*.035); $motion.Step(.024,$true) }
            $down=$motion.Root('awake',1254).M22
            for ($n=1; $n -le 32; $n++) { $motion.Track(0,.84-$n*.035); $motion.Step(.024,$true) }
            if ($motion.Root('awake',1254).M22 -lt $down+.03) { throw 'Vertical drag did not stretch and compress' }
            $motion.Step(.024,$false)
            if ($motion.Lift -ne 1 -or $motion.Root('awake',1254).M12 -ne 0) { throw 'Reduced-motion hold is unstable' }
            $motion.Release(); $motion.Step(.024,$false)
            if ($motion.Active) { throw 'Reduced-motion release did not settle immediately' }
            $motion.Begin(.5,.3); $motion.Track(.15,-.05); $motion.Release(); $motion.Step(.024,$true)
            if (-not $motion.Active -or $motion.Lift -le 0) { throw 'Quick flick skipped its reaction' }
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
            $sample.Stop(); $window.Close(); return
        }
        if ($Frames) { Save-CarryFrame $i }
        $run.frame++
    } catch {
        $run.error="Frame $($run.frame): $($_.Exception.Message)"
        $sample.Stop(); $window.Close()
    }
})
# Check vertical response, reduced motion and a down/up pair inside one frame.
# BodySkin.cs is loaded by the real WPF entry point before the timer starts sampling.
$sample.Start()
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts\pet.ps1') -Demo -NoTopmost -NoMouseFollow
if ($run.error) { throw $run.error }
'PASS slow={0:N1}, fast={1:N1}, reverse={2:N1}, held={3:N1} degrees; released to work' -f $run.angles[21],$run.angles[32],$run.angles[45],$run.angles[67]
