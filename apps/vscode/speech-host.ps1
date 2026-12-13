# Hidden Windows speech recognizer for the Yoo Call panel.
# Prints one JSON object per line: {"type":"ready"} | {"type":"final","text":"..."} | {"type":"error","message":"..."}
# Continuous recognition: one-shot Recognize() loops drop everything spoken between
# calls, which is why words went missing. Prefers the modern WinRT engine (the one
# behind Windows dictation); falls back to a continuous System.Speech session.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$OutputEncoding = [Console]::OutputEncoding

function Emit($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

# Await a WinRT IAsyncOperation<T> from Windows PowerShell 5.1.
function Await-WinRt($operation, $resultType) {
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod })[0]
  $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
  $task.Wait()
  return $task.Result
}

# Await a WinRT IAsyncAction (no result).
function Await-WinRtAction($action) {
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and -not $_.IsGenericMethod })[0]
  $task = $asTask.Invoke($null, @($action))
  $task.Wait()
}

function Start-WinRtLoop {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $recognizer = New-Object Windows.Media.SpeechRecognition.SpeechRecognizer
  $compiled = Await-WinRt ($recognizer.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])
  if ($compiled.Status -ne 0) { throw "Speech constraints failed to compile (status $($compiled.Status))." }
  $session = $recognizer.ContinuousRecognitionSession
  Register-ObjectEvent -InputObject $session -EventName ResultGenerated -SourceIdentifier "yoo.result" | Out-Null
  Register-ObjectEvent -InputObject $session -EventName Completed -SourceIdentifier "yoo.done" | Out-Null
  Await-WinRtAction ($session.StartAsync())
  Emit @{ type = "ready"; engine = "winrt-continuous" }
  $idleRounds = 0
  $everHeard = $false
  while ($true) {
    $ev = Wait-Event -SourceIdentifier "yoo.result" -Timeout 30
    if ($null -eq $ev) {
      # If the event subscription never delivers (older PowerShell + WinRT quirks),
      # three silent idle rounds mean the session is effectively dead — fall back.
      $idleRounds += 1
      if (-not $everHeard -and $idleRounds -ge 3) { throw "WinRT continuous session produced no events." }
      # Idle check: the session pauses itself after long silence — restart it.
      $done = Get-Event -SourceIdentifier "yoo.done" -ErrorAction SilentlyContinue
      if ($done) {
        $done | Remove-Event
        Await-WinRtAction ($session.StartAsync())
      }
      continue
    }
    $idleRounds = 0
    $everHeard = $true
    Remove-Event $ev.EventId
    $text = $null
    try { $text = $ev.SourceEventArgs.Result.Text } catch {}
    if ($text -and $text.Trim()) {
      Emit @{ type = "final"; text = $text.Trim() }
    }
  }
}

function Start-SystemSpeechLoop {
  Add-Type -AssemblyName System.Speech
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
  $engine.SetInputToDefaultAudioDevice()
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -SourceIdentifier "yoo.result" | Out-Null
  $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
  Emit @{ type = "ready"; engine = "system.speech-continuous" }
  while ($true) {
    $ev = Wait-Event -SourceIdentifier "yoo.result" -Timeout 30
    if ($null -eq $ev) { continue }
    Remove-Event $ev.EventId
    $text = $null
    try { $text = $ev.SourceEventArgs.Result.Text } catch {}
    if ($text -and $text.Trim()) {
      Emit @{ type = "final"; text = $text.Trim() }
    }
  }
}

try {
  try {
    Start-WinRtLoop
  } catch {
    # WinRT unavailable (old Windows, server SKU, privacy block): use the legacy engine.
    Start-SystemSpeechLoop
  }
} catch {
  $message = $_.Exception.Message
  if (-not $message) { $message = "Microphone is blocked." }
  Emit @{ type = "error"; message = $message }
  exit 1
}
