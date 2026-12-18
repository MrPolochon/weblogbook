using System;
using System.Globalization;
using System.Text.RegularExpressions;

// All access in production is serialized by Bridge.Gate. The Host owns the trigger,
// including when WebView2 is minimized and no remote viewer is polling.
internal sealed class WaypointWatch {
    internal sealed class Fix {
        public string id;
        public double lat,lon;
    }
    const double MetersPerNM=1852;
    readonly AlarmHub hub;
    internal WaypointWatch(AlarmHub h){hub=h;}
    Fix[] list=new Fix[0];
    string mode="off",target="",gps="";
    double radius=10,gpsNm;
    int version=1,index=-1;
    DateTime gpsAt;
    bool done,skipped;
    double? remaining;
    internal static bool Valid(string name){
        return name!=null&&Regex.IsMatch(name,@"\A[A-Z0-9][A-Z0-9./+-]{0,14}\z");
    }
    internal void Replace(Fix[] fixes){
        list=fixes;version++;
        Disable();
    }
    internal void Disable(){
        mode="off";index=-1;target="";done=skipped=false;remaining=null;hub.Reset("waypoint");
    }
    internal object Route(){return new {version,fixes=list};}
    internal bool Configure(string rev,string trigger,string pick,string manual,string range){
        if(rev!=version.ToString(CultureInfo.InvariantCulture))return false;
        if(trigger=="off"){Disable();return true;}
        int i,nm;
        if((trigger!="next"&&trigger!="near")||!int.TryParse(pick,NumberStyles.Integer,CultureInfo.InvariantCulture,out i)||
           i< -1||i>=list.Length||!int.TryParse(range,NumberStyles.None,CultureInfo.InvariantCulture,out nm)||nm<1||nm>500)return false;
        string id=i<0?(manual??"").Trim().ToUpperInvariant():list[i].id;
        if(!Valid(id))return false;
        Disable();mode=trigger;index=i;target=id;radius=nm;
        return true;
    }
    internal void Gps(string name,double meters,bool active,DateTime time){
        name=(name??"").Trim().ToUpperInvariant();
        gps=active&&Valid(name)?name:"";
        gpsNm=meters/MetersPerNM;
        gpsAt=time;
    }
    internal void Disconnect(){gps="";gpsAt=DateTime.MinValue;remaining=null;}
    string Next(DateTime time){return (time-gpsAt).TotalSeconds<5&&time>=gpsAt?gps:"";}
    internal void Position(double lat,double lon,DateTime now){
        if(mode=="off"||done)return;
        bool match=Next(now)==target;
        if(index>=0)remaining=FlightHistory.Distance(lat,lon,list[index].lat,list[index].lon)/1.852;
        else remaining=match&&gpsNm>=0&&gpsNm<25000?(double?)gpsNm:null;
        bool reached=mode=="next"?match:remaining.HasValue&&remaining.Value<=radius;
        if(!reached)return;
        done=true;
        skipped=hub.BelowFloor;
        if(skipped)return;
        string text=mode=="next"?"Prochain point GPS · "+target:target+" à "+remaining.Value.ToString("0.0",CultureInfo.GetCultureInfo("fr-FR"))+" NM";
        hub.Raise("waypoint",text);
    }
    internal object Snapshot(DateTime now){
        return new {version,mode,index,target,radius,done,skipped,gps=Next(now),
            nm=remaining.HasValue?(double?)Math.Round(remaining.Value,1):null};
    }
}
