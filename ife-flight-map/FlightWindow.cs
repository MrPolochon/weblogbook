using System;
using System.IO;
using System.Drawing;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly:System.Reflection.AssemblyTitle("IFE Flight Map")]
[assembly:System.Reflection.AssemblyProduct("IFE Flight Map")]
[assembly:System.Reflection.AssemblyVersion("1.7.2.0")]

internal sealed class FlightWindow : Form {
    readonly WebView2 browser=new WebView2();
    readonly Timer timeout=new Timer{Interval=30000};
    readonly WindowsAlarm speaker;
    readonly Timer audioTimer=new Timer{Interval=200};
    readonly bool test;
    readonly string startup;
    bool started,full;
    FormWindowState prior;
    string local;
    public FlightWindow(string[] args){
        test=args.Contains("--check-ui");
        speaker=new WindowsAlarm(test);
        audioTimer.Tick+=(s,e)=>{
            if(!speaker.Sync(Portable.ActiveAlarms)){
                audioTimer.Stop();
                browser.CoreWebView2.PostWebMessageAsString("audio-fallback");
            }
        };
        startup=args.Contains("--host")?"host":args.Contains("--solo")?"solo":args.Contains("--demo")?"demo":null;
        Text="IFE Flight Map";BackColor=Color.FromArgb(5,19,41);
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MinimumSize=new Size(700,510);
        StartPosition=FormStartPosition.CenterScreen;
        ClientSize=new Size(Math.Min(1280,Screen.PrimaryScreen.WorkingArea.Width-92),Math.Min(810,Screen.PrimaryScreen.WorkingArea.Height-112));
        if(test){ShowInTaskbar=false;Opacity=0;timeout.Tick+=(s,e)=>Fail("Délai de démarrage dépassé");timeout.Start();}
        browser.DefaultBackgroundColor=BackColor;browser.Dock=DockStyle.Fill;
        Controls.Add(browser);
        taskbarTimer.Tick+=(s,e)=>RefreshNotices();
        HandleDestroyed+=(s,e)=>StopNotices();
        Shown+=(s,e)=>Init();
        FormClosed+=(s,e)=>{audioTimer.Stop();speaker.Dispose();taskbarTimer.Stop();timeout.Stop();StopNotices();browser.Dispose();};
    }
    // Windows sends taskbar flash requests to a registered top-level window.
    // Inspect only the requesting process identity, never the window text.
    [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int RegisterWindowMessage(string name);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool RegisterShellHookWindow(IntPtr window);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool DeregisterShellHookWindow(IntPtr window);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    const long FlashRequest=0x8006;
    readonly Timer taskbarTimer=new Timer{Interval=1500};
    readonly int shellMessage=RegisterWindowMessage("SHELLHOOK");
    IntPtr registered;
    void StopNotices(){
        if(registered!=IntPtr.Zero)DeregisterShellHookWindow(registered);
        registered=IntPtr.Zero;
        Bridge.Ivao.SetTaskbar(false,false);
    }
    void RefreshNotices(){
        if(!Bridge.Ivao.NeedsFallback){
            if(registered!=IntPtr.Zero)StopNotices();
            return;
        }
        if(registered==IntPtr.Zero&&shellMessage!=0&&IsHandleCreated&&RegisterShellHookWindow(Handle))registered=Handle;
        bool present=false;
        try{
            foreach(var p in Process.GetProcessesByName("PilotUI")){
                using(p){try{if(p.MainWindowHandle!=IntPtr.Zero)present=true;}catch(InvalidOperationException){}}
            }
        }catch(System.ComponentModel.Win32Exception){}
        Bridge.Ivao.SetTaskbar(registered!=IntPtr.Zero,present);
    }
    static bool FromPilot(IntPtr window){
        uint pid;
        if(window==IntPtr.Zero||GetWindowThreadProcessId(window,out pid)==0||pid==0)return false;
        try{
            using(var process=Process.GetProcessById((int)pid))
                return string.Equals(process.ProcessName,"PilotUI",StringComparison.OrdinalIgnoreCase);
        }catch(ArgumentException){return false;}
         catch(InvalidOperationException){return false;}
         catch(System.ComponentModel.Win32Exception){return false;}
    }
    protected override void WndProc(ref Message msg){
        if(registered!=IntPtr.Zero&&msg.Msg==shellMessage&&msg.WParam.ToInt64()==FlashRequest&&FromPilot(msg.LParam))
            Bridge.Ivao.PilotFlash(DateTime.UtcNow);
        base.WndProc(ref msg);
    }
    void Fail(string msg){
        Environment.ExitCode=1;
        if(test)Console.WriteLine("UI ERROR "+msg);
        else MessageBox.Show(this,msg,"IFE Flight Map",MessageBoxButtons.OK,MessageBoxIcon.Error);
        Close();
    }
    void Fullscreen(bool value){
        if(value==full)return;
        full=value;
        if(full){
            prior=WindowState;WindowState=FormWindowState.Normal;
            FormBorderStyle=FormBorderStyle.None;WindowState=FormWindowState.Maximized;
        }else{
            WindowState=FormWindowState.Normal;FormBorderStyle=FormBorderStyle.Sizable;WindowState=prior;
        }
    }
    async void Init(){
        try{
            CoreWebView2Environment.SetLoaderDllFolderPath(Desktop.Sdk);
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Desktop.Home,test?"Check":"Profile"));
            await browser.EnsureCoreWebView2Async(env);
            var web=browser.CoreWebView2;
            web.Settings.AreDevToolsEnabled=false;
            web.Settings.AreDefaultContextMenusEnabled=false;
            web.Settings.IsZoomControlEnabled=false;
            web.Settings.IsStatusBarEnabled=false;
            web.Settings.IsPinchZoomEnabled=false;
            web.NavigationStarting+=(s,e)=>{
                if(!started&&(e.Uri=="about:blank"||e.Uri.StartsWith("data:text/html",StringComparison.Ordinal)))return;
                Uri addr;
                if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out addr)||local==null||addr.GetLeftPart(UriPartial.Path)!=local)e.Cancel=true;
            };
            web.NewWindowRequested+=(s,e)=>{
                e.Handled=true;
                Uri u;
                if(e.IsUserInitiated&&Uri.TryCreate(e.Uri,UriKind.Absolute,out u)&&u.Scheme=="https"&&
                    new[]{"maps.eox.at","eox.at","cloudless.eox.at","science.nasa.gov","creativecommons.org","www.simbrief.com","open-meteo.com"}.Contains(u.Host)){
                    try{Process.Start(new ProcessStartInfo(u.AbsoluteUri){UseShellExecute=true});}catch{}
                }
            };
            web.ContainsFullScreenElementChanged+=(s,e)=>Fullscreen(web.ContainsFullScreenElement);
            web.WebMessageReceived+=(s,e)=>{
                if(started&&e.Source.Split('#')[0]==local){
                    string msg=e.TryGetWebMessageAsString();
                    if(msg.StartsWith("audio:",StringComparison.Ordinal)){
                        speaker.Configure(msg.Substring(6));
                        if(speaker.Ready){audioTimer.Start();web.PostWebMessageAsString("audio-ready");}
                    }
                    return;
                }
                if(started||e.Source!="about:blank")return;
                string choice=e.TryGetWebMessageAsString();
                if(choice=="ready"){
                    if(test){Console.WriteLine("UI launcher ready");web.ExecuteScriptAsync("document.getElementById('"+(startup??"demo")+"').click()");}
                    return;
                }
                if(choice=="host"||choice=="solo"||choice=="demo")Launch(choice);
            };
            web.NavigationCompleted+=async(s,e)=>{
                if(!e.IsSuccess&&e.WebErrorStatus==CoreWebView2WebErrorStatus.OperationCanceled&&started)return;
                if(!e.IsSuccess){Fail("Chargement impossible · "+e.WebErrorStatus);return;}
                if(!test||!started||!web.Source.StartsWith(local,StringComparison.Ordinal))return;
                try{
                    for(int i=0;i<70;i++){
                        string ok=await web.ExecuteScriptAsync("typeof owner!=='undefined' && owner && !document.getElementById('screen').hidden && !!current?.demo && !!renderer && host==="+(startup=="host"?"true":"false"));
                        if(ok=="true"&&speaker.Ready){
                            string cockpit=await web.ExecuteScriptAsync("(()=>{panel(false); startIdle(); return view==='hud' && idle.step===0 && current.hud && Number.isFinite(current.hud.ias) && document.getElementById('automode').querySelectorAll('i').length===6})()");
                            if(cockpit!="true")throw new Exception("HUD initialization");
                            Console.WriteLine("PASS HUD first on WebView2 and demo telemetry");
                            Portable.ActiveAlarms.Raise("warning",null);
                            await System.Threading.Tasks.Task.Delay(650);
                            if(!speaker.Playing)throw new Exception("Cockpit alarm not started");
                            var threshold=new AlarmHub();
                            threshold.SetAltitude(5100);threshold.Raise("warning",null);speaker.Sync(threshold);
                            threshold.SetAltitude(4999);speaker.Sync(threshold);
                            if(speaker.Playing)throw new Exception("Native altitude inhibit");
                            threshold.SetAltitude(5000);speaker.Sync(threshold);
                            if(speaker.Playing)throw new Exception("Native altitude replay");
                            Console.WriteLine("PASS Windows alarm altitude cutoff and no replay");
                            Portable.ActiveAlarms.Reset("warning");
                            await System.Threading.Tasks.Task.Delay(550);
                            if(speaker.Playing)throw new Exception("Cockpit alarm not stopped");
                            foreach(string code in new[]{"pause","activePause","stationary","stale","internet","ivaoLost","waypoint","ivao","tod","fire1"}){
                                Portable.ActiveAlarms.Raise(code,null);speaker.Sync(Portable.ActiveAlarms);
                                if(!speaker.Playing)throw new Exception("Alarm "+code);
                                Portable.ActiveAlarms.Reset(code);speaker.Sync(Portable.ActiveAlarms);
                                if(speaker.Playing)throw new Exception("ACK "+code);
                            }
                            Console.WriteLine("PASS ten simulated watch events on native channel (silent)");
                            Console.WriteLine("PASS native output selection + simulated master warning / stop (silent)");
                            Console.WriteLine("PASS UI "+Text+" · WebView2 · telemetry · 3D");Close();return;}
                        await System.Threading.Tasks.Task.Delay(180);
                    }
                    Fail("Affichage non initialisé");
                }catch(Exception err){if(!IsDisposed)Fail(err.Message);}
            };
            if(!test&&startup!=null)Launch(startup);
            else web.NavigateToString(Encoding.UTF8.GetString(Portable.Resource("welcome.html")).Replace("/*COAST*/",Encoding.UTF8.GetString(Portable.Resource("land.js"))));
        }catch(Exception err){if(!IsDisposed)Fail("WebView2 · "+(test?err.ToString():err.GetBaseException().Message));}
    }
    void Launch(string choice){
        if(started)return;
        try{
            bool host=choice=="host",demo=choice=="demo";
            string url=Portable.Start(host,demo||test,!test,false);
            if(!test)taskbarTimer.Start();
            if(test){
                bool available=shellMessage!=0&&RegisterShellHookWindow(Handle);
                if(available)DeregisterShellHookWindow(Handle);
                Console.WriteLine("Windows taskbar registration "+available+" / foreign app rejected "+(!FromPilot(Handle)));
            }
            local=url.Split('#')[0];started=true;
            Text="IFE Flight Map · "+(host?"Host":demo?"Démo":"Solo");
            browser.CoreWebView2.Navigate(url);
        }catch(Exception e){Fail(e.GetBaseException().Message);}
    }
}
