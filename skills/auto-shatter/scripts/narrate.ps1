# Offline Chinese speech for a local project. Writes new files only.
param(
    [Parameter(Mandatory=$true)][string]$Project,
    [string]$Voice,
    [ValidateRange(-10,10)][int]$Rate=2
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$reader=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $reader.Rate=$Rate
    $available=@($reader.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'zh-*' } | ForEach-Object { $_.VoiceInfo.Name })
    if (-not $Voice) {
        if ($available -contains 'Microsoft Kangkang') { $Voice='Microsoft Kangkang' }
        elseif ($available.Count) { $Voice=$available[0] }
        else { throw 'No offline Chinese voice found. Supply WAV recordings instead.' }
    }
    $reader.SelectVoice($Voice)
    $source=Get-Item -LiteralPath $Project
    $cfg=Get-Content -LiteralPath $source.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($scene in $cfg.scenes) {
        foreach ($cue in $scene.voice) {
            if (-not $cue.text) { continue }
            if (-not $cue.src -or [IO.Path]::GetExtension($cue.src) -ne '.wav') { throw 'Set a WAV destination for each text cue.' }
            $file=[IO.Path]::GetFullPath([IO.Path]::Combine($source.DirectoryName,$cue.src))
            if (Test-Path -LiteralPath $file) { Write-Output "Keeping $file"; continue }
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file)) | Out-Null
            $reader.SetOutputToWaveFile($file)
            $reader.Speak([string]$cue.text)
            $reader.SetOutputToNull()
            Write-Output "$Voice  $file"
        }
    }
} finally { $reader.Dispose() }
