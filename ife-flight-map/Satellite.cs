using System;
using System.IO;
using System.Net;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;

// Authenticated viewers share a RAM cache. Only fresh, cacheable satellite JPEGs go to disk.
internal static class Satellite {
    const string Source="https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/";
    const string Lights="https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144897/BlackMarble_2016_01deg_gray.jpg";
    static readonly Dictionary<string,byte[]> Images=new Dictionary<string,byte[]>();
    static readonly Dictionary<string,DateTime> Until=new Dictionary<string,DateTime>();
    static readonly LinkedList<string> Lru=new LinkedList<string>();
    static readonly HashSet<string> Pending=new HashSet<string>();
    static readonly Dictionary<string,DateTime> Retry=new Dictionary<string,DateTime>();
    static readonly SemaphoreSlim Downloads=new SemaphoreSlim(4);
    static DateTime backoff;
    static int memory;
    internal static bool Valid(string key){
        if(key=="night")return true;
        var m=Regex.Match(key,@"\A(0|[1-9]|1[0-3])/(0|[1-9][0-9]{0,4})/(0|[1-9][0-9]{0,4})\z");
        if(!m.Success)return false;
        int rows=1<<int.Parse(m.Groups[1].Value);
        return int.Parse(m.Groups[2].Value)<rows && int.Parse(m.Groups[3].Value)<rows*2;
    }
    static byte[] Download(string key,out DateTime expiry){
        expiry=DateTime.MinValue;
        int MaxBytes=key=="night"?4194304:524288;
        var request=(HttpWebRequest)WebRequest.Create(key=="night"?Lights:Source+key+".jpg");
        Uri proxy;
        if(!request.RequestUri.IsLoopback&&Uri.TryCreate(Environment.GetEnvironmentVariable("HTTPS_PROXY"),UriKind.Absolute,out proxy)
            &&proxy.Scheme==Uri.UriSchemeHttp)request.Proxy=new WebProxy(proxy);
        request.Method="GET";
        request.AllowAutoRedirect=false;
        request.Timeout=8000;
        request.ReadWriteTimeout=6500;
        request.UserAgent="IFEFlightMap/1.7.2 (personal flight map)";
        request.Accept="image/jpeg";
        request.ServicePoint.ConnectionLimit=4;
        using(var response=(HttpWebResponse)request.GetResponse()){
            if(response.StatusCode!=HttpStatusCode.OK || response.ContentLength>MaxBytes)return null;
            using(var stream=response.GetResponseStream())
            using(var data=new MemoryStream()){
                var buf=new byte[16384];int n;
                while((n=stream.Read(buf,0,buf.Length))>0){
                    if(data.Length+n>MaxBytes)return null;
                    data.Write(buf,0,n);
                }
                var bytes=data.ToArray();
                if(bytes.Length<32||bytes[0]!=255||bytes[1]!=216||bytes[2]!=255)return null;
                if(key!="night")expiry=TileStore.Expiry(response.Headers,DateTime.UtcNow);
                return bytes;
            }
        }
    }
    internal static int Read(string key,out byte[] bytes){
        bytes=null;
        if(!Valid(key))return 400;
        lock(Images){
            // A second screen asking for the same tile waits for the first request.
            if(Pending.Contains(key)){
                var clock=System.Diagnostics.Stopwatch.StartNew();
                while(Pending.Contains(key)){
                    int left=8200-(int)clock.ElapsedMilliseconds;
                    if(left<=0)return 429;
                    Monitor.Wait(Images,left);
                }
            }
            if(Images.TryGetValue(key,out bytes)){
                Lru.Remove(key);
                if(Until[key]>DateTime.UtcNow){Lru.AddFirst(key);return 200;}
                memory-=bytes.Length;Images.Remove(key);Until.Remove(key);bytes=null;
            }
            if(!Pending.Add(key))return 429;
        }
        bool pause=false,acquired=false;
        DateTime expires=DateTime.MinValue;
        try{
            if(key!="night")bytes=TileStore.Get(key,out expires);
            if(bytes==null){
                lock(Images){
                    DateTime wait;
                    if((key!="night"&&backoff>DateTime.UtcNow)||(Retry.TryGetValue(key,out wait)&&wait>DateTime.UtcNow))return 503;
                    if(!Downloads.Wait(0))return 429;
                    acquired=true;
                }
                bytes=Download(key,out expires);
                if(bytes!=null&&expires>DateTime.UtcNow)TileStore.Put(key,bytes,expires);
            }
        }
        catch(WebException ex){
            using(var r=ex.Response as HttpWebResponse){pause=r==null||(int)r.StatusCode==429||(int)r.StatusCode>=500;}
        }
        catch(IOException){pause=true;}
        finally{
            lock(Images){
                Pending.Remove(key);
                if(acquired)Downloads.Release();
                if(bytes!=null&&(key=="night"||expires>DateTime.UtcNow)){
                    Until[key]=key=="night"?DateTime.MaxValue:expires;
                    Images[key]=bytes;Lru.AddFirst(key);memory+=bytes.Length;
                    while(memory>48*1024*1024||Images.Count>1600){
                        var old=Lru.Last.Value;Lru.RemoveLast();memory-=Images[old].Length;Images.Remove(old);Until.Remove(old);
                    }
                    Retry.Remove(key);
                }else if(acquired&&bytes==null){
                    if(Retry.Count>=128)Retry.Clear();
                    Retry[key]=DateTime.UtcNow.AddSeconds(25);
                    if(pause&&key!="night")backoff=DateTime.UtcNow.AddSeconds(15);
                }
                Monitor.PulseAll(Images);
            }
        }
        return bytes!=null?200:503;
    }
    // The loopback integration fixture must not read or modify the user's map cache.
    internal static bool Fixture {get{return new Uri(Source).IsLoopback;}}
}

