using System;
using System.IO;
using System.Collections.Generic;
class MonitorTest {
    static void Require(bool pass,string message){if(!pass)throw new Exception(message);}
    internal static object Field(object d,string k){return d.GetType().GetProperty(k).GetValue(d,null);}
    static void WatchTest(){
        var h=new AlarmHub();
        var watch=new WaypointWatch(h);
        var now=DateTime.UtcNow;
        h.SetAltitude(5100);
        watch.Replace(new[]{new WaypointWatch.Fix{id="TEST",lat=0,lon=0}});
        Require(!watch.Configure("1","next","0","","10")&&watch.Configure("2","next","0","","10"),"plan version");
        watch.Gps("TEST",20000,true,now.AddSeconds(-6));
        watch.Position(0,1,now);
        Require(!h.Any(x=>true),"expired GPS");
        watch.Gps("TEST",20000,true,now);
        watch.Position(0,1,now);
        Require(h.Any(x=>x.code=="waypoint"),"next");
        Require(watch.Configure("2","near","0","","10"),"radius");
        watch.Position(0,1,now);
        Require(!h.Any(x=>true),"outside");
        watch.Position(0,.1,now);
        Require(h.Any(x=>x.code=="waypoint"),"near");
        watch.Configure("2","near","0","","10");
        h.SetAltitude(4999);
        watch.Position(0,.1,now);
        h.SetAltitude(5000);
        watch.Position(0,.05,now);
        Require(!h.Any(x=>true),"no delayed alert");
        Console.WriteLine("PASS next, near, stale GPS, altitude and plan");
        var floor=new AlarmHub();
        floor.SetAltitude(5000);
        floor.Raise("warning",null);floor.Raise("test",null);
        Require(floor.Any(x=>x.code=="warning"),"5000 inclusive");
        floor.SetAltitude(4999.9);
        Require(!floor.Any(x=>true)&&floor.BelowFloor,"cut all loops on descent");
        foreach(double altitude in new[]{-10.0,0,2400,4999,double.NaN}){
            floor.SetAltitude(altitude);
            foreach(string code in new[]{"warning","caution","stall","speed","fire1","ivao","pilotNotice","pause","activePause","stationary","internet","stale","ivaoLost","test","tod"})floor.Raise(code,null);
            Require(floor.BelowFloor&&!floor.Any(x=>true),"alarm leaked below 5000");
        }
        floor.SetAltitude(5000);
        Require(!floor.Any(x=>true)&&!floor.BelowFloor,"no replay on climb");
        floor.Raise("tod",null);Require(floor.Any(x=>x.code=="tod"),"TOD not consumed during inhibition");
        Console.WriteLine("PASS alarm floor, no backlog, resume at 5000 ft");
        var saved=WatchLimits.Current;
        var t=new DateTime(2026,12,16,12,0,0,DateTimeKind.Utc);
        var log=new List<string>();
        var m=new MotionWatch((code,date)=>log.Add(code));
        m.Ground(false,0);m.Position(-17,-149,35000,0,t);
        m.Pause(4,1);
        for(int i=2;i<=40;i++){
            m.Ground(false,i);m.Position(-17,-149,35000,i,t);
            m.Pause(4,i);m.Tick(i,t);
        }
        m.Tick(60,t);Require(log.Count==0&&m.State(60)=="paused","pause priority over stalled position");
        m.Tick(61,t);m.Tick(118,t);Require(log.Count==1&&log[0]=="activePause","single active pause even without data");
        m.Pause(0,119);m.Tick(148,t);Require(log.Count==1,"resume grace");
        m.Tick(149,t);Require(log.Count==2&&log[1]=="stale","missing after resume");
        m.Ground(false,150);m.Position(0,0,12000,150,t);m.Pause(1,151);m.Tick(211,t);
        Require(log.Count==3&&log[2]=="pause","normal pause");
        m.Pause(-1,212);m.Tick(242,t);
        Require(log.Count==4&&log[3]=="stale","disconnect while paused");
        var hub=new AlarmHub();
        var links=new LinkWatch(hub);
        Require(!links.Configure("invalid space","5,5,5,5,30")&&!links.Configure("TEST","4,5,5,5,30"),"threshold validation");
        Require(links.Configure("TEST","5,6,7,8,30"),"threshold configuration");
        m.Reset();log.Clear();m.Pause(0,249);
        for(int i=250;i<256;i++){m.Ground(false,i);m.Position(0,0,12000,i,t);}
        Require(log.Count==0,"custom motion early");
        m.Ground(false,256);m.Position(0,0,12000,256,t);m.Tick(263,t);
        Require(log.Count==2&&log[0]=="stationary"&&log[1]=="stale","separate stationary and link loss");
        m.Ground(false,264);m.Position(0,0,12000,264,t);m.Pause(8,265);m.Tick(270,t);
        Require(log.Count==3&&log[2]=="pause","player pause");
        links.Network(false,0);links.Network(false,9);
        Require(!hub.Any(x=>true),"offline startup");
        links.Network(true,10);
        links.Sample(false,t,10);links.Sample(false,t.AddSeconds(38),48);
        Require(!hub.Any(x=>true),"never joined");
        links.Sample(true,t.AddSeconds(40),50);links.Sample(false,t.AddSeconds(70),80);
        links.Sample(false,t.AddSeconds(70),115);
        Require(!hub.Any(x=>true),"duplicate data not confirmation");
        links.Sample(null,t,116);links.Sample(false,t.AddSeconds(102),120);
        Require(!hub.Any(x=>true),"missing feed is not a disconnect");
        links.Network(false,121);links.Network(false,128);links.Sample(false,t.AddSeconds(150),151);
        Require(!hub.Any(x=>true),"suspended during Internet failure");
        links.Network(false,129);Require(hub.Any(x=>x.code=="internet")&&!hub.Any(x=>x.code=="ivaoLost"),"Internet only");
        hub.Reset();links.Network(false,158);Require(!hub.Any(x=>true),"one alarm per outage");
        links.Network(true,159);links.Sample(false,t.AddSeconds(160),160);links.Sample(false,t.AddSeconds(191),191);
        Require(hub.Any(x=>x.code=="ivaoLost"),"confirmed absence after recovery");
        hub.Reset();links.Sample(false,t.AddSeconds(225),225);Require(!hub.Any(x=>true),"no repeated IVAO alarm");
        links.Sample(true,t.AddSeconds(260),260);links.Sample(false,t.AddSeconds(292),292);
        links.Sample(false,t.AddSeconds(325),325);Require(hub.Any(x=>x.code=="ivaoLost"),"IVAO rearm");
        links.Configure("DIFFERENT","5,6,7,8,30");Require(!hub.Any(x=>true),"changed pilot");
        string sample="{\"updatedAt\":\"2026-12-16T12:00:00.000000000Z\",\"clients\":{\"pilots\":[{\"callsign\":\"THT8\"}]}}";
        DateTime stamp;
        Require(LinkWatch.Find(sample,"tht8",t,out stamp)==true&&LinkWatch.Find(sample,"ABC",t,out stamp)==false,"callsign matching");
        Require(LinkWatch.Find(sample,"ABC",t.AddMinutes(5),out stamp)==null&&LinkWatch.Find("{}","ABC",t,out stamp)==null,"unavailable or old feed");
        WatchLimits.Current=saved;
        Console.WriteLine("PASS pause, active pause, motion, loss and resume, Windows Internet, IVAO loss and recovery, custom delays");
    }
    internal static void Run(){
        WatchTest();
        var t=new DateTime(2024,2,29,23,59,59,DateTimeKind.Utc);
        Require(FlightHistory.Utc(new double[]{2024,2,29,86399})==FlightHistory.Unix(t),"UTC");
        Require(FlightHistory.Utc(new double[]{2025,2,29,51})==0,"bad date");
        var turns=new FlightHistory();
        turns.Log(0,0,355,"TURN",t);
        turns.Log(0,.001,1,"TURN",t.AddSeconds(4));
        turns.Log(0,.002,4,"TURN",t.AddSeconds(5));
        Require(turns.Count==2,"turn less than ten");
        turns.Log(0,.003,5,"TURN",t.AddSeconds(6));
        turns.Log(0,.004,355,"TURN",t.AddSeconds(7));
        Require(turns.Count==4,"north crossing, left and right ten degrees");
        Console.WriteLine("PASS turn sampling independent of periodic fixes");
        var route=new FlightHistory();
        route.Log(0,179.99,90,"TEST",t);
        var cursor=route.Cursor;
        route.Log(0,-179.99,90,"TEST",t.AddSeconds(4));
        route.Log(.02,-179.99,0,"TEST",t.AddSeconds(8));
        var rows=(double[][])Field(route.Delta(cursor),"rows");
        Require(rows.Length==2&&rows[0][2]==0&&Math.Abs(route.Kilometers-4.448)<.001,"turn + antimeridian");
        route.Break();route.Log(60,2,90,"TEST",t.AddSeconds(10));
        Require(((double[][])Field(route.Delta(null),"rows"))[3][2]==1&&route.Kilometers<4.45,"no bridging");
        route.Log(61,4,90,"NEW",t.AddSeconds(11));
        Require(route.Count==1&&route.Kilometers==0,"new aircraft");
        for(int i=1;i<=5000;i++)route.Log(61,4+.001*i,90,"NEW",t.AddSeconds(11+4*i));
        Require(route.Count<4096&&route.Count>3000&&route.Kilometers>260,"long flight");
        var a=new FlightAlerts();
        a.Read(0,0,t);Require(a.Count==0,"AP already off");
        a.Read(0,1,t);a.Read(0,0,t.AddSeconds(1));a.Read(0,0,t.AddSeconds(2));
        Require(a.Count==0,"AP display only");
        a.Read(0,1,t.AddSeconds(2));a.Read(0,0,t.AddSeconds(12));Require(a.Count==0,"stale AP");
        for(int j=1;j<9;j++){a.Read(j,1,t);a.Read(j,1,t.AddSeconds(1));}
        Require(a.Count==8,"eight warning edges");
        var active=(AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items");
        Require(active.Length==8&&active[0].code=="stall","persistent alarm queue");
        Require(AlarmHub.Live.Ack(active[0].id)&&!AlarmHub.Live.Ack(active[0].id),"ACK only once");
        Require(((AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items")).Length==7,"other alarms persist");
        a.Reset();
        var m=a.Motion;
        for(int i=0;i<45;i++){m.Ground(true,i);m.Position(-17,-149,12,i,t);m.Tick(i,t);}
        Require(a.Count==0&&m.State(44)=="ground","parked");
        for(int i=45;i<90;i++){m.Ground(false,i);m.Position(-17,-149,12+50*i,i,t);}
        Require(a.Count==0,"vertical movement");
        for(int i=90;i<165;i++){m.Ground(false,i);m.Position(-17+i*.0002,-149,12000,i,t);}
        Require(a.Count==0,"position moving");
        for(int i=165;i<195;i++){m.Ground(false,i);m.Position(-16.9,-149,12000,i,t);}
        Require(a.Count==0,"no early stationary alarm");
        m.Ground(false,195);m.Position(-16.9,-149,12000,195,t);
        var frozen=(AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items");
        Require(frozen.Length==1&&frozen[0].code=="stationary"&&AlarmHub.Live.Ack(frozen[0].id),"stationary after 30s + ACK");
        for(int i=196;i<235;i++){m.Ground(false,i);m.Position(-16.9,-149,12000,i,t);}
        Require(a.Count==1,"no repeat after ACK");
        m.Ground(false,235);m.Position(-16.8,-149,12000,235,t);
        m.Tick(264,t);Require(a.Count==1,"no early telemetry alarm");
        m.Tick(265,t);m.Tick(290,t);
        Require(a.Count==2&&((AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items"))[0].code=="stale","airborne telemetry stopped");
        a.Reset();m.Ground(false,300);m.Position(-16.8,-149,12000,300,t);m.Ground(true,301);m.Tick(335,t);
        Require(a.Count==0,"landed before pause");
        a.Reset();
        Console.WriteLine("PASS silent AP, airborne stop, climb, moving, parked, telemetry interruption and ACK");
        const string sample="2026-10-01 12:00:00 [INF] PRIV_MSG from TEST_TWR to ABC1: Good day, please contact TEST_TWR on 118.100";
        const string ui="2026-10-01 12:00:00 [DBG] Recv Private Message from  TEST_TWR :  Good day, please contact TEST_TWR on 118.100";
        Require(ContactRelay.Parse(sample)=="TEST_TWR · 118.100 MHz"&&ContactRelay.Parse(ui)==ContactRelay.Parse(sample),"Altitude contact");
        Require(ContactRelay.Parse(sample.Replace("PRIV_MSG","FREQ_MSG"))==null&&ContactRelay.Parse(ui.Replace("contact TEST","contact OTHER"))==null,"public radio / wrong sender");
        var folder=Path.Combine(Path.GetTempPath(),"SkyView-ivao-"+Guid.NewGuid().ToString("N"));
        var sub=Path.Combine(folder,"PilotUI");Directory.CreateDirectory(sub);
        var path=Path.Combine(sub,"ivao_pilot_ui_test.log");
        try{
            File.WriteAllText(path,ui+"\n");
            var watcher=new ContactRelay(folder);watcher.Enable(true);
            Require(Field(watcher.Snapshot(),"text")==null,"old messages");
            File.AppendAllText(path,ui+"\n");System.Threading.Thread.Sleep(1080);watcher.Tick();
            Require((string)Field(watcher.Snapshot(),"text")==ContactRelay.Parse(ui),"new private request");
            watcher.SetTaskbar(true,true);
            watcher.PilotFlash(t);
            Require(((AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items")).Length==1,"readable log takes priority");
            watcher.Enable(false);Require(Field(watcher.Snapshot(),"text")==null,"disabled");
            using(var fileLock=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.None)){
                watcher.Enable(true);
                Require((string)Field(watcher.Snapshot(),"state")=="locked"&&watcher.NeedsFallback,"locked log");
                watcher.SetTaskbar(true,true);
                watcher.PilotFlash(t);
                var notice=(AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items");
                Require(notice.Length==1&&notice[0].code=="pilotNotice"&&notice[0].detail==null,"no chat or false frequency");
                Require(AlarmHub.Live.Ack(notice[0].id),"notice ACK");
                watcher.PilotFlash(t.AddSeconds(2));
                Require(((AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items")).Length==0,"duplicate flash");
                watcher.PilotFlash(t.AddSeconds(22));
                Require(((AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items")).Length==1,"new alert");
                watcher.Enable(false);watcher.PilotFlash(t.AddSeconds(50));
                Require(((AlarmHub.Alarm[])Field(AlarmHub.Live.Snapshot(),"items")).Length==0,"disabled fallback");
                Console.WriteLine("PASS locked Altitude log fallback, ACK, duplicates, disable");
            }
        }finally{File.Delete(path);Directory.Delete(sub);Directory.Delete(folder);}
        Console.WriteLine("PASS UTC, trail, limit, alerts, Altitude parser and live file fixture");
    }
}
