#requires -Version 7.0
param([Parameter(Mandatory)][string]$Msi,[string]$KeyPath=(Join-Path $PSScriptRoot '..\publisher\ife-release.dpapi'))
$ErrorActionPreference='Stop'
$f=Get-Item -LiteralPath $Msi
if($f.Name -cnotmatch '^IFE-Flight-Map-(\d+\.\d+\.\d+)-x64\.msi$'){throw 'Nom MSI incorrect'}
$v=$Matches[1]
$hash=(Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
$rsa=[Security.Cryptography.RSA]::Create()
$key=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Resolve-Path $KeyPath).Path),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
try{
 $n=0
 $rsa.ImportPkcs8PrivateKey($key,[ref]$n)
 if(!(Get-Content (Join-Path $PSScriptRoot 'Updates.cs') -Raw).Contains($rsa.ToXmlString($false))){throw 'Cle incorrecte'}
 $sig=$rsa.SignData([Text.Encoding]::ASCII.GetBytes($f.Name+[char]10+$hash),[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
 @{version=$v;sha256=$hash;signature=[Convert]::ToBase64String($sig)}|ConvertTo-Json|Set-Content (Join-Path $f.DirectoryName 'manifest.json') -Encoding utf8NoBOM
}finally{[Array]::Clear($key,0,$key.Length);$rsa.Dispose()}
