using System;
using System.IO;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

// Only edge changes are queued. A missing channel never implies a zero.
internal sealed class FlightAlerts {
    internal static readonly string[] Vars={"AUTOPILOT MASTER","STALL WARNING","OVERSPEED WARNING","MASTER WARNING ACTIVE","MASTER CAUTION ACTIVE","ENG ON FIRE:1","ENG ON FIRE:2","ENG ON FIRE:3","ENG ON FIRE:4"};
    static readonly string[] Codes={"ap","stall","speed","warning","caution","fire1","fire2","fire3","fire4"};
    readonly bool[] flags=new bool[Vars.Length];
    readonly DateTime[] time=new DateTime[Vars.Length];
    readonly Queue<object> records=new Queue<object>();
    readonly internal MotionWatch Motion;
    internal FlightAlerts(){Motion=new MotionWatch(Record);}
    long serial;
    string session=Guid.NewGuid().ToString("N");
    internal int Count {get{return records.Count;}}
    internal void Reset(){Motion.Reset();AlarmHub.Live.Reset();Disconnect();records.Clear();session=Guid.NewGuid().ToString("N");}
    internal void Disconnect(){Array.Clear(time,0,time.Length);}
    bool Fresh(int i,DateTime now){return (now-time[i]).TotalSeconds<4&&now>=time[i];}
    internal void Read(int index,double value,DateTime now){
        if(index<0||index>=flags.Length||double.IsNaN(value)||double.IsInfinity(value))return;
        bool on=value!=0,known=Fresh(index,now);
        // AP is display-only. SimConnect supplies the state, not the reason for disconnect.
        if(index!=0&&on&&(!known||!flags[index]))Record(Codes[index],now);
        flags[index]=on;time[index]=now;
    }
    void Record(string code,DateTime now){
        if(AlarmHub.Live.BelowFloor)return;
        AlarmHub.Live.Raise(code,null);
        records.Enqueue(new {id=++serial,code=code,at=FlightHistory.Unix(now)});
        if(records.Count>24)records.Dequeue();
    }
    internal object Snapshot(DateTime now){
        var states=new Dictionary<string,bool>();
        for(int i=0;i<flags.Length;i++)if(Fresh(i,now))states[Codes[i]]=flags[i];
        return new {now=FlightHistory.Unix(now),session=session,states=states,events=records.ToArray()};
    }
}

