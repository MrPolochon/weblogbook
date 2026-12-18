$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
New-Item -Path tests,release -ItemType Directory -Force | Out-Null
Get-Content shared.js,ui.js,alerts.js,satellite.js,light.js,world.js,track.js,model.js,motion.js,weather.js,controls.js,hud.js,draw.js -Encoding UTF8 | Set-Content app.js -Encoding UTF8
$html=Get-Content index.html -Raw -Encoding UTF8
foreach($f in 'land.js','aircraft.js','app.js'){
    $html=$html.Replace('<script src="/'+$f+'"></script>','<script>'+(Get-Content $f -Raw -Encoding UTF8)+'</script>')
}
$html | Set-Content release\Apercu-1.7.2.html -Encoding UTF8
$compiler="$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$sdk=if($env:SKYVIEW_WEBVIEW2_SDK){$env:SKYVIEW_WEBVIEW2_SDK}else{'C:\Program Files\Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin'}
& ([scriptblock]::Create((Get-Content icon.ps1 -Raw -Encoding UTF8)))
$desktop=@('/win32icon:IFEFlightMap.ico','/target:winexe','/define:WINDOWS','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll',"/reference:$sdk\Microsoft.Web.WebView2.Core.dll","/reference:$sdk\Microsoft.Web.WebView2.WinForms.dll",'/resource:welcome.html,welcome.html')
& $compiler @desktop /nologo /codepage:65001 /platform:x64 /optimize+ /main:Portable /out:release\IFEFlightMap.exe /reference:System.Web.Extensions.dll /resource:land.js,land.js /resource:index.html,index.html /resource:app.js,app.js /resource:aircraft.js,aircraft.js Portable.cs Desktop.cs Updates.cs FlightWindow.cs WindowsAlarm.cs Satellite.cs Weather.cs FleetCatalog.cs Fleet.cs Bridge.cs FlightHistory.cs Waypoint.cs Alerts.cs LinkWatch.cs SimFinder.cs Brief.cs
if($LASTEXITCODE){throw 'SkyView'}

& $compiler /nologo /codepage:65001 /platform:x64 /main:FinderTest /out:tests\FinderTest.exe /reference:System.Web.Extensions.dll FinderTest.cs MonitorTest.cs LinkWatch.cs SimFinder.cs Bridge.cs FlightHistory.cs Waypoint.cs Alerts.cs
if($LASTEXITCODE){throw 'FinderTest'}
& .\tests\FinderTest.exe
if($LASTEXITCODE){throw 'FinderTest failed'}
& $compiler /nologo /codepage:65001 /platform:x64 /out:tests\FleetTest.exe /reference:System.Web.Extensions.dll FleetCatalog.cs Fleet.cs tests\FleetTest.cs
if($LASTEXITCODE){throw 'FleetTest'}
& .\tests\FleetTest.exe
if($LASTEXITCODE){throw 'FleetTest failed'}
