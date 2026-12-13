# Hidden Windows speech recognizer for the Yoo Call panel.
# Prints one JSON object per line: {"type":"ready"} | {"type":"final","text":"..."} | {"type":"error","message":"..."}
# Prefers the modern WinRT engine (same one as Windows dictation — far more accurate);
# falls back to System.Speech when WinRT is unavailable.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$OutputEncoding = [Console]::OutputEncoding

function Emit($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

# Await a WinRT IAsyncOperation from Windows PowerShell 5.1.
function Await-WinRt($operation, $resultType) {
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 })[0]
  $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
  $task.Wait()
  return $task.Result
}

function Start-WinRtLoop {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $recognizer = New-Object Windows.Media.SpeechRecognition.SpeechRecognizer
  $compiled = Await-WinRt ($recognizer.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])
  if ($compiled.Status -ne 0) { throw "Speech constraints failed to compile (status $($compiled.Status))." }
  Emit @{ type = "ready"; engine = "winrt" }
  $failures = 0
  while ($true) {
    $result = $null
    try {
      $result = Await-WinRt ($recognizer.RecognizeAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionResult])
      $failures = 0
    } catch {
      $failures += 1
      if ($failures -ge 3) { throw "WinRT recognition kept failing." } # outer catch falls back to System.Speech
      Start-Sleep -Milliseconds 200; continue
    }
    if ($result -and $result.Text -and $result.Text.Trim()) {
      Emit @{ type = "final"; text = $result.Text.Trim() }
    }
  }
}

function Start-SystemSpeechLoop {
  Add-Type -AssemblyName System.Speech
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
  $engine.SetInputToDefaultAudioDevice()
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  Emit @{ type = "ready"; engine = "system.speech" }
  while ($true) {
    $result = $null
    try { $result = $engine.Recognize() } catch { Start-Sleep -Milliseconds 200; continue }
    if ($result -and $result.Text -and $result.Text.Trim()) {
      Emit @{ type = "final"; text = $result.Text.Trim() }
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
