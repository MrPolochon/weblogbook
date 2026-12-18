using System;
using System.Threading;
class SpeakerTest {
 static void Main(){
 var h=new AlarmHub();
 h.SetAltitude(5500);
 using(var s=new WindowsAlarm(false)){
 s.Configure("111111111");
 h.Raise("waypoint","TEST");
 if(!s.Sync(h)||!s.Playing)throw new Exception("PlaySound failed");
 Thread.Sleep(1050);
 h.Reset("waypoint");
 if(!s.Sync(h)||s.Playing)throw new Exception("stop");
 Console.WriteLine("PASS PlaySoundW start and stop");
 }
 }
}
