$ErrorActionPreference = 'Stop'
$radioVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '../package.json') -Raw | ConvertFrom-Json).version
$radioInstaller = Join-Path $PSScriptRoot "../release/VHF-Radio-Setup-$radioVersion.exe"
if (-not (Test-Path -LiteralPath $radioInstaller -PathType Leaf)) { throw 'Installateur Windows absent.' }

# This script runs only on the disposable Windows CI runner, never on user PCs.
if ($env:GITHUB_ACTIONS -ne 'true') { throw "Le test d’installation est réservé au runner CI jetable." }
$radioDesktopShortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'VHF Radio.lnk'
$radioMenuShortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'VHF Radio.lnk'
$radioShortcutShell = New-Object -ComObject WScript.Shell

function Install-And-CheckRadio {
  $radioInstallProcess = Start-Process -FilePath $radioInstaller -ArgumentList '/S', '/currentuser' -WindowStyle Hidden -Wait -PassThru
  if ($radioInstallProcess.ExitCode -ne 0) { throw "Installation échouée : $($radioInstallProcess.ExitCode)" }
  foreach ($radioShortcutPath in @($radioDesktopShortcut, $radioMenuShortcut)) {
    if (-not (Test-Path -LiteralPath $radioShortcutPath -PathType Leaf)) { throw "Raccourci absent : $radioShortcutPath" }
    $radioShortcut = $radioShortcutShell.CreateShortcut($radioShortcutPath)
    if (-not (Test-Path -LiteralPath $radioShortcut.TargetPath -PathType Leaf)) { throw "Cible de raccourci introuvable : $($radioShortcut.TargetPath)" }
    if ([IO.Path]::GetFileName($radioShortcut.TargetPath) -ne 'VHF Radio.exe') { throw 'Nom du programme installé inattendu.' }
    $radioInstalledPackage = Join-Path (Split-Path $radioShortcut.TargetPath) 'resources/app/package.json'
    $radioInstalledIcon = Join-Path (Split-Path $radioShortcut.TargetPath) 'resources/icon.png'
    if (-not (Test-Path -LiteralPath $radioInstalledIcon -PathType Leaf)) { throw "Icône du programme absente de l'installation." }
    if ((Get-Content -LiteralPath $radioInstalledPackage -Raw | ConvertFrom-Json).version -ne $radioVersion) { throw 'La version installée ne correspond pas à la release.' }
  }
}

Install-And-CheckRadio
# Reinstalling must repair a removed or stale shortcut, not retain its old target.
foreach ($radioShortcutPath in @($radioDesktopShortcut, $radioMenuShortcut)) {
  $radioBrokenShortcut = $radioShortcutShell.CreateShortcut($radioShortcutPath)
  $radioBrokenShortcut.TargetPath = Join-Path $env:TEMP 'missing-radio/VHF Radio.exe'
  $radioBrokenShortcut.Save()
}
Install-And-CheckRadio
Remove-Item -LiteralPath $radioDesktopShortcut, $radioMenuShortcut
Install-And-CheckRadio
Write-Output "VHF Radio $radioVersion : installation, raccourci cassé et raccourci supprimé vérifiés."
