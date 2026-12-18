using System;
using System.IO;
using System.Net;
using System.Globalization;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class Briefing {
    static readonly CultureInfo Inv=CultureInfo.InvariantCulture;
    static string Field(Dictionary<string,object> d,string key){
        object v;
        if(!d.TryGetValue(key,out v)||v==null)return "";
        if(v is Dictionary<string,object> || v is Array)return "";
        return Convert.ToString(v,Inv).Trim();
    }
    static Dictionary<string,object> Section(Dictionary<string,object> root,string key){
        object v;
        if(!root.TryGetValue(key,out v))return new Dictionary<string,object>();
        return v as Dictionary<string,object> ?? new Dictionary<string,object>();
    }
    static double Coordinate(object v,double max){
        string s=Convert.ToString(v,Inv).Trim();
        double x;
        if(!double.TryParse(s,NumberStyles.Float,Inv,out x) || !(Math.Abs(x)<=max))throw new FormatException();
        return x;
    }
    static object[] Airport(Dictionary<string,object> airport){
        string name=Field(airport,"icao_code").ToUpperInvariant();
        if(!Regex.IsMatch(name,@"\A[A-Z0-9]{3,5}\z"))throw new FormatException();
        return new object[]{name,Coordinate(Field(airport,"pos_lat"),90),Coordinate(Field(airport,"pos_long"),180)};
    }
    static double[] Tod(Dictionary<string,object> root){
        object fixes;
        if(!Section(root,"navlog").TryGetValue("fix",out fixes))return null;
        foreach(object entry in (fixes as System.Collections.IList ?? new object[]{fixes})){
            var fix=entry as Dictionary<string,object>;
            if(fix==null||!Regex.IsMatch(Field(fix,"ident"),@"^(TOD|T/D|T-O-D)$",RegexOptions.IgnoreCase))continue;
            try{return new[]{Coordinate(Field(fix,"pos_lat"),90),Coordinate(Field(fix,"pos_long"),180)};}
            catch(FormatException){}
        }
        return null;
    }
    static WaypointWatch.Fix[] Route(Dictionary<string,object> root,object[] destination){
        var rows=new List<WaypointWatch.Fix>();
        object fixes;
        if(Section(root,"navlog").TryGetValue("fix",out fixes)){
            foreach(object entry in (fixes as System.Collections.IList??new object[]{fixes})){
                var f=entry as Dictionary<string,object>;
                if(f==null)continue;
                string id=Field(f,"ident").ToUpperInvariant();
                if(!WaypointWatch.Valid(id))continue;
                try{
                    rows.Add(new WaypointWatch.Fix{id=id,lat=Coordinate(Field(f,"pos_lat"),90),lon=Coordinate(Field(f,"pos_long"),180)});
                }catch(FormatException){continue;}
                if(rows.Count>1024)throw new FormatException();
            }
        }
        if(rows.Count==0||rows[rows.Count-1].id!=(string)destination[0])
            rows.Add(new WaypointWatch.Fix{id=(string)destination[0],lat=(double)destination[1],lon=(double)destination[2]});
        return rows.ToArray();
    }
    internal static object Parse(string raw,out WaypointWatch.Fix[] route){
        if(string.IsNullOrWhiteSpace(raw)||raw.Length>16000000)throw new FormatException();
        var root=new JavaScriptSerializer{MaxJsonLength=16000000}.Deserialize<Dictionary<string,object>>(raw);
        if(root==null)throw new FormatException();
        var gen=Section(root,"general");
        string ident=(Field(gen,"icao_airline")+" "+Field(gen,"flight_number")).Trim();
        if(ident=="")ident=Field(gen,"callsign");
        if(ident=="")ident="VOL LIBRE";
        string type=Field(Section(root,"aircraft"),"icaocode").ToUpperInvariant();
        if(type=="")type=Field(gen,"icao_aircraft").ToUpperInvariant();
        if(ident.Length>32||type.Length>12||Regex.IsMatch(type+ident,@"[\x00-\x1f]"))throw new FormatException();
        var reg=Regex.Replace(Field(Section(root,"aircraft"),"reg").ToUpperInvariant(),"[^A-Z0-9]","");
        if(reg.Length>12)reg="";
        var to=Airport(Section(root,"destination"));
        route=Route(root,to);
        return new {reg,from=Airport(Section(root,"origin")),to,flight=ident,type=type,tod=Tod(root)};
    }
    internal static object Download(string id,out WaypointWatch.Fix[] route){
        if(!Regex.IsMatch(id,@"\A[0-9]{1,12}\z"))throw new FormatException();
        var request=(HttpWebRequest)WebRequest.Create("https://www.simbrief.com/api/xml.fetcher.php?userid="+id+"&json=1");
        request.UserAgent="IFEFlightMap/1.7.2";
        request.Timeout=14000;
        request.ReadWriteTimeout=14000;
        request.AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate;
        request.Accept="application/json";
        request.AllowAutoRedirect=false;
        using(var response=(HttpWebResponse)request.GetResponse()){
            if(response.StatusCode!=HttpStatusCode.OK || response.ContentLength>16000000)throw new FormatException();
            using(var reader=new StreamReader(response.GetResponseStream(),Encoding.UTF8)){
                var body=new StringBuilder();
                var buf=new char[8192];
                int n;
                while((n=reader.Read(buf,0,buf.Length))!=0){
                    if(body.Length+n>16000000)throw new FormatException();
                    body.Append(buf,0,n);
                }
                return Parse(body.ToString(),out route);
            }
        }
    }
    internal static string Problem(WebException e){
        var response=e.Response as HttpWebResponse;
        if(response!=null){
            int code=(int)response.StatusCode;
            response.Close();
            if(code==400 || code==404)return "SimBrief ne trouve pas de vol. Vérifie ton Pilot ID et génère un plan de vol.";
            if(code==429)return "SimBrief a reçu trop de demandes. Réessaie dans quelques minutes.";
            return "SimBrief a répondu avec le code HTTP "+code+".";
        }
        switch(e.Status){
            case WebExceptionStatus.NameResolutionFailure:
            case WebExceptionStatus.ProxyNameResolutionFailure:return "Réseau indisponible. Impossible de résoudre le nom du serveur SimBrief (DNS).";
            case WebExceptionStatus.Timeout:return "SimBrief n’a pas répondu dans le délai prévu.";
            case WebExceptionStatus.TrustFailure:
            case WebExceptionStatus.SecureChannelFailure:return "Impossible de vérifier la connexion HTTPS à SimBrief.";
            default:return "Connexion à SimBrief impossible ("+e.Status+").";
        }
    }
}
