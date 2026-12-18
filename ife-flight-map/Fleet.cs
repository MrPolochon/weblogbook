using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Obj=System.Collections.Generic.Dictionary<string,object>;

// Only build a render packet for the current aircraft. No URL is a filesystem path.
internal partial class Fleet {
    static readonly object Gate=new object();
    static string last;
    static byte[] cache;
    static FleetCatalog catalog;
    static DateTime checkAt,cacheUntil;
    static int version;
    static bool forceAmelia;
    internal static object SetAt46(bool on){
        lock(Gate){
            if(on!=forceAmelia){forceAmelia=on;version++;last=null;cache=null;}
            return Libraries(false);
        }
    }
    static FleetCatalog Catalog(bool force){
        if(force||catalog==null||DateTime.UtcNow>=checkAt){
            var next=FleetCatalog.Scan();
            if(force||catalog==null||!catalog.Fs.SequenceEqual(next.Fs)||!catalog.Mtl.SequenceEqual(next.Mtl)){
                last=null;cache=null;version++;
            }
            catalog=next;checkAt=DateTime.UtcNow.AddMinutes(1);
        }
        return catalog;
    }
    internal static object Libraries(bool force){
        lock(Gate){
            var c=Catalog(force);
            return new {fsltl=c.Fs.Count>0,ivao=c.Mtl.Count>0,version,at46=forceAmelia?"amelia":"auto"};
        }
    }
    static string Field(string cfg,string name){
        return Regex.Match(cfg,"(?im)^\\s*"+name+"\\s*=\\s*\"?([^\";\\r\\n]+)").Groups[1].Value.Trim();
    }
    static string Clean(string s){return Regex.Replace(s.ToUpperInvariant(),"[^A-Z0-9]","");}
    static string Property(object o,string key){
        var p=o==null?null:o.GetType().GetProperty(key);
        return p==null?"":Convert.ToString(p.GetValue(o,null));
    }
    public static byte[] Packet(bool demo,object plan,string title,string registration){
        var model=demo?"B789":Clean(Property(plan,"type"));
        var company=demo?"THT":Regex.Match(Property(plan,"flight").ToUpperInvariant(),"^[A-Z]{3}").Value;
        string aircraft=demo?"":Clean(title.Normalize(NormalizationForm.FormD));
        var m=Regex.Match(aircraft,@"(?:BOEING|B)?787(10|8|9|X)");
        if(m.Success)model="B78"+(m.Groups[1].Value=="10"?"X":m.Groups[1].Value);
        else if(model==""){
            var match=Regex.Match(aircraft,"A(20N|21N|318|319|320|321|332|333|338|339|343|346|350|359|35K|380|388)|B(737|738|739|38M|744|748|772|77W|77L|788|789|78X)");
            model=match.Value;
            if(model=="A380")model="A388";
            if(model=="A350")model="A359";
        }
        if(aircraft.Contains("AIRTAHITINUI")){company="THT";if(model==""&&aircraft.Contains("787"))model="B789";}
        if(aircraft.Contains("AIRTAHITI")&&!aircraft.Contains("AIRTAHITINUI"))company="VTA";
        if(model==""){
            var extra=Regex.Match(aircraft,"BCS1|BCS3|A220|B37M|B39M|CRJX|A19N|A342|A345|A306|A310|AT4[3456]|AT7[2356]|C172|DHC6|DH8D|E1[79]0|E175|E195|E75[SL]|CRJ[279]|PA34|PA44|PA46|B77F|B78X");
            model=extra.Value;
        }
        bool hlia=!demo&&(Clean(registration??"")=="FHLIA"||aircraft.Contains("FHLIA")||Clean(Property(plan,"reg"))=="FHLIA");
        if(aircraft.Contains("ATR72600")||aircraft.Contains("ATR72")&&(model==""||model=="AT46"))model="AT76";
        else if(aircraft.Contains("ATR42600")||aircraft.Contains("ATR42")&&model=="AT76"||aircraft.Contains("AT46")||model=="ATR42600")model="AT46";
        else if((model==""||model=="ATR42")&&(hlia||aircraft.Contains("ATR42")))model="AT46";
        if(model=="A220")model=aircraft.Contains("100")?"BCS1":"BCS3";
        if(model=="B787")model="B789";
        lock(Gate){
            if(forceAmelia&&(model==""||model=="ATR"||model=="ATR42")&&aircraft.Contains("ATR")&&!aircraft.Contains("ATR72"))model="AT46";
            if(model.Length<3||model.Length>5)return Encoding.UTF8.GetBytes("{\"reason\":\"Type OACI inconnu\"}");
            if(model=="AT46"&&(forceAmelia||hlia||aircraft.Contains("AMELIA")||company=="AEH"||Clean(Property(plan,"flight")).StartsWith("AMELIA"))){
                company="AEH";aircraft="AT46AMELIA";
            }
            string key=model+"|"+company+"|"+aircraft;
            var cat=Catalog(false);
            if(last==key&&DateTime.UtcNow<cacheUntil)return cache;
            bool loaded;
            cache=Resolve(cat,model,company,aircraft,out loaded);
            last=key;cacheUntil=loaded?DateTime.MaxValue:DateTime.UtcNow.AddSeconds(55);
            return cache;
        }
    }
    static string FileOnly(string name){
        if(String.IsNullOrEmpty(name)||name!=Path.GetFileName(name)||name.Contains(":")||name.Contains(".."))throw new FormatException("nom");
        return name;
    }
    string root;
    static Obj[] List(Obj o,string k){return o.ContainsKey(k)?((System.Collections.IEnumerable)o[k]).Cast<Obj>().ToArray():new Obj[0];}
    static int Num(Obj o,string k,int d=0){return o.ContainsKey(k)?Convert.ToInt32(o[k]):d;}
    static string Str(Obj o,string k){return o.ContainsKey(k)?Convert.ToString(o[k]):"";}
    static object Value(Obj o,string k){return o.ContainsKey(k)?o[k]:null;}
    static string Text(string path){
        if(new FileInfo(path).Length>16000000)throw new FormatException("taille");
        return File.ReadAllText(path);
    }
    static object Texture(string path){
        using(var input=new BinaryReader(File.OpenRead(path))){
            var b=input.ReadBytes(128);
            if(b.Length!=128||Encoding.ASCII.GetString(b,0,4)!="DDS ")return null;
            int w=BitConverter.ToInt32(b,16),h=BitConverter.ToInt32(b,12),n=BitConverter.ToInt32(b,28);
            string fmt=Encoding.ASCII.GetString(b,84,4);
            if(fmt=="DX10"){
                int dx=input.ReadInt32();input.ReadBytes(16);
                fmt=(dx==98||dx==99)?"BC7":(dx==71||dx==72)?"DXT1":(dx==77||dx==78)?"DXT5":"";
            }
            if(fmt!="BC7"&&fmt!="DXT1"&&fmt!="DXT5"&&fmt!="DXT3")return null;
            if(w>16384||h>16384||w<1||h<1)return null;
            int size=fmt=="DXT1"?8:16;
            while(Math.Max(w,h)>2048&&n-->1){
                input.BaseStream.Position+=((w+3)/4)*((h+3)/4)*size;
                w=Math.Max(1,w/2);h=Math.Max(1,h/2);
            }
            if(Math.Max(w,h)>2048)return null;
            int length=((w+3)/4)*((h+3)/4)*size;
            byte[] blocks=input.ReadBytes(length);
            if(blocks.Length!=length)return null;
            // Only the RGB blocks of one mip are needed for the passenger view.
            if(fmt=="BC7")return new {w,h,bc7=Convert.ToBase64String(blocks)};
            if(size==16){
                var packed=new byte[length/2];
                for(int j=0;j<packed.Length;j+=8)Buffer.BlockCopy(blocks,j*2+8,packed,j,8);
                blocks=packed;
            }
            return new {w,h,rgb=Convert.ToBase64String(blocks)};
        }
    }
    Obj[] acc,views;
    byte[] bin;
    int At(Obj a,int i,int width){
        var v=views[Num(a,"bufferView")];
        return checked(Num(v,"byteOffset")+Num(a,"byteOffset")+Num(v,"byteStride",width)*i);
    }
    float[] Floats(int index){
        var a=acc[index];int cols=Str(a,"type")=="SCALAR"?1:Str(a,"type")=="VEC3"?3:4;
        int count=Num(a,"count");if(count<1||count>50000||Num(a,"componentType")!=5126)throw new FormatException("animation");
        var row=new float[count*cols];
        for(int i=0;i<count;i++)Buffer.BlockCopy(bin,At(a,i,cols*4),row,i*cols*4,cols*4);
        return row;
    }
    object Part(Obj part){
        var attr=(Obj)part["attributes"];var pos=acc[Num(attr,"POSITION")];
        var normal=acc[Num(attr,"NORMAL")];var uv=acc[Num(attr,"TEXCOORD_0")];var ind=acc[Num(part,"indices")];
        int count=Num(pos,"count"),indices=Num(ind,"count");
        if(count<1||count>2000000||indices<1||indices>6000000||Num(pos,"componentType")!=5126||Num(ind,"componentType")!=5123)throw new FormatException("géométrie");
        if(Num(normal,"componentType")!=5120||Num(uv,"componentType")!=5122)throw new FormatException("format de sommet");
        var extras=Value(part,"extras") as Obj;
        var draw=extras==null?null:Value(extras,"ASOBO_primitive") as Obj;
        int start=draw==null?0:Num(draw,"StartIndex"),basis=draw==null?0:Num(draw,"BaseVertexIndex");
        int length=draw==null?indices:checked(3*Num(draw,"PrimitiveCount",indices/3));
        if(length<1||length>indices||start<0||start>indices-length||basis<0||basis>=count)throw new FormatException("plage de dessin");
        int offset=At(ind,start,2);
        if(offset<0||offset>bin.Length-length*2)throw new FormatException("indices");
        // ASOBO parts often share a large accessor. Send only referenced vertices.
        int[] lookup=new int[Math.Min(65536,count-basis)],unique=new int[lookup.Length];
        int used=0;
        var ids=new byte[2*length];
        for(int i=0;i<length;i++){
            int n=BitConverter.ToUInt16(bin,offset+i*2);
            if(n>=lookup.Length)throw new FormatException("sommet");
            if(lookup[n]==0){unique[used]=basis+n;lookup[n]=++used;}
            int compact=lookup[n]-1;
            ids[2*i]=(byte)compact;ids[2*i+1]=(byte)(compact>>8);
        }
        int size=checked(used*20+ids.Length);
        geometryBytes+=size;
        if(geometryBytes>42000000)throw new FormatException("taille cumulée");
        var buffer=new byte[size];
        int vp=At(pos,0,12),vn=At(normal,0,4),vt=At(uv,0,4);
        int sp=At(pos,1,12)-vp,sn=At(normal,1,4)-vn,st=At(uv,1,4)-vt;
        for(int i=0;i<used;i++){
            int n=unique[i];
            Buffer.BlockCopy(bin,checked(vp+n*sp),buffer,i*20,12);
            Buffer.BlockCopy(bin,checked(vn+n*sn),buffer,i*20+12,4);
            Buffer.BlockCopy(bin,checked(vt+n*st),buffer,i*20+16,4);
        }
        Buffer.BlockCopy(ids,0,buffer,used*20,ids.Length);
        return new {vertices=used,material=Num(part,"material"),data=Convert.ToBase64String(buffer)};
    }
    int geometryBytes;
    static IEnumerable<string> Types(string type){
        yield return type;
        switch(type){
            case "AT46":case "AT45":case "AT43":yield return "AT42";break;
            case "AT76":case "AT75":yield return "AT72";break;
            case "A20N":yield return "A320";break;
            case "A21N":yield return "A321";break;
            case "B38M":yield return "B738";break;
            case "B39M":yield return "B739";break;
            case "B37M":yield return "B737";break;
            case "B732":case "B734":case "B735":yield return "B737";break;
            case "C25A":yield return "C25C";break;
        }
    }
    static string MtlFolder(string type){
        switch(type){
            case "CL60":return "CL65";
            case "E3CF":return "E3";
            case "PC6P":return "PC6";
            case "DC3":return "DC-3";
            case "ULAC":return "LONGEZ";
        }
        if(Regex.IsMatch(type,"^MD8[1238]$"))return "MD_"+type.Substring(2);
        return type;
    }
    sealed class Variant {
        internal string Root,Folder,Base,Config,Name;
        internal bool Ivao,Neutral;
        internal int Rank;
    }
    static List<Variant> Options(FleetCatalog cat,string type,string airline,string title){
        var items=new List<Variant>();
        foreach(var root in cat.Fs)try{
            string dir=Path.Combine(root,"FSLTL_"+type);
            var files=Directory.GetDirectories(root,"FSLTL_"+type+"_*").OrderBy(p=>p.Length).ToArray();
            string choice=airline.Length==3?files.FirstOrDefault(p=>Regex.IsMatch(Path.GetFileName(p),"_"+airline+"(_|$)",RegexOptions.IgnoreCase)):null;
            if(choice==null&&title.Length>0){
                foreach(var cand in files){
                    string path=Path.Combine(cand,"aircraft.cfg");
                    if(!File.Exists(path))continue;
                    string name=Clean(Field(Text(path),"ui_variation"));
                    if(name.Length>4&&title.Contains(name)){choice=cand;break;}
                }
            }
            if(choice!=null)items.Add(new Variant{Root=root,Folder=choice,Base=dir,Rank=0});
            if(File.Exists(Path.Combine(dir,"aircraft.cfg")))
                items.Add(new Variant{Root=root,Folder=dir,Base=dir,Name="standard",Rank=2});
        }catch(Exception ex){if(!FleetCatalog.Unavailable(ex)&&!(ex is FormatException))throw;}
        foreach(var root in cat.Mtl)try{
            foreach(var dir in Directory.GetDirectories(root,"IVAO_"+MtlFolder(type)+"*").OrderBy(d=>d.Length)){
                string path=Path.Combine(dir,"aircraft.cfg");if(!File.Exists(path))continue;
                try{
                    var sections=Regex.Split(Text(path),@"(?im)^\s*\[fltsim\.\d+\]\s*");
                    Variant plain=null;
                    foreach(string section in sections.Skip(1)){
                        string cfg=Regex.Split(section,@"(?m)^\s*\[")[0];
                        string code=Clean(Field(cfg,"ui_type"));
                        string id=Field(cfg,"title").ToUpperInvariant();
                        if(code!=type&&!(code==""&&id.StartsWith(type,StringComparison.Ordinal)))continue;
                        string paint=Field(cfg,"texture").ToUpperInvariant(),name=Field(cfg,"ui_variation");
                        string cleanName=Clean(name.Split('(')[0]);
                        bool exact=airline.Length==3&&(paint==airline||id==type+airline);
                        bool related=airline.Length==3&&(paint.StartsWith(airline,StringComparison.Ordinal)||name.ToUpperInvariant().Contains("("+airline+")"));
                        bool titled=cleanName.Length>4&&title.Contains(cleanName);
                        bool white=paint=="ZZZ"||Regex.IsMatch(name,@"^(generic|default|white|unpainted)(\s*\(.*\))?$",RegexOptions.IgnoreCase);
                        var item=new Variant{Root=root,Folder=dir,Base=dir,Ivao=true,Config=cfg,Name=name,Rank=1};
                        if(exact||related||titled){
                            if(exact)items.Insert(0,item);else items.Add(item);
                        }else if(plain==null||white){
                            item.Rank=white?3:4;item.Neutral=!white;
                            item.Name=white?name:"sans livrée";plain=item;
                        }
                    }
                    if(plain!=null)items.Add(plain);
                }catch(Exception ex){if(!FleetCatalog.Unavailable(ex)&&!(ex is FormatException))throw;}
            }
        }catch(Exception ex){if(!FleetCatalog.Unavailable(ex))throw;}
        return items.OrderBy(v=>v.Rank).ToList();
    }
    internal static byte[] Resolve(FleetCatalog cat,string type,string company,string aircraft,out bool loaded){
        loaded=false;
        var json=new JavaScriptSerializer{MaxJsonLength=64000000,RecursionLimit=160};
        foreach(var resolvedType in Types(type))foreach(var item in Options(cat,resolvedType,company,aircraft)){
            try{
                bool amelia=type=="AT46"&&company=="AEH"&&item.Rank>=2;
                object packet=new Fleet().Build(item,resolvedType,amelia,json);
                byte[] result=Encoding.UTF8.GetBytes(json.Serialize(packet));
                loaded=true;
                return result;
            }catch(Exception e){
                if(e is OutOfMemoryException)throw;
                Console.WriteLine("Modèle 3D "+type+" / "+(item.Ivao?"IVAO":"FSLTL")+" · "+e.GetType().Name);
            }
        }
        string reason=cat.Fs.Count+cat.Mtl.Count==0?"Bases FSLTL et IVAO MTL introuvables":"Modèle "+type+" absent ou incompatible";
        return Encoding.UTF8.GetBytes(json.Serialize(new {reason}));
    }
    // MTL often places tire meshes outside of the animated leg hierarchy.
    static int Wheel(string name){
        var m=Regex.Match(name,@"^GEAR_(Center|Left|Right)_Tire_Still",RegexOptions.IgnoreCase);
        if(!m.Success)return -1;
        string side=m.Groups[1].Value.ToLowerInvariant();
        return side=="left"?1:side=="right"?2:0;
    }
    object Build(Variant item,string type,bool amelia,JavaScriptSerializer json){
        root=item.Root;
        var choice=item.Folder;
        var dir=item.Base;
        string cfg=item.Config??Text(Path.Combine(choice,"aircraft.cfg"));
        string variant=Field(cfg,"model"),paint=Field(cfg,"texture");
        var modelDir=Path.Combine(choice,FileOnly("model"+(variant==""?"":"."+variant)));
        if(!Directory.Exists(modelDir))modelDir=Directory.GetDirectories(choice,"model*").First();
        var settings=Text(Path.Combine(modelDir,"model.cfg"));
        var rel=Field(settings,"normal");
        if(rel=="")rel=Field(settings,"exterior");
        if(string.IsNullOrEmpty(rel)||Path.IsPathRooted(rel))throw new FormatException("model.cfg");
        var xml=Path.GetFullPath(Path.Combine(modelDir,rel));
        if(!xml.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||!xml.EndsWith(".xml",StringComparison.OrdinalIgnoreCase))throw new FormatException("model.cfg");
        string file=FileOnly(Regex.Match(Text(xml),"ModelFile\\s*=\\s*\"([^\"]+\\.gltf)\"",RegexOptions.IgnoreCase).Groups[1].Value);
        var folder=Path.GetDirectoryName(xml);
        Obj g=json.Deserialize<Obj>(Text(Path.Combine(folder,file)));
        var binary=FileOnly(Str(List(g,"buffers").Single(),"uri"));
        if(!binary.EndsWith(".bin",StringComparison.OrdinalIgnoreCase))throw new FormatException("bin");
        var full=Path.Combine(folder,binary);
        if(new FileInfo(full).Length>64000000)throw new FormatException("taille");
        bin=File.ReadAllBytes(full);acc=List(g,"accessors");views=List(g,"bufferViews");
        var images=List(g,"images");var textures=List(g,"textures");
        var dirs=new[]{Path.Combine(choice,FileOnly("texture"+(paint==""?"":"."+paint))),Path.Combine(dir,"texture"),Path.Combine(dir,FileOnly("texture."+variant.TrimEnd('.')))};
        var maps=new List<object>();
        foreach(var material in List(g,"materials")){
            object tex=null;
            var pbr=Value(material,"pbrMetallicRoughness") as Obj;
            if(!item.Neutral&&pbr!=null&&pbr.ContainsKey("baseColorTexture")){
                var spec=textures[Num((Obj)pbr["baseColorTexture"],"index")];
                var ext=Value(spec,"extensions") as Obj;
                int src=ext!=null&&ext.ContainsKey("MSFT_texture_dds")?Num((Obj)ext["MSFT_texture_dds"],"source"):Num(spec,"source",-1);
                if(src>=0){
                    string name=FileOnly(Path.GetFileName(Str(images[src],"uri")));
                    if(!name.EndsWith(".dds",StringComparison.OrdinalIgnoreCase))name+=".dds";
                    foreach(var path in dirs.Select(d=>Path.Combine(d,name)))if(File.Exists(path)){tex=Texture(path);break;}
                }
            }
            maps.Add(tex);
        }
        var parts=List(g,"meshes").Select(m=>List(m,"primitives").Select(Part).ToArray()).ToArray();
        var nodes=List(g,"nodes").Select(n=>new {
            skip=type=="AT46"&&Regex.IsMatch(Str(n,"name"),@"_anim_prop[01]_(slow|blurred)|_PROP_ROTATION_ANGLE_[12]_0[89]$",RegexOptions.IgnoreCase)
                ||item.Ivao&&Regex.IsMatch(Str(n,"name"),"^(ENGINE_(Turbine|Propeller)_(Blurred|Slow)_|GEAR_(Center|Left|Right)_Tire_Blurred)",RegexOptions.IgnoreCase),
            wheel=item.Ivao?Wheel(Str(n,"name")):-1,
            t=Value(n,"translation"),r=Value(n,"rotation"),s=Value(n,"scale"),kids=Value(n,"children"),mesh=Num(n,"mesh",-1)}).ToArray();
        var tracks=new List<object>();
        foreach(var anim in List(g,"animations")){
            var samplers=List(anim,"samplers");
            foreach(var channel in List(anim,"channels")){
                var target=(Obj)channel["target"];var a=samplers[Num(channel,"sampler")];
                tracks.Add(new {name=Str(anim,"name"),id=Num(target,"node"),path=Str(target,"path"),time=Floats(Num(a,"input")),values=Floats(Num(a,"output"))});
            }
        }
        var roots=List(g,"scenes")[Num(g,"scene")]["nodes"];
        if(nodes.Length==0||!parts.Any(p=>p.Length>0))throw new FormatException("modèle vide");
        var label=type+" · "+(item.Name??Field(cfg,"ui_variation"));
        if(amelia)label="AT46 · Amelia F-HLIA · adaptée";
        return new {paint=amelia?"amelia-at46":"",source=item.Ivao?"IVAO MTL":"FSLTL",label,maps,parts,nodes,tracks,roots};
    }
}
