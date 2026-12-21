#requires -Version 7.0
param([string]$Msi,[string]$Destination)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class IFEPackage {
    [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern uint MsiOpenDatabase(string path,IntPtr mode,out uint db);
    [DllImport("msi.dll",CharSet=CharSet.Unicode)] static extern uint MsiDatabaseOpenView(uint db,string sql,out uint view);
    [DllImport("msi.dll")] static extern uint MsiViewExecute(uint v,uint rec);
    [DllImport("msi.dll")] static extern uint MsiViewFetch(uint v,out uint rec);
    [DllImport("msi.dll")] static extern uint MsiRecordReadStream(uint rec,uint field,byte[] buffer,ref uint n);
    [DllImport("msi.dll")] static extern uint MsiCloseHandle(uint h);
    static void Check(uint r){if(r!=0)throw new Exception("MSI error "+r);}
    public static void Extract(string file,string target){
        uint db=0,view=0,rec=0;
        try {
            Check(MsiOpenDatabase(file,IntPtr.Zero,out db));
            Check(MsiDatabaseOpenView(db,"SELECT Data FROM _Streams WHERE Name='skyview.cab'",out view));
            Check(MsiViewExecute(view,0));
            Check(MsiViewFetch(view,out rec));
            using(var stream=File.Create(target)){
                byte[] buffer=new byte[65536];
                for(;;){
                    uint n=(uint)buffer.Length;
                    Check(MsiRecordReadStream(rec,1,buffer,ref n));
                    if(n==0)break;
                    stream.Write(buffer,0,(int)n);
                }
            }
        } finally {if(rec!=0)MsiCloseHandle(rec);if(view!=0)MsiCloseHandle(view);if(db!=0)MsiCloseHandle(db);}
    }
}
'@

$inst=New-Object -ComObject WindowsInstaller.Installer
function Invoke-MsiMethod($o,$m,[object[]]$v) {
    for($j=0;$j -lt $v.Length;$j++){$v[$j]=$v[$j].PSObject.BaseObject}
    $o.GetType().InvokeMember($m,[Reflection.BindingFlags]::InvokeMethod,$null,$o,$v)
}
$msi=(Resolve-Path -LiteralPath $Msi).Path
$db=Invoke-MsiMethod $inst OpenDatabase @($msi,[int]0)
$v=Invoke-MsiMethod $db OpenView @('SELECT File, FileName FROM File')
Invoke-MsiMethod $v Execute @()|Out-Null
$null=New-Item -ItemType Directory -Path $Destination
$raw=New-Item -ItemType Directory -Path (Join-Path $Destination 'cab')
[IFEPackage]::Extract($msi,"$raw/files.cab")
& expand.exe -F:* "$raw/files.cab" "$raw" | Out-Null
if($LASTEXITCODE){throw 'CAB'}
while($r=Invoke-MsiMethod $v Fetch @()){
    $id=$r.GetType().InvokeMember("StringData","GetProperty",$null,$r,@(1))
    $name=$r.GetType().InvokeMember("StringData","GetProperty",$null,$r,@(2)).Split('|')[-1]
    if($name -notmatch '^(IFEFlightMap\.exe|IFE[a-zA-Z0-9_.-]+\.dll|SimConnect\.cfg|LIRE-MOI\.txt)$' -or $id -notmatch '^[a-z0-9_.-]+$' -or $id -in @('.','..')){throw "Unexpected MSI payload $name"}
    Copy-Item -LiteralPath (Join-Path $raw.FullName $id) -Destination (Join-Path $Destination $name)
}
Invoke-MsiMethod $v Close @() |Out-Null
