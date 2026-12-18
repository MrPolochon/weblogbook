using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Obj=System.Collections.Generic.Dictionary<string,object>;

// Local, bounded discovery only. Paths never come from a viewer or leave the PC.
internal sealed class FleetCatalog {
    internal readonly List<string> Fs=new List<string>(), Mtl=new List<string>();
    readonly HashSet<string> seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static bool Local(string path){
        return path!=null&&Regex.IsMatch(path,@"^[a-zA-Z]:[\\/]")&&path.IndexOfAny(Path.GetInvalidPathChars())<0;
    }
    internal static bool Unavailable(Exception e){
        return e is IOException||e is UnauthorizedAccessException||e is ArgumentException||
               e is NotSupportedException||e is System.Security.SecurityException;
    }
    void Add(string folder,bool mtl){
        try{
            if(!Local(folder))return;
            folder=Path.GetFullPath(folder).TrimEnd('\\','/');
            var dir=Path.GetFileName(folder).Equals("Airplanes",StringComparison.OrdinalIgnoreCase)
                ?folder:Path.Combine(folder,"SimObjects","Airplanes");
            var list=mtl?Mtl:Fs;
            var mask=mtl?"IVAO_*":"FSLTL_*";
            if(!list.Contains(dir,StringComparer.OrdinalIgnoreCase)&&Directory.Exists(dir)&&
                Directory.EnumerateDirectories(dir,mask).Any(d=>File.Exists(Path.Combine(d,"aircraft.cfg"))))list.Add(dir);
        }catch(Exception ex){if(!Unavailable(ex))throw;}
    }
    void Community(string folder){
        if(!Local(folder)||!seen.Add(folder)||!Directory.Exists(folder))return;
        Add(Path.Combine(folder,"fsltl-traffic-base"),false);
        Add(Path.Combine(folder,"IVAO_MTL"),true);
        // Support versioned add-on folders, as well as links made by add-on managers.
        try{
            foreach(var name in new[]{"*fsltl*","*ivao*","*mtl*"})
                foreach(string child in Directory.EnumerateDirectories(folder,name).Take(16))
                    Add(child,!name.Contains("fsltl"));
        }catch(Exception ex){if(!Unavailable(ex))throw;}
    }
    void Packages(string path){
        if(!Local(path))return;
        try{
            string dir=Path.GetFullPath(path).TrimEnd('\\','/');
            string name=Path.GetFileName(dir);
            if(Regex.IsMatch(name,@"^Community(2024)?$",RegexOptions.IgnoreCase)){
                Community(dir);
                dir=Path.GetDirectoryName(dir);
                if(dir==null)return;
            }
            Community(Path.Combine(dir,"Community2024"));
            Community(Path.Combine(dir,"Community"));
        }catch(Exception ex){if(!Unavailable(ex))throw;}
    }
    void Simulator(string folder){
        try{
            string file=Path.Combine(folder,"UserCfg.opt");
            if(File.Exists(file)&&new FileInfo(file).Length<2000000){
                foreach(string line in File.ReadLines(file)){
                    Match m=Regex.Match(line,"^\\s*InstalledPackagesPath\\s+(?:\"([^\"]+)\"|(.+))",RegexOptions.IgnoreCase);
                    if(m.Success)Packages((m.Groups[1].Success?m.Groups[1]:m.Groups[2]).Value.Trim());
                }
            }
        }catch(Exception ex){if(!Unavailable(ex))throw;}
        Packages(Path.Combine(folder,"Packages"));
        Packages(folder);
    }
    static Obj Child(Obj o,string key){
        object v;return o!=null&&o.TryGetValue(key,out v)?v as Obj:null;
    }
    void FlyByWire(string path){
        try{
            if(!File.Exists(path)||new FileInfo(path).Length>1000000)return;
            var config=new JavaScriptSerializer().Deserialize<Obj>(File.ReadAllText(path));
            var sims=Child(Child(config,"mainSettings"),"simulator");
            foreach(var key in new[]{"msfs2024","msfs2020"}){
                var settings=Child(sims,key);
                if(settings==null)continue;
                foreach(var field in new[]{"communityPath","installPath","basePath"}){
                    object v;
                    if(!settings.TryGetValue(field,out v)||!Local(v as string))continue;
                    string folder=(string)v;
                    Community(folder);Packages(folder);Packages(Path.Combine(folder,"Packages"));
                    Add(folder,false);
                }
            }
        }catch(Exception ex){if(!Unavailable(ex)&&!(ex is InvalidOperationException)&&!(ex is FormatException))throw;}
    }
    internal static FleetCatalog Discover(string roaming,string local,string customFs,string customMtl,bool drives){
        var c=new FleetCatalog();
        c.Add(customFs,false);c.Add(customMtl,true);
        c.Packages(customFs);c.Packages(customMtl);
        c.Simulator(Path.Combine(roaming,"Microsoft Flight Simulator 2024"));
        c.Simulator(Path.Combine(local,"Packages","Microsoft.Limitless_8wekyb3d8bbwe","LocalCache"));
        c.FlyByWire(Path.Combine(roaming,"FlyByWire Installer","config.json"));
        c.Simulator(Path.Combine(roaming,"Microsoft Flight Simulator"));
        c.Simulator(Path.Combine(local,"Packages","Microsoft.FlightSimulator_8wekyb3d8bbwe","LocalCache"));
        if(drives)try{
            foreach(var disk in DriveInfo.GetDrives()){
                if(disk.DriveType!=DriveType.Fixed||!disk.IsReady)continue;
                foreach(var folder in new[]{"","MSFS","MSFS2024","MSFS 2024","Microsoft Flight Simulator 2024","MSFS2020","MSFS 2020"}){
                    string path=Path.Combine(disk.Name,folder);
                    c.Packages(path);c.Packages(Path.Combine(path,"Packages"));
                }
            }
        }catch(Exception ex){if(!Unavailable(ex))throw;}
        return c;
    }
    internal static FleetCatalog Scan(){
        return Discover(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Environment.GetEnvironmentVariable("SKYVIEW_FSLTL"),Environment.GetEnvironmentVariable("SKYVIEW_IVAO_MTL")??Environment.GetEnvironmentVariable("SKYVIEW_IVAO"),true);
    }
}
