using System;
using System.Threading;
using System.Runtime.InteropServices;
using System.Globalization;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.IO;
class Bridge {
 static readonly object Gate=new object();
 static DateTime updated;
 static object[] dataRow;
 // Each HUD channel is optional. A failed SimVar must never block position updates.
 static readonly string[] HudVars={"AIRSPEED INDICATED","INDICATED ALTITUDE","VERTICAL SPEED","PLANE HEADING DEGREES MAGNETIC","GPS GROUND TRUE TRACK","AMBIENT WIND DIRECTION","AMBIENT WIND VELOCITY"};
 static readonly string[] HudUnits={"knots","feet","feet per second","degrees","degrees","degrees","knots"};
 static readonly string[] HudNames={"ias","alt","vs","mag","track","windFrom","wind"};
 static readonly DateTime[] HudAt=new DateTime[HudVars.Length];
 static readonly double[] HudValues=new double[HudVars.Length];
 static System.Collections.Generic.Dictionary<string,double> HudSnapshot(DateTime now){
    var result=new System.Collections.Generic.Dictionary<string,double>();
    for(int i=0;i<HudVars.Length;i++)
        if((now-HudAt[i]).TotalSeconds<4)result[HudNames[i]]=HudValues[i];
    return result;
 }
 static string status="En attente du simulateur.";
 static string transport="";
 static void Status(string text){
    lock(Gate){
        if(status!=text)Console.WriteLine(text);
        status=text;
    }
 }
 public static string Title(out string registration){
    lock(Gate){
        registration=dataRow==null?"":(string)dataRow[10];
        return dataRow==null?"":(string)dataRow[9];
    }
 }
 static readonly WaypointWatch Waypoints=new WaypointWatch(AlarmHub.Live);
 internal static void LoadRoute(WaypointWatch.Fix[] fixes){lock(Gate)Waypoints.Replace(fixes);}
 internal static object RouteList(){lock(Gate)return Waypoints.Route();}
 internal static object ArmWaypoint(string version,string mode,string index,string id,string range){
    lock(Gate){
        if(!Waypoints.Configure(version,mode,index,id,range))return null;
        return Waypoints.Snapshot(DateTime.UtcNow);
    }
 }
 static readonly FlightHistory Trail=new FlightHistory();
 static readonly FlightAlerts Alerts=new FlightAlerts();
 static readonly Stopwatch RunTime=Stopwatch.StartNew();
 internal static void WatchPosition(){lock(Gate)Alerts.Motion.Tick(RunTime.Elapsed.TotalSeconds,DateTime.UtcNow);}
 internal static readonly ContactRelay Ivao=new ContactRelay(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"Microsoft Flight Simulator 2024","Packages","IVAO"));
 static long simUtc;
 static DateTime utcReceived;
 public static void NewTrail(){lock(Gate){Trail.Clear();Alerts.Reset();}}
 public static object Snapshot(object plan,string cursor=null){
    lock(Gate){
        bool fresh=Alerts.Motion.Paused||(DateTime.UtcNow-updated).TotalSeconds<5;
        bool validClock=simUtc!=0&&(DateTime.UtcNow-utcReceived).TotalSeconds<8;
        return new {waypoint=Waypoints.Snapshot(DateTime.UtcNow),hud=fresh&&dataRow!=null?HudSnapshot(DateTime.UtcNow):null,pause=Alerts.Motion.PauseState,watch=LinkWatch.Live.Snapshot(),motion=Alerts.Motion.State(RunTime.Elapsed.TotalSeconds),alarms=AlarmHub.Live.Snapshot(),alerts=Alerts.Snapshot(DateTime.UtcNow),ivao=Ivao.Snapshot(),demo=false,utc=validClock?simUtc:FlightHistory.Unix(DateTime.UtcNow),clock=validClock?"MSFS":"PC",trail=Trail.Delta(cursor),data=fresh?dataRow:null,plan=plan,link=fresh&&dataRow!=null?transport:"",status=fresh&&dataRow!=null?"":status};
    }
 }
 // Resolve all exports on the particular module selected by SimFinder.
 // DllImport("SimConnect.dll") would keep the first copy bound for the process.
 [DllImport("kernel32.dll",ExactSpelling=true)]
 static extern IntPtr GetProcAddress(IntPtr module,string name);
 internal delegate int Open(out IntPtr h,string name,IntPtr window,uint msg,IntPtr ev,uint cfg);
 internal delegate int Close(IntPtr h);
 internal delegate int Define(IntPtr h,uint id,string name,string unit,int type,float epsilon,uint datum);
 internal delegate int Request(IntPtr h,uint request,uint def,uint obj,uint period,uint flags,uint origin,uint interval,uint limit);
 internal delegate int Subscribe(IntPtr h,uint eventID,string name);
 internal delegate int Dispatch(IntPtr h,out IntPtr p,out uint len);
 internal class Client {
    public Open open;
    public Close close;
    public Define define;
    public Request request;
    public Dispatch dispatch;
    public Subscribe subscribe;
    static T Bind<T>(IntPtr m,string name) where T:class {
        return (T)(object)Marshal.GetDelegateForFunctionPointer(GetProcAddress(m,"SimConnect_"+name),typeof(T));
    }
    internal Client(){}
    internal Client(IntPtr module){
        open=Bind<Open>(module,"Open");
        close=Bind<Close>(module,"Close");
        define=Bind<Define>(module,"AddToDataDefinition");
        request=Bind<Request>(module,"RequestDataOnSimObject");
        dispatch=Bind<Dispatch>(module,"GetNextDispatch");
        if(GetProcAddress(module,"SimConnect_SubscribeToSystemEvent")!=IntPtr.Zero)
            subscribe=Bind<Subscribe>(module,"SubscribeToSystemEvent");
    }
 }
 internal static string Failure="";
 // Auxiliary requests are independent of position and identification.
 // A missing SimVar in a third-party aircraft only affects that group.
 static readonly string[][] Parts={
    new[]{"GEAR CENTER POSITION","GEAR LEFT POSITION","GEAR RIGHT POSITION"},
    new[]{"TRAILING EDGE FLAPS LEFT PERCENT","TRAILING EDGE FLAPS RIGHT PERCENT"},
    new[]{"TURB ENG N1:1","TURB ENG N1:2"},
    new[]{"LIGHT BEACON","LIGHT STROBE","LIGHT NAV","LIGHT LANDING"},
    new[]{"TURB ENG N1:3","TURB ENG N1:4"},
    new[]{"AILERON LEFT DEFLECTION","AILERON RIGHT DEFLECTION","ELEVATOR DEFLECTION","RUDDER DEFLECTION"},
    new[]{"SPOILERS HANDLE POSITION"}
 };
 static readonly string[] PartUnits={"percent over 100","percent over 100","percent","bool","percent","radians","percent over 100"};
 static void SubscribeParts(Client api,IntPtr h){
    for(int group=0;group<Parts.Length;group++){
        uint id=(uint)(group+3);
        bool ok=true;
        foreach(var name in Parts[group])
            if(api.define(h,id,name,PartUnits[group],4,0,uint.MaxValue)!=0){ok=false;break;}
        if(ok)api.request(h,id,id,0,3,0,0,5,0);
    }
 }
 internal static bool ReadParts(int request,IntPtr p,uint length,double[][] parts){
    int group=request-3;
    if(group<0||group>=Parts.Length)return false;
    var fields=Parts[group];
    if(length<40+8*fields.Length)return false;
    var values=new double[fields.Length];
    Marshal.Copy(IntPtr.Add(p,40),values,0,values.Length);
    if(Array.Exists(values,x=>double.IsNaN(x)||double.IsInfinity(x)))return false;
    parts[group]=values;
    return true;
 }
 static bool Fail(string reason){
    Failure=reason;
    Status(reason+" Nouvelle tentative automatique.");
    return false;
 }
 static string Hex(int hr){return "0x"+hr.ToString("X8");}
 internal static bool Running(){
    foreach(var name in new[]{"FlightSimulator2024","FlightSimulator","FlightSimulator2024_DevMode"}){
        try{
            var list=Process.GetProcessesByName(name);
            foreach(var process in list)process.Dispose();
            if(list.Length!=0)return true;
        }catch(Exception){}
    }
    return false;
 }
 public static void Monitor(){
    Thread.CurrentThread.CurrentCulture=CultureInfo.InvariantCulture;
    while(true){
        try{SimFinder.Connect(Status);}
        catch(Exception e){Fail("SimConnect · "+e.GetType().Name);}
        Thread.Sleep(4000);
    }
 }
 // Standard MSFS event IDs. Flight data is independent of title/registration.
 internal static bool Session(Client api,uint config,Action confirmed){
    IntPtr h,p; uint len;
    string label=config==uint.MaxValue?"local":config==1?"IPv4":config==2?"IPv6":"profil 0";
    int hr=api.open(out h,"IFE Flight Map",IntPtr.Zero,0,IntPtr.Zero,config);
    if(hr!=0||h==IntPtr.Zero)
        return Fail("SimConnect_Open ("+label+") "+Hex(hr)+".");
    bool received=false;
    try{
        Status("SimConnect · "+label+" · attente des premières données.");
        // Basic pause is also available on older clients. Prefer the detailed flags once received.
        bool detailed=false,paused=false;
        if(api.subscribe!=null){
            api.subscribe(h,90,"Pause");
            api.subscribe(h,91,"Pause_EX1");
        }
        string[] vars={"PLANE LATITUDE","PLANE LONGITUDE","PLANE ALTITUDE","GROUND VELOCITY","PLANE HEADING DEGREES TRUE","PLANE BANK DEGREES","PLANE PITCH DEGREES","AMBIENT TEMPERATURE","AIRSPEED MACH"};
        string[] units={"degrees","degrees","feet","knots","degrees","degrees","degrees","celsius","mach"};
        for(int i=0;i<vars.Length;i++){
            hr=api.define(h,1,vars[i],units[i],4,0,uint.MaxValue);
            if(hr!=0)return Fail("SimConnect · "+vars[i]+" · "+Hex(hr)+".");
        }
        hr=api.request(h,1,1,0,3,0,0,3,0);
        if(hr!=0)return Fail("SimConnect · demande de position "+Hex(hr)+".");
        if(api.define(h,2,"TITLE",null,8,0,uint.MaxValue)==0 &&
           api.define(h,2,"ATC ID",null,8,0,uint.MaxValue)==0)
            api.request(h,2,2,0,4,0,0,1,0);
        // Keep optional active-leg data independent of primary position and alarms.
        if(api.define(h,22,"GPS WP NEXT ID",null,8,0,uint.MaxValue)==0 &&
           api.define(h,22,"GPS WP DISTANCE","meters",4,0,uint.MaxValue)==0 &&
           api.define(h,22,"GPS IS ACTIVE WAY POINT","bool",4,0,uint.MaxValue)==0)
            api.request(h,22,22,0,4,0,0,0,0);
        var parts=new double[Parts.Length][];
        SubscribeParts(api,h);
        for(int i=0;i<HudVars.Length;i++){
            uint channel=(uint)(50+i);
            if(api.define(h,channel,HudVars[i],HudUnits[i],4,0,uint.MaxValue)==0)
                api.request(h,channel,channel,0,3,0,0,4,0);
        }
        for(int i=0;i<FlightAlerts.Vars.Length;i++){
            uint channel=(uint)(30+i);
            if(api.define(h,channel,FlightAlerts.Vars[i],"bool",4,0,uint.MaxValue)==0)
                api.request(h,channel,channel,0,3,0,0,6,0);
        }
        // Optional independent UTC subscription. An unavailable variable never blocks position.
        string[] clockNames={"ZULU YEAR","ZULU MONTH OF YEAR","ZULU DAY OF MONTH","ZULU TIME"};
        bool clockOk=true;
        for(int i=0;i<4;i++)if(api.define(h,20,clockNames[i],i==3?"seconds":"number",4,0,uint.MaxValue)!=0){clockOk=false;break;}
        if(api.define(h,21,"SIM ON GROUND","bool",4,0,uint.MaxValue)==0)
            api.request(h,21,21,0,3,0,0,5,0);
        if(clockOk)api.request(h,20,20,0,4,0,0,0,0);
        string title="Appareil MSFS",reg="",exception="";
        var idle=Stopwatch.StartNew();
        while(true){
            hr=api.dispatch(h,out p,out len);
            if(hr==unchecked((int)0xC000013C))return Fail("SimConnect déconnecté · "+Hex(hr)+".");
            if(!paused&&idle.Elapsed.TotalSeconds>(received?30:15))
                return Fail("SimConnect · aucune position reçue ("+label+"). "+exception);
            if(hr!=0||p==IntPtr.Zero||len<12){Thread.Sleep(20);continue;}
            int id=Marshal.ReadInt32(p,8);
            if(id==0){Thread.Sleep(20);continue;}
            if(id==3)return Fail("MSFS a fermé la connexion SimConnect.");
            if(id==1&&len>=16){
                int error=Marshal.ReadInt32(p,12);
                exception="Exception SimConnect "+error+".";
                if(error==5)return Fail("Version SimConnect incompatible (5).");
                Console.WriteLine(exception);
                continue;
            }
            // SIMCONNECT_RECV_EVENT: base header, group, event id, dwData.
            if(id==4&&len>=24){
                int channel=Marshal.ReadInt32(p,16),flags=Marshal.ReadInt32(p,20);
                if(channel==91||channel==90&&!detailed){
                    if(channel==91)detailed=true;
                    paused=(flags&15)!=0;
                    idle.Restart();
                    lock(Gate)Alerts.Motion.Pause(flags,RunTime.Elapsed.TotalSeconds);
                }
                continue;
            }
            if(id!=8||len<40)continue;
            int request=Marshal.ReadInt32(p,12);
            if(request>=50&&request<50+HudVars.Length){
                if(len>=48){
                    int i=request-50;
                    double value=BitConverter.Int64BitsToDouble(Marshal.ReadInt64(p,40));
                    if(i==2)value*=60;
                    if(!double.IsNaN(value)&&!double.IsInfinity(value)&&Math.Abs(value)<1000000)
                        lock(Gate){HudValues[i]=value;HudAt[i]=DateTime.UtcNow;}
                }
                continue;
            }
            if(request>=30&&request<30+FlightAlerts.Vars.Length){
                if(len>=48){
                    double value=BitConverter.Int64BitsToDouble(Marshal.ReadInt64(p,40));
                    lock(Gate)Alerts.Read(request-30,value,DateTime.UtcNow);
                }
                continue;
            }
            if(request==22){
                if(len>=184){
                    var idText=Marshal.PtrToStringAnsi(IntPtr.Add(p,40),128).Split('\0')[0];
                    double meters=BitConverter.Int64BitsToDouble(Marshal.ReadInt64(p,168));
                    double active=BitConverter.Int64BitsToDouble(Marshal.ReadInt64(p,176));
                    lock(Gate)Waypoints.Gps(idText,meters,active==1||active== -1,DateTime.UtcNow);
                }
                continue;
            }
            if(request==21){
                if(len>=48){
                    double flag=BitConverter.Int64BitsToDouble(Marshal.ReadInt64(p,40));
                    if(flag==0||flag==1||flag==-1)lock(Gate)Alerts.Motion.Ground(flag!=0,RunTime.Elapsed.TotalSeconds);
                }
                continue;
            }
            if(request==20){
                if(len>=72){
                    var time=new double[4];
                    Marshal.Copy(IntPtr.Add(p,40),time,0,4);
                    long valid=FlightHistory.Utc(time);
                    if(valid!=0)lock(Gate){simUtc=valid;utcReceived=DateTime.UtcNow;}
                }
                continue;
            }
            if(request>=3){ReadParts(request,p,len,parts);continue;}
            if(request==2&&len>=296){
                title=Marshal.PtrToStringAnsi(IntPtr.Add(p,40),128).Split('\0')[0];
                string newReg=Marshal.PtrToStringAnsi(IntPtr.Add(p,168),128).Split('\0')[0];
                if(reg!=""&&newReg!=""&&reg!=newReg)lock(Gate){Alerts.Reset();Waypoints.Disconnect();Waypoints.Disable();Array.Clear(HudAt,0,HudAt.Length);}
                reg=newReg;
                continue;
            }
            if(request!=1||len<112)continue;
            double[] data=new double[9];
            Marshal.Copy(IntPtr.Add(p,40),data,0,9);
            if(Array.Exists(data,x=>double.IsNaN(x)||double.IsInfinity(x))||Math.Abs(data[0])>90||Math.Abs(data[1])>180)continue;
            if(!received){
                received=true;Failure="";transport=label;
                confirmed();
                Status("MSFS connecté · "+label+". En attente de nouvelles données.");
            }
            idle.Restart();
            lock(Gate){
                AlarmHub.Live.SetAltitude(data[2]);
                dataRow=new object[]{data[0],data[1],data[2],data[3],data[4],data[5],data[6],data[7],data[8],title,reg,parts.Clone()};
                updated=DateTime.UtcNow;
                Waypoints.Position(data[0],data[1],updated);
                Alerts.Motion.Position(data[0],data[1],data[2],RunTime.Elapsed.TotalSeconds,updated);
                Trail.Log(data[0],data[1],data[4],reg,updated);
            }
        }
    }finally{
        api.close(h);
        lock(Gate){Alerts.Motion.Pause(-1,RunTime.Elapsed.TotalSeconds);dataRow=null;Array.Clear(HudAt,0,HudAt.Length);simUtc=0;Trail.Break();Waypoints.Disconnect();Alerts.Disconnect();}
    }
 }
 // Ne tenter les profils TCP qu'en présence d'un service local, sans bloquer
 // les reconnexions sur le canal principal si un port est inaccessible.
 static bool Available(IPAddress address,int port){
    try{
        using(var client=new TcpClient(address.AddressFamily)){
            var pending=client.BeginConnect(address,port,null,null);
            using(var wait=pending.AsyncWaitHandle){
                if(!wait.WaitOne(450))return false;
                client.EndConnect(pending);
                return true;
            }
        }
    }catch(SocketException){return false;}catch(NotSupportedException){return false;}
 }
 static DateTime nextNetwork;
 internal static bool Attempt(Client api,Action confirmed){
    bool success=false;
    Action live=()=>{success=true;confirmed();};
    Session(api,uint.MaxValue,live);
    if(success)return true;
    string local=Failure;
    Session(api,0,live);
    if(success)return true;
    string reason=local+" "+Failure;
    if(DateTime.UtcNow>=nextNetwork && File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"SimConnect.cfg"))){
        nextNetwork=DateTime.UtcNow.AddSeconds(15);
        for(uint cfg=1;cfg<=2;cfg++){
            if(!Available(cfg==1?IPAddress.Loopback:IPAddress.IPv6Loopback,cfg==1?500:501))continue;
            Session(api,cfg,live);
            if(success)return true;
            reason+=" "+Failure;
        }
    }
    Failure=reason;
    Status(reason+" Nouvelle tentative automatique.");
    return false;
 }
 // Legacy Node launcher.
 static void Main(){
    var t=new Thread(Monitor){IsBackground=true};
    t.Start();
    while(true){
        lock(Gate)if(dataRow!=null)Console.WriteLine(string.Join("|",dataRow));
        Thread.Sleep(250);
    }
 }
}

