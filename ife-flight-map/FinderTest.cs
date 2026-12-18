using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Runtime.InteropServices;

class FinderTest {
    static void Require(bool ok,string message){
        if(!ok)throw new Exception(message);
    }
    static void TestConnection(uint successIndex,bool failBoth){
        var api=new Bridge.Client();
        var configs=new List<uint>();
        int closes=0,confirmed=0,frames=0;
        var packet=Marshal.AllocHGlobal(112);
        try{
            var auxiliary=new double[6][];
            Marshal.Copy(new double[]{1,.5,0},0,IntPtr.Add(packet,40),3);
            Require(!Bridge.ReadParts(3,packet,63,auxiliary),"Truncated gear packet");
            Require(Bridge.ReadParts(3,packet,64,auxiliary)&&auxiliary[0][1]==.5,"Gear travel");
            Require(!Bridge.ReadParts(12,packet,112,auxiliary),"Unexpected packet");
            api.open=delegate(out IntPtr handle,string name,IntPtr window,uint msg,IntPtr ev,uint cfg){
                configs.Add(cfg);
                bool ok=!failBoth&&cfg==successIndex;
                handle=ok?new IntPtr(1):IntPtr.Zero;
                return ok?0:unchecked((int)0x80004005);
            };
            api.close=h=>{closes++;return 0;};
            api.define=(h,id,n,u,t,e,d)=>id==2?-1:0;
            api.request=(h,r,d,o,p,f,a,b,c)=>0;
            int events=0,hudPackets=0;
            api.subscribe=(h,eventId,name)=>{Require((eventId==90&&name=="Pause")||(eventId==91&&name=="Pause_EX1"),"system event");events++;return 0;};
            api.dispatch=delegate(IntPtr h,out IntPtr p,out uint len){
                p=packet;len=112;
                if(successIndex==uint.MaxValue&&hudPackets<7){
                    Marshal.WriteInt32(p,8,8);Marshal.WriteInt32(p,12,50+hudPackets);
                    Marshal.Copy(new double[]{new double[]{251,41000,-2,119,123,270,42}[hudPackets++]},0,IntPtr.Add(p,40),1);
                    return 0;
                }
                if(successIndex==uint.MaxValue&&frames<3){
                    Marshal.WriteInt32(p,8,8);Marshal.WriteInt32(p,12,frames==0?20:frames==1?30:21);
                    Marshal.Copy(frames==0?new double[]{2026,12,16,23456}:new double[]{frames==1?1:0},0,IntPtr.Add(p,40),frames==0?4:1);frames++;return 0;
                }
                if(successIndex==uint.MaxValue&&frames>=4&&frames<7){
                    if(frames>4)Require((string)MonitorTest.Field(Bridge.Snapshot(null),"pause")=="active","pause data and legacy event priority");
                    Marshal.WriteInt32(p,8,4);Marshal.WriteInt32(p,16,frames==5?90:91);
                    Marshal.WriteInt32(p,20,frames==4?4:0);len=24;frames++;return 0;
                }
                if(successIndex==uint.MaxValue&&frames==7){
                    Marshal.WriteInt32(p,8,8);Marshal.WriteInt32(p,12,1);
                    Marshal.Copy(new double[]{40.78,-111.98,35000,460,311,1,-2,-50,.8},0,IntPtr.Add(p,40),9);
                    frames++;return 0;
                }
                if(frames++==(successIndex==uint.MaxValue?3:0)){
                    Marshal.WriteInt32(p,8,8);
                    Marshal.WriteInt32(p,12,1);
                    Marshal.Copy(new double[]{40.78,-111.98,35000,460,311,1,-2,-50,.8},0,IntPtr.Add(p,40),9);
                }else{
                    var snapshot=Bridge.Snapshot(null);
                    Require(events==2,"pause subscriptions");
                    var hud=(Dictionary<string,double>)MonitorTest.Field(snapshot,"hud");
                    if(successIndex==uint.MaxValue){
                        Require(hud.Count==7&&hud["vs"]==-120&&hud["ias"]==251&&hud["mag"]==119&&hud["alt"]==41000&&hud["track"]==123&&hud["wind"]==42&&hud["windFrom"]==270,"HUD data and VS conversion");
                        Console.WriteLine("PASS seven HUD channels + feet per minute");
                    }else Require(hud.Count==0,"no stale HUD after reconnect");
                    if(successIndex==uint.MaxValue)Require((string)MonitorTest.Field(snapshot,"pause")=="running","resume packet");
                    Require((string)MonitorTest.Field(snapshot,"clock")==(successIndex==uint.MaxValue?"MSFS":"PC"),"optional time");
                    if(successIndex==uint.MaxValue)Require((string)MonitorTest.Field(snapshot,"motion")=="air","ground flag subscription");
                    var flags=(Dictionary<string,bool>)MonitorTest.Field(MonitorTest.Field(snapshot,"alerts"),"states");
                    Require(successIndex==uint.MaxValue?flags["ap"]:!flags.ContainsKey("ap"),"optional AP");
                    var state=(object[])Bridge.Snapshot(null).GetType().GetProperty("data").GetValue(Bridge.Snapshot(null),null);
                    Require((double)state[2]==35000&&state.Length==12,"Position received without optional aircraft fields");
                    Marshal.WriteInt32(p,8,3);
                }
                return 0;
            };
            bool result=Bridge.Attempt(api,()=>confirmed++);
            Require(configs[0]==uint.MaxValue,"Local connection first");
            if(failBoth||successIndex==0)Require(configs.SequenceEqual(new uint[]{uint.MaxValue,0}),"Fallback");
            else Require(configs.Count==1,"No second connection when local works");
            Require(result==!failBoth&&closes==confirmed&&confirmed==(failBoth?0:1),"Close and validate successful connection only");
            if(failBoth)Require(Bridge.Failure.Contains("0x80004005"),"HRESULT preserved");
        }finally{Marshal.FreeHGlobal(packet);}
    }
    static void Main(){
        MonitorTest.Run();
        TestConnection(uint.MaxValue,false);
        TestConnection(0,false);
        TestConnection(0,true);
        Console.WriteLine("OK local, fallback, HRESULT, telemetry and close");
        // Non-executable fixtures. No DLL is loaded by this test.
        byte[] fixture=new byte[2048];
        fixture[0]=77;fixture[1]=90;fixture[60]=128;
        fixture[128]=80;fixture[129]=69;
        fixture[132]=0x64;fixture[133]=0x86;
        fixture[151]=0x20;fixture[152]=0x0b;fixture[153]=2;
        Require(!SimFinder.Compatible(fixture),"Missing API names");
        Encoding.ASCII.GetBytes("SimConnect_Open\0SimConnect_Close\0SimConnect_RequestDataOnSimObject\0SimConnect_AddToDataDefinition\0SimConnect_GetNextDispatch\0").CopyTo(fixture,512);
        Require(SimFinder.Compatible(fixture),"x64 structure");
        fixture[132]=0x4c;fixture[133]=1;
        Require(!SimFinder.Compatible(fixture),"Reject x86");
        Require(!SimFinder.Compatible(new byte[12]),"Reject truncated");
        string root=Path.Combine(Path.GetTempPath(),"SkyView-test-"+Guid.NewGuid().ToString("N"));
        string sdk=Path.Combine(root,"Custom MSFS 2024","SimConnect SDK","lib");
        string addon=Path.Combine(root,"Addons","Sim tools","bin");
        string ignored=Path.Combine(root,"Temp");
        string first=Path.Combine(sdk,"SimConnect.dll");
        string second=Path.Combine(addon,"simconnect.DLL");
        string managed=Path.Combine(addon,"Microsoft.FlightSimulator.SimConnect.dll");
        string skip=Path.Combine(ignored,"SimConnect.dll");
        try{
            foreach(string dir in new[]{sdk,addon,ignored})Directory.CreateDirectory(dir);
            foreach(string path in new[]{first,second,managed,skip})File.WriteAllBytes(path,new byte[0]);
            Environment.SetEnvironmentVariable("MSFS2024_SDK",Path.GetDirectoryName(Path.GetDirectoryName(sdk)));
            Require(SimFinder.Fast().Contains(first),"Custom SDK");
            var visited=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var found=SimFinder.Scan(new[]{root,root,addon},visited).ToList();
            Require(found.Count==2&&found.Contains(first)&&found.Contains(second),"Add-on, duplicate, managed and temporary folder filters");
            Console.WriteLine("OK SDK + nested add-on, duplicate elimination, managed, x86 and malformed DLL rejection");
        }finally{
            foreach(string path in new[]{first,second,managed,skip})File.Delete(path);
            foreach(string dir in new[]{sdk,addon,ignored,Path.GetDirectoryName(sdk),Path.GetDirectoryName(addon),Path.GetDirectoryName(Path.GetDirectoryName(sdk)),Path.GetDirectoryName(Path.GetDirectoryName(addon)),root})
                if(Directory.Exists(dir))Directory.Delete(dir,false);
        }
    }
}
