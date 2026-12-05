# Lit chaque ligne reçue sur l'entrée standard avec la voix Windows, puis répond "OK"
param([string]$Voice = '', [int]$Rate = 1, [int]$Volume = 100)
Add-Type -AssemblyName System.Speech
[Console]::InputEncoding = [Text.Encoding]::UTF8
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
if ($Voice) { try { $s.SelectVoice($Voice) } catch {} }
$s.Rate = $Rate
$s.Volume = $Volume
while (($line = [Console]::In.ReadLine()) -ne $null) {
  try { $s.Speak($line) } catch {}
  [Console]::Out.WriteLine('OK')
  [Console]::Out.Flush()
}
