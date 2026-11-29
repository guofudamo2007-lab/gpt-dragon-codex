$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
Add-Type -Path (Join-Path $PSScriptRoot '..\scripts\ChatFollower.cs') -ReferencedAssemblies @('System.dll','System.Core.dll',[System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location)
$id = [guid]::NewGuid().ToString()
$file = Join-Path ([IO.Path]::GetTempPath()) "rollout-test-$id.jsonl"
$encoding = [Text.UTF8Encoding]::new($false)
function Event-Line($payload) {
    return (@{type='event_msg';timestamp=[datetime]::UtcNow.ToString('o');payload=$payload} | ConvertTo-Json -Compress -Depth 6)
}
function Append($payload) { [IO.File]::AppendAllText($file, (Event-Line $payload) + [Environment]::NewLine, $encoding) }
function Expect($effort,$activity) {
    $end=[datetime]::UtcNow.AddSeconds(4)
    do {
        $s=$reader.Snapshot
        if ($s.Available -and $s.Effort -eq $effort -and $s.Activity -eq $activity) {return}
        Start-Sleep -Milliseconds 40
    } while ([datetime]::UtcNow -lt $end)
    throw "Expected $effort/$activity, got $($s.Effort)/$($s.Activity)"
}
try {
    Append @{type='thread_settings_applied';thread_id=$id;thread_settings=@{model='test-model';reasoning_effort='low'}}
    $reader=[DragonChatFollower]::new($file,$id)
    Expect low idle
    $line=Event-Line @{type='thread_settings_applied';thread_id=$id;thread_settings=@{model='test-model';reasoning_effort='xhigh'}}
    [IO.File]::AppendAllText($file,$line.Substring(0,20),$encoding)
    Start-Sleep -Milliseconds 300
    Expect low idle
    [IO.File]::AppendAllText($file,$line.Substring(20)+[Environment]::NewLine,$encoding)
    Expect xhigh idle
    Append @{type='thread_settings_applied';thread_id=[guid]::NewGuid().ToString();thread_settings=@{reasoning_effort='ultra'}}
    Append @{type='task_started';turn_id='own'}
    Append @{type='task_complete';turn_id='other'}
    Expect xhigh running
    Append @{type='task_complete';turn_id='own'}
    Expect xhigh completed
    Append @{type='task_started';turn_id='second'}
    Append @{type='turn_aborted';turn_id='second'}
    Expect xhigh interrupted
    'PASS settings before submit, partial record, foreign settings, stale completion, running, completed, interrupted'
} finally {
    if ($reader) {$reader.Dispose()}
    [IO.File]::Delete($file)
}
