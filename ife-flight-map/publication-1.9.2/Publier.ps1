#requires -Version 7.0
# Release only from the original signing profile. The private key never leaves Windows.
param(
 [string]$KeyPath=(Join-Path $env:USERPROFILE 'Documents\Codex\2026-12-15\new-chat\work\publisher\ife-release.dpapi'),
 [switch]$VerifierSeulement, [switch]$SignerSeulement
)
$ErrorActionPreference='Stop'
$repo='MrPolochon/weblogbook'
$tag='ife-flight-map-stable'
$msi='IFE-Flight-Map-1.9.2-x64.msi'
$hashes=@{
 'IFE-Flight-Map-1.9.2-x64.msi'='A03B261A7E63CA7304FD13FF43F30BF7C696DF8C3F67C57336543F8B2062342E'
 'ife-public.xml'='CFCBA8A6027AAAC9BEE924F03D88E29AA527832F17A1F8A084F82D7E6E12C8A3'
}
function Invoke-IfeGithub([string[]]$Options){
    & gh release @Options --repo $repo
    if($LASTEXITCODE){throw "Échec GitHub ($($Options[0]))"}
}
function Get-IfeMessage($version,$hash){
    return [Text.Encoding]::ASCII.GetBytes("IFE-Flight-Map-$version-x64.msi"+[char]10+$hash)
}
function Test-IfeManifest([string]$path){
    $record=Get-Content -LiteralPath $path -Raw |ConvertFrom-Json
    if($record.version -notmatch '^\d+\.\d+\.\d+$' -or $record.sha256 -cnotmatch '^[0-9A-F]{64}$'){throw 'Manifeste incorrect'}
    $bytes=[byte[]](Get-IfeMessage $record.version $record.sha256)
    if(!$public.VerifyData($bytes,[Convert]::FromBase64String($record.signature),$sha,$pad)){throw 'Signature du manifeste invalide'}
    return $record
}
function Save-IfeAsset([string]$name,[string]$dir){
    Invoke-IfeGithub @('download',$tag,'--pattern',$name,'--dir',$dir)
    if(!(Test-Path -LiteralPath (Join-Path $dir $name))){throw "Fichier manquant sur GitHub $name"}
}
Push-Location $PSScriptRoot
$public=[Security.Cryptography.RSA]::Create()
try {
    foreach($file in $hashes.Keys){
        if((Get-FileHash -LiteralPath $file).Hash -cne $hashes[$file]){throw "Contenu inattendu pour $file"}
    }
    $public.FromXmlString((Get-Content -LiteralPath 'ife-public.xml' -Raw))
    $sha=[Security.Cryptography.HashAlgorithmName]::SHA256
    $pad=[Security.Cryptography.RSASignaturePadding]::Pkcs1
    if($VerifierSeulement){Write-Output 'Fichiers de publication 1.9.2 vérifiés.';return}
    if(!$PSBoundParameters.ContainsKey('KeyPath') -and !(Test-Path -LiteralPath $KeyPath -PathType Leaf)){
        $KeyPath=Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Codex\2026-12-15\new-chat\work\publisher\ife-release.dpapi'
    }
    if(!(Test-Path -LiteralPath $KeyPath -PathType Leaf)){throw 'Clé de publication introuvable sur ce profil Windows. Ne crée pas de nouvelle clé.'}
    $private=[Security.Cryptography.RSA]::Create()
    $raw=$null
    try{
        $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $KeyPath).Path),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        $n=0
        $private.ImportPkcs8PrivateKey($raw,[ref]$n)
        if($n -ne $raw.Length -or $private.ToXmlString($false) -cne $public.ToXmlString($false)){throw 'Profil de signature différent de celui de la version 1.9.1'}
        $sig=$private.SignData([byte[]](Get-IfeMessage '1.9.2' $hashes[$msi]),$sha,$pad)
    } finally {
        if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)}
        $private.Dispose()
    }
    $work=Join-Path $PSScriptRoot ('publication-'+[guid]::NewGuid().ToString('N'))
    $null=New-Item -ItemType Directory -Path $work
    $manifest=Join-Path $work 'manifest.json'
    @{version='1.9.2';sha256=$hashes[$msi];signature=[Convert]::ToBase64String($sig)}|ConvertTo-Json|Set-Content -LiteralPath $manifest -Encoding utf8NoBOM
    $null=Test-IfeManifest $manifest
    Write-Output "Manifeste signé et vérifié dans $work"
    if($SignerSeulement){return}
    if(!(Get-Command gh -CommandType Application -ErrorAction SilentlyContinue)){throw 'GitHub CLI indisponible. Le manifeste est prêt pour une publication depuis le navigateur.'}
    $release=(Invoke-IfeGithub @('view',$tag,'--json','tagName,isDraft,isPrerelease,assets'))|ConvertFrom-Json
    if($release.tagName -cne $tag -or $release.isDraft -or $release.isPrerelease){throw 'Canal stable incorrect'}
    $old=Join-Path $work 'avant'
    $after=Join-Path $work 'apres'
    $check=Join-Path $work 'controle'
    $null=New-Item -ItemType Directory -Path $old,$after,$check
    Save-IfeAsset 'manifest.json' $old
    $before=Test-IfeManifest "$old/manifest.json"
    if($before.version -eq '1.9.2' -and $before.sha256 -eq $hashes[$msi]){
        Save-IfeAsset $msi $after
        if((Get-FileHash "$after/$msi").Hash -ne $hashes[$msi]){throw 'MSI distant différent'}
        Write-Output 'Version 1.9.2 déjà publiée et vérifiée.'
        return
    }
    if($before.version -ne '1.9.1'){throw "Canal modifié depuis la préparation. Version distante $($before.version)"}
    foreach($file in @($msi)){
        if($release.assets.name -cnotcontains $file){Invoke-IfeGithub @('upload',$tag,$file)}
        Save-IfeAsset $file $after
        if((Get-FileHash "$after/$file").Hash -ne $hashes[$file]){throw "Version distante incorrecte pour $file"}
    }
    Save-IfeAsset 'manifest.json' $check
    if((Get-FileHash "$check/manifest.json").Hash -ne (Get-FileHash "$old/manifest.json").Hash){throw 'Publication concurrente détectée'}
    try {
        Invoke-IfeGithub @('upload',$tag,$manifest,'--clobber')
    } catch {
        $now=(Invoke-IfeGithub @('view',$tag,'--json','assets'))|ConvertFrom-Json
        if($now.assets.name -cnotcontains 'manifest.json'){Invoke-IfeGithub @('upload',$tag,"$old/manifest.json")}
        throw
    }
    Save-IfeAsset 'manifest.json' $after
    $final=Test-IfeManifest "$after/manifest.json"
    if($final.version -ne '1.9.2' -or $final.sha256 -ne $hashes[$msi]){throw 'Le manifeste publié ne correspond pas au MSI'}
    Write-Output 'Version 1.9.2 publiée et vérifiée sur le canal stable.'
} finally {$public.Dispose();Pop-Location}
