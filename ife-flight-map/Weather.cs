using System;
using System.IO;
using System.Net;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Collections.Generic;

// Shared cache for paired displays. No SkyView credentials leave the local server.
internal static class Weather {
    sealed class Sample {
        internal DateTime At;
        internal byte[] Data;
    }
    static readonly Dictionary<string,Sample> Cache=new Dictionary<string,Sample>();
    static readonly Queue<DateTime> Calls=new Queue<DateTime>();
    static bool Valid(string list,int bound){
        if(list.Length>66 || !Regex.IsMatch(list,@"\A-?[0-9]{1,3}\.[0-9]{4}(,-?[0-9]{1,3}\.[0-9]{4}){5}\z"))return false;
        foreach(string v in list.Split(','))if(Math.Abs(double.Parse(v,CultureInfo.InvariantCulture))>bound)return false;
        return true;
    }
    internal static int Read(string lat,string lon,out byte[] data){
        data=null;
        if(!Valid(lat,90)||!Valid(lon,180))return 400;
        string key=lat+"/"+lon;
        Sample item;
        lock(Cache){
            var now=DateTime.UtcNow;
            if(!Cache.TryGetValue(key,out item)||(now-item.At).TotalMinutes>=15){
                while(Calls.Count>0&&(now-Calls.Peek()).TotalMinutes>=1)Calls.Dequeue();
                if(Calls.Count>=6)return 429;
                Calls.Enqueue(now);
                if(Cache.Count>=24)Cache.Clear();
                Cache[key]=item=new Sample{At=now};
            }
        }
        lock(item){
            if(item.Data==null){
                try{
                    string url="https://api.open-meteo.com/v1/forecast?latitude="+lat+"&longitude="+lon+
                        "&current=temperature_2m,weather_code,wind_speed_10m,is_day&wind_speed_unit=kmh&timezone=GMT&timeformat=unixtime";
                    var request=(HttpWebRequest)WebRequest.Create(url);
                    Uri proxy;
                    if(Uri.TryCreate(Environment.GetEnvironmentVariable("HTTPS_PROXY"),UriKind.Absolute,out proxy)
                        &&proxy.Scheme==Uri.UriSchemeHttp)request.Proxy=new WebProxy(proxy);
                    request.UserAgent="IFEFlightMap/1.7.2";
                    request.Accept="application/json";
                    request.Timeout=18000;request.ReadWriteTimeout=18000;
                    request.AutomaticDecompression=DecompressionMethods.GZip;
                    request.AllowAutoRedirect=false;
                    using(var response=(HttpWebResponse)request.GetResponse())
                    using(var stream=response.GetResponseStream())
                    using(var buf=new MemoryStream()){
                        if(response.StatusCode!=HttpStatusCode.OK)throw new FormatException();
                        int n;var block=new byte[4096];
                        while((n=stream.Read(block,0,block.Length))>0){
                            if(buf.Length+n>65536)throw new FormatException();
                            buf.Write(block,0,n);
                        }
                        var bytes=buf.ToArray();
                        var rows=new JavaScriptSerializer().DeserializeObject(Encoding.UTF8.GetString(bytes)) as object[];
                        if(rows==null||rows.Length!=6)throw new FormatException();
                        item.Data=bytes;
                    }
                }catch(Exception ex){
                    var error=ex as WebException;
                    if(error!=null&&error.Response!=null)error.Response.Close();
                    lock(Cache){Cache.Remove(key);}
                    return 502;
                }
            }
            data=item.Data;return 200;
        }
    }
}
