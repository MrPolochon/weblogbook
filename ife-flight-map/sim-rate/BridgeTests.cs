using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.IO;
class BridgeTests {
    const BindingFlags Flags=BindingFlags.Static|BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Instance;
    static void Check(bool ok,string name){if(!ok)throw new Exception(name);}
    static int Main(){
        try {
            var app=Assembly.LoadFrom("IFEFlightMap.exe");
            var bridge=app.GetType("Bridge",true);
            var controller=Assembly.LoadFrom("IFESimRate.dll").GetType("IFE.SimRate",true);
            RuntimeHelpers.PrepareMethod(bridge.GetMethod("Session",Flags).MethodHandle);
            var ctor=bridge.GetNestedType("Client",Flags).GetConstructor(Flags,null,new[]{typeof(IntPtr)},null);
            RuntimeHelpers.PrepareMethod(ctor.MethodHandle);
            var names=(string[])bridge.GetField("HudNames",Flags).GetValue(null);
            int slot=Array.IndexOf(names,"simRate");
            Check(slot>=0,"slot");
            Check(((string[])bridge.GetField("HudVars",Flags).GetValue(null))[slot]=="SIMULATION RATE","simvar");
            Check(((string[])bridge.GetField("HudUnits",Flags).GetValue(null))[slot]=="number","unit");
            var values=(double[])bridge.GetField("HudValues",Flags).GetValue(null);
            var stamps=(DateTime[])bridge.GetField("HudAt",Flags).GetValue(null);
            stamps[slot]=DateTime.UtcNow;values[slot]=2;
            controller.GetMethod("Receive").Invoke(null,new object[]{slot,2d,new IntPtr(1),"live"});
            Func<Dictionary<string,double>> hud=()=>(Dictionary<string,double>)bridge.GetMethod("HudSnapshot",Flags).Invoke(null,new object[]{DateTime.UtcNow});
            Check(hud()["simRate"]==2,"real HUD field");
            controller.GetMethod("Stop").Invoke(null,null);
            Check(!hud().ContainsKey("simRate"),"clear on disconnect");
            Console.WriteLine("Bridge initialization, method validation, rate and disconnect OK");
            return 0;
        } catch(Exception e){Console.Error.WriteLine(e);return 1;}
    }
}