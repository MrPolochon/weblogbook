using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

class FleetTest {
    static void Check(bool ok,string key){if(!ok)throw new Exception(key);}
    static void Stub(string package,string name){
        string d=Path.Combine(package,"SimObjects","Airplanes",name);
        Directory.CreateDirectory(d);File.WriteAllText(Path.Combine(d,"aircraft.cfg"),"");
    }
    static string Read(FleetCatalog cat,string type,string company,string provider){
        bool loaded;
        var data=Encoding.UTF8.GetString(Fleet.Resolve(cat,type,company,"",out loaded));
        Check(loaded&&data.Contains("\"source\":\""+provider+"\"")&&data.Contains("\"rgb\"")&&data.Contains("\"vertices\"")&&data.Contains("\"tracks\":[{"),type+" "+provider+" model, texture, geometry and animation");
        Console.WriteLine("PASS "+provider+" "+type+" "+company+" "+data.Substring(0,Math.Min(data.IndexOf(",\"maps\""),115)));
        return data;
    }
    static void ExpectAmelia(object plan,string title,string reg,bool expected){
        byte[] bytes=Fleet.Packet(false,plan,title,reg);
        var info=Encoding.UTF8.GetString(bytes,0,Math.Min(300,bytes.Length));
        Check(info.Contains("amelia-at46")==expected&&info.Contains("Amelia F-HLIA")==expected,"AT46 matching "+info);
    }
    static void Main(string[] args){
        string dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"fixture-"+Guid.NewGuid().ToString("N"));
        string fbw=Path.Combine(dir,"FlyByWire Installer"),app=Path.Combine(dir,"Microsoft Flight Simulator 2024");
        Directory.CreateDirectory(fbw);Directory.CreateDirectory(app);
        string addons=Path.Combine(dir,"custom"),baseDir=Path.Combine(dir,"sim","Community","IVAO_MTL");
        Stub(Path.Combine(addons,"fsltl-traffic-base"),"FSLTL_B789");Stub(baseDir,"IVAO_B789");
        string cfg=Path.Combine(app,"UserCfg.opt");
        File.WriteAllText(cfg,"InstalledPackagesPath \""+Path.Combine(dir,"sim")+"\"");
        File.WriteAllText(Path.Combine(fbw,"config.json"),new JavaScriptSerializer().Serialize(new {mainSettings=new {simulator=new {msfs2024=new {installPath=addons}}}}));
        var cat=FleetCatalog.Discover(dir,dir,null,null,false);
        Check(cat.Mtl.Count==1&&cat.Fs.Count==1,"FBW custom and MSFS config");
        File.WriteAllText(cfg,"InstalledPackagesPath \"?\"");
        Check(FleetCatalog.Discover(dir,dir,null,null,false).Fs.Count==1,"invalid UserCfg");
        bool loaded;
        var error=Encoding.UTF8.GetString(Fleet.Resolve(cat,"B789","THT","",out loaded));
        Check(!loaded&&error.Contains("reason")&&!error.Contains(dir),"generic fallback");
        Console.WriteLine("PASS configured roots, invalid config, incomplete models, no path disclosure");
        if(!args.Contains("--local"))return;
        var installed=FleetCatalog.Scan();
        Console.WriteLine("Local FSLTL "+installed.Fs.Count+" / IVAO "+installed.Mtl.Count);
        if(installed.Fs.Count+installed.Mtl.Count>0){
            var flight=new {type="AT46",flight="AEH 123"};
            ExpectAmelia(flight,"Microsoft ATR","",true);
            ExpectAmelia(null,"ATR 42-600","F-HLIA",true);
            ExpectAmelia(null,"ATR 42-600","F-ORVB",false);
            ExpectAmelia(null,"ATR 42-600 Amélia","",true);
            ExpectAmelia(new {type="AT46",reg="FHLIA"},"ATR","",true);
            ExpectAmelia(new {type="AT76",flight="AEH 123"},"ATR 72-600","",false);
            Fleet.SetAt46(true);
            ExpectAmelia(null,"Microsoft ATR","",true);
            ExpectAmelia(null,"ATR 72-600","",false);
            Fleet.SetAt46(false);
            ExpectAmelia(null,"ATR 42-600","",false);
            Console.WriteLine("PASS Amelia automatic, registration change, override, AT76 isolation and reset");
        }
        if(installed.Fs.Count>0)Read(installed,"B789","THT","FSLTL");
        if(installed.Mtl.Count==0)return;
        var mtl=new FleetCatalog();mtl.Mtl.AddRange(installed.Mtl);
        string b=Read(mtl,"B789","THT","IVAO MTL");
        Check(b.Contains("Air Tahiti Nui"),"B789 THT");
        Check(Read(mtl,"AT76","VTA","IVAO MTL").Contains("Air Tahiti"),"AT76 VTA");
        mtl.Fs.Add(cat.Fs[0]);
        Read(mtl,"B789","THT","IVAO MTL");
        Stub(Path.Combine(addons,"fsltl-traffic-base"),"FSLTL_B789_THT");
        Read(mtl,"B789","THT","IVAO MTL");
        Read(mtl,"A20N","DLH","IVAO MTL");
    }
}
