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
  # Folder of <sha256>.dll pack files, for a light setup (package.ts
  # --packs); its all-users part serves them with Python's http.server.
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
  # B8: the private browsing shortcut the browser makes at its first start
  # (named in the user's language), one left by an older Hune folder, and
  # another browser's, which stays.
  $programs = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
  $ownLink = "$programs\Navigation privee de Hune.lnk"
  $staleLink = "$programs\Hune Private Browsing.lnk"
  $otherLink = "$programs\Smoke Private Browsing.lnk"
  $shell = New-Object -ComObject WScript.Shell
  foreach ($pair in @(@($ownLink, "$Dir\private_browsing.exe"),
      @($staleLink, "$env:TEMP\old-hune\private_browsing.exe"),
      @($otherLink, "$env:TEMP\other-browser\private_browsing.exe"))) {
    $link = $shell.CreateShortcut($pair[0])
    $link.TargetPath = $pair[1]
    $link.Save()
  }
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
  Check (-not (Test-Path $ownLink)) "private browsing shortcut removed ($when)"
  Check (-not (Test-Path $staleLink)) "older Hune private browsing shortcut removed ($when)"
  Check (Test-Path $otherLink) "another browser's private browsing shortcut kept ($when)"
  Remove-Item $otherLink -ErrorAction SilentlyContinue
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
    Copy-Item (Join-Path $Packs "$($f.Sha)$([IO.Path]::GetExtension($f.Name))") "$Dir\$($f.Name)"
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

# A light setup installed for all users (Program Files, which Hune cannot
# write): the setup fetches the packs itself, here from a local server
# (/PACKSURL=), checks their SHA-256 and installs them; with the server
# down an upgrade still installs, keeps the packs already there, leaves
# out the missing one and says so in its log (CA-04).
if ($list) {
  $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $admin) {
    Write-Host 'skip all users: not an administrator'
  } else {
    $AllDir = "$env:ProgramFiles\Hune"
    $AllKey = "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\${AppId}_is1"
    $port = 8765
    $url = "http://127.0.0.1:$port/"
    $server = Start-Process -FilePath python -ArgumentList @('-m', 'http.server', "$port", '--bind', '127.0.0.1', '--directory', "`"$Packs`"") -PassThru -WindowStyle Hidden
    try {
      for ($i = 0; $i -lt 30; $i++) {
        try { (New-Object Net.Sockets.TcpClient('127.0.0.1', $port)).Close(); break } catch { Start-Sleep -Seconds 1 }
      }
      $log = "$env:TEMP\hune-smoke-allusers.log"
      $allArgs = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/ALLUSERS', "/PACKSURL=$url", "/LOG=`"$log`"")
      Check ((Run $Setup $allArgs) -eq 0) 'all users: install exits 0'
      Check (Test-Path "$AllDir\hune.exe") 'all users: installed in Program Files'
      foreach ($f in $list) {
        Check ((Test-Path "$AllDir\$($f.Name)") -and (Get-FileHash "$AllDir\$($f.Name)" -Algorithm SHA256).Hash.ToLower() -eq $f.Sha) "all users: setup fetched pack file $($f.Name)"
      }
      Check ((Get-Content $log -Raw) -match 'Hune pack installed: ') 'all users: setup log names the fetched packs'
    } finally {
      Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    }
    $gone = $list[0]
    Remove-Item "$AllDir\$($gone.Name)"
    $allArgs = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/ALLUSERS', "/PACKSURL=$url", "/LOG=`"$log`"")
    Check ((Run $Setup $allArgs) -eq 0) 'all users: upgrade without the pack server exits 0'
    Check (Test-Path "$AllDir\hune.exe") 'all users: upgrade installed'
    Check (-not (Test-Path "$AllDir\$($gone.Name)")) "all users: unreachable $($gone.Name) left out"
    foreach ($f in $list | Where-Object { $_ -ne $gone }) {
      Check (Test-Path "$AllDir\$($f.Name)") "all users: upgrade kept pack file $($f.Name)"
    }
    Check ((Get-Content $log -Raw) -match [regex]::Escape("Hune pack not installed: $($gone.Name)")) 'all users: setup log says which pack is missing'

    # A server that answers with other bytes under the right name: refused,
    # nothing of it in Program Files, the install goes on.
    $bad = Join-Path $env:TEMP 'hune-smoke-bad-packs'
    Remove-Item $bad -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Path $bad | Out-Null
    $badName = "$($gone.Sha)$([IO.Path]::GetExtension($gone.Name))"
    $bytes = [IO.File]::ReadAllBytes((Join-Path $Packs $badName))
    $bytes[0] = $bytes[0] -bxor 0xff
    [IO.File]::WriteAllBytes((Join-Path $bad $badName), $bytes)
    $server = Start-Process -FilePath python -ArgumentList @('-m', 'http.server', "$port", '--bind', '127.0.0.1', '--directory', "`"$bad`"") -PassThru -WindowStyle Hidden
    try {
      for ($i = 0; $i -lt 30; $i++) {
        try { (New-Object Net.Sockets.TcpClient('127.0.0.1', $port)).Close(); break } catch { Start-Sleep -Seconds 1 }
      }
      Check ((Run $Setup $allArgs) -eq 0) 'all users: upgrade with a corrupted pack exits 0'
    } finally {
      Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
      Remove-Item $bad -Recurse -Force -ErrorAction SilentlyContinue
    }
    Check (-not (Test-Path "$AllDir\$($gone.Name)")) "all users: corrupted $($gone.Name) not installed"
    Check ((Get-Content $log -Raw) -match [regex]::Escape("Hune pack not installed: $($gone.Name)")) 'all users: setup log says the corrupted pack was not installed'
    foreach ($f in $list | Where-Object { $_ -ne $gone }) {
      Check (Test-Path "$AllDir\$($f.Name)") "all users: kept pack file $($f.Name) after the corrupted one"
    }
    Check ((Run "$AllDir\unins000.exe" @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART')) -eq 0) 'all users: uninstall exits 0'
    for ($i = 0; $i -lt 30 -and (Test-Path $AllDir); $i++) { Start-Sleep -Seconds 1 }
    Check (-not (Test-Path $AllDir)) 'all users: install folder removed'
    Check (-not (Test-Path $AllKey)) 'all users: uninstall key removed'
  }
}
} finally {
  if ($madeOtherHtml) { Remove-Item -Path $OtherHtml -Recurse -Force }
}

if ($failures.Count) {
  Write-Host "$($failures.Count) check(s) failed"
  exit 1
}
Write-Host 'installer smoke: all checks passed'