// Altitude log format. Never forward raw lines, callsigns of recipients or chat text.
internal sealed class ContactRelay {
    static readonly Regex Contact=new Regex(
        @"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \[(?:DBG|INF)\] (?:PRIV_MSG from |Recv Private Message from\s+)(?<src>[A-Z0-9_]{2,20}_(?:CTR|APP|DEP|TWR|GND|DEL|FSS|RDO|AFIS|FIS))(?: to [A-Z0-9_-]{1,20})?\s*:\s*(?:(?:good (?:day|morning|afternoon|evening)|hello)[,!]?\s+)?(?:please\s+)?contact\s+(?:me|\k<src>)\s+(?:on\s+)?(?<freq>1[123]\d\.\d{2,3})[.!]?\s*$",
        RegexOptions.CultureInvariant|RegexOptions.IgnoreCase);
    internal static string Parse(string line){
        if(line.Length>512)return null;
        var match=Contact.Match(line);
        if(!match.Success)return null;
        string freq=match.Groups["freq"].Value.PadRight(7,'0');
        if(string.CompareOrdinal(freq,"118.000")<0||string.CompareOrdinal(freq,"136.990")>0)return null;
        return match.Groups["src"].Value.ToUpperInvariant()+" · "+freq+" MHz";
    }
    sealed class Tail {
        internal string file,partial="";
        internal long offset=-1;
        internal bool skip;
        internal string Read(string path,Action<string> accept){
            if(file!=path){file=path;offset=-1;partial="";}
            try{
                var info=new FileInfo(file);
                if(!info.Exists)return "absent";
                using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                    long length=stream.Length;
                    if(offset<0||length<offset||length-offset>131072){
                        offset=length;partial="";skip=false;
                    }
                    stream.Position=offset;
                    var bytes=new byte[(int)(length-offset)];
                    int count=stream.Read(bytes,0,bytes.Length);
                    offset+=count;
                    foreach(char ch in Encoding.ASCII.GetString(bytes,0,count)){
                        if(ch=='\n'){
                            if(!skip){string result=Parse(partial.TrimEnd('\r'));if(result!=null)accept(result);}
                            partial="";skip=false;
                        }else if(partial.Length>=512)skip=true;
                        else if(!skip)partial+=ch;
                    }
                }
                return (DateTime.UtcNow-info.LastWriteTimeUtc).TotalSeconds<120?"active":"quiet";
            }catch(IOException){offset=-1;return "locked";}
             catch(UnauthorizedAccessException){offset=-1;return "locked";}
        }
    }
    readonly string root;
    Tail core=new Tail(),ui=new Tail();
    string state="off",last;
    bool enabled,subscribed,visible;
    DateTime lastFlash;
    internal bool NeedsFallback {get{lock(this)return enabled&&state!="active";}}
    internal void SetTaskbar(bool ready,bool pilotWindow){
        lock(this){subscribed=ready;visible=pilotWindow;}
    }
    internal void PilotFlash(DateTime now){
        lock(this){
            if(!enabled||!subscribed||state=="active")return;
            visible=true;
            if((now-lastFlash).TotalSeconds<12){lastFlash=now;return;}
            lastFlash=now;
            if((now-lastAt).TotalSeconds<10)return;
            AlarmHub.Live.Raise("pilotNotice",null);
        }
    }
    long serial;
    DateTime lastAt,nextScan;
    internal ContactRelay(string folder){root=folder;}
    internal void Enable(bool yes){
        lock(this){
            if(enabled==yes)return;
            if(!yes){AlarmHub.Live.Reset("ivao");AlarmHub.Live.Reset("pilotNotice");}
            lastFlash=DateTime.MinValue;lastAt=DateTime.MinValue;
            enabled=yes;state=yes?"absent":"off";last=null;nextScan=DateTime.MinValue;
            core=new Tail();ui=new Tail();
            Tick();
        }
    }
    static string Latest(string folder,string pattern){
        if(!Directory.Exists(folder))return null;
        var files=Directory.GetFiles(folder,pattern);
        Array.Sort(files,StringComparer.OrdinalIgnoreCase);
        return files.Length==0?null:files[files.Length-1];
    }
    void Push(string text){
        var now=DateTime.UtcNow;
        if(last==text&&(now-lastAt).TotalSeconds<8)return;
        if(AlarmHub.Live.BelowFloor)return;
        last=text;lastAt=now;serial++;AlarmHub.Live.Raise("ivao",text);
    }
    internal void Tick(){
        lock(this){
            if(!enabled||DateTime.UtcNow<nextScan)return;
            nextScan=DateTime.UtcNow.AddSeconds(1);
            try{
                string a=Latest(Path.Combine(root,"PilotCore"),"ivao_pilot_core_msfs_*.log");
                string b=Latest(Path.Combine(root,"PilotUI"),"ivao_pilot_ui_*.log");
                string x=a==null?"absent":core.Read(a,Push),y=b==null?"absent":ui.Read(b,Push);
                state=x=="active"||y=="active"?"active":x=="locked"||y=="locked"?"locked":x=="quiet"||y=="quiet"?"quiet":"absent";
            }catch(IOException){state="locked";}catch(UnauthorizedAccessException){state="locked";}
        }
    }
    internal object Snapshot(){
        lock(this){
            bool valid=last!=null&&(DateTime.UtcNow-lastAt).TotalSeconds<90;
            return new {taskbar=enabled&&state!="active"&&subscribed,pilotOpen=visible,flash=lastFlash==DateTime.MinValue?0:FlightHistory.Unix(lastFlash),age=(DateTime.UtcNow-lastAt).TotalMilliseconds,state=state,id=serial,text=valid?last:null,at=valid?FlightHistory.Unix(lastAt):0};
        }
    }
}
// Acknowledgements only affect SkyView. Each event has an opaque, one-use id.
internal sealed class AlarmHub {
    internal static readonly AlarmHub Live=new AlarmHub(),Demo=new AlarmHub();
    internal sealed class Alarm {
        public string id,code,detail;
        public long at;
    }
    readonly List<Alarm> active=new List<Alarm>();
    long revision;
    bool descentSent,belowFloor;
    internal bool BelowFloor {get{lock(active)return belowFloor;}}
    // Use the last valid map altitude (MSL) even during pauses and telemetry gaps.
    internal void SetAltitude(double feet){
        if(double.IsNaN(feet)||double.IsInfinity(feet))return;
        lock(active){
            bool inhibit=feet<5000;
            if(belowFloor==inhibit)return;
            belowFloor=inhibit;
            if(inhibit)active.Clear();
            revision++;
        }
    }
    internal void Raise(string code,string detail){
        lock(active){
            if(belowFloor)return;
            if(code=="tod"&&descentSent)return;
            if(code=="tod")descentSent=true;
            if(active.Exists(x=>x.code==code&&(code!="ivao"||x.detail==detail)))return;
            if(code=="ivao"&&active.FindAll(x=>x.code=="ivao").Count>=10)return;
            var item=new Alarm{id=Guid.NewGuid().ToString("N"),code=code,detail=detail,at=FlightHistory.Unix(DateTime.UtcNow)};
            int test=active.FindIndex(x=>x.code=="test");
            if(test>=0)active.Insert(test,item);else active.Add(item);
            revision++;
        }
    }
    internal bool Any(Predicate<Alarm> accept){lock(active)return active.Exists(accept);}
    internal bool Ack(string id){
        lock(active){
            if(active.RemoveAll(x=>x.id==id)==0)return false;
            revision++;return true;
        }
    }
    internal void Reset(string code=null){
        lock(active){
            if(code==null||code=="tod")descentSent=false;
            active.RemoveAll(x=>code==null||x.code==code);revision++;
        }
    }
    internal object Snapshot(){
        lock(active)return new {revision=revision,belowFloor=belowFloor,items=active.ToArray()};
    }
}
// Real elapsed time under Bridge.Gate. A paused sim may stop sending frames.
internal sealed class MotionWatch {
    readonly Action<string,DateTime> emit;
    double groundAt,last,start,lat,lon,alt,pauseAt;
    bool airborne,tracking,reported,lost,pauseReported,armed;
    internal int Flags {get;private set;}
    internal bool Paused {get{return Flags>0;}}
    internal string PauseState {get{return Flags<0?"unknown":Flags==0?"running":(Flags&4)!=0?"active":(Flags&8)!=0?"sim":"pause";}}
    internal MotionWatch(Action<string,DateTime> send){emit=send;Flags=-1;Reset();}
    internal void Reset(){
        airborne=tracking=reported=lost=pauseReported=armed=false;
        groundAt=last=double.NegativeInfinity;
    }
    internal void Pause(int flags,double now){
        bool before=Paused;
        Flags=flags<0?-1:flags&15;
        if(Paused==before)return;
        tracking=reported=pauseReported=false;
        if(Paused)pauseAt=now;
        else if(armed)last=now;
    }
    internal void Ground(bool landed,double now){
        if(landed)Reset();
        airborne=!landed;groundAt=now;
    }
    internal void Position(double y,double x,double feet,double now,DateTime utc){
        double gap=now-last;last=now;lost=false;
        if(!airborne||now-groundAt>4){tracking=false;return;}
        if(!armed){armed=true;pauseAt=now;}
        if(Paused)return;
        bool moved=tracking&&(FlightHistory.Distance(lat,lon,y,x)>.015||Math.Abs(feet-alt)>30);
        if(!tracking||moved||gap>4){
            lat=y;lon=x;alt=feet;start=now;
            if(!tracking||moved)reported=false;
            tracking=true;
        }
        if(!reported&&now-start>=WatchLimits.Current.stationary){
            reported=true;emit("stationary",utc);
        }
    }
    internal void Tick(double now,DateTime utc){
        if(!armed)return;
        if(Paused){
            if(!pauseReported&&now-pauseAt>=WatchLimits.Current.pause){
                pauseReported=true;emit((Flags&4)!=0?"activePause":"pause",utc);
            }
        }else if(!lost&&now-last>=WatchLimits.Current.stale){
            lost=true;tracking=false;emit("stale",utc);
        }
    }
    internal string State(double now){
        if(Paused&&armed)return "paused";
        if(armed&&now-last>4)return "missing";
        if(now-groundAt>4)return "unknown";
        if(!airborne)return "ground";
        return !tracking?"unknown":reported?"stopped":"air";
    }
}

