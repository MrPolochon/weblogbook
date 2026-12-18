using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// The distribution channel is separate from branches, previews and radio releases.
internal static class Updates {
    const string Channel="https://github.com/MrPolochon/weblogbook/releases/download/ife-flight-map-stable/";
    const string PublicKey="<RSAKeyValue><Modulus>oyqd2m9LKOxjg42mZSOpdWOwbqQ3oGqc+nJQCn6CACTJ/wOkZhi+0QzGrjBy8VwX1ou2DZwpTSUGUhw54FFazuVS8zYOJV1cPMq69qiLa3pBRpA2teLQhL2q4F3lQ6Nse8zKp4Qvz459rONUkbnkrC+QGqaI2MY4BZvFJHs/OO4xxX5Vl9UlzWrjVtPHoxbc6QAe2jdjAw0zWIY4i6ZvDsQSdOE27u+040giKuu0asdWfIKIO8g53JhgnUHE5EJ7MGEtXxX0J+z1rzRBjT0qH6JTC7E59R3ChefjlWtmL/CX2jOlpPRM5gSxIlzrjD8KkL/Lb64M9dwSZGjCA6kQRMciEj1x/45rGH3i6XjptTfTNU+ovw74gtPrprxDmCwCZ1e7BxvjjWRWW/eI0nHY2wmkhbaKc4vd+FqPGUHeT7kEw5ORmwK1v5EGq7aWcGpmLooWnx0pVPSEXNSSfAFAk/a07H7vVaouKn6mNwy6F4RSwxcXgnY28Qk/iZb6BIQp</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>";
    static readonly string Installed=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","IFE Flight Map","IFEFlightMap.exe");
    static readonly string Cache=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SkyView","Updates");
    static readonly Version Current=Assembly.GetExecutingAssembly().GetName().Version;
    internal class Release {
        public string version {get;set;}
        public string sha256 {get;set;}
        public string signature {get;set;}
        internal string Name {get{return "IFE-Flight-Map-"+version+"-x64.msi";}}
    }
    internal static Release Verify(string raw,Version current){
        try{
            var r=new JavaScriptSerializer{MaxJsonLength=4096,RecursionLimit=4}.Deserialize<Release>(raw);
            if(r==null||!Regex.IsMatch(r.version??"",@"\A\d{1,3}\.\d{1,3}\.\d{1,5}\z")||
                !Regex.IsMatch(r.sha256??"",@"\A[A-F0-9]{64}\z")||new Version(r.version+".0")<=current)return null;
            using(var rsa=new RSACryptoServiceProvider()){
                rsa.PersistKeyInCsp=false;rsa.FromXmlString(PublicKey);
                byte[] msg=Encoding.ASCII.GetBytes(r.Name+"\n"+r.sha256);
                return rsa.VerifyData(msg,CryptoConfig.MapNameToOID("SHA256"),Convert.FromBase64String(r.signature))?r:null;
            }
        }catch(Exception){return null;}
    }
    internal static bool Matches(Release release,Stream msi){
        using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(msi)).Replace("-","")==release.sha256;
    }
    static byte[] Fetch(string name,int max,int timeout){
        Uri url=new Uri(Channel+name);
        var watch=Stopwatch.StartNew();
        for(int hop=0;hop<4;hop++){
            if(url.Scheme!="https"||!url.IsDefaultPort||url.UserInfo!=""||
               (url.Host!="github.com"&&!url.Host.EndsWith(".githubusercontent.com",StringComparison.OrdinalIgnoreCase)))throw new InvalidDataException();
            var req=(HttpWebRequest)WebRequest.Create(url);
            req.AllowAutoRedirect=false;req.UserAgent="IFEFlightMap/"+Current;
            req.Timeout=req.ReadWriteTimeout=Math.Max(1,timeout-(int)watch.ElapsedMilliseconds);
            using(var response=(HttpWebResponse)req.GetResponse()){
                if((int)response.StatusCode>=300&&(int)response.StatusCode<400){url=new Uri(url,response.Headers["Location"]);continue;}
                if(response.StatusCode!=HttpStatusCode.OK||response.ContentLength>max)throw new InvalidDataException();
                using(var input=response.GetResponseStream())
                using(var data=new MemoryStream()){
                    byte[] block=new byte[16384];int count;
                    while((count=input.Read(block,0,block.Length))!=0){
                        if(watch.ElapsedMilliseconds>timeout||data.Length+count>max)throw new InvalidDataException();
                        data.Write(block,0,count);
                    }
                    return data.ToArray();
                }
            }
        }
        throw new InvalidDataException();
    }
    // A separate copy waits for the original process to release the installed EXE.
    internal static bool Startup(string[] args){
        string exe=Assembly.GetExecutingAssembly().Location;
        if(args.Length>=1&&args[0]=="--finish-update"){
            try{
                int pid;
                if(args.Length!=2||!int.TryParse(args[1],out pid)||!Path.GetDirectoryName(Path.GetDirectoryName(exe)).Equals(Cache,StringComparison.OrdinalIgnoreCase))return true;
                try{using(var old=Process.GetProcessById(pid)){if(!old.WaitForExit(15000))return true;}}catch(ArgumentException){}
                var dir=Path.GetDirectoryName(exe);
                var r=Verify(File.ReadAllText(Path.Combine(dir,"manifest.json")),Current);
                if(r==null)throw new InvalidDataException();
                string path=Path.Combine(dir,r.Name);
                using(var f=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
                    if(!Matches(r,f))throw new InvalidDataException();
                    var cmd=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),"/i \""+path+"\" /passive /norestart"){UseShellExecute=false,WorkingDirectory=Environment.SystemDirectory};
                    using(var install=Process.Start(cmd)){
                        install.WaitForExit();
                        if(install.ExitCode!=0&&install.ExitCode!=3010)throw new IOException();
                    }
                }
                Process.Start(new ProcessStartInfo(Installed,"--updated"){UseShellExecute=false});
            }catch(Exception){MessageBox.Show("La mise à jour n’a pas abouti. Rouvre IFE Flight Map ou utilise le dernier installateur.","IFE Flight Map");}
            return true;
        }
        if(!exe.Equals(Installed,StringComparison.OrdinalIgnoreCase)||Array.IndexOf(args,"--updated")>=0)return false;
        try{
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            var raw=Fetch("manifest.json",4096,3200);
            var r=Verify(Encoding.UTF8.GetString(raw).TrimStart('\uFEFF'),Current);
            if(r==null)return false;
            var msi=Fetch(r.Name,32*1024*1024,30000);
            if(!Matches(r,new MemoryStream(msi)))return false;
            var dir=Directory.CreateDirectory(Path.Combine(Cache,Guid.NewGuid().ToString("N"))).FullName;
            File.WriteAllBytes(Path.Combine(dir,r.Name),msi);
            File.WriteAllText(Path.Combine(dir,"manifest.json"),Encoding.UTF8.GetString(raw).TrimStart('\uFEFF'));
            string copy=Path.Combine(dir,"IFEUpdate.exe");
            File.Copy(exe,copy);
            Process.Start(new ProcessStartInfo(copy,"--finish-update "+Process.GetCurrentProcess().Id){UseShellExecute=false,WorkingDirectory=dir});
            return true;
        }catch(Exception){return false;} // Offline and unpublished channels never prevent flight.
    }
}
