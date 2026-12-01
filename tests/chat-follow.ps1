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
function Expect-Work($activity,$work,$notice) {
    $end=[datetime]::UtcNow.AddSeconds(4)
    do {
        $s=$reader.Snapshot
        if($s.Available -and $s.Activity -eq $activity -and $s.Work -eq $work -and $s.Notice -eq $notice){return}
        Start-Sleep -Milliseconds 40
    } while ([datetime]::UtcNow -lt $end)
    throw "Expected $activity/$work/$notice, got $($s.Activity)/$($s.Work)/$($s.Notice)"
}
function Write-Response($payload) {
    $line=@{type='response_item';payload=$payload}|ConvertTo-Json -Compress
    [IO.File]::AppendAllText($file,$line+[Environment]::NewLine,$encoding)
}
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
    Append @{type='task_started';turn_id='exam'}
    Append @{type='item_completed';turn_id='exam';thread_id=$id;item=@{type='ImageView'}}
    Expect-Work running reading ''
    Append @{type='item_completed';turn_id='other';thread_id=$id;item=@{type='FileChange'}}
    Append @{type='item_completed';turn_id='exam';thread_id=[guid]::NewGuid().ToString();item=@{type='FileChange'}}
    Start-Sleep -Milliseconds 250
    Expect-Work running reading ''
    Append @{type='item_completed';turn_id='exam';thread_id=$id;item=@{type='CommandExecution';command=@('pwsh.exe','-Command',"'text' | Set-Content answer.txt")}}
    Expect-Work running writing ''
    Write-Response @{type='function_call';name='request_user_input';call_id='choice'}
    Expect-Work needs_input writing question
    Write-Response @{type='function_call_output';call_id='different'}
    Start-Sleep -Milliseconds 250
    Expect-Work needs_input writing question
    Write-Response @{type='function_call_output';call_id='choice'}
    Expect-Work running writing ''
    $done=@{type='event_msg';timestamp=[datetime]::UtcNow.AddMinutes(-1).ToString('o');payload=@{type='task_complete';turn_id='exam'}}
    [IO.File]::AppendAllText($file,($done|ConvertTo-Json -Compress)+[Environment]::NewLine,$encoding)
    Expect-Work idle '' completed
    $reader.Dispose()
    $reader=[DragonChatFollower]::new($file,$id)
    Expect-Work idle '' completed
    Append @{type='task_started';turn_id='new'}
    Expect-Work running '' ''
    'PASS settings before submit, partial record, foreign settings, stale completion, running, completed, interrupted'
} finally {
    if ($reader) {$reader.Dispose()}
    [IO.File]::Delete($file)
}
