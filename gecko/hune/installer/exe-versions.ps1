# SPDX-License-Identifier: MPL-2.0
#
# Prints the Windows version information of every .exe of a Hune folder and
# fails when one does not say Hune's company (Flukx Studio) or names Firefox,
# Mozilla or Floorp in its product, description or company.
#
#   pwsh -File hune/installer/exe-versions.ps1 -Dir <Hune folder>

param([Parameter(Mandatory = $true)][string]$Dir)
$bad = 0
Get-ChildItem -Path $Dir -Filter *.exe -Recurse | Sort-Object FullName | ForEach-Object {
  $v = [Diagnostics.FileVersionInfo]::GetVersionInfo($_.FullName)
  $rel = $_.FullName.Substring((Resolve-Path $Dir).Path.Length).TrimStart('\')
  $line = "$rel | company=$($v.CompanyName) | product=$($v.ProductName) | description=$($v.FileDescription) | version=$($v.ProductVersion)"
  $ok = ($v.CompanyName -eq 'Flukx Studio') -and
    -not ("$($v.CompanyName) $($v.ProductName) $($v.FileDescription)" -match 'Firefox|Mozilla|Floorp')
  # The uninstaller is Inno Setup's own program.
  if ($rel -like 'unins*.exe') { $ok = $true }
  if ($ok) { Write-Host "ok   $line" } else { Write-Host "FAIL $line"; $bad++ }
}
if ($bad) { Write-Host "$bad .exe file(s) without Hune's version information"; exit 1 }
Write-Host 'every .exe says Flukx Studio and Hune'
