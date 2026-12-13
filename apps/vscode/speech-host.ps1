# Hidden Windows speech recognizer for the Yoo Call panel.
# Prints one JSON object per line: {"type":"ready"} | {"type":"final","text":"..."} | {"type":"error","message":"..."}
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$OutputEncoding = [Console]::OutputEncoding

function Emit($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

try {
  Add-Type -AssemblyName System.Speech
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
  $engine.SetInputToDefaultAudioDevice()
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  Emit @{ type = "ready" }
  while ($true) {
    $result = $null
    try { $result = $engine.Recognize() } catch { Start-Sleep -Milliseconds 200; continue }
    if ($result -and $result.Text -and $result.Text.Trim()) {
      Emit @{ type = "final"; text = $result.Text.Trim() }
    }
  }
} catch {
  $message = $_.Exception.Message
  if (-not $message) { $message = "Microphone is blocked." }
  Emit @{ type = "error"; message = $message }
  exit 1
}
