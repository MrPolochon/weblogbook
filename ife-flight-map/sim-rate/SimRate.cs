using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

[assembly:System.Reflection.AssemblyVersion("1.9.2.0")]
namespace IFE {
    // One command per observed change. Never queue a fixed series of key strokes.
    internal sealed class Reset {
        internal double Rate;
        internal long Last=-10000;
        internal int State; // 0 idle, 1 requested, 2 confirmed, -1 failed
        long started, sentAt, changed;
        double sentFrom;
        int steps;
        internal static bool Normal(double rate) {return Math.Abs(rate-1)<0.00001;}
        internal static bool Valid(double rate) {return rate>=0.0625 && rate<=128;}
        internal bool Fresh(long now) {return now>=Last && now-Last<3500 && Valid(Rate);}
        internal void Expire(long now) {
            if(State==1 && (!Fresh(now)||now-started>=12000||(steps>0 && now-sentAt>=3500))) Finish(-1,now);
            if(State!=1&&now-changed>5500) State=0;
        }
        internal bool Request(long now) {
            Expire(now);
            if(!Fresh(now))return false;
            if(State==1)return true;
            if(Normal(Rate)){Finish(2,now);return true;}
            started=now;steps=0;State=1;return true;
        }
        void Finish(int state,long now) {State=state;changed=now;}
        internal void Sample(double rate,long now,Func<bool,bool> send) {
            Expire(now);
            Rate=rate;Last=now;
            if(!Valid(rate)){Finish(-1,now);return;}
            if(State==2&&!Normal(rate))State=0;
            if(State!=1)return;
            if(Normal(rate)){Finish(2,now);return;}
            if(steps>0) {
                if(Math.Abs(rate-sentFrom)<0.00001)return;
                if((sentFrom<1)!=(rate<1)||Math.Abs(rate-1)>=Math.Abs(sentFrom-1)){Finish(-1,now);return;}
                if(now-sentAt<160)return;
            }
            if(steps>=8 || Math.Abs(Math.Log(rate,2)-Math.Round(Math.Log(rate,2)))>0.0001) {Finish(-1,now);return;}
            if(!send(rate<1)){Finish(-1,now);return;}
            steps++;sentAt=now;sentFrom=rate;
        }
    }
    public static class SimRate {
        const uint Up=0x49464531, Down=0x49464532, Highest=1, PriorityFlag=0x10;
        [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Ansi)]
        static extern IntPtr GetProcAddress(IntPtr hModule,string name);
        [UnmanagedFunctionPointer(CallingConvention.StdCall,CharSet=CharSet.Ansi)]
        delegate int Map(IntPtr h,uint id,string name);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        delegate int Send(IntPtr h,uint obj,uint id,uint data,uint group,uint flags);
        static readonly object Gate=new object();
        static readonly Stopwatch Clock=Stopwatch.StartNew();
        static Reset reset=new Reset();
        static int index=-1;
        static Map map;
        static Send send;
        static IntPtr active;
        static bool mapped;
        static string[] Plus(string[] a,string value) {
            Array.Resize(ref a,a.Length+1);a[a.Length-1]=value;return a;
        }
        public static string[] Variables(string[] a){index=a.Length;return Plus(a,"SIMULATION RATE");}
        public static string[] Names(string[] a){return Plus(a,"simRate");}
        public static string[] Units(string[] a){return Plus(a,"number");}

        public static void Bind(IntPtr lib) {
            lock(Gate) {
                map=null;send=null;
                try {
                    IntPtr m=GetProcAddress(lib,"SimConnect_MapClientEventToSimEvent");
                    IntPtr s=GetProcAddress(lib,"SimConnect_TransmitClientEvent");
                    if(m==IntPtr.Zero||s==IntPtr.Zero)return;
                    map=(Map)Marshal.GetDelegateForFunctionPointer(m,typeof(Map));
                    send=(Send)Marshal.GetDelegateForFunctionPointer(s,typeof(Send));
                } catch (Exception) {send=null;}
            }
        }
        public static void Stop() {
            lock(Gate){reset=new Reset();active=IntPtr.Zero;mapped=false;}
        }
        // Called on the existing SimConnect dispatch thread, never on the web server thread.
        public static void Receive(int slot,double rate,IntPtr handle,string mode) {
            if(slot!=index)return;
            lock(Gate) {
                if(handle==IntPtr.Zero||mode!="live"){Stop();return;}
                if(active!=handle){Stop();active=handle;}
                reset.Sample(rate,Clock.ElapsedMilliseconds,Transmit);
            }
        }
        static bool Transmit(bool increase) {
            if(map==null||send==null||active==IntPtr.Zero)return false;
            try {
                if(!mapped) {
                    if(map(active,Up,"SIM_RATE_INCR")<0||map(active,Down,"SIM_RATE_DECR")<0)return false;
                    mapped=true;
                }
                return send(active,0,increase?Up:Down,0,Highest,PriorityFlag)>=0;
            } catch(Exception){return false;}
        }
        public static Dictionary<string,double> Telemetry(Dictionary<string,double> hud) {
            lock(Gate) {
                long now=Clock.ElapsedMilliseconds;
                reset.Expire(now);
                if(!reset.Fresh(now))hud.Remove("simRate");
                hud["rateStatus"]=reset.State;
                hud["canResetRate"]=active!=IntPtr.Zero&&send!=null&&map!=null&&reset.Fresh(now)?1:0;
                return hud;
            }
        }
        // Only the original owner-authenticated /config handler can reach this method.
        public static object Config(object normal,Func<string,string> header,string mode) {
            if(header("x-ife-sim-rate")!="normal")return normal;
            lock(Gate) {
                bool ok=mode=="live"&&active!=IntPtr.Zero&&send!=null&&map!=null&&reset.Request(Clock.ElapsedMilliseconds);
                return new {rateAccepted=ok};
            }
        }
    }
}