using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
internal partial class Fleet {
    static int Main(){
        var cat=FleetCatalog.Scan();
        int total=0,ok=0,variants=0,textureFolders=0,painted=0;
        var json=new JavaScriptSerializer{MaxJsonLength=64000000,RecursionLimit=160};
        foreach(string root in cat.Mtl)foreach(string dir in Directory.GetDirectories(root,"IVAO_*")){
            string folder=Path.GetFileName(dir);
            try{
                var entries=Regex.Split(Text(Path.Combine(dir,"aircraft.cfg")),@"(?im)^\s*\[fltsim\.\d+\]\s*").Skip(1).Select(s=>Regex.Split(s,@"(?m)^\s*\[")[0]).ToArray();
                if(entries.Length==0)throw new Exception("empty aircraft.cfg");
                var folders=new HashSet<string>(Directory.GetDirectories(dir).Select(Path.GetFileName),StringComparer.OrdinalIgnoreCase);
                foreach(var cfg in entries){
                    variants++;
                    string texture=Field(cfg,"texture");
                    if(folders.Contains(texture==""?"texture":"texture."+texture))textureFolders++;
                    else Console.WriteLine("MISSING "+folder+" "+texture);
                }
                foreach(var group in entries.GroupBy(c=>Field(c,"model"))){
                    total++;
                    var cfg=group.First();
                    string code=Clean(Field(cfg,"ui_type"));
                    if(!folder.StartsWith("IVAO_"+code,StringComparison.OrdinalIgnoreCase))Console.WriteLine("ALIAS "+folder+" "+code);
                    try{
                        var v=new Variant{Root=root,Folder=dir,Base=dir,Ivao=true,Config=cfg,Name="test"};
                        object obj=new Fleet().Build(v,code,false,json);
                        var maps=(List<object>)obj.GetType().GetProperty("maps").GetValue(obj,null);
                        if(maps.Any(x=>x!=null))painted++;else Console.WriteLine("PLAIN "+folder+" "+group.Key);
                        ok++;
                    }catch(Exception ex){Console.WriteLine("FAIL "+folder+" "+group.Key+" "+ex.GetType().Name+" "+ex.Message);}
                }
            }catch(Exception e){Console.WriteLine("ERROR "+folder+" "+e.Message);}
        }
        Console.WriteLine("RESULT models "+ok+"/"+total+" painted "+painted+" livery folders "+textureFolders+"/"+variants);
        return ok==total&&total!=0?0:1;
    }
}
