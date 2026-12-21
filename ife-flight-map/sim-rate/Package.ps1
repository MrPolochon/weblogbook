#requires -Version 7.0
param([Parameter(Mandatory)][string]$Stage)
$ErrorActionPreference='Stop'
$stage=(Resolve-Path -LiteralPath $Stage).Path
$release=Join-Path $stage 'release'
Push-Location $stage
try {
    $icon=[System.Drawing.Icon]::ExtractAssociatedIcon((Resolve-Path 'release/IFEFlightMap.exe').Path)
    $stream=[IO.File]::Create((Join-Path $stage 'IFEFlightMap.ico'))
    try {$icon.Save($stream)} finally {$stream.Dispose();$icon.Dispose()}
# Windows Installer, profile only, no custom actions. Run from the source folder after build.ps1.
$ErrorActionPreference='Stop'
function Invoke-MsiMethod($object,$method,[object[]]$values){
  for($j=0;$j -lt $values.Length;$j++){$values[$j]=$values[$j].PSObject.BaseObject}
  $object.GetType().InvokeMember($method,[Reflection.BindingFlags]::InvokeMethod,$null,$object,$values)
}
function Set-SummaryField($id,$value){
  $summary.GetType().InvokeMember("Property",[Reflection.BindingFlags]::SetProperty,$null,$summary,@($id,$value))|Out-Null
}
function Add-SkyTable($table,$names,$types,$pk,$records){
  $text=@($names,$types,"$table|$pk")+$records
  $file=Join-Path $temp "$table.idt"
  [IO.File]::WriteAllLines($file,[string[]]($text|ForEach-Object {$_.Replace('|',"$([char]9)").Replace("^","|")}),[Text.Encoding]::ASCII)
  Invoke-MsiMethod $db Import @($temp,"$table.idt")|Out-Null
}
$dst=Join-Path $PWD 'release\IFE-Flight-Map-1.9.2-x64.msi'
$temp=Join-Path $PWD ("tests\msi-"+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp|Out-Null
Copy-Item release\IFEFlightMap.exe,release\IFE*.dll,release\SimConnect.cfg,release\LIRE-MOI.txt,IFEFlightMap.ico -Destination $temp
$ddf=@'
.OPTION EXPLICIT
.Set CabinetNameTemplate=skyview.cab
.Set DiskDirectoryTemplate=.
.Set Cabinet=ON
.Set Compress=ON
.Set CompressionType=MSZIP
.Set MaxDiskSize=0
IFEFlightMap.exe SkyExe
SimConnect.cfg SkyCfg
LIRE-MOI.txt SkyHelp
'@
$rows=@()
$last=3
foreach ($dll in Get-ChildItem -LiteralPath $release -Filter 'IFE*.dll' | Sort-Object Name){
 if($dll.Name -cnotmatch '^IFE[a-zA-Z0-9_.-]+\.dll$'){throw 'Invalid module name'}
 $last++
 $ddf+=[Environment]::NewLine+$dll.Name+" IFEAddon$last"
 $rows+="IFEAddon$last|Application|IFE$last.DLL^$($dll.Name)|$($dll.Length)|||512|$last"
}
Push-Location -LiteralPath $temp
try{
 $ddf|Set-Content -LiteralPath app.ddf -Encoding ascii
 & makecab.exe /F app.ddf|Out-Null
 if($LASTEXITCODE -ne 0 -or !(Test-Path skyview.cab)){throw 'CAB'}
 $inst=New-Object -ComObject WindowsInstaller.Installer
 $db=Invoke-MsiMethod $inst OpenDatabase @((Join-Path $temp 'install.msi'),[int]3)
 $summary=$db.GetType().InvokeMember('SummaryInformation',[Reflection.BindingFlags]::GetProperty,$null,$db,@(15))
 Set-SummaryField 2 'Installation IFE Flight Map'
 Set-SummaryField 3 'IFE Flight Map 1.9.2'
 Set-SummaryField 4 'IFE Flight Map'
 Set-SummaryField 7 'x64;1036'
 Set-SummaryField 9 ([guid]::NewGuid().ToString('B').ToUpperInvariant())
 Set-SummaryField 14 500
 Set-SummaryField 15 10
 Set-SummaryField 19 2
 Invoke-MsiMethod $summary Persist @()|Out-Null
 Add-SkyTable Property 'Property|Value' 's72|l0' Property @(
  'ProductName|IFE Flight Map','ProductVersion|1.9.2','Manufacturer|IFE Flight Map','ProductLanguage|1036',
  'ProductCode|{F8D60151-B575-4E34-BE7D-0AE73B19C942}','UpgradeCode|{FE31127D-6A78-4537-8B92-03B36B1EE75D}',
  'SecureCustomProperties|SKYVIEWOLD','ARPNOMODIFY|1','ARPPRODUCTICON|Sky.ico','INSTALLLEVEL|1')
 Add-SkyTable Directory 'Directory|Directory_Parent|DefaultDir' 's72|S72|l255' Directory @(
  'TARGETDIR||SourceDir','LocalAppDataFolder|TARGETDIR|.','UserPrograms|LocalAppDataFolder|Programs',
  'APPDIR|UserPrograms|IFEMAP^IFE Flight Map','ProgramMenuFolder|TARGETDIR|.','DesktopFolder|TARGETDIR|.')
 Add-SkyTable Component 'Component|ComponentId|Directory_|Attributes|Condition|KeyPath' 's72|S38|s72|i2|S255|S72' Component @(
 'Application|{C9A76520-A915-4932-821B-6B7A54DE4D73}|APPDIR|260||UserInstall')
 Add-SkyTable Registry 'Registry|Root|Key|Name|Value|Component_' 's72|i2|l255|L255|L0|s72' Registry @(
 'UserInstall|1|Software\IFE Flight Map\Desktop|Version|1.9.2|Application')
 Add-SkyTable Feature 'Feature|Feature_Parent|Title|Description|Display|Level|Directory_|Attributes' 's38|S38|L64|L255|I2|i2|S72|i2' Feature @(
 'IFEMap||IFE Flight Map|IFE Flight Map MSFS 2024|1|1|APPDIR|0')
 Add-SkyTable FeatureComponents 'Feature_|Component_' 's38|s72' 'Feature_|Component_' @('IFEMap|Application')
 Add-SkyTable File 'File|Component_|FileName|FileSize|Version|Language|Attributes|Sequence' 's72|s72|l255|i4|S72|S20|I2|i2' File (@(
  "SkyExe|Application|IFEMAP.EXE^IFEFlightMap.exe|$((Get-Item IFEFlightMap.exe).Length)|1.9.2.0||512|1",
  "SkyCfg|Application|SIMCON~1.CFG^SimConnect.cfg|$((Get-Item SimConnect.cfg).Length)|||512|2",
  "SkyHelp|Application|LIRE-MOI.txt|$((Get-Item LIRE-MOI.txt).Length)|||512|3")+$rows)
 Add-SkyTable Media 'DiskId|LastSequence|DiskPrompt|Cabinet|VolumeLabel|Source' 'i2|i4|L64|S255|S32|S72' DiskId @("1|$last||#skyview.cab||")
 Add-SkyTable Shortcut 'Shortcut|Directory_|Name|Component_|Target|Arguments|Description|Hotkey|Icon_|IconIndex|ShowCmd|WkDir' 's72|s72|l128|s72|s72|S255|L255|I2|S72|I2|I2|S72' Shortcut @(
 'Menu|ProgramMenuFolder|IFEMAP^IFE Flight Map|Application|[#SkyExe]||IFE Flight Map pour MSFS 2024||Sky.ico|0|1|APPDIR',
 'Desktop|DesktopFolder|IFEMAP^IFE Flight Map|Application|[#SkyExe]||IFE Flight Map pour MSFS 2024||Sky.ico|0|1|APPDIR')
 Add-SkyTable Upgrade 'UpgradeCode|VersionMin|VersionMax|Language|Attributes|Remove|ActionProperty' 's38|S20|S20|S255|i4|S255|s72' 'UpgradeCode|VersionMin|VersionMax|Language|Attributes' @(
 '{FE31127D-6A78-4537-8B92-03B36B1EE75D}|1.0.0|1.9.2||256||SKYVIEWOLD')
 Add-SkyTable InstallExecuteSequence 'Action|Condition|Sequence' 's72|S255|I2' Action @(
 'FindRelatedProducts||25','CostInitialize||800','FileCost||900','CostFinalize||1000','InstallValidate||1400','InstallInitialize||1500',
 'RemoveExistingProducts|SKYVIEWOLD|1550','ProcessComponents||1600','UnpublishFeatures||1800','RemoveRegistryValues||2600','RemoveShortcuts||3200',
 'RemoveFiles||3500','RemoveFolders||3600','CreateFolders||3700','InstallFiles||4000','CreateShortcuts||4500',
 'WriteRegistryValues||5000','RegisterUser||6000','RegisterProduct||6100','PublishFeatures||6300','PublishProduct||6400','InstallFinalize||6600')
 $view=Invoke-MsiMethod $db OpenView @('CREATE TABLE `Icon` (`Name` CHAR(72) NOT NULL, `Data` OBJECT NOT NULL PRIMARY KEY `Name`)')
 Invoke-MsiMethod $view Execute @()|Out-Null
 Invoke-MsiMethod $view Close @()|Out-Null
 foreach($table in '_Streams','Icon'){
   $tag=if($table -eq 'Icon'){'Sky.ico'}else{'skyview.cab'}
   $file=if($table -eq 'Icon'){'IFEFlightMap.ico'}else{'skyview.cab'}
   $view=Invoke-MsiMethod $db OpenView @(('INSERT INTO `{0}` (`Name`,`Data`) VALUES (?,?)' -f $table))
   $rec=Invoke-MsiMethod $inst CreateRecord @(2)
   $rec.GetType().InvokeMember('StringData',[Reflection.BindingFlags]::SetProperty,$null,$rec,@(1,$tag))|Out-Null
   Invoke-MsiMethod $rec SetStream @(2,(Join-Path $temp $file))|Out-Null
   Invoke-MsiMethod $view Execute @($rec)|Out-Null
   Invoke-MsiMethod $view Close @()|Out-Null
 }
 Invoke-MsiMethod $db Commit @()|Out-Null
 $summary=$view=$rec=$db=$null
 [GC]::Collect();[GC]::WaitForPendingFinalizers()
 Copy-Item -LiteralPath install.msi -Destination $dst -Force
 Get-Item -LiteralPath $dst |Select-Object Name,Length
} finally {Pop-Location}

} finally {Pop-Location}
