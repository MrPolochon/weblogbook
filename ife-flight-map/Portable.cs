using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Collections.Generic;
using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Globalization;

class Portable {
    const int Port = 48741, TestPort = 48742;
    static readonly string Owner = Guid.NewGuid().ToString("N");
    static readonly string Pin = MakePin();
    static readonly List<string> Hosts = new List<string>{"127.0.0.1:"+Port};
    static readonly List<string> Links = new List<string>();
    static readonly HashSet<string> Sessions = new HashSet<string>();
    static readonly Dictionary<string,Queue<DateTime>> Attempts = new Dictionary<string,Queue<DateTime>>();
    static readonly Stopwatch Clock = Stopwatch.StartNew();
    static readonly SemaphoreSlim Capacity = new SemaphoreSlim(24);
    static volatile object Plan;
    static volatile string Mode = "demo";
    static double demoOffset;
    static double DemoTime {get{return (Clock.Elapsed.TotalSeconds+demoOffset)%300;}}
    static double Height(double t){return Math.Max(0,Math.Min(1,Math.Min((t-4)/46,(295-t)/52)));}
    static double DemoFeet(double h){return 12+36988*h*h*(3-2*h);}
    internal static AlarmHub ActiveAlarms {
        get{
            if(Mode!="demo")return AlarmHub.Live;
            AlarmHub.Demo.SetAltitude(DemoFeet(Height(DemoTime)));
            return AlarmHub.Demo;
        }
    }
    static bool Lan;
    static string MakePin(){
        using(var rng = RandomNumberGenerator.Create()){
            var bytes = new byte[4];
            rng.GetBytes(bytes);
            return (100000 + BitConverter.ToUInt32(bytes,0)%900000).ToString();
        }
    }
    static object Demo(){
        double t=DemoTime;
        Func<double,double> clamp=x=>Math.Min(1,Math.Max(0,x));
        double height=Height(t);
        double gear=clamp((13-t)/5)+clamp((t-283)/6);
        double flaps=.38*clamp((20-t)/7)+clamp((t-274)/17);
        double speed=(146+342*height)*Math.Min(clamp(.65+t/10),clamp((301-t)/6));
        double altitude=DemoFeet(height);
        AlarmHub.Demo.SetAltitude(altitude);
        double f=clamp(t/300-.055*Math.Sin(2*Math.PI*t/300));
        double n1=t<43?96:t<242?76:t<295?36:19;
        object[] parts={new[]{gear,gear,gear},new[]{flaps,flaps},new[]{n1,n1},new[]{1,1,1,altitude<10000?1:0},new[]{n1,n1},new[]{.12*Math.Sin(t),-.12*Math.Sin(t),.08*Math.Cos(t),.07*Math.Sin(t*.8)}};
        long utc=FlightHistory.Unix(DateTime.UtcNow.Date.AddHours(14+f*10));
        double vs=t>=4&&t<50?36988*6*height*(1-height)*60/46:t>243&&t<295?-36988*6*height*(1-height)*60/52:0;
        return new {hud=new {ias=speed*(1-.443*height),alt=altitude,vs=vs,mag=19,track=28,windFrom=82,wind=18+24*height},alarms=AlarmHub.Demo.Snapshot(),demo=true,utc=utc,clock="Démo",progress=f,data=new object[]{-17.55+51.49*f,-149.61+31.2*f,altitude,speed,30,4*height*Math.Sin(t/5),t<4?0:t<40?-8:-2,26-80*height,speed/(661-87*height),"Boeing 787-9","F-OMUA",parts},
            plan=new {flight="TN 008",from=new object[]{"NTAA",-17.55,-149.61},to=new object[]{"KLAX",33.94,-118.41},type="B789"}};
    }
    static void Send(Stream s,int code,object value,bool packet=false,bool jpeg=false){
        var file=value as byte[];
        var bytes=file??Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(value));
        string type=jpeg?"image/jpeg":packet||file==null?"application/json":file==Page?"text/html":"text/javascript";
        string headers="HTTP/1.1 "+code+" "+(code==200?"OK":"Error")+"\r\nContent-Type: "+type+(jpeg?"":"; charset=utf-8")+"\r\nContent-Length: "+bytes.Length+
            "\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\n\r\n";
        var h=Encoding.ASCII.GetBytes(headers);
        s.Write(h,0,h.Length);
        s.Write(bytes,0,bytes.Length);
    }
    internal static byte[] Resource(string name){
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(var memory=new MemoryStream()){
            stream.CopyTo(memory);
            return memory.ToArray();
        }
    }
    static readonly byte[] Page=Resource("index.html"), Script=Resource("app.js"), Aircraft=Resource("aircraft.js"), Land=Resource("land.js");
    static readonly Dictionary<string,DateTime> Seen=new Dictionary<string,DateTime>();
    static bool Private(IPAddress ip){
        if(ip.AddressFamily!=AddressFamily.InterNetwork)return false;
        var b=ip.GetAddressBytes();
        return b[0]==10 || (b[0]==172 && b[1]>=16 && b[1]<=31) || (b[0]==192 && b[1]==168);
    }
    static void Serve(TcpClient client){
        var ip=((IPEndPoint)client.Client.RemoteEndPoint).Address;
        if(!IPAddress.IsLoopback(ip)&&(!Lan||!Private(ip)||!Private(((IPEndPoint)client.Client.LocalEndPoint).Address)))return;
        client.ReceiveTimeout=4000;
        client.SendTimeout=5000;
        var s=client.GetStream();
        var buffer=new byte[16384];
        int size=0,end=-1;
        var watch=Stopwatch.StartNew();
        while(size<buffer.Length && end<0 && watch.ElapsedMilliseconds<5000){
            int count=s.Read(buffer,size,buffer.Length-size);
            if(count==0)return;
            int first=Math.Max(3,size);
            size+=count;
            for(int i=first;i<size;i++)
                if(buffer[i]==10 && buffer[i-1]==13 && buffer[i-2]==10 && buffer[i-3]==13){end=i-3;break;}
        }
        if(end<0)return;
        var lines=Encoding.ASCII.GetString(buffer,0,end).Split(new[]{"\r\n"},StringSplitOptions.None);
        var request=lines[0].Split(' ');
        if(request.Length!=3 || (request[0]!="GET"&&(request[0]!="POST"||request[1]!="/ofp"))){Send(s,400,null);return;}
        var h=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        for(int i=1;i<lines.Length;i++){
            int k=lines[i].IndexOf(':');
            if(k<=0)return;
            h[lines[i].Substring(0,k)]=lines[i].Substring(k+1).Trim();
        }
        Func<string,string> header=key=>h.ContainsKey(key)?h[key]:"";
        string path=request[1],host=header("host"),auth=header("authorization");
        if(!Hosts.Contains(host) || (h.ContainsKey("origin") && header("origin")!="http://"+host)){
            Send(s,403,null);return;
        }
        if(path=="/land.js"){Send(s,200,Land);return;}
        if(path=="/aircraft.js"){Send(s,200,Aircraft);return;}
        if(path=="/" || path=="/app.js"){Send(s,200,path=="/"?Page:Script);return;}
        bool owner=IPAddress.IsLoopback(ip)&&auth==Owner;
        if(path=="/join" && Lan){
            var now=DateTime.UtcNow;
            int status=401;
            string token=null;
            lock(Sessions){
                string key=ip.ToString();
                if(!Attempts.ContainsKey(key))Attempts[key]=new Queue<DateTime>();
                var q=Attempts[key];
                while(q.Count>0 && (now-q.Peek()).TotalSeconds>60)q.Dequeue();
                if(q.Count>=6)status=429;
                else if(header("pin")==Pin){
                    status=200;token=Guid.NewGuid().ToString("N");Sessions.Add(token);q.Clear();
                }else q.Enqueue(now);
            }
            Send(s,status,token);return;
        }
        bool paired;
        int connected=0;
        lock(Sessions){
            paired=Sessions.Contains(auth);
            var time=DateTime.UtcNow;
            if(paired && path=="/state")Seen[auth]=time;
            if(owner && path=="/config")foreach(var value in Seen.Values)if((time-value).TotalSeconds<10)connected++;
        }
        if(!owner && (path=="/route" || path=="/route/set" || path=="/fleet/at46" || path=="/fleet/rescan" || path=="/watch" || path=="/ivao" || path=="/trail/reset" || path=="/config" || path=="/brief" || path=="/ofp" || path=="/mode")){Send(s,403,null);return;}
        if(!owner && !paired){Send(s,401,null);return;}
        if(path.StartsWith("/sat/",StringComparison.Ordinal)){
            byte[] tile;
            int result=Satellite.Read(path.Substring(5),out tile);
            Send(s,result,tile,false,result==200);
            return;
        }
        var alarms=ActiveAlarms;
        switch(path){
            case "/weather":
                byte[] weather;
                int status=Weather.Read(header("latitudes"),header("longitudes"),out weather);
                Send(s,status,weather,true);break;
            case "/alarm/ack":
                if(!Regex.IsMatch(header("alarm"),"^[a-f0-9]{32}$")){Send(s,400,null);return;}
                alarms.Ack(header("alarm"));Send(s,200,alarms.Snapshot());break;
            case "/alarm/test":
                if(header("alarm")!="test"){Send(s,400,null);return;}
                alarms.Raise("test",null);Send(s,200,alarms.Snapshot());break;
            case "/alarm/tod":
                if(alarms!=AlarmHub.Live||Plan==null||header("alarm")!="tod"){Send(s,400,null);return;}
                alarms.Raise("tod",null);Send(s,200,alarms.Snapshot());break;
            case "/route": Send(s,200,Bridge.RouteList());break;
            case "/route/set":
                if(Mode!="live"){Send(s,400,null);return;}
                var setting=Bridge.ArmWaypoint(header("version"),header("trigger"),header("pick"),header("ident"),header("range-nm"));
                Send(s,setting==null?400:200,setting);break;
            case "/watch":
                if(!LinkWatch.Live.Configure(header("watchid"),header("limits"))){Send(s,400,null);return;}
                Send(s,200,LinkWatch.Live.Snapshot());break;
            case "/config": Send(s,200,new {watchid=LinkWatch.Live.Callsign,limits=WatchLimits.Current,code=Lan?Pin:null,urls=Links,connected=connected,portable=true,mode=Mode,version="1.7.2"});break;
            case "/mode":
                string source=header("source");
                if(source!="demo" && source!="live"){Send(s,400,null);return;}
                Mode=source;Send(s,200,Mode);break;
            case "/ofp":
            case "/brief":
                try{
                    WaypointWatch.Fix[] route;
                    object next;
                    if(path=="/brief"){
                        if(!Regex.IsMatch(header("pilot"),@"\A[0-9]{1,12}\z")){Send(s,400,new {error="Le Pilot ID doit contenir uniquement des chiffres."});return;}
                        next=Briefing.Download(header("pilot"),out route);
                    }else{
                        string payload=header("ofp");
                        if(payload.Length>6000)throw new FormatException();
                        if(request[0]=="POST"){
                            int count;
                            if(h.ContainsKey("transfer-encoding")||!int.TryParse(header("content-length"),out count)||count<1||count>524288)throw new FormatException();
                            var body=new byte[count];
                            int pos=size-end-4;
                            if(pos<0||pos>count)throw new FormatException();
                            Buffer.BlockCopy(buffer,end+4,body,0,pos);
                            while(pos<count){
                                if(watch.ElapsedMilliseconds>10000)throw new IOException();
                                int n=s.Read(body,pos,count-pos);
                                if(n<1)throw new IOException();
                                pos+=n;
                            }
                            next=Briefing.Parse(Encoding.UTF8.GetString(body),out route);
                        }else next=Briefing.Parse(Uri.UnescapeDataString(payload),out route);
                    }
                    AlarmHub.Live.Reset("tod");Bridge.LoadRoute(route);Plan=next;Mode="live";Send(s,200,next);
                }
                catch(WebException e){Send(s,502,new {error=Briefing.Problem(e),retry=e.Status==WebExceptionStatus.NameResolutionFailure||e.Status==WebExceptionStatus.ConnectFailure||e.Status==WebExceptionStatus.Timeout||e.Status==WebExceptionStatus.ProxyNameResolutionFailure});}
                catch(IOException){Send(s,502,new {error="Transfert interrompu. Réessaie ou importe le fichier du vol."});}
                catch(Exception){Send(s,422,new {error="Plan illisible ou incomplet. Vérifie les deux aéroports et leurs coordonnées."});}
                break;
            case "/fleet": Send(s,200,Fleet.Libraries(false));break;
            case "/fleet/rescan": Send(s,200,Fleet.Libraries(true));break;
            case "/fleet/at46":
                string choice=header("paint");
                if(choice!="auto"&&choice!="amelia"){Send(s,400,null);return;}
                Send(s,200,Fleet.SetAt46(choice=="amelia"));break;
            case "/model":
                string registration;
                string title=Bridge.Title(out registration);
                Send(s,200,Fleet.Packet(Mode=="demo",Plan,title,registration),true);break;
            case "/ivao":
                if(header("relay")!="on"&&header("relay")!="off"){Send(s,400,null);return;}
                Bridge.Ivao.Enable(header("relay")=="on");Send(s,200,Bridge.Ivao.Snapshot());break;
            case "/trail/reset":
                if(header("reset")!="flight"||Mode!="live"){Send(s,400,null);break;}
                Bridge.NewTrail();Send(s,200,true);break;
            case "/state": Send(s,200,Mode=="demo"?Demo():Bridge.Snapshot(Plan,header("track")));break;
            case "/live": Send(s,200,Bridge.Snapshot(Plan));break;
            case "/demo": Send(s,200,Demo());break;
            default: Send(s,404,null);break;
        }
    }
    [STAThread]
    static void Main(string[] args){
        if(Array.IndexOf(args,"--test")>=0){
            bool host=Array.IndexOf(args,"--host")>=0||Path.GetFileNameWithoutExtension(Assembly.GetExecutingAssembly().Location).Equals("SkyView-Host",StringComparison.OrdinalIgnoreCase);
            Start(host,true,Array.IndexOf(args,"--monitor")>=0,true);
            Thread.Sleep(Timeout.Infinite);
            return;
        }
#if WINDOWS
        Desktop.Run(args);
#endif
    }
    internal static string Start(bool hostMode,bool demo,bool monitor,bool log){
        // Test launches must never attach to or disturb a running flight.
        int port=(!monitor||log)?TestPort:Port;
        Hosts[0]="127.0.0.1:"+port;
        Lan=hostMode;
        demoOffset=port==TestPort?60:0; // Exercise audible alarms at cruise in isolated UI/Remote tests.
        Mode=demo?"demo":"live";
        Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        var listener=new TcpListener(Lan?IPAddress.Any:IPAddress.Loopback,port);
        try{
            listener.ExclusiveAddressUse=true;
            listener.Start();
        }catch(SocketException){
            listener.Stop();
            throw new InvalidOperationException("Le port "+port+" est occupé. Ferme l’autre fenêtre IFE Flight Map avant de réessayer.");
        }
        string url="http://"+Hosts[0]+"/#"+Owner;
        if(log)Console.WriteLine(url);
        if(Lan){
            foreach(var nic in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces()){
                if(nic.OperationalStatus!=System.Net.NetworkInformation.OperationalStatus.Up)continue;
                foreach(var item in nic.GetIPProperties().UnicastAddresses){
                    var ip=item.Address;
                    if(!Private(ip))continue;
                    string name=ip+":"+port;
                    if(Hosts.Contains(name))continue;
                    Hosts.Add(name);
                    if(nic.GetIPProperties().GatewayAddresses.Count>0 && !Regex.IsMatch(nic.Description,"Virtual|VPN|Tunnel",RegexOptions.IgnoreCase))
                        Links.Insert(0,"http://"+name);
                    else Links.Add("http://"+name);

                }
            }
            if(log)Console.WriteLine("Code "+Pin);
        }
        if(monitor){
            var relay=new Thread(()=>{while(true){Bridge.WatchPosition();Bridge.Ivao.Tick();Thread.Sleep(1000);}}){IsBackground=true};
            relay.Start();
            new Thread(LinkWatch.Live.NetworkLoop){IsBackground=true}.Start();
            new Thread(LinkWatch.Live.PilotLoop){IsBackground=true}.Start();
            var worker=new Thread(Bridge.Monitor){IsBackground=true};
            worker.Start();
        }
        var server=new Thread(()=>Accept(listener)){IsBackground=true};
        server.Start();
        return url;
    }
    static void Accept(TcpListener listener){
        while(true){
            var client=listener.AcceptTcpClient();
            if(!Capacity.Wait(0)){client.Close();continue;}
            ThreadPool.QueueUserWorkItem(_=>{
                try{using(client){Serve(client);}}
                catch(Exception e){if(!(e is IOException))Console.WriteLine(e.GetType().Name);}
                finally{Capacity.Release();}
            });
        }
    }
}
