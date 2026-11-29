# Builds a TTS "walkthrough" clip for end-to-end tests: three sentences separated by pauses.
# Writes .test/tts/s1.wav..s3.wav and .test/walkthrough.wav (1 s pause, s1, 1.5 s, s2, 2 s, s3, 1 s),
# which is the timing scripts/e2e.mjs draws its laser circles against.
param([string]$Out = ".test/tts")
Add-Type -AssemblyName System.Speech
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$lines = @(
  "This health bar is way too small, make it like double the size.",
  "These two buttons overlap when the shop opens.",
  "The jump feels floaty here."
)
$i = 1
foreach ($line in $lines) {
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.Rate = 0
  $path = Join-Path (Resolve-Path $Out) "s$i.wav"
  $s.SetOutputToWaveFile($path)
  $s.Speak($line)
  $s.Dispose()
  Write-Output $path
  $i++
}

$dir = Resolve-Path $Out
ffmpeg -hide_banner -loglevel error -y -i "$dir\s1.wav" -i "$dir\s2.wav" -i "$dir\s3.wav" `
  -filter_complex "[0]aresample=48000,adelay=1000:all=1,apad=pad_dur=1.5[a0];[1]aresample=48000,apad=pad_dur=2[a1];[2]aresample=48000,apad=pad_dur=1[a2];[a0][a1][a2]concat=n=3:v=0:a=1" `
  -ac 1 (Join-Path (Split-Path $dir) "walkthrough.wav")
