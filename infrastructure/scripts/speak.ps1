# Writes the sentences of a small meeting to a WAV file, with the voice that comes with Windows. Nothing is played aloud.
param([Parameter(Mandatory)][string]$File)
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, Sixteen, Mono
$voice.SetOutputToWaveFile($File, $format)
$words = New-Object System.Speech.Synthesis.PromptBuilder
foreach ($sentence in @(
  'Good morning everyone. Thanks for joining the call today.',
  'We looked at the release plan yesterday, and the database migration is almost finished.',
  'Can you explain the difference between a process and a thread?',
  'And what happens when two threads write to the same variable?',
  'Tell me about the most difficult part of your project.'
)) {
  $words.AppendText($sentence)
  $words.AppendBreak([TimeSpan]::FromMilliseconds(1500))
}
$voice.Speak($words)
$voice.Dispose()
