# SPDX-License-Identifier: MPL-2.0
#
# Silent test of Hune's installer (hune/installer/hune.iss), per user, no
# window: install, check the files, the registration as a browser and the
# Start menu shortcut, that no default (default value, UserChoice) was
# written and that a .html key another program owns stays as it was, add
# files as an automatic update would, uninstall and check that nothing is
# left; then
# install, install again over it (an upgrade must remove a file the
# previous version had and keep the uninstaller), uninstall and check
# again. Run by .github/workflows/hune-gecko-windows.yml;
# by hand, give a -Dir in a scratch folder.
#
#   pwsh -File hune/installer/smoke.ps1 -Setup <Hune-...-setup.exe> [-Dir <folder>\Hune]
#       [-Packs _dist/hune-package/packs]  (a light setup: packs kept on upgrade)

param(
  [Parameter(Mandatory = $true)][string]$Setup,
  [string]$Dir = "$env:LOCALAPPDATA\Programs\Hune",
  # Folder of <sha256>.gz pack files, for a light setup (package.ts --packs).
  [string]$Packs = ''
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

# Defaults the installer must never write: the default value of the
# types and links it can open, and Windows' UserChoice for them.
function Defaults {
  $lines = @()
  foreach ($k in '.htm', '.html', '.pdf', 'http', 'https') {
    $lines += "$k=" + (Value "HKCU:\Software\Classes\$k" '(default)')
    $lines += "$k open=" + (Value "HKCU:\Software\Classes\$k\shell\open\command" '(default)')
  }
  foreach ($k in 'http', 'https') {
    $lines += "$k choice=" + (Value "HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\$k\UserChoice" 'ProgId')
  }
  foreach ($k in '.htm', '.html', '.pdf') {
    $lines += "$k choice=" + (Value "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$k\UserChoice" 'ProgId')
  }
  return ($lines -join '; ')
}

# A .html key another program already wrote, with its own default value:
# the installer and the uninstaller must leave it as it was. Made here
# when missing, removed at the end.
$OtherHtml = 'HKCU:\Software\Classes\.html'
$madeOtherHtml = -not (Test-Path $OtherHtml)
if ($madeOtherHtml) {
  New-Item -Path $OtherHtml -Force | Out-Null
  Set-ItemProperty -Path $OtherHtml -Name '(default)' -Value 'HuneSmoke.OtherHTML'
}
$OtherValue = Value $OtherHtml '(default)'
$defaultsBefore = Defaults

# Keys the installer creates when missing: they must be gone afterwards.
$created = @('.htm', '.html', '.shtml', '.xht', '.xhtml', '.pdf' | ForEach-Object {
    "HKCU:\Software\Classes\$_", "HKCU:\Software\Classes\$_\OpenWithProgids" }) +
  @('HKCU:\Software\Mozilla\Hune') | Where-Object { -not (Test-Path $_) }

try {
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
Check ((Defaults) -eq $defaultsBefore) 'no default value or UserChoice written'
$version = Value $Uninstall 'DisplayVersion'
Write-Host "     version $version"

# Uninstall (silent: the profile is kept, nothing is asked), then check
# that nothing is left, keys the installer created included.
function Uninstall([string]$when) {
  # What an automatic update adds is not in the uninstall log.
  New-Item -ItemType Directory -Path "$Dir\browser\added-by-update" -Force | Out-Null
  Set-Content -Path "$Dir\added-by-update.txt" -Value 'x'
  Set-Content -Path "$Dir\browser\added-by-update\x.txt" -Value 'x'
  Check ((Run "$Dir\unins000.exe" @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART')) -eq 0) "uninstall exits 0 ($when)"
  # The uninstaller finishes from a copy of itself in %TEMP%.
  for ($i = 0; $i -lt 30 -and (Test-Path $Dir); $i++) { Start-Sleep -Seconds 1 }
  Check (-not (Test-Path $Dir)) "install folder removed ($when)"
  Check (-not (Test-Path $Uninstall)) "uninstall key removed ($when)"
  Check (-not (Test-Path $Client)) "StartMenuInternet\Hune removed ($when)"
  Check ($null -eq (Value 'HKCU:\Software\RegisteredApplications' 'Hune')) "RegisteredApplications value removed ($when)"
  foreach ($k in 'HuneHTML', 'HunePDF', 'HuneURL', 'Applications\hune.exe') {
    Check (-not (Test-Path "HKCU:\Software\Classes\$k")) "Classes\$k removed ($when)"
  }
  foreach ($ext in '.htm', '.html', '.shtml', '.xht', '.xhtml', '.pdf') {
    Check ($null -eq (Value "HKCU:\Software\Classes\$ext\OpenWithProgids" 'HuneHTML') -and
      $null -eq (Value "HKCU:\Software\Classes\$ext\OpenWithProgids" 'HunePDF')) "$ext Open with entry removed ($when)"
  }
  foreach ($k in $created) {
    Check (-not (Test-Path $k)) "$k removed ($when)"
  }
  Check (-not (Test-Path $Shortcut)) "Start menu shortcut removed ($when)"
  Check ((Value $OtherHtml '(default)') -eq $OtherValue) ".html key of another program kept, same value ($when)"
  Check ((Defaults) -eq $defaultsBefore) "defaults and UserChoice as before ($when)"
}

Uninstall 'after one install'

# Install, upgrade over it, uninstall.
Check ((Run $Setup $installArgs) -eq 0) 'install again exits 0'
Set-Content -Path "$Dir\stale-file.txt" -Value 'from an older version'
Check ((Run $Setup $installArgs) -eq 0) 'upgrade exits 0'
Check (-not (Test-Path "$Dir\stale-file.txt")) 'upgrade removed an old file'
Check (Test-Path "$Dir\unins000.exe") 'upgrade kept the uninstaller'
Check (Test-Path "$Dir\hune.exe") 'upgrade kept hune.exe'

# A light setup (package.ts --packs): the pack files Hune fetched into the
# folder survive an upgrade when they have this build's SHA-256
# (hune-packs.txt); one of another build is removed (CA-04).
if (Test-Path "$Dir\hune-packs.txt") {
  if (-not $Packs) { throw 'light setup: pass -Packs <_dist/hune-package/packs>' }
  $Packs = (Resolve-Path $Packs).Path
  $list = @(Get-Content "$Dir\hune-packs.txt" | Where-Object { $_ } | ForEach-Object {
    $p = $_ -split ' '; [pscustomobject]@{ Sha = $p[1]; Size = [long]$p[2]; Name = $p[3] }
  })
  foreach ($f in $list) {
    $in = [IO.File]::OpenRead((Join-Path $Packs "$($f.Sha).gz"))
    $out = [IO.File]::Create("$Dir\$($f.Name)")
    $gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
    $gz.CopyTo($out); $gz.Close(); $out.Close(); $in.Close()
  }
  $other = $list[-1]
  [IO.File]::WriteAllBytes("$Dir\$($other.Name)", [byte[]]::new($other.Size))
  Check ((Run $Setup $installArgs) -eq 0) 'upgrade over fetched packs exits 0'
  foreach ($f in $list) {
    $there = Test-Path "$Dir\$($f.Name)"
    if ($f -eq $other) {
      Check (-not $there) "upgrade removed $($f.Name) of another build"
    } else {
      Check ($there -and (Get-FileHash "$Dir\$($f.Name)" -Algorithm SHA256).Hash.ToLower() -eq $f.Sha) "upgrade kept pack file $($f.Name)"
    }
  }
}
Uninstall 'after an upgrade'
} finally {
  if ($madeOtherHtml) { Remove-Item -Path $OtherHtml -Recurse -Force }
}

if ($failures.Count) {
  Write-Host "$($failures.Count) check(s) failed"
  exit 1
}
Write-Host 'installer smoke: all checks passed'