internal static class TileStore {
    const long Limit=128L*1024*1024;
    const int MaxFiles=4096;
    static readonly string Folder=Satellite.Fixture
       ?Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"test-tiles")
       :Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SkyView","Cache","s2cloudless-2025");
    static readonly object Gate=new object();
    static long size=-1;
    static int count;
    static string Name(string key){return Path.Combine(Folder,key.Replace('/','-')+".tile");}
    internal static DateTime Expiry(WebHeaderCollection headers,DateTime now){
        string policy=headers["Cache-Control"]??"";
        if(Regex.IsMatch(policy,@"no-store|no-cache|private",RegexOptions.IgnoreCase))return DateTime.MinValue;
        var match=Regex.Match(policy,@"(?:^|,)\s*max-age\s*=\s*(\d+)",RegexOptions.IgnoreCase);
        int seconds,age;
        if(!match.Success||!int.TryParse(match.Groups[1].Value,out seconds))return DateTime.MinValue;
        if(!int.TryParse(headers["Age"],out age)||age<0)age=0;
        if(age>=seconds)return DateTime.MinValue;
        return now.AddSeconds(Math.Min(604800,seconds-age));
    }
    internal static byte[] Get(string key,out DateTime expires){
        expires=DateTime.MinValue;
        try{
            string path=Name(key);
            if(!File.Exists(path))return null;
            using(var r=new BinaryReader(File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read))){
                long len=r.BaseStream.Length-8;
                if(len<32||len>524288)return null;
                long ticks=r.ReadInt64();
                if(ticks<=DateTime.UtcNow.Ticks||ticks>DateTime.UtcNow.AddDays(7).Ticks)return null;
                expires=new DateTime(ticks,DateTimeKind.Utc);
                var data=r.ReadBytes((int)len);
                return data.Length==len&&data[0]==255&&data[1]==216&&data[2]==255?data:null;
            }
        }catch(IOException){return null;}catch(UnauthorizedAccessException){return null;}
    }
    static void Trim(long needed){
        var entries=new List<FileInfo>();long total=0;
        foreach(var file in new DirectoryInfo(Folder).EnumerateFiles("*.tile")){
            if(!Regex.IsMatch(file.Name,@"^\d{1,2}-\d{1,5}-\d{1,5}\.tile$")||(file.Attributes&FileAttributes.ReparsePoint)!=0)continue;
            total+=file.Length;entries.Add(file);
        }
        entries.Sort((a,b)=>a.LastWriteTimeUtc.CompareTo(b.LastWriteTimeUtc));
        int remaining=entries.Count;
        bool full=total+needed>Limit||remaining>=MaxFiles;
        foreach(var file in entries){
            if((!full||total+needed<Limit*9/10&&remaining<MaxFiles*9/10)&&file.LastWriteTimeUtc>DateTime.UtcNow.AddDays(-7))break;
            long len=file.Length;file.Delete();total-=len;remaining--;
        }
        size=total;count=remaining;
    }
    internal static void Put(string key,byte[] data,DateTime expires){
        lock(Gate){
            try{
                Directory.CreateDirectory(Folder);
                if((File.GetAttributes(Folder)&FileAttributes.ReparsePoint)!=0)return;
                long len=data.Length+8;
                if(size<0||size+len>Limit||count>=MaxFiles)Trim(len);
                var dest=new FileInfo(Name(key));
                if(dest.Exists){
                    if((dest.Attributes&FileAttributes.ReparsePoint)!=0)return;
                    long old=dest.Length;dest.Delete();size-=old;count--;
                }
                using(var file=new BinaryWriter(File.Open(dest.FullName,FileMode.CreateNew,FileAccess.Write,FileShare.None))){
                    file.Write(expires.Ticks);file.Write(data);
                }
                size+=len;count++;
            }catch(IOException){size=-1;}catch(UnauthorizedAccessException){size=-1;}
        }
    }
}
