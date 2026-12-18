using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Microsoft.Win32;

// All discovery and path display stay on the Windows host.
static class SimFinder {
    const string Name="SimConnect.dll";
    static readonly StringComparer CI=StringComparer.OrdinalIgnoreCase;
    static readonly string Cache=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SkyView","simconnect-v1.txt");
    static readonly HashSet<string> Declined=new HashSet<string>(CI);
    static readonly Dictionary<string,string> Approved=new Dictionary<string,string>(CI);
    static readonly HashSet<string> Tried=new HashSet<string>(CI);
    static readonly List<string> Known=new List<string>();
    static readonly string[] Required={"SimConnect_Open","SimConnect_Close","SimConnect_AddToDataDefinition","SimConnect_RequestDataOnSimObject","SimConnect_GetNextDispatch"};
    static readonly HashSet<string> Skip=new HashSet<string>(new[]{"Windows","$Recycle.Bin","System Volume Information","Temp","Cache","node_modules",".git",".cache","INetCache","WinSxS","Recovery","Windows.old","PackagesCache","$WinREAgent"},CI);

    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr LoadLibraryExW(string path,IntPtr file,uint flags);
    [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Ansi)]
    static extern IntPtr GetProcAddress(IntPtr module,string name);
    [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr module);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern int MessageBoxW(IntPtr parent,string message,string caption,uint options);

    static string Normalize(string path){
        if(string.IsNullOrWhiteSpace(path))return null;
        try{
            path=Environment.ExpandEnvironmentVariables(path.Trim().Trim('"'));
            if(path.Length<3 || path[1]!=':' || path[2]!='\\')return null;
            path=Path.GetFullPath(path);
            return new DriveInfo(Path.GetPathRoot(path)).DriveType==DriveType.Fixed?path:null;
        }catch(Exception){return null;}
    }
    static IEnumerable<string> Disks(){
        foreach(var drive in DriveInfo.GetDrives()){
            bool ok=false;
            try{ok=drive.DriveType==DriveType.Fixed && drive.IsReady;}catch(IOException){}
            if(ok)yield return drive.Name;
        }
    }
    static IEnumerable<string> SDKs(){
        foreach(string key in new[]{"MSFS2024_SDK","MSFS_SDK","MSFS2020_SDK"})
            foreach(EnvironmentVariableTarget target in new[]{EnvironmentVariableTarget.Process,EnvironmentVariableTarget.User,EnvironmentVariableTarget.Machine}){
                string root=Normalize(Environment.GetEnvironmentVariable(key,target));
                if(root!=null)yield return root;
            }
        foreach(var disk in Disks())
            foreach(var dir in new[]{"MSFS 2024 SDK","MSFS SDK","MSFS 2020 SDK","Microsoft Flight Simulator 2024 SDK"})
                yield return Path.Combine(disk,dir);
    }
    internal static IEnumerable<string> Fast(){
        yield return Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Name);
        string direct=Normalize(Environment.GetEnvironmentVariable("SIMCONNECT_DLL"));
        if(direct!=null)yield return direct;
        foreach(var sdk in SDKs()){
            yield return Path.Combine(sdk,"SimConnect SDK","lib",Name);
            yield return Path.Combine(sdk,"SimConnect SDK","lib","x64",Name);
        }
    }
    static IEnumerable<string> CommonClients(){
        string addons=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),"Addon Manager");
        foreach(var dir in new[]{"couatl64","couatl"})yield return Path.Combine(addons,dir,Name);
        foreach(var dir in new[]{"vPilot","Programs\\vPilot"})yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),dir,Name);
    }
    static List<string> Apps(){
        var result=new List<string>();
        foreach(var hive in new[]{Registry.LocalMachine,Registry.CurrentUser})
        foreach(var key in new[]{@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",@"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"}){
            try{
                using(var entries=hive.OpenSubKey(key)){
                    if(entries==null)continue;
                    foreach(var id in entries.GetSubKeyNames()){
                        using(var entry=entries.OpenSubKey(id)){
                            if(entry==null)continue;
                            var title=Convert.ToString(entry.GetValue("DisplayName","")).ToLowerInvariant();
                            if(!Array.Exists(new[]{"msfs","flight sim","flight simulator","simconnect","simbrief","fsuipc","littlenavmap","little navmap","navigraph","vpilot","ivao","fsltl","fstramp","simtoolkit","fsrealistic","volanta","fsdreamteam","flight tracker","spad.next"},word=>title.Contains(word)))continue;
                            var dir=Normalize(entry.GetValue("InstallLocation") as string);
                            if(dir!=null && dir.Length>3)result.Add(dir);
                        }
                    }
                }
            }catch(Exception){ /* Registry view may be unavailable. */ }
        }
        foreach(string folder in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData)}){
            if(string.IsNullOrEmpty(folder))continue;
            foreach(var child in new[]{"vPilot","Little Navmap","FSDreamTeam","Navigraph","Volanta","Programs","IVAO","FSUIPC7","Microsoft Flight Simulator 2024","Microsoft Flight Simulator","Steam\\steamapps\\common\\Limitless","Steam\\steamapps\\common\\MicrosoftFlightSimulator"})
                result.Add(Path.Combine(folder,child));
        }
        return result;
    }

    // Only inspect files with the exact client name. Never descend into
    // junctions, placeholders, inaccessible directories or network shares.
    internal static IEnumerable<string> Scan(IEnumerable<string> roots,HashSet<string> visited,bool heartbeat=false){
        var queue=new Queue<string>(roots);
        int count=0;
        while(queue.Count>0){
            string folder=queue.Dequeue();
            if(!visited.Add(folder))continue;
            if(++count%128==0){
                Thread.Sleep(12);
                if(heartbeat)yield return null;
            }
            FileSystemInfo[] entries;
            try{
                var dir=new DirectoryInfo(folder);
                if(!dir.Exists || (dir.Attributes&(FileAttributes.ReparsePoint|FileAttributes.Offline))!=0)continue;
                entries=dir.GetFileSystemInfos();
            }catch(Exception){continue;}
            foreach(var item in entries){
                if(item is DirectoryInfo){
                    if(!Skip.Contains(item.Name))queue.Enqueue(item.FullName);
                }else if(CI.Equals(item.Name,Name))yield return item.FullName;
            }
        }
    }
    // Check the native x64 image and expected API names before considering
    // loading it. These checks establish compatibility, not provenance.
    internal static bool Compatible(byte[] image){
        if(image.Length<1024 || image[0]!='M'||image[1]!='Z')return false;
        int offset=BitConverter.ToInt32(image,60);
        if(offset<64||offset>image.Length-264||BitConverter.ToInt32(image,offset)!=0x4550||
           BitConverter.ToUInt16(image,offset+4)!=0x8664 ||
           (BitConverter.ToUInt16(image,offset+22)&0x2000)==0 ||
           BitConverter.ToUInt16(image,offset+24)!=0x20b)return false;
        string text=Encoding.ASCII.GetString(image);
        return Array.TrueForAll(Required,n=>text.IndexOf(n+"\0",StringComparison.Ordinal)>=0);
    }
    static string[] Remembered(){
        try{
            if(!File.Exists(Cache)||new FileInfo(Cache).Length>8192)return null;
            var lines=File.ReadAllLines(Cache);
            if(lines.Length==2 && Normalize(lines[0])!=null)return lines;
        }catch(Exception){}
        return null;
    }
    static void Remember(string path,string hash){
        try{
            Directory.CreateDirectory(Path.GetDirectoryName(Cache));
            File.WriteAllLines(Cache,new[]{path,hash});
        }catch(Exception){Console.WriteLine("Emplacement SimConnect non mémorisé.");}
    }
    static bool TryFile(string path,bool explicitPath,Action<string> status){
        try{
            path=Normalize(path);
            if(path==null||!CI.Equals(Path.GetFileName(path),Name)||!File.Exists(path))return false;
            if((File.GetAttributes(path)&(FileAttributes.ReparsePoint|FileAttributes.Offline))!=0)return false;
            using(var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
                if(input.Length<1024||input.Length>16777216)return false;
                byte[] bytes=new BinaryReader(input).ReadBytes((int)input.Length);
                if(!Compatible(bytes)){Console.WriteLine("DLL incompatible ignorée : "+path);return false;}
                string hash;
                using(var sha=SHA256.Create())hash=BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","");
                if(Tried.Contains(hash) || (!explicitPath && Declined.Contains(hash)))return false;
                var saved=Remembered();
                string accepted;
                bool approved=(saved!=null && CI.Equals(saved[0],path) && saved[1]==hash)
                    || (Approved.TryGetValue(path,out accepted) && accepted==hash);
                if(saved!=null && CI.Equals(saved[0],path) && saved[1]!=hash)explicitPath=false;
                if(!explicitPath && !approved){
                    status("SimConnect détecté. Vérifiez la fenêtre de confirmation sur le PC pilote.");
                    string msg="IFE Flight Map a trouvé une bibliothèque SimConnect x64 :\n\n"+path+
                        "\n\nSon éditeur n’a pas été vérifié. Charger ce fichier exécute son code sur ce PC. Acceptez uniquement si vous reconnaissez le logiciel et son origine.\n\nUtiliser cette copie pour IFE Flight Map ?";
                    if(MessageBoxW(IntPtr.Zero,msg,"IFE Flight Map · SimConnect",0x10000|0x124)!=6){
                        Declined.Add(hash);return false;
                    }
                }
                Approved[path]=hash;
                Tried.Add(hash);
                // Dependencies may only come from the Windows system directory.
                IntPtr module=LoadLibraryExW(path,IntPtr.Zero,0x800);
                if(module==IntPtr.Zero){
                    Console.WriteLine("Chargement impossible, erreur "+Marshal.GetLastWin32Error()+" : "+path);
                    return false;
                }
                if(!Array.TrueForAll(Required,n=>GetProcAddress(module,n)!=IntPtr.Zero)){
                    FreeLibrary(module);
                    return false;
                }
                if(!Known.Contains(path))Known.Add(path);
                try{
                    Console.WriteLine("SimConnect x64 : "+path);
                    return Bridge.Attempt(new Bridge.Client(module),()=>Remember(path,hash));
                }finally{FreeLibrary(module);}
            }
        }catch(Exception e){Console.WriteLine("Copie ignorée : "+e.GetType().Name);return false;}
    }
    static bool Search(IEnumerable<string> roots, HashSet<string> visited,HashSet<string> seen,Action<string> status,bool running){
        var elapsed=Stopwatch.StartNew();
        foreach(string path in Scan(roots,visited,true)){
            if(path!=null && seen.Add(path)&&TryFile(path,false,status))return true;
            if(!running && Known.Count>0)break;
            // Scanning a large disk must not suspend connection attempts.
            if(Known.Count>0 && elapsed.Elapsed.TotalSeconds>=5){
                Tried.Clear();
                foreach(string candidate in Known.ToArray())
                    if(TryFile(candidate,false,status))return true;
                elapsed.Restart();
            }
        }
        return false;
    }
    internal static void Connect(Action<string> status){
        var next=DateTime.MinValue;
        Thread.CurrentThread.Priority=ThreadPriority.BelowNormal;
        status("Recherche automatique de SimConnect sur le PC pilote…");
        while(true){
            var seen=new HashSet<string>(CI);
            Tried.Clear();
            Bridge.Failure="";
            var saved=Remembered();
            if(saved!=null && TryFile(saved[0],false,status))return;
            foreach(string path in Fast()){
                bool configured=CI.Equals(path,Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Name)) ||
                    CI.Equals(path,Normalize(Environment.GetEnvironmentVariable("SIMCONNECT_DLL")));
                foreach(var key in new[]{"MSFS2024_SDK","MSFS_SDK","MSFS2020_SDK"}){
                    var sdk=Normalize(Environment.GetEnvironmentVariable(key));
                    if(sdk!=null && CI.Equals(path,Path.Combine(sdk,"SimConnect SDK","lib",Name)))configured=true;
                }
                if(seen.Add(path)&&TryFile(path,configured,status))return;
            }
            foreach(string path in Known.ToArray())
                if(seen.Add(path)&&TryFile(path,false,status))return;
            bool running=Bridge.Running();
            if(Known.Count==0 || running && DateTime.UtcNow>=next){
                foreach(var path in CommonClients()){
                    if(seen.Add(path)&&TryFile(path,false,status))return;
                    if(!running && Known.Count>0)break;
                }
            }
            if(DateTime.UtcNow>=next && (running || Known.Count==0)){
                var visited=new HashSet<string>(CI);
                status(Bridge.Failure+" Recherche de SimConnect dans les applications de simulation…");
                if(Search(Apps(),visited,seen,status,running))return;
                if(Known.Count==0){
                    foreach(var disk in Disks()){
                        status(Bridge.Failure+" Recherche automatique de SimConnect sur "+disk+" …");
                        if(Search(new[]{disk},visited,seen,status,running))return;
                        if(!running && Known.Count>0)break;
                    }
                }
                next=DateTime.UtcNow.AddMinutes(Known.Count==0?2:15);
            }
            if(Bridge.Failure!=""){
                status((running?"MSFS détecté. ":"MSFS non visible depuis cette session. ")+Bridge.Failure+" Nouvel essai dans 4 s.");
            }else status("Aucune copie SimConnect x64 utilisable. Détection automatique active.");
            Thread.Sleep(4000);
        }
    }
}
