# List or speak with the installed Windows voices (System.Speech).
# -List prints one voice name per line. Otherwise the utterance is read from stdin.
param(
  [switch]$List,
  [string]$Voice = ""
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$OutputEncoding = [Console]::OutputEncoding

Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
if ($List) {
  foreach ($installed in $synth.GetInstalledVoices()) {
    if ($installed.Enabled) {
      [Console]::Out.WriteLine($installed.VoiceInfo.Name)
    }
  }
  exit 0
}
if ($Voice) {
  try { $synth.SelectVoice($Voice) } catch {}
}
$text = [Console]::In.ReadToEnd()
if ($text -and $text.Trim()) {
  $synth.Speak($text)
}
