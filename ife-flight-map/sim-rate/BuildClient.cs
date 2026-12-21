using System;
using System.IO;
using System.Text;
using System.Linq;
using Mono.Cecil;
using Mono.Cecil.Cil;

// Build an isolated portable client using the project's existing managed desktop build.
internal class BuildClient {
    static ModuleDefinition client,addon;
    static MethodReference Hook(string name) {
        return client.ImportReference(addon.GetType("IFE.SimRate").Methods.Single(m=>m.Name==name));
    }
    static MethodBody Method(string type,string name) {
        return client.GetType(type).Methods.Single(m=>m.Name==name).Body;
    }
    static bool Field(Instruction i,string type,string name) {
        var f=i.Operand as FieldReference;
        return f!=null&&f.Name==name&&f.DeclaringType.Name==type;
    }
    static void ExpandBranches(MethodBody body){
        foreach(var i in body.Instructions) {
            if(i.OpCode.OperandType!=OperandType.ShortInlineBrTarget)continue;
            string code=i.OpCode.Code.ToString();
            i.OpCode=(OpCode)typeof(OpCodes).GetField(code.Substring(0,code.Length-2)).GetValue(null);
        }
    }
    static VariableDefinition Local(MethodBody method,Instruction i) {
        switch(i.OpCode.Code) {
            case Code.Ldloc_0: return method.Variables[0];
            case Code.Ldloc_1: return method.Variables[1];
            case Code.Ldloc_2: return method.Variables[2];
            case Code.Ldloc_3: return method.Variables[3];
            case Code.Ldloc: case Code.Ldloc_S:return (VariableDefinition)i.Operand;
            default: throw new InvalidDataException("Unexpected local "+i.ToString());
        }
    }
    static void Connect() {
        var bridge=client.GetType("Bridge");
        var init=Method("Bridge",".cctor");
        foreach(string name in new[]{"Vars","Units","Names"}) {
            var assignment=init.Instructions.Single(i=>i.OpCode==OpCodes.Stsfld && Field(i,"Bridge","Hud"+name));
            init.GetILProcessor().InsertBefore(assignment,Instruction.Create(OpCodes.Call,Hook(name=="Vars"?"Variables":name)));
        }
        var bind=bridge.NestedTypes.Single(t=>t.Name=="Client").Methods.Single(m=>m.IsConstructor&&m.Parameters.Count==1&&m.Parameters[0].ParameterType.FullName=="System.IntPtr").Body;
        var il=bind.GetILProcessor();
        var ret=bind.Instructions.Last();
        if(ret.OpCode!=OpCodes.Ret)throw new InvalidDataException("SimConnect client");
        ret.OpCode=OpCodes.Ldarg_1;
        il.Emit(OpCodes.Call,Hook("Bind"));il.Emit(OpCodes.Ret);
        var frame=Method("Bridge","Session");
        ExpandBranches(frame);
        il=frame.GetILProcessor();
        var values=frame.Instructions.Single(i=>i.OpCode==OpCodes.Ldsfld&&Field(i,"Bridge","HudValues"));
        var write=values.Next.Next.Next;
        if(write.OpCode!=OpCodes.Stelem_R8)throw new InvalidDataException("HUD data");
        var close=frame.Instructions.Single(i=>i.OpCode==OpCodes.Ldfld&&Field(i,"Client","close"));
        var handle=Local(frame,close.Next);
        if(handle.VariableType.FullName!="System.IntPtr")throw new InvalidDataException("SimConnect session: "+handle.VariableType);
        // Keep the existing value store, then pass the very same index and sample to the rate controller.
        var next=write.Next;
        foreach(var load in new[]{values.Next,values.Next.Next}) {
            var v=Local(frame,load);
            il.InsertBefore(next,il.Create(OpCodes.Ldloc,v));
        }
        il.InsertBefore(next,il.Create(OpCodes.Ldloc,handle));
        il.InsertBefore(next,il.Create(OpCodes.Volatile));
        il.InsertBefore(next,il.Create(OpCodes.Ldsfld,client.GetType("Portable").Fields.Single(f=>f.Name=="Mode")));
        il.InsertBefore(next,il.Create(OpCodes.Call,Hook("Receive")));
        il.InsertBefore(close,il.Create(OpCodes.Call,Hook("Stop")));
        var hud=Method("Bridge","HudSnapshot");
        var end=hud.Instructions.Single(i=>i.OpCode==OpCodes.Ret);
        end.OpCode=OpCodes.Call;end.Operand=Hook("Telemetry");
        hud.GetILProcessor().Emit(OpCodes.Ret);

        var serve=Method("Portable","Serve");
        ExpandBranches(serve);
        il=serve.GetILProcessor();
        var lookup=serve.Instructions.First(i=>(i.Operand as string)=="watchid"&&i.Next.OpCode==OpCodes.Callvirt);
        var headers=Local(serve,lookup.Previous);
        if(headers==null||headers.VariableType.FullName!="System.Func`2<System.String,System.String>")throw new InvalidDataException("Headers");
        foreach(var stmt in serve.Instructions.Where(i=>(i.Operand as string)=="1.9.1"||(i.Operand as string)=="watchid"))
            Console.WriteLine("Configuration: "+stmt.ToString()+" "+stmt.Next.ToString());
        var config=serve.Instructions.Single(i=>i.OpCode==OpCodes.Newobj&&(i.Operand.ToString().Contains("<watchid>")&&i.Operand.ToString().Contains("<version>")||i.Previous!=null&&i.Previous.OpCode==OpCodes.Ldstr&&((string)i.Previous.Operand=="1.9.1"||(string)i.Previous.Operand=="1.9.0")));
        if(serve.Instructions.Count(i=>(i.Operand as string)=="/config")<2)throw new InvalidDataException("Missing config permissions");
        var after=config.Next;
        il.InsertBefore(after,il.Create(OpCodes.Ldloc,headers));
        il.InsertBefore(after,il.Create(OpCodes.Volatile));
        il.InsertBefore(after,il.Create(OpCodes.Ldsfld,client.GetType("Portable").Fields.Single(f=>f.Name=="Mode")));
        il.InsertBefore(after,il.Create(OpCodes.Call,Hook("Config")));
        foreach(var i in serve.Instructions.Where(i=>i.OpCode==OpCodes.Ldstr&&((string)i.Operand=="1.9.0"||(string)i.Operand=="1.9.1")))i.Operand="1.9.2";
    }
    static string Read(string name) {
        using(var s=System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(var r=new StreamReader(s,Encoding.UTF8))return r.ReadToEnd();
    }
    static string ReplaceOnce(string s,string old,string value) {
        int p=s.IndexOf(old,StringComparison.Ordinal);
        if(p<0||p!=s.LastIndexOf(old,StringComparison.Ordinal))throw new InvalidDataException("Unrecognized interface: "+old+" at "+p);
        return s.Replace(old,value);
    }
    static void Interface(string name) {
        var r=client.Resources.OfType<EmbeddedResource>().Single(x=>x.Name==name);
        string s=Encoding.UTF8.GetString(r.GetResourceData()).Replace("1.9.0","1.9.2").Replace("1.9.1","1.9.2");
        if(name=="index.html") {
            s=ReplaceOnce(s,"</style>",Read("panel.css")+"\n</style>");
            s=ReplaceOnce(s,"<button id=\"tag\"",Read("panel.html")+"\n<button id=\"tag\"");
        }
        if(name=="app.js"){
            if(client.Assembly.Name.Version.Build==1&&s.IndexOf("step",StringComparison.OrdinalIgnoreCase)<0)throw new InvalidDataException("Step Climb missing");
            s=ReplaceOnce(s,"function updateHud(s){",Read("panel.js")+"\nfunction updateHud(s){\n ifeRateRefresh(s)");
            s=ReplaceOnce(s,"['Vitesse sol',speed]","['Vitesse sol',speed],['Sim Rate',ifeRateLabel(s)]");
        }
        client.Resources[client.Resources.IndexOf(r)]=new EmbeddedResource(name,r.Attributes,Encoding.UTF8.GetBytes(s));
    }
    static int Main(string[] args) {
        try {
            if(args.Length!=2)throw new ArgumentException("BuildClient input-directory output-directory");
            string input=Path.GetFullPath(args[0]),output=Path.GetFullPath(args[1]);
            if(Directory.Exists(output))throw new IOException("Destination existante");
            string plugin=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"IFESimRate.dll");
            using(addon=ModuleDefinition.ReadModule(plugin))
            using(client=ModuleDefinition.ReadModule(Path.Combine(input,"IFEFlightMap.exe"))) {
                Version version=client.Assembly.Name.Version;
                if(client.Assembly.Name.Name!="IFEFlightMap"||version.Major!=1||version.Minor!=9||version.Build>1||client.Assembly.Name.HasPublicKey)
                    throw new InvalidDataException("IFE Flight Map 1.9.0 ou 1.9.1 requis");
                Console.WriteLine("Base IFE Flight Map "+version);
                Connect();
                foreach(string part in new[]{"app.js","index.html","welcome.html"}) Interface(part);
                client.Assembly.Name.Version=new Version(1,9,2,0);
                Directory.CreateDirectory(output);
                File.Copy(Path.Combine(input,"SimConnect.cfg"),Path.Combine(output,"SimConnect.cfg"));
                foreach(string file in Directory.GetFiles(input,"IFE*.dll")){
                    var name=Path.GetFileName(file);
                    if(!System.Text.RegularExpressions.Regex.IsMatch(name,@"^IFE[A-Za-z0-9_.-]+\.dll$"))throw new InvalidDataException(name);
                    File.Copy(file,Path.Combine(output,name));
                }
                File.Copy(plugin,Path.Combine(output,"IFESimRate.dll"));
                string app=Path.Combine(output,"IFEFlightMap.exe");
                client.Write(app);
                WindowsVersion.Set(app);
                Console.WriteLine(app);
            }
            return 0;
        } catch(Exception e){Console.Error.WriteLine(e.ToString());return 1;}
    }
}