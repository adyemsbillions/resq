# Downloads the offline English speech model used for wake-phrase listening
# (Vosk small en-us 0.15, Apache 2.0, ~41 MB) into the listener module's
# assets. The model is not committed to git — run this once after cloning:
#
#   powershell -ExecutionPolicy Bypass -File scripts/fetch-vosk-model.ps1
#
$ErrorActionPreference = 'Stop'
$name = 'vosk-model-small-en-us-0.15'
$url = "https://alphacephei.com/vosk/models/$name.zip"
$dest = Join-Path $PSScriptRoot '..\modules\resq-listener-service\android\src\main\assets\model-en-us'
$tmp = Join-Path ([IO.Path]::GetTempPath()) "resq-vosk-$([guid]::NewGuid())"

New-Item -ItemType Directory -Force $tmp | Out-Null
Write-Host "Downloading $url"
Invoke-WebRequest -Uri $url -OutFile "$tmp\model.zip"
Expand-Archive "$tmp\model.zip" -DestinationPath $tmp
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item -Recurse "$tmp\$name\*" $dest
# Vosk's StorageService re-unpacks the model on the phone when this changes.
Set-Content -Path "$dest\uuid" -Value $name -NoNewline
Remove-Item -Recurse -Force $tmp
Write-Host "Model installed in $dest"
