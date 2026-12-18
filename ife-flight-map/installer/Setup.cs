using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
[assembly:AssemblyVersion("1.7.2.0")]
[assembly:AssemblyProduct("IFE Flight Map")]
[assembly:AssemblyTitle("Installation IFE Flight Map")]
class Setup:Form {
 const string product="{EB3DB8C5-8F0D-4613-8656-CB5665C2F009}",family="{FE31127D-6A78-4537-8B92-03B36B1EE75D}";
 const string hash="E4392C71506F04871609FB8464D260498624CE80F9D4F66693F0ABD995285A8F";
 [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern int MsiEnumRelatedProducts(string f,int z,int i,StringBuilder b);
 [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern int MsiGetProductInfo(string p,string k,StringBuilder b,ref int n);
 [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern int MsiQueryProductState(string p);
 static string app=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","IFE Flight Map","IFEFlightMap.exe");
 static string link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"IFE Flight Map.lnk");
 static string log=Path.Combine(Path.GetTempPath(),"IFE-"+Guid.NewGuid().ToString("N")+".log");
 static Color cyan=Color.FromArgb(111,230,224),muted=Color.FromArgb(178,198,220),dark=Color.FromArgb(12,25,44);
 Button go=new Button(),back=new Button();
 CheckBox desktop=new CheckBox(),launch=new CheckBox();
 Label info=new Label(),title=new Label(),desc=new Label(),small=new Label(),path=new Label();
 ProgressBar progress=new ProgressBar();
 bool busy,finished,repair,existing,blocked;
 Bitmap art=new Bitmap(306,470);
 static Stream Resource(string name){return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);}
 static string Digest(Stream s){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(s)).Replace("-","");}
 static Version Installed(){
  Version best=null;
  for(int i=0;i<100;i++){
   var id=new StringBuilder(39);if(MsiEnumRelatedProducts(family,0,i,id)!=0)break;
   int n=128;var ver=new StringBuilder(n);Version v;
   if(MsiGetProductInfo(id.ToString(),"VersionString",ver,ref n)==0&&Version.TryParse(ver.ToString(),out v)&&(best==null||v>best))best=v;
  }
  if(best!=null&&best.Revision==0)best=new Version(best.Major,best.Minor,best.Build);return best;
 }
 void Draw(){
  using(var g=Graphics.FromImage(art)){
   g.SmoothingMode=SmoothingMode.AntiAlias;g.Clear(Color.FromArgb(14,42,69));
   var rand=new Random(4);
   for(int i=0;i<160;i++)g.FillEllipse(Brushes.LightSteelBlue,rand.Next(306),rand.Next(470),1,1);
   var globe=new Rectangle(-77,95,410,410);
   using(var gradient=new LinearGradientBrush(globe,Color.FromArgb(25,108,151),Color.FromArgb(5,22,48),65f))g.FillEllipse(gradient,globe);
   using(var pen=new Pen(Color.FromArgb(60,150,213,246))){
    for(int i=1;i<5;i++){g.DrawEllipse(pen,128-i*41,95,i*82,410);g.DrawEllipse(pen,-77,300-i*41,410,i*82);}
   }
   string raw;using(var sr=new StreamReader(Resource("land")))raw=sr.ReadToEnd();
   var rings=new JavaScriptSerializer().Deserialize<int[][]>(raw.Substring(raw.IndexOf('[')));
   using(var coast=new Pen(Color.FromArgb(155,114,213,208),1.2f))
   foreach(var ring in rings){
    PointF? prev=null;
    for(int i=0;i<ring.Length;i+=2){
     double a=(ring[i]/100.0+115)*Math.PI/180,b=ring[i+1]*Math.PI/18000;
     if(Math.Cos(a)<0){prev=null;continue;}
     var pt=new PointF(128+(float)(204*Math.Cos(b)*Math.Sin(a)),300-(float)(204*Math.Sin(b)));
     if(prev.HasValue)g.DrawLine(coast,prev.Value,pt);
     prev=pt;
    }
   }
   using(var p=new Pen(cyan,2)){
    g.DrawEllipse(p,globe);g.DrawBezier(p,36,361,85,269,141,217,215,188);
    g.DrawEllipse(p,29,354,14,14);g.DrawEllipse(p,208,181,14,14);
   }
   g.FillEllipse(Brushes.White,33,358,6,6);g.FillEllipse(Brushes.White,212,185,6,6);
   var state=g.Save();g.TranslateTransform(125,246);g.RotateTransform(50);g.ScaleTransform(1.35f,1.35f);
   g.FillPolygon(Brushes.White,new Point[]{new Point(0,-22),new Point(3,-16),new Point(3,-5),new Point(20,6),new Point(20,9),new Point(3,3),new Point(2,14),new Point(8,19),new Point(8,21),new Point(0,19),new Point(-8,21),new Point(-8,19),new Point(-2,14),new Point(-3,3),new Point(-20,9),new Point(-20,6),new Point(-3,-5),new Point(-3,-16)});
   g.Restore(state);
   using(var font=new Font("Segoe UI",10,FontStyle.Bold)){
    g.DrawString("KLAX",font,Brushes.White,228,174);g.DrawString("NTAA",font,Brushes.White,48,358);
    g.DrawString("MSFS 2024     /     WINDOWS x64",font,Brushes.LightCyan,21,428);
   }
   using(var font=new Font("Segoe UI",21,FontStyle.Bold))g.DrawString("IFE Flight Map",font,Brushes.White,19,23);
  }
 }
 void Add(Control c,string text,int x,int y,int w,int h,float size,bool bold=false){
  c.Text=text;c.Bounds=new Rectangle(x,y,w,h);c.ForeColor=bold?Color.White:muted;
  c.Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular);Controls.Add(c);
 }
 Setup(){
  Text="IFE Flight Map   ·   Installation";Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;StartPosition=FormStartPosition.CenterScreen;
  ClientSize=new Size(790,470);BackColor=dark;Draw();
  Controls.Add(new PictureBox{Image=art,Size=art.Size,SizeMode=PictureBoxSizeMode.StretchImage});
  var v=Installed();
  if(File.Exists(app)){
   var f=FileVersionInfo.GetVersionInfo(app);
   var disk=new Version(f.FileMajorPart,f.FileMinorPart,f.FileBuildPart);
   if(v==null||disk>v)v=disk;
  }
  repair=MsiQueryProductState(product)==5||v==new Version(1,7,2);existing=File.Exists(link);
  blocked=v!=null&&v>new Version(1,7,2);
  Add(small,"VERSION  1.7.2",342,36,400,24,10,true);small.ForeColor=cyan;
  Add(title,blocked?"Version plus récente":repair?"Réparer l’application":v!=null?"Mettre à jour":"Bienvenue à bord",340,72,433,52,22,true);
  Add(desc,blocked?"La version "+v+" est déjà installée.":repair?"La version 1.7.2 est déjà installée. La réparation remet en place les fichiers de l’application.":v!=null?"Passe de la version "+v+" à la 1.7.2. Tes préférences seront conservées.":"Installe la carte de vol sur le PC qui exécute MSFS. Tu pourras aussi la consulter sur ton téléphone.",343,134,405,66,11);
  Add(path,"Dossier d’installation\r\n%LOCALAPPDATA%\\Programs\\IFE Flight Map",343,211,421,57,10);
  Add(desktop,existing?"Conserver le raccourci existant":"Créer un raccourci sur le Bureau",344,285,410,30,11);
  desktop.Checked=true;
  if(existing){desktop.Visible=false;Add(info,"✓  Raccourci du Bureau déjà présent",343,290,407,28,11);}
  Add(launch,"Ouvrir la carte en cliquant sur « Terminer »",344,320,424,30,11);launch.Checked=true;
  Add(back,"Annuler",342,389,116,45,11);Add(go,repair?"Réparer":v==null?"Installer":"Mettre à jour",550,389,198,45,11,true);
  foreach(var b in new[]{back,go}){b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.Cursor=Cursors.Hand;}
  back.BackColor=Color.FromArgb(29,48,72);go.BackColor=cyan;go.ForeColor=dark;
  progress.Bounds=new Rectangle(344,292,404,10);progress.Style=ProgressBarStyle.Marquee;progress.Visible=false;Controls.Add(progress);
  if(blocked){info.Visible=go.Visible=launch.Visible=desktop.Visible=false;back.Text="Fermer";}
  back.Click+=(s,e)=>Close();FormClosing+=(s,e)=>e.Cancel=busy;CancelButton=back;AcceptButton=go;
  go.Click+=async(s,e)=>{if(finished){Complete();return;}await Install();};
  using(var g=CreateGraphics())Scale(new SizeF(g.DpiX/96,g.DpiY/96));
 }
 void Complete(){
  if(launch.Checked)try{using(var s=File.OpenRead(app))if(Digest(s)!="9C74D9B08A1DCC0CBDB28A6518BE9E60D8333E8BACCF610F505823BD1CC1FEA1")throw new InvalidDataException();Process.Start(new ProcessStartInfo(app){WorkingDirectory=Path.GetDirectoryName(app),UseShellExecute=false});}
  catch{desc.Text="Ouverture impossible. Utilise le menu Démarrer.";launch.Checked=false;go.Text="Terminer";return;}
  Close();
 }
 static int Run(){
  var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"IFE-"+Guid.NewGuid().ToString("N"))).FullName;
  string file=Path.Combine(dir,"IFE-Flight-Map-1.7.2-x64.msi");
  try{
   using(var src=Resource("msi"))using(var dst=new FileStream(file,FileMode.CreateNew,FileAccess.Write))src.CopyTo(dst);
   using(var f=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read)){
    if(Digest(f)!=hash)throw new InvalidDataException();
    var args="/i \""+file+"\" /qn /norestart /L*v \""+log+"\""+(MsiQueryProductState(product)==5?" REINSTALL=ALL REINSTALLMODE=vomus":"");
    using(var p=Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),args){WorkingDirectory=Environment.SystemDirectory,UseShellExecute=false})){p.WaitForExit();return p.ExitCode;}
   }
  }finally{try{File.Delete(file);Directory.Delete(dir);}catch{}}
 }
 async Task Install(){
  if(Process.GetProcessesByName("IFEFlightMap").Length!=0){desc.Text="Ferme IFE Flight Map, même si sa fenêtre est réduite, puis réessaie.";return;}
  info.Visible=false;busy=true;go.Enabled=back.Enabled=false;launch.Visible=desktop.Visible=false;progress.Visible=true;
  title.Text="Installation en cours";desc.Text="Vérification du paquet et installation des fichiers…";
  int code=-1;bool keep=desktop.Checked||File.Exists(link);
  try{code=await Task.Run((Func<int>)Run);}catch{}
  busy=false;progress.Visible=false;back.Enabled=go.Enabled=true;
  if((code!=0&&code!=3010)||!File.Exists(app)){
   title.Text="Installation interrompue";go.Text="Réessayer";launch.Visible=true;desktop.Visible=!existing;info.Visible=existing;
   desc.Text=code==1618?"Une autre installation Windows est en cours. Attends sa fin puis réessaie.":code==0?"Le programme installé est introuvable. Vérifie le journal.":"Windows Installer a rencontré une erreur ("+code+"). Ferme l’application et réessaie.";
   path.Text="Journal Windows Installer\r\n"+log;path.AutoEllipsis=true;
   if(File.Exists(log)){path.Cursor=Cursors.Hand;path.Click+=(a,b)=>Process.Start(Path.Combine(Environment.SystemDirectory,"notepad.exe"),"\""+log+"\"");}
   return;
  }
  finished=true;title.Text="Prêt au départ";desc.Text="IFE Flight Map 1.7.2 est disponible dans le menu Démarrer.";
  path.Text=Path.GetDirectoryName(app);back.Text="Fermer";
  if(!keep&&File.Exists(link))try{
   dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
   if(String.Equals((string)shell.CreateShortcut(link).TargetPath,app,StringComparison.OrdinalIgnoreCase))File.Delete(link);
  }catch{desc.Text+=" Le raccourci Bureau a été conservé.";}
  if(code==3010){launch.Checked=false;desc.Text="Redémarre Windows pour terminer l’installation.";}
  go.Text="Terminer";
 }
 [DllImport("user32.dll")]static extern bool SetProcessDPIAware();
 [STAThread]static int Main(string[] args){
  SetProcessDPIAware();Application.EnableVisualStyles();
  using(var f=new Setup()){
   if(args.Length==1&&args[0]=="--preview"){
    f.StartPosition=FormStartPosition.Manual;f.Location=new Point(-24000,-24000);f.ShowInTaskbar=false;f.Show();Application.DoEvents();
    using(var b=new Bitmap(f.Width,f.Height)){f.DrawToBitmap(b,new Rectangle(Point.Empty,f.Size));b.Save("setup-preview.png",System.Drawing.Imaging.ImageFormat.Png);}
    using(var s=Resource("msi"))return Digest(s)==hash?0:1;
   }
   Application.Run(f);
  }
  return 0;
 }
}