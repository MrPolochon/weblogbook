using System;
using System.IO;
class UpdateTest {
 static void Main(string[] args){
 var raw=File.ReadAllText(args[0]);
 var old=new Version("1.7.1.0");
 var r=Updates.Verify(raw,old);
 if(r==null||Updates.Verify(raw,new Version("1.7.2.0"))!=null||Updates.Verify(raw.Replace("1.7.2","1.7.3"),old)!=null)throw new Exception("manifest");
 using(var f=File.OpenRead(Path.Combine(Path.GetDirectoryName(args[0]),r.Name))){
 if(!Updates.Matches(r,f)||Updates.Matches(r,new MemoryStream(new byte[]{1})))throw new Exception("hash");
 }
 Console.WriteLine("PASS update signature, hash, tampering, version");
 }
}
