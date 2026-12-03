# SPDX-License-Identifier: MPL-2.0
#
# Silent test of Hune's installer (hune/installer/hune.iss), per user, no
# window: install, check the files, the registration as a browser and the
# Start menu shortcut, install again over it (an upgrade must remove a
# file the previous version had and keep the uninstaller), uninstall, and
# check that nothing is left. Run by .github/workflows/hune-gecko-windows.yml;
# by hand, give a -Dir in a scratch folder.
#
#   pwsh -File hune/installer/smoke.ps1 -Setup <Hune-...-setup.exe> [-Dir <folder>\Hune]

param(
  [Parameter(Mandatory = $true)][string]$Setup,
  [string]$Dir = "$env:LOCALAPPDATA\Programs\Hune"
)
$ErrorActionPreference = 'Stop'
$AppId = '{B4E19A20-D627-4B9B-AA4E-DCB279E2A1D9}'
$Uninstall = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\${AppId}_is1"
$Client = 'HKCU:\Software\Clients\StartMenuInternet\Hune'
$Shortcut = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Hune.lnk"
$failures = @()

function Check([bool]$ok, [string]$what) {
  if ($ok) { Write-Host "ok   $what" } else { Write-Host "FAIL $what"; $script:failures += $what }
}

function Run([string]$exe, [string[]]$arguments) {
  $p = Start-Process -FilePath $exe -ArgumentList $arguments -Wait -PassThru -WindowStyle Hidden
  return $p.ExitCode
}

function Value([string]$key, [string]$name) {
  $item = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
  if ($null -eq $item) { return $null }
  return $item.$name
}

$installArgs = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER')
# No /DIR for the default folder: the test then also checks the default.
if ($Dir -ne "$env:LOCALAPPDATA\Programs\Hune") { $installArgs += "/DIR=`"$Dir`"" }

Check ((Run $Setup $installArgs) -eq 0) 'install exits 0'
Check (Test-Path "$Dir\hune.exe") 'hune.exe installed'
Check (Test-Path "$Dir\unins000.exe") 'uninstaller installed'
Check (-not (Test-Path "$Dir\uninstall\helper.exe")) 'no runtime NSIS helper'
Check ((Value $Uninstall 'DisplayName') -eq 'Hune') 'Installed apps: name Hune'
Check ((Value $Uninstall 'Publisher') -eq 'Flukx Studio') 'Installed apps: publisher Flukx Studio'
Check ((Value 'HKCU:\Software\RegisteredApplications' 'Hune') -eq 'Software\Clients\StartMenuInternet\Hune\Capabilities') 'RegisteredApplications Hune'
Check ((Value "$Client\Capabilities" 'ApplicationName') -eq 'Hune') 'Capabilities ApplicationName'
Check ((Value "$Client\Capabilities\URLAssociations" 'https') -eq 'HuneURL') 'https offered to HuneURL'
Check ((Value "$Client\Capabilities\FileAssociations" '.html') -eq 'HuneHTML') '.html offered to HuneHTML'
Check ((Value "$Client\shell\open\command" '(default)') -eq "`"$Dir\hune.exe`"") 'StartMenuInternet command is this hune.exe'
Check ((Value 'HKCU:\Software\Classes\HuneURL\shell\open\command' '(default)') -eq "`"$Dir\hune.exe`" -osint -url `"%1`"") 'HuneURL command'
Check ((Value 'HKCU:\Software\Classes\HuneURL' 'URL Protocol') -eq '') 'HuneURL is a URL handler'
Check ((Value 'HKCU:\Software\Mozilla\Hune\TaskBarIDs' $Dir) -eq 'FlukxStudio.Hune') 'taskbar id for this folder'
Check ($null -eq (Value 'HKCU:\Software\Classes\http\shell\open\command' '(default)') -or
  -not ((Value 'HKCU:\Software\Classes\http\shell\open\command' '(default)') -like '*hune.exe*')) 'http default not touched'
Check (Test-Path $Shortcut) 'Start menu shortcut'
$version = Value $Uninstall 'DisplayVersion'
Write-Host "     version $version"

# Upgrade over the existing install.
Set-Content -Path "$Dir\stale-file.txt" -Value 'from an older version'
Check ((Run $Setup $installArgs) -eq 0) 'upgrade exits 0'
Check (-not (Test-Path "$Dir\stale-file.txt")) 'upgrade removed an old file'
Check (Test-Path "$Dir\unins000.exe") 'upgrade kept the uninstaller'
Check (Test-Path "$Dir\hune.exe") 'upgrade kept hune.exe'

# Uninstall (silent: the profile is kept, nothing is asked).
Check ((Run "$Dir\unins000.exe" @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART')) -eq 0) 'uninstall exits 0'
# The uninstaller finishes from a copy of itself in %TEMP%.
for ($i = 0; $i -lt 30 -and (Test-Path $Dir); $i++) { Start-Sleep -Seconds 1 }
Check (-not (Test-Path $Dir)) 'install folder removed'
Check (-not (Test-Path $Uninstall)) 'uninstall key removed'
Check (-not (Test-Path $Client)) 'StartMenuInternet\Hune removed'
Check ($null -eq (Value 'HKCU:\Software\RegisteredApplications' 'Hune')) 'RegisteredApplications value removed'
foreach ($k in 'HuneHTML', 'HunePDF', 'HuneURL', 'Applications\hune.exe') {
  Check (-not (Test-Path "HKCU:\Software\Classes\$k")) "Classes\$k removed"
}
foreach ($ext in '.htm', '.html', '.shtml', '.xht', '.xhtml', '.pdf') {
  Check ($null -eq (Value "HKCU:\Software\Classes\$ext\OpenWithProgids" 'HuneHTML') -and
    $null -eq (Value "HKCU:\Software\Classes\$ext\OpenWithProgids" 'HunePDF')) "$ext Open with entry removed"
}
Check (-not (Test-Path 'HKCU:\Software\Mozilla\Hune\TaskBarIDs')) 'taskbar id removed'
Check (-not (Test-Path $Shortcut)) 'Start menu shortcut removed'

if ($failures.Count) {
  Write-Host "$($failures.Count) check(s) failed"
  exit 1
}
Write-Host 'installer smoke: all checks passed'
