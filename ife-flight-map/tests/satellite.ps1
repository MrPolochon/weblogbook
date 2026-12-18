# Offline integration test using an isolated copy with a loopback tile source.
$ErrorActionPreference='Stop'
$fixture=Join-Path $PWD 'tests\satellite'
New-Item -ItemType Directory -Path $fixture -Force | Out-Null
Add-Type -AssemblyName System.Drawing
$picture=[Drawing.Bitmap]::new(256,256)
$pen=[Drawing.Graphics]::FromImage($picture)
try {
    $pen.Clear([Drawing.Color]::SteelBlue)
    $picture.Save((Join-Path $fixture 'tile.jpg'),[Drawing.Imaging.ImageFormat]::Jpeg)
} finally { $pen.Dispose(); $picture.Dispose() }
@'
const http=require("http"),fs=require("fs"),img=fs.readFileSync("tile.jpg")
let requests=0
const server=http.createServer((req,res)=>{
 if(req.headers.authorization||req.headers.pin)throw Error("Leaked credentials")
 if(req.url==="/count"){res.end(String(requests));return}
 if(req.url!=='/night.jpg'&&!/^\/\d+\/\d+\/\d+\.jpg$/.test(req.url)){res.writeHead(400);res.end();return}
 requests++
 res.writeHead(200,{"Content-Type":"image/jpeg","Cache-Control":"public, max-age=604800","Content-Length":img.length})
 res.end(img)
})
server.listen(0,"127.0.0.1",()=>console.log(server.address().port))
'@ | Set-Content (Join-Path $fixture 'source.cjs') -Encoding UTF8
$portLog=Join-Path $fixture 'port.txt'
$node=Start-Process -FilePath (Get-Command node.exe).Source -WorkingDirectory $fixture -WindowStyle Hidden -ArgumentList 'source.cjs' -RedirectStandardOutput $portLog -PassThru
try{
    for($i=0;$i -lt 50;$i++){
        Start-Sleep -Milliseconds 100
        $port=Get-Content $portLog -First 1
        if($port -match '^\d+$'){break}
    }
    if(!$port){throw 'No fixture server'}
    $local="http://127.0.0.1:$port/"
    (Get-Content Satellite.cs -Encoding UTF8 -Raw).Replace('"test-tiles"',('"test-tiles-'+[guid]::NewGuid().ToString('N')+'"')) -replace 'https://tiles\.maps\.eox\.at/[^"]+',$local -replace 'https://assets\.science\.nasa\.gov/[^"]+',($local+'night.jpg') | Set-Content (Join-Path $fixture 'Satellite.cs') -Encoding UTF8
    & "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /platform:x64 /optimize+ /main:Portable /out:tests\satellite\SkyView-Host.exe /reference:System.Web.Extensions.dll /resource:index.html,index.html /resource:land.js,land.js /resource:aircraft.js,aircraft.js /resource:app.js,app.js Portable.cs Weather.cs tests\satellite\Satellite.cs Bridge.cs FlightHistory.cs Waypoint.cs Alerts.cs LinkWatch.cs Brief.cs FleetCatalog.cs Fleet.cs SimFinder.cs
    if($LASTEXITCODE){throw 'Compilation'}
    $test=@'
    $client=[Net.WebClient]::new()
    $client.Proxy=$null
    try {
        foreach($auth in $owner,$one,$two){
            $client.Headers['Authorization']=$auth
            $jpeg=$client.DownloadData('http://127.0.0.1:48742/sat/13/4894/1383')
            if($jpeg[0] -ne 255 -or $jpeg[1] -ne 216 -or $client.ResponseHeaders['Content-Type'] -ne 'image/jpeg'){throw 'Invalid JPEG'}
            $client.Headers['Authorization']=$auth
            $night=$client.DownloadData('http://127.0.0.1:48742/sat/night')
            if($night[0] -ne 255){throw 'Night layer'}
        }
        $client.Headers.Clear()
        if($client.DownloadString($local+'count') -ne '2'){throw 'Cache miss'}
        'PASS one request per layer for Host + 2 clients'
    } finally {$client.Dispose()}
'@
    $runner=(Get-Content tests\remote.ps1 -Raw -Encoding UTF8).Replace('release\IFEFlightMap.exe','tests\satellite\SkyView-Host.exe').Replace('    $config=Invoke-SkyRequest',$test+[Environment]::NewLine+'    $config=Invoke-SkyRequest')
    & ([scriptblock]::Create($runner))
    # Only the night layer should need a fresh request after a Host restart.
    & ([scriptblock]::Create($runner.Replace("-ne '2'","-ne '3'").Replace('one request per layer','persistent map cache after restart'))) 
} finally {
    if(!$node.HasExited){Stop-Process -Id $node.Id -Force;$node.WaitForExit()}
}

