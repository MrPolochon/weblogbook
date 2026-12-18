$ErrorActionPreference='Stop'
$log=Join-Path $env:TEMP ('sv-test-'+[Guid]::NewGuid()+'.log')
$server=Start-Process -FilePath (Resolve-Path .\release\IFEFlightMap.exe) -ArgumentList '--test --host' -PassThru -WindowStyle Hidden -RedirectStandardOutput $log
try {
    for($i=0;$i -lt 40;$i++){
        Start-Sleep -Milliseconds 150
        $out=Get-Content -Raw -LiteralPath $log
        if($server.HasExited){throw 'Host indisponible'}
        if($out -match 'Code (\d{6})'){break}
    }
    $pin=[regex]::Match($out,'Code (\d{6})').Groups[1].Value
    $owner=[regex]::Match($out,'#([a-f0-9]{32})').Groups[1].Value
    if(!$pin -or !$owner){throw 'Host non initialisé'}
    function Invoke-SkyRequest($path,$auth='',$code='',$expected=200){
        $web=[Net.WebClient]::new()
        $web.Proxy=$null
        $web.Encoding=[Text.Encoding]::UTF8
        if($auth){$web.Headers['Authorization']=$auth}
        if($code){if($path -eq 'fleet/at46'){$web.Headers['paint']=$code}elseif($path -like 'alarm/*'){$web.Headers['alarm']=$code}else{$web.Headers['pin']=$code}}
        try{
            $data=$web.DownloadString("http://127.0.0.1:48742/$path")
            if($expected -ne 200){throw 'Unexpected HTTP 200'}
            if($path -like '*.js'){return $data.Length}
            return ($data | ConvertFrom-Json)
        }catch{
            if(!$_.Exception.InnerException.Response -or [int]$_.Exception.InnerException.Response.StatusCode -ne $expected){throw}
        }finally{$web.Dispose()}
    }
    foreach($f in 'app.js','aircraft.js','land.js'){
        if((Invoke-SkyRequest $f) -lt 10000){throw $f}
    }
    Invoke-SkyRequest 'state' '' '' 401
    Invoke-SkyRequest 'weather' '' '' 401
    Invoke-SkyRequest 'weather' $owner '' 400
    Invoke-SkyRequest 'model' '' '' 401
    Invoke-SkyRequest 'sat/night' '' '' 401
    Invoke-SkyRequest 'sat/0/0/0' '' '' 401
    foreach($invalid in 'sat/14/0/0','sat/0/0/2','sat/13/8192/0','sat/13/0/16384','sat/1/2/2','sat/1/0/x'){Invoke-SkyRequest $invalid $owner '' 400}
    Invoke-SkyRequest 'join' '' '000000' 401
    $one=Invoke-SkyRequest 'join' '' $pin
    $two=Invoke-SkyRequest 'join' '' $pin
    if(!$one -or !$two -or $one -eq $two){throw 'Unexpected session'}
    Invoke-SkyRequest 'watch' $one '' 403
    Invoke-SkyRequest 'watch' $owner '' 400
    $watch=Invoke-RestMethod 'http://127.0.0.1:48742/watch' -Headers @{Authorization=$owner;watchid='TEST123';limits='10,20,30,40,60'}
    $view=Invoke-SkyRequest 'live' $two
    if($watch.limits.pause -ne 10 -or $view.watch.limits.internet -ne 40 -or $view.watch.pilot -ne 'waiting' -or ($view|ConvertTo-Json -Depth 9) -match 'TEST123'){throw 'Watch settings / remote privacy'}
    $watch=Invoke-RestMethod 'http://127.0.0.1:48742/watch' -Headers @{Authorization=$owner;limits='60,30,30,30,60'}
    if($watch.pilot -ne 'off'){throw 'Watch disable'}
    'PASS PC-only watch settings and remote status'
    if($env:SKYVIEW_TEST_WEATHER -eq '1'){
        $headers=@{Authorization=$one;latitudes='-17.5500,33.9400,19.7200,21.3100,-13.8300,-21.1400';longitudes='-149.6100,-118.4100,-155.0900,-157.8600,-171.7500,-175.2000'}
        foreach($client in $one,$two,$owner){
            $headers.Authorization=$client
            $wx=Invoke-RestMethod 'http://127.0.0.1:48742/weather' -Headers $headers -TimeoutSec 23
            if($wx.Count -ne 6 -or $wx.current.temperature_2m.Count -ne 6){throw 'Weather'}
        }
        "PASS Open-Meteo x 6 / Host + 2 remotes / UTC epoch $($wx[0].current.time)"
    }
    foreach($session in $one,$two){
        $s=Invoke-SkyRequest 'state' $session
        if($null -eq $s.hud.ias -or $null -eq $s.hud.vs -or $s.hud.mag -ne 19){throw 'Remote HUD'}
        if(!$s.demo -or !$s.utc -or $s.clock -ne 'Démo' -or $s.data[11].Count -ne 6 -or $s.plan.to[0] -ne 'KLAX'){throw 'State'}
        foreach($private in 'config','mode','ofp','brief','trail/reset','ivao','fleet/rescan','fleet/at46'){Invoke-SkyRequest $private $session '' 403}
    }
    Invoke-SkyRequest 'alarm/test' '' 'test' 401
    Invoke-SkyRequest 'alarm/ack' '' 'abc' 401
    Invoke-SkyRequest 'alarm/ack' $two 'bad-id' 400
    $raised=Invoke-SkyRequest 'alarm/test' $owner 'test'
    $alarm=$raised.items[0].id
    if(!$alarm -or (Invoke-SkyRequest 'state' $two).alarms.items[0].id -ne $alarm){throw 'test visibility'}
    $ack=Invoke-SkyRequest 'alarm/ack' $one $alarm
    if($ack.items.Count -ne 0 -or (Invoke-SkyRequest 'state' $owner).alarms.items.Count -ne 0){throw 'remote ACK'}
    $second=(Invoke-SkyRequest 'alarm/test' $two 'test').items[0].id
    $late=Invoke-SkyRequest 'alarm/ack' $one $alarm
    if(!$second -or $second -eq $alarm -or $late.items[0].id -ne $second){throw 'stale ACK'}
    $ack=Invoke-SkyRequest 'alarm/ack' $owner $second
    if((Invoke-SkyRequest 'state' $two).alarms.items.Count){throw 'host ACK'}
    'PASS shared test, ACK from remote and host, stale ACK isolation'
    $before=Invoke-SkyRequest 'fleet' $two
    $after=Invoke-SkyRequest 'fleet/rescan' $owner
    if($after.version -le $before.version -or (Invoke-SkyRequest 'fleet' $one).version -ne $after.version){throw 'fleet revision'}
    if(($after.PSObject.Properties.Name|Sort-Object) -join ',' -ne 'at46,fsltl,ivao,version'){throw 'fleet info'}
    "PASS aircraft discovery and Host-only refresh, FSLTL $($after.fsltl) / IVAO MTL $($after.ivao)"
    Invoke-SkyRequest 'fleet/at46' $owner 'bad' 400
    $amelia=Invoke-SkyRequest 'fleet/at46' $owner 'amelia'
    if($amelia.at46 -ne 'amelia' -or (Invoke-SkyRequest 'fleet' $two).at46 -ne 'amelia'){throw 'Amelia override sync'}
    $restore=Invoke-SkyRequest 'fleet/at46' $owner 'auto'
    if($restore.at46 -ne 'auto' -or $restore.version -le $amelia.version){throw 'AT46 reset'}
    'PASS Host-only AT46 livery and Remote sync'
    $packet=Invoke-SkyRequest 'model' $one
    if($packet.label){
        if(!$packet.parts.Length -or !$packet.nodes.Length -or !$packet.maps[0].rgb){throw 'FSLTL'}
        "PASS $($packet.source) / $($packet.label) / $($packet.parts.Length) meshes / $($packet.tracks.Length) tracks"
    }else{"Fallback - $($packet.reason)"}
    $config=Invoke-SkyRequest 'config' $owner
    if($config.connected -ne 2 -or $config.code -ne $pin){throw 'Counter'}
    $import=[Net.WebClient]::new()
    $import.Proxy=$null
    try{
        $import.Headers['Authorization']=$owner
        $import.Headers['ofp']=[uri]::EscapeDataString('{"origin":{"icao_code":"NTAA","pos_lat":-17.55,"pos_long":-149.6},"destination":{"icao_code":"KLAX","pos_lat":33.94,"pos_long":-118.41},"navlog":{"fix":[{"ident":"T/D","pos_lat":32.11,"pos_long":-120.1}]}}')
        $plan=$import.DownloadString("http://127.0.0.1:48742/ofp")|ConvertFrom-Json
        if($plan.tod[0] -ne 32.11){throw 'SimBrief TOD'}
        $s=Invoke-SkyRequest 'state' $two
        if($s.plan.tod[1] -ne -120.1 -or !$s.trail.id -or !$s.alerts.session -or $s.ivao.state -ne 'off'){throw 'live monitoring'}
        $tod=(Invoke-SkyRequest 'alarm/tod' $one 'tod').items[0]
        if($tod.code -ne 'tod'){throw 'TOD share'}
        $ack=Invoke-SkyRequest 'alarm/ack' $two $tod.id
        if((Invoke-SkyRequest 'alarm/tod' $owner 'tod').items.Count -ne 0){throw 'TOD duplicate'}
        'PASS TOD + remote state'
        Invoke-SkyRequest 'route' $one '' 403
        Invoke-SkyRequest 'route/set' $two '' 403
        $json=@{origin=@{icao_code='NTAA';pos_lat=-17.55;pos_long=-149.6};destination=@{icao_code='KLAX';pos_lat=33.94;pos_long=-118.41};navlog=@{fix=@(1..220|ForEach-Object {@{ident="FIX$_";pos_lat=($_/10);pos_long=-120}})}}|ConvertTo-Json -Depth 6 -Compress
        $import.Headers.Clear()
        $import.Headers['Authorization']=$owner
        $null=$import.UploadString("http://127.0.0.1:48742/ofp","POST",$json)
        if((Invoke-SkyRequest 'route' $owner).fixes[219].id -ne 'FIX220'){throw 'Navlog'}
        'PASS full navlog POST and remote permissions'
        if($after.fsltl -or $after.ivao){
            $import.Headers['Authorization']=$owner
            $import.Headers['ofp']=[uri]::EscapeDataString('{"origin":{"icao_code":"NTAA","pos_lat":-17.55,"pos_long":-149.6},"destination":{"icao_code":"NTTM","pos_lat":-17.49,"pos_long":-149.76},"aircraft":{"icaocode":"AT46","reg":"F-HLIA"}}')
            $atr=$import.DownloadString("http://127.0.0.1:48742/ofp")|ConvertFrom-Json
            if($atr.reg -ne 'FHLIA'){throw 'OFP registration'}
            $side=Invoke-SkyRequest 'model' $two
            if($side.label -and $side.paint -ne 'amelia-at46' -and $side.label -notmatch 'Amelia'){throw "Remote AT46 $($side.label)"}
            if($side.label){"PASS AT46 Remote $($side.label)"}
        }
    }finally{$import.Dispose()}
    'PASS Host + 2 clients, resources, PIN, session isolation, permissions, telemetry'
}finally{
    if(!$server.HasExited){Stop-Process -Id $server.Id -Force; $server.WaitForExit()}
    if(Test-Path -LiteralPath $log){Remove-Item -LiteralPath $log}
}

