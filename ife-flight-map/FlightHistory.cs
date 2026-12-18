using System;
using System.Collections.Generic;
using System.Globalization;

// All calls from Bridge use its telemetry lock. No position data is written to disk.
internal sealed class FlightHistory {
    readonly List<double[]> points=new List<double[]>();
    double lastLat,lastLon,heading,km;
    DateTime lastPacket,lastSample;
    string aircraft="",epoch=Guid.NewGuid().ToString("N");
    bool gap;
    internal double Kilometers {get{return km;}}
    internal int Count {get{return points.Count;}}
    internal string Cursor {get{return epoch+"/"+points.Count;}}
    internal void Clear(){
        points.Clear();km=0;aircraft="";gap=false;epoch=Guid.NewGuid().ToString("N");
    }
    internal void Break(){gap=true;}
    internal static double Distance(double a,double b,double c,double d){
        const double k=Math.PI/180;
        double z=Math.Sin((c-a)*k/2),x=Math.Sin((b-d)*k/2);
        return 12742*Math.Asin(Math.Min(1,Math.Sqrt(z*z+Math.Cos(a*k)*Math.Cos(c*k)*x*x)));
    }
    internal void Log(double lat,double lon,double bearing,string reg,DateTime now){
        if(reg.Length>0){
            if(aircraft!=""&&aircraft!=reg)Clear();
            aircraft=reg;
        }
        var dt=(now-lastPacket).TotalSeconds;
        lastPacket=now;
        bool first=points.Count==0;
        double dist=first?0:Distance(lastLat,lastLon,lat,lon);
        bool split=first||gap||dt>8||dt<0||dist>Math.Max(3,dt*12);
        // Periodic straight-line samples must not reset the 10-degree turn reference.
        double turn=split?0:Math.IEEERemainder(bearing-heading,360);
        bool corner=Math.Abs(turn)>=10;
        if(!split&&dist<(corner?.002:.009))return;
        if(!split)km+=dist;
        lastLat=lat;lastLon=lon;
        var p=first?null:points[points.Count-1];
        if(!split){

            double span=Distance(p[0],p[1],lat,lon);
            if(!corner&&(span<.02||((now-lastSample).TotalSeconds<4&&span<2)))return;
        }
        if(points.Count>=4096){
            // Thin older samples without joining two different track segments.
            var reduced=new List<double[]>();
            for(int i=0;i<points.Count;i++){
                var item=points[i];
                if(i<3072&&i%2==1){
                    if(item[2]>0)points[i+1][2]=1;
                    continue;
                }
                reduced.Add(item);
            }
            points.Clear();points.AddRange(reduced);epoch=Guid.NewGuid().ToString("N");
        }
        points.Add(new[]{Math.Round(lat,6),Math.Round(lon,6),split?1.0:0.0});
        if(split)heading=bearing;
        else if(corner)heading=(heading+10*Math.Truncate(turn/10))%360;
        gap=false;lastSample=now;
    }
    internal object Delta(string cursor){
        int start=0;
        if(cursor!=null&&cursor.StartsWith(epoch+"/",StringComparison.Ordinal)){
            if(!int.TryParse(cursor.Substring(epoch.Length+1),NumberStyles.None,CultureInfo.InvariantCulture,out start)||start<0||start>points.Count)start=0;
        }
        return new {id=epoch,offset=start,rows=points.GetRange(start,points.Count-start).ToArray(),km=Math.Round(km,3)};
    }
    internal static long Unix(DateTime utc){return (utc.Ticks-621355968000000000L)/10000;}
    internal static long Utc(double[] values){
        if(values.Length!=4||Array.Exists(values,v=>double.IsNaN(v)||double.IsInfinity(v)))return 0;
        if(values[0]<1900||values[0]>2200||values[3]<0||values[3]>=86401)return 0;
        try{return Unix(new DateTime((int)values[0],(int)values[1],(int)values[2],0,0,0,DateTimeKind.Utc).AddSeconds(values[3]));}
        catch(ArgumentOutOfRangeException){return 0;}
    }
}
