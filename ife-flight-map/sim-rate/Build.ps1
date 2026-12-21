#requires -Version 7.0
param([Parameter(Mandatory)][string]$Output,[string]$Cecil,[string]$LocalTestMsi)
$ErrorActionPreference='Stop'
function Invoke-Checked([string]$command,[string[]]$items){
 & $command @items
 if($LASTEXITCODE){throw "$command failed ($LASTEXITCODE)"}
}
if($LocalTestMsi){$LocalTestMsi=(Resolve-Path -LiteralPath $LocalTestMsi).Path}
if($Cecil){$Cecil=(Resolve-Path -LiteralPath $Cecil).Path}
$stage=(New-Item -ItemType Directory -Path $Output).FullName
$src=$PSScriptRoot
Push-Location $stage
try {
 if($LocalTestMsi) {
    Write-Output 'Local compatibility test only. Not a release candidate.'
    $base=$LocalTestMsi
 } else {
    $url='https://github.com/MrPolochon/weblogbook/releases/download/ife-flight-map-stable'
    $manifest=Invoke-RestMethod "$url/manifest.json"
    if($manifest.version -cne '1.9.1' -or $manifest.sha256 -cnotmatch '^[A-F0-9]{64}$'){throw 'Expected signed stable IFE 1.9.1'}
    $rsa=[Security.Cryptography.RSA]::Create()
    try {
        $rsa.FromXmlString((Get-Content "$src/ife-public.xml" -Raw))
        $payload=[Text.Encoding]::ASCII.GetBytes('IFE-Flight-Map-1.9.1-x64.msi'+[char]10+$manifest.sha256)
        if(!$rsa.VerifyData($payload,[Convert]::FromBase64String($manifest.signature),[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)){throw 'Invalid signature'}
    } finally {$rsa.Dispose()}
    $base=Join-Path $stage 'base.msi'
    Invoke-WebRequest "$url/IFE-Flight-Map-1.9.1-x64.msi" -OutFile $base
    if((Get-FileHash $base).Hash -cne $manifest.sha256){throw 'Unexpected base MSI'}
 }
 & "$src/Extract.ps1" $base "$stage/base"
 if(!$LocalTestMsi -and [Reflection.AssemblyName]::GetAssemblyName("$stage/base/IFEFlightMap.exe").Version -ne [Version]'1.9.1.0'){throw 'Unexpected base version'}
 if(!$Cecil){
    Invoke-Checked 'nuget.exe' @('install','Mono.Cecil','-Version','0.11.5','-DirectDownload','-NonInteractive','-Source','https://api.nuget.org/v3/index.json','-OutputDirectory',"$stage/packages")
    $Cecil=Join-Path $stage 'packages/Mono.Cecil.0.11.5/lib/net40/Mono.Cecil.dll'
 }
 Copy-Item -LiteralPath $Cecil -Destination "$stage/Mono.Cecil.dll"
 $net="$env:windir\Microsoft.NET\Framework64\v4.0.30319"
 $opts=@('/nologo','/optimize+','/platform:x64','/codepage:65001')
 Invoke-Checked "$net\csc.exe" ($opts+@('/target:library','/out:IFESimRate.dll',"$src\SimRate.cs"))
 Invoke-Checked "$net\csc.exe" ($opts+@('/out:RateTests.exe',"$src\SimRate.cs","$src\RateTests.cs"))
 Invoke-Checked "$net\csc.exe" ($opts+@("/r:$net\netstandard.dll",'/r:Mono.Cecil.dll',"/resource:$src\panel.js,panel.js","/resource:$src\panel.html,panel.html","/resource:$src\panel.css,panel.css",'/out:BuildClient.exe',"$src\BuildClient.cs","$src\WindowsVersion.cs"))
 Invoke-Checked .\RateTests.exe @()
 Invoke-Checked node @("$src/panel-test.cjs")
 Invoke-Checked .\BuildClient.exe @("$stage/base","$stage/release")
 $guide=@'
IFE FLIGHT MAP 1.9.2   |   MSFS 2024   |   WINDOWS x64

Sim Rate
Sur la carte, retrouve le facteur de vitesse sous le logo en haut à gauche. Le panneau de vol indique également la valeur. Un tiret signifie que la valeur n’est pas disponible. La vitesse est celle déclarée par le simulateur et ne mesure pas les performances graphiques.

En Solo et sur le PC hôte, clique sur « Retour à 1× ». Chaque changement attend un retour du simulateur. La confirmation indique que MSFS a effectivement renvoyé 1×. Si la commande est refusée ou sans effet, vérifie le vol et les restrictions de l’appareil avant de réessayer. Aucun changement automatique à la connexion ou au démarrage. Les écrans distants peuvent consulter la vitesse. La commande est indépendante des alertes et de leur seuil d’altitude.

Guide de la version précédente
'@
 $previous=Get-Content "$stage/base/LIRE-MOI.txt" -Raw -Encoding utf8
 Set-Content -LiteralPath "$stage/release/LIRE-MOI.txt" -Encoding utf8BOM -Value @($guide,$previous)
 & "$src/Package.ps1" -Stage $stage
 $name="IFE-Flight-Map-1.9.2-x64.msi"
 & "$src/Extract.ps1" "$stage/release/$name" "$stage/check"
 foreach($f in Get-ChildItem "$stage/check" -File){
    if((Get-FileHash $f.FullName).Hash -ne (Get-FileHash "$stage/release/$($f.Name)").Hash){throw "MSI mismatch $f"}
 }
 Push-Location "$stage/check"
 try {
    Invoke-Checked "$net\csc.exe" ($opts+@('/out:BridgeTests.exe',"$src\BridgeTests.cs"))
    Invoke-Checked .\BridgeTests.exe @()
    Invoke-Checked node @("$src/smoke.cjs")
    Invoke-Checked node @("$src/smoke.cjs",'--host')
 } finally {Pop-Location}
 if(!$LocalTestMsi){
    $null=New-Item -ItemType Directory -Path "$stage/candidate"
    Copy-Item -LiteralPath "$stage/release/$name" -Destination "$stage/candidate"
    (Get-FileHash "$stage/candidate/$name").Hash|Set-Content -LiteralPath "$stage/candidate/SHA256.txt" -Encoding ascii
 }
} finally {Pop-Location}
