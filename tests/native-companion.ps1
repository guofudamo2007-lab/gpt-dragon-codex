param([string]$Root,[string]$Out,[string]$Ready,[switch]$Restore)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
$env:LOCALAPPDATA = Join-Path $Out 'settings-test'
[void][IO.Directory]::CreateDirectory($Out)
$deadline=[datetime]::UtcNow.AddSeconds(125)
$probe=New-Object Windows.Threading.DispatcherTimer
$probe.Interval=[TimeSpan]::FromMilliseconds(90)
$probe.Add_Tick({
    try {
        if ([datetime]::UtcNow -gt $deadline) { throw 'Native probe timed out' }
        if (-not $window.IsLoaded) { return }
        if ($Restore) {
            if ($state.SizeKey -ne 'sm' -or $window.Opacity -ne 0.85 -or -not $state.Pass -or $state.MouseFollow -or $window.Topmost) { throw 'Desktop preferences failed to round trip' }
            # Synthetic task transitions exercise real WPF controls without billing.
            foreach ($activity in @('needs_input','completed','failed')) {
                Notify-Task ([pscustomobject]@{threadId='owned-fixture';turnId='fixture-turn';status=$activity})
                if (-not $alertPopup.IsOpen -or $alertButton.Content -notmatch '控制台') { throw "Missing WPF alert for $activity" }
                $alertPopup.IsOpen = $false
            }
            'Preferences restored in fresh WPF process; three synthetic task alerts opened' | Add-Content (Join-Path $Out 'native-result.txt')
            $probe.Stop(); $window.Close(); return
        }
        $requestFile=Join-Path $Out 'native-request.json'
        if (-not [IO.File]::Exists($requestFile)) { return }
        $req = [IO.File]::ReadAllText($requestFile) | ConvertFrom-Json
        $file=Join-Path $Out ($req.name+'.png')
        if (Test-Path -LiteralPath $file) { return }
        if ($req.name -eq 'quit') { $probe.Stop(); $window.Close(); return }
        if ($req.name -eq 'probe-settings') {
            $state.Pure=$true
            $window.Opacity=0.85
            $window.Topmost = $false
            $state.MouseFollow = $false
            Apply-Size 'sm'
            $passItem = $menu.Items | Where-Object { $_ -is [Windows.Controls.MenuItem] -and $_.Tag -eq 'pass' }
            $passItem.IsChecked = $true
            $passItem.RaiseEvent((New-Object Windows.RoutedEventArgs([Windows.Controls.MenuItem]::ClickEvent)))
            if (-not $state.Pass -or -not $tray.Visible -or $window.ShowInTaskbar) { throw 'Tray/click-through toggle failed' }
            Save-PetPreferences
            # Exercise both first creation and atomic replacement.
            Save-PetPreferences
        }
        if ($req.name -eq 'wpf-pure') { $state.FooterUntil=0; Update-Footer }
        if ($req.form -and $state.Form -ne $req.form) { return }
        if ($req.act -and $state.Activity -ne $req.act) { return }
        if ($req.pat -and $state.Face -ne 'pat') { return }
        if ($req.name -eq 'wpf-offline' -and $state.ServerConn -ne 'disconnected') { return }
        if ($req.name -eq 'wpf-pure' -and $footerPill.Opacity -gt .03) { return }
        if ($req.name -eq 'wpf-restored' -and $state.ServerConn -ne 'online') { return }
        if ($req.act -in @('completed','failed','running','needs_input') -and -not $req.pat -and $req.act -ne $state.Face) { return }
        if ($req.name -eq 'wpf-offline' -and $state.Face -ne '') { return }
        if (-not $req.pat -and $state.Face -eq 'blink') { return }
        if ($req.act) {
            if ($script:poseSeen -ne $req.name) {
                $script:poseSeen=$req.name; $script:poseAt=[datetime]::UtcNow
                return
            }
            if (([datetime]::UtcNow-$script:poseAt).TotalMilliseconds -lt 250) { return }
        }
        $rootVisual=$window.Content
        $bmp=New-Object Windows.Media.Imaging.RenderTargetBitmap([int]($rootVisual.ActualWidth*3),[int]($rootVisual.ActualHeight*3),288,288,[Windows.Media.PixelFormats]::Pbgra32)
        $bmp.Render($rootVisual)
        $encoder=New-Object Windows.Media.Imaging.PngBitmapEncoder
        $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bmp))
        $stream=[IO.File]::Create($file)
        try { $encoder.Save($stream) } finally { $stream.Dispose() }
        "$($req.name) $($state.Form) $($state.Activity) $($state.EyeLevel) face=$($state.Face) footer=$($footerText.Text) tray=$($tray.Visible) taskbar=$($window.ShowInTaskbar) dpi=$([Windows.Media.VisualTreeHelper]::GetDpi($window).PixelsPerInchX) saved=$([IO.File]::Exists($profilePath))" | Add-Content -Encoding utf8 (Join-Path $Out 'native-result.txt')
    } catch {
        $_.ToString() | Out-File (Join-Path $Out 'native-error.txt')
        $probe.Stop()
        $window.Close()
    }
})
$script:poseSeen=''
$script:poseAt=[datetime]::MinValue
$probe.Start()
try {
 if ($Ready) {
    $pair=Get-Content -Raw -LiteralPath $Ready | ConvertFrom-Json
    $env:DRAGON_HTTP_TOKEN=$pair.token
    $env:DRAGON_READY_FILE=$Ready
    . (Join-Path $Root 'scripts\pet.ps1') -ServerUrl $pair.url -Demo -Size lg
 } else { . (Join-Path $Root 'scripts\pet.ps1') -Demo -Size lg }
} catch { ($_ | Out-String) + $_.ScriptStackTrace | Out-File (Join-Path $Out 'native-error.txt'); exit 1 }
