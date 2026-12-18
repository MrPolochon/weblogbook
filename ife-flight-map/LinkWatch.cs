using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Globalization;
using System.Diagnostics;
using System.Reflection;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal sealed class WatchLimits {
    public readonly int pause,stationary,stale,internet,ivao;
    internal static volatile WatchLimits Current=new WatchLimits(60,30,30,30,60);
    internal WatchLimits(int a,int b,int c,int d,int e){pause=a;stationary=b;stale=c;internet=d;ivao=e;}
    internal static WatchLimits Parse(string text){
        if(text==null||!Regex.IsMatch(text,@"\A\d{1,3}(,\d{1,3}){4}\z"))return null;
        int[] n=new int[5];string[] fields=text.Split(',');
        for(int i=0;i<5;i++)
            if(!int.TryParse(fields[i],out n[i])||n[i]<(i==4?30:5)||n[i]>900)return null;
        return new WatchLimits(n[0],n[1],n[2],n[3],n[4]);
    }
}

// Runs independently of SimConnect and the LAN request pool. No raw traffic data is retained.
internal sealed class LinkWatch {
    internal static readonly LinkWatch Live=new LinkWatch(AlarmHub.Live);
    readonly AlarmHub hub;
    internal LinkWatch(AlarmHub alarms){hub=alarms;}
    string callsign="",internet="unknown",pilot="off";
    bool hadInternet,seen,netReported,pilotReported;
    int misses;
    double offlineAt=-1,missingAt=-1;
    DateTime feedAt;
    long generation;
    internal object Snapshot(){
        lock(this)return new {internet=internet,pilot=pilot,limits=WatchLimits.Current};
    }
    internal string Callsign {get{lock(this)return callsign;}}
    internal bool Configure(string code,string limits){
        var next=WatchLimits.Parse(limits);
        if(next==null||code==null||!Regex.IsMatch(code,@"\A(?:[A-Z0-9][A-Z0-9_-]{1,15})?\z"))return false;
        lock(this){
            WatchLimits.Current=next;
            if(callsign!=code){
                callsign=code;generation++;seen=pilotReported=false;
                feedAt=DateTime.MinValue;ClearMisses(code==""?"off":"waiting");
                hub.Reset("ivaoLost");
            }
        }
        return true;
    }
    void ClearMisses(string state){misses=0;missingAt=-1;pilot=state;}
    internal void Network(bool? online,double now){
        lock(this){
            if(online==true){
                hadInternet=true;netReported=false;offlineAt=-1;internet="online";
                if(pilot=="suspended")pilot="waiting";
                return;
            }
            if(online==null){internet="unknown";offlineAt=-1;return;}
            if(internet!="offline"&&internet!="pending")generation++;
            if(callsign!="")ClearMisses("suspended");
            if(offlineAt<0)offlineAt=now;
            internet=now-offlineAt>=WatchLimits.Current.internet?"offline":"pending";
            if(hadInternet&&!netReported&&internet=="offline"){
                netReported=true;hub.Raise("internet",null);
            }
        }
    }
    internal void Sample(bool? present,DateTime stamp,double now){
        lock(this){
            if(callsign==""||internet=="offline"||internet=="pending")return;
            if(!present.HasValue){ClearMisses("unknown");return;}
            if(stamp<=feedAt)return;
            feedAt=stamp;
            if(present.Value){
                seen=true;pilotReported=false;ClearMisses("online");return;
            }
            if(!seen){ClearMisses("waiting");return;}
            if(missingAt<0)missingAt=now;
            misses++;
            if(misses<2||now-missingAt<WatchLimits.Current.ivao){pilot="checking";return;}
            pilot="offline";
            if(!pilotReported){pilotReported=true;hub.Raise("ivaoLost",null);}
        }
    }
    static object Field(object src,string key){
        var dict=src as Dictionary<string,object>;
        object value;
        return dict!=null&&dict.TryGetValue(key,out value)?value:null;
    }
    internal static bool? Find(string body,string id,DateTime now,out DateTime stamp){
        stamp=DateTime.MinValue;
        var parser=new JavaScriptSerializer{MaxJsonLength=16777216,RecursionLimit=32};
        var root=parser.DeserializeObject(body);
        string time=Field(root,"updatedAt") as string;
        if(time==null)return null;
        time=Regex.Replace(time,@"(\.\d{7})\d+(?=Z$)","$1");
        if(!DateTime.TryParse(time,CultureInfo.InvariantCulture,DateTimeStyles.AdjustToUniversal|DateTimeStyles.AssumeUniversal,out stamp)
            ||(now-stamp).TotalSeconds>120||(stamp-now).TotalSeconds>30)return null;
        var pilots=Field(Field(root,"clients"),"pilots") as object[];
        if(pilots==null||pilots.Length==0)return null;
        bool found=false;
        foreach(var row in pilots){
            string value=Field(row,"callsign") as string;
            if(String.IsNullOrWhiteSpace(value))return null;
            if(String.Equals(id,value,StringComparison.OrdinalIgnoreCase))found=true;
        }
        return found;
    }
    internal static bool? Download(string id,out DateTime stamp){
        var req=(HttpWebRequest)WebRequest.Create("https://api.ivao.aero/v2/tracker/whazzup");
        Uri proxy;
        if(Uri.TryCreate(Environment.GetEnvironmentVariable("HTTPS_PROXY"),UriKind.Absolute,out proxy)&&proxy.Scheme==Uri.UriSchemeHttp)
            req.Proxy=new WebProxy(proxy);
        req.UserAgent="IFEFlightMap/1.7.2";
        req.AutomaticDecompression=DecompressionMethods.GZip;
        req.Accept="application/json";req.AllowAutoRedirect=false;
        req.Timeout=15000;req.ReadWriteTimeout=15000;
        using(var response=(HttpWebResponse)req.GetResponse())
        using(var reader=new StreamReader(response.GetResponseStream(),Encoding.UTF8)){
            if(response.StatusCode!=HttpStatusCode.OK)throw new FormatException();
            var data=new StringBuilder();char[] buf=new char[8192];int count;
            while((count=reader.Read(buf,0,buf.Length))>0){
                if(data.Length+count>16777216)throw new FormatException();
                data.Append(buf,0,count);
            }
            return Find(data.ToString(),id,DateTime.UtcNow,out stamp);
        }
    }
    internal static bool? WindowsInternet(){
        object manager=null;
        try{
            var type=Type.GetTypeFromCLSID(new Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B"));
            manager=Activator.CreateInstance(type);
            return (bool)type.InvokeMember("IsConnectedToInternet",BindingFlags.GetProperty,null,manager,null);
        }catch{return null;}
        finally{if(manager!=null)System.Runtime.InteropServices.Marshal.ReleaseComObject(manager);}
    }
    readonly Stopwatch clock=Stopwatch.StartNew();
    internal void NetworkLoop(){
        while(true){
            Network(WindowsInternet(),clock.Elapsed.TotalSeconds);
            Thread.Sleep(1000);
        }
    }
    internal void PilotLoop(){
        double next=0;
        while(true){
            Thread.Sleep(1000);
            long version;string id;
            lock(this){
                if(callsign==""||internet=="offline"||internet=="pending"||clock.Elapsed.TotalSeconds<next)continue;
                version=generation;id=callsign;
            }
            next=clock.Elapsed.TotalSeconds+30;
            bool? present=null;DateTime stamp=DateTime.MinValue;
            try{present=Download(id,out stamp);}
            catch(WebException e){if(e.Response!=null)e.Response.Close();}
            catch(Exception){}
            lock(this){
                if(version!=generation)continue;
                Sample(present,stamp,clock.Elapsed.TotalSeconds);
                if(!present.HasValue)next=clock.Elapsed.TotalSeconds+60;
            }
        }
    }
}
