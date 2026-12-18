# Depuis le dossier ife-flight-map, après build.ps1 et package.ps1
$ErrorActionPreference='Stop'
New-Item -ItemType Directory -Path tests -Force|Out-Null
$src=Get-Content installer\Setup.cs -Raw -Encoding UTF8
$msi=(Get-FileHash release\IFE-Flight-Map-1.7.2-x64.msi).Hash
$app=(Get-FileHash release\IFEFlightMap.exe).Hash
$src.Replace('E4392C71506F04871609FB8464D260498624CE80F9D4F66693F0ABD995285A8F',$msi).Replace('9C74D9B08A1DCC0CBDB28A6518BE9E60D8333E8BACCF610F505823BD1CC1FEA1',$app)|Set-Content tests\InstallerBuild.cs -Encoding UTF8
$exe="release\IFE-Flight-Map-Setup-1.7.2.exe"
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ "/out:$exe" /win32icon:IFEFlightMap.ico /reference:System.Web.Extensions.dll /reference:Microsoft.CSharp.dll /resource:land.js,land /resource:release\IFE-Flight-Map-1.7.2-x64.msi,msi tests\InstallerBuild.cs
if($LASTEXITCODE){throw 'Build'}
$p=Start-Process -FilePath (Resolve-Path $exe) -ArgumentList '--preview' -PassThru -WindowStyle Hidden
if(!$p.WaitForExit(6000)){Stop-Process -Id $p.Id; throw 'timeout'}
if($p.ExitCode){throw 'Aperçu ou intégrité MSI'}
Get-Item $exe