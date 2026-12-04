# SPDX-License-Identifier: MPL-2.0
#
# Writes a text snapshot of the HKCU keys an installer of a browser can
# touch (classes, clients, registered applications, uninstall entries, app
# paths, Mozilla's and Hune's own keys), one "key | name = value" line each,
# sorted, so two snapshots compare with a plain diff. Used by
# .github/workflows/hune-gecko-test.yml around hune/installer/smoke.ps1.
#
#   pwsh -File hune/installer/hkcu-snapshot.ps1 -Out before.txt

param([Parameter(Mandatory = $true)][string]$Out)
$roots = @(
  'HKCU:\Software\Classes',
  'HKCU:\Software\Clients',
  'HKCU:\Software\RegisteredApplications',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths',
  'HKCU:\Software\Microsoft\Windows\Shell\Associations',
  'HKCU:\Software\Mozilla',
  'HKCU:\Software\Hune',
  'HKCU:\Software\Flukx Studio'
)
$lines = New-Object System.Collections.Generic.List[string]
foreach ($root in $roots) {
  if (-not (Test-Path $root)) { $lines.Add("$root | (missing)"); continue }
  $start = $lines.Count
  $keys = @(Get-Item $root) + @(Get-ChildItem $root -Recurse -ErrorAction SilentlyContinue)
  foreach ($k in $keys) {
    $path = $k.Name
    # Explorer's per-user caches change on their own.
    if ($path -match 'Local Settings|MuiCache|UrlAssociations\\[^\\]+\\UserChoiceLatest') { continue }
    # A Firefox installed on the machine (GitHub's runner image has one)
    # writes here on its own, from its default browser agent task.
    if ($path -match '\\Software\\Mozilla\\Firefox(\\|$)') { continue }
    $names = $k.GetValueNames()
    if ($names.Count -eq 0) { $lines.Add("$path |") }
    foreach ($n in $names) {
      $v = $k.GetValue($n, $null, 'DoNotExpandEnvironmentNames')
      if ($v -is [array]) { $v = ($v -join ',') }
      $lines.Add("$path | $n = $v")
    }
  }
  # A root left with nothing in it reads the same as no root at all.
  if ($lines.Count -eq $start + 1 -and $lines[$start] -eq "$((Get-Item $root).Name) |") {
    $lines[$start] = "$root | (missing)"
  }
}
$lines | Sort-Object | Set-Content -Path $Out -Encoding utf8
Write-Host "$($lines.Count) line(s) -> $Out"
