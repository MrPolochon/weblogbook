using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;

// The desktop alarm observes the same queue as Remote, without a browser autoplay dependency.
internal sealed class WindowsAlarm : IDisposable {
    [DllImport("winmm.dll", EntryPoint="PlaySoundW")]
    static extern bool PlaySound(IntPtr sound,IntPtr module,uint flags);
    const uint AsyncLoopMemory=0x0001|0x0002|0x0004|0x0008;
    readonly GCHandle wave;
    readonly bool dryRun;
    string channels="000000000";
    internal bool Ready {get;private set;}
    internal bool Playing {get;private set;}
    internal WindowsAlarm(bool silent){
        dryRun=silent;
        wave=GCHandle.Alloc(BuildWave(),GCHandleType.Pinned);
    }
    static byte[] BuildWave(){
        const int rate=24000,n=rate*94/100;
        using(var memory=new MemoryStream())
        using(var writer=new BinaryWriter(memory)){
            writer.Write(Encoding.ASCII.GetBytes("RIFF"));writer.Write(36+n*2);
            writer.Write(Encoding.ASCII.GetBytes("WAVEfmt "));writer.Write(16);
            writer.Write((short)1);writer.Write((short)1);writer.Write(rate);writer.Write(rate*2);
            writer.Write((short)2);writer.Write((short)16);writer.Write(Encoding.ASCII.GetBytes("data"));writer.Write(n*2);
            for(int i=0;i<n;i++){
                double t=(double)i/rate,x=t>=.38?t-.38:t,span=t>=.38?.54:.34;
                double phase=2*Math.PI*x*(t>=.38?880:660);
                double gain=Math.Max(0,Math.Min(1,Math.Min(x/.014,(span-x)/.09)))*Math.Exp(-1.65*x);
                writer.Write((short)Math.Round(20700*gain*(Math.Sin(phase)+.16*Math.Sin(phase*2))));
            }
            return memory.ToArray();
        }
    }
    internal void Configure(string values){
        if(values.Length!=9||values.Trim('0','1').Length!=0)return;
        channels=values;Ready=true;
    }
    bool Audible(AlarmHub.Alarm item){
        if(channels[0]!='1')return false;
        if(item.code=="test")return true;
        if(channels[1]!='1'||item.code=="ap")return false;
        if(item.code=="ivao"||item.code=="pilotNotice"||item.code=="waypoint")return true;
        if(item.code=="stationary")return channels[2]=='1';
        if(item.code=="pause"||item.code=="activePause")return channels[5]=='1';
        if(item.code=="stale")return channels[6]=='1';
        if(item.code=="internet")return channels[7]=='1';
        if(item.code=="ivaoLost")return channels[8]=='1';
        return channels[item.code=="tod"?4:3]=='1';
    }
    internal bool Sync(AlarmHub hub){
        bool desired=Ready&&hub.Any(Audible);
        if(desired==Playing)return true;
        if(!dryRun){
            if(desired&&!PlaySound(wave.AddrOfPinnedObject(),IntPtr.Zero,AsyncLoopMemory)){Ready=false;return false;}
            if(!desired)PlaySound(IntPtr.Zero,IntPtr.Zero,0);
        }
        Playing=desired;
        return true;
    }
    public void Dispose(){
        if(Playing&&!dryRun)PlaySound(IntPtr.Zero,IntPtr.Zero,0);
        Playing=false;
        if(wave.IsAllocated)wave.Free();
    }
}
