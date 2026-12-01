# Interactive Windows regression. The pointer is restored on exit and every press
# is guarded by a Win32 hit-test against this test window.
param([Parameter(Mandatory)][string]$Out, [switch]$Restore)
$ErrorActionPreference = 'Stop'
$testRoot = Split-Path -Parent $PSScriptRoot
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public static class PetMouseTest {
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, int data, UIntPtr extra);
}
"@ -ReferencedAssemblies System.Drawing
$env:LOCALAPPDATA = Join-Path $Out 'pointer-prefs'
[void][IO.Directory]::CreateDirectory($env:LOCALAPPDATA)
$probeState = @{Step=0; Pressed=$false; Error=''; Mouse=$null}
function Send-TestMouse([uint32]$flags,[int]$delta=0) {
    if ([PetMouseTest]::WindowFromPoint([Windows.Forms.Cursor]::Position) -ne $hwnd) { throw 'Pointer left the test pet' }
    [PetMouseTest]::mouse_event($flags,0,0,$delta,[UIntPtr]::Zero)
    if ($flags -eq 2) { $probeState.Pressed=$true }
    if ($flags -eq 4) { $probeState.Pressed=$false }
}
function Aim-TestMouse($visual,[double]$x,[double]$y) {
    $point = $visual.PointToScreen([Windows.Point]::new($x,$y))
    [Windows.Forms.Cursor]::Position = [Drawing.Point]::new([int]$point.X,[int]$point.Y)
}
$probe = New-Object Windows.Threading.DispatcherTimer
$probe.Interval = [TimeSpan]::FromMilliseconds(280)
$probe.Add_Tick({
    if (-not $window.IsLoaded) { return }
    try {
        if (-not [PetMouseTest]::IsWindowEnabled($hwnd)) { throw 'Native window disabled: clicks will beep' }
        if ($Restore) {
            $saved = Get-Content -Raw (Join-Path $Out 'expected.json') | ConvertFrom-Json
            $rect = Get-PetRect
            if ($state.SizeKey -ne 'custom' -or $state.SpritePx -ne $saved.size -or $rect.Left -ne $saved.x -or $rect.Top -ne $saved.y) { throw 'Custom size or position failed to restore' }
            $probe.Stop(); $window.Close(); return
        }
        switch ($probeState.Step) {
            0 {
                $probeState.Mouse = [Windows.Forms.Cursor]::Position
                $area=[Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
                Place-Pet ($area.Left+[int]($area.Width/4)) ($area.Top+[int]($area.Height/4)) $false
                $probeState.Start = Get-PetRect
                $probeState.Size = $state.SpritePx
                $probeState.Pats = $state.PatCount
                Aim-TestMouse $stageGrid ($stageGrid.Width*.50) ($stageGrid.Height*.31)
            }
            1 { Send-TestMouse 2 }
            2 { Send-TestMouse 4 }
            3 {
                if ($state.PatCount -ne $probeState.Pats + 1) { throw 'Head tap failed' }
                Send-TestMouse 2
            }
            4 {
                $point=[Windows.Forms.Cursor]::Position
                [Windows.Forms.Cursor]::Position=[Drawing.Point]::new(($point.X+60),($point.Y+32))
            }
            5 { Send-TestMouse 4 }
            6 {
                $rect=Get-PetRect
                if ($rect.Left -ne $probeState.Start.Left+60 -or $rect.Top -ne $probeState.Start.Top+32 -or $state.PatCount -ne $probeState.Pats+1) { throw 'Drag failed or patted the head' }
                Send-TestMouse 2048 120
            }
            7 {
                if ($state.SpritePx -ne $probeState.Size+16) { throw 'Wheel zoom failed' }
                Send-TestMouse 2048 -120
            }
            8 {
                if ($state.SpritePx -ne $probeState.Size) { throw 'Wheel down failed' }
                Aim-TestMouse $sizeGrip ($sizeGrip.ActualWidth/2) ($sizeGrip.ActualHeight/2)
            }
            9 { Send-TestMouse 2 }
            10 {
                if (-not $state.Sizing) { throw 'Grip did not capture' }
                $p=[Windows.Forms.Cursor]::Position
                [Windows.Forms.Cursor]::Position=[Drawing.Point]::new($p.X,($p.Y+36))
            }
            11 {
                if ($state.SpritePx -ne $probeState.Size + [Math]::Round(36/$state.StartScale)) { throw 'Grip size mismatch' }
                Send-TestMouse 4
            }
            12 {
                if ($state.PatCount -ne $probeState.Pats+1) { throw 'Unexpected pat from resizing' }
                $rect=Get-PetRect
                @{size=$state.SpritePx; x=$rect.Left; y=$rect.Top} | ConvertTo-Json | Set-Content (Join-Path $Out 'expected.json')
                $probe.Stop(); $window.Close(); return
            }
        }
        $probeState.Step++
    } catch {
        $probeState.Error="Step $($probeState.Step): $($_.Exception.Message)"
        $probe.Stop(); $window.Close()
    }
})
$probe.Start()
try { . (Join-Path $testRoot 'scripts\pet.ps1') -Demo -NoMouseFollow }
finally {
    if ($probeState.Pressed) { [PetMouseTest]::mouse_event(4,0,0,0,[UIntPtr]::Zero) }
    if ($probeState.Mouse) { [Windows.Forms.Cursor]::Position=$probeState.Mouse }
}
if ($probeState.Error) { throw $probeState.Error }
if ($Restore) { 'PASS: fresh WPF process restored size and position' }
else { 'PASS: enabled native window, head tap, physical drag, wheel up/down, resize grip' }
