using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static class Desktop {
    internal static readonly string Home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SkyView");
    internal static string Sdk;
    static readonly string[] Files={"Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2Loader.dll"};
    static readonly string[] Hashes={
        "98FE2F435D4A3AAAC4B96F4EF11915F12AAAC5BA702214ECA2154F575E3D9D10",
        "449579558F62144F0E884324BDE96CA188C6FF2FBDBDC5AFF5B82BE0850D79F9",
        "95A001A77B41C642B63D2D5A583CD868C9782C806F9CC03FF55EE95E46601A23"
    };
    static bool Valid(string dir){
        try{
            using(var sha=SHA256.Create())
            for(int i=0;i<Files.Length;i++){
                var path=Path.Combine(dir,Files[i]);
                if(!File.Exists(path))return false;
                using(var src=File.OpenRead(path))
                    if(BitConverter.ToString(sha.ComputeHash(src)).Replace("-","")!=Hashes[i])return false;
            }
            return true;
        }catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}
    }
    static void Prepare(bool test){
        var cache=Path.Combine(Home,"WebView2-2365");
        var office=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin");
        Sdk=new[]{cache,office}.FirstOrDefault(Valid);
        if(Sdk==null){
            if(test)throw new FileNotFoundException("WebView2 SDK");
            if(MessageBox.Show("IFE Flight Map a besoin des composants Microsoft WebView2. Télécharger le module depuis NuGet sur ce PC ?","IFE Flight Map",MessageBoxButtons.YesNo,MessageBoxIcon.Information)!=DialogResult.Yes)return;
            Directory.CreateDirectory(cache);
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            string pkg=Path.Combine(cache,Guid.NewGuid().ToString("N")+".zip");
            try{
                using(var client=new WebClient())
                    client.DownloadFile("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2365.46/microsoft.web.webview2.1.0.2365.46.nupkg",pkg);
                using(var zip=ZipFile.OpenRead(pkg)){
                    for(int i=0;i<Files.Length;i++){
                        var f=zip.GetEntry((i==2?"runtimes/win-x64/native/":"lib/net462/")+Files[i]);
                        if(f==null||f.Length>3000000)throw new InvalidDataException("Module WebView2 incomplet.");
                        f.ExtractToFile(Path.Combine(cache,Files[i]),true);
                    }
                }
                if(!Valid(cache))throw new InvalidDataException("La vérification du module WebView2 a échoué.");
                Sdk=cache;
            }finally{if(File.Exists(pkg))File.Delete(pkg);}
        }
        AppDomain.CurrentDomain.AssemblyResolve+=(sender,e)=>{
            string name=new AssemblyName(e.Name).Name+".dll";
            if(name!=Files[0]&&name!=Files[1])return null;
            return Assembly.LoadFrom(Path.Combine(Sdk,name));
        };
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static void OpenWindow(string[] args){Application.Run(new FlightWindow(args));}
    internal static void Run(string[] args){
        bool test=args.Contains("--check-ui");
        try{
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if(!test&&Updates.Startup(args))return;
            Prepare(test);
            if(Sdk!=null)OpenWindow(args);
        }catch(Exception ex){
            Environment.ExitCode=1;
            if(test)Console.WriteLine("UI ERROR "+ex.ToString());
            else MessageBox.Show("Ouverture impossible. "+ex.GetBaseException().Message,"IFE Flight Map",MessageBoxButtons.OK,MessageBoxIcon.Error);
        }
    }
}
