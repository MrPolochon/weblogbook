# IFE Flight Map 1.7.2

Compagnon Windows x64 pour MSFS 2024. Version de validation. Le guide utilisateur se trouve dans release/LIRE-MOI.txt.

## Compilation

Depuis ce dossier, sous Windows avec PowerShell 7, .NET Framework 4.8, makecab et Windows Installer, indiquer dans SKYVIEW_WEBVIEW2_SDK le répertoire des deux DLL .NET Framework Microsoft.Web.WebView2.Core et WinForms (SDK 1.0.2365.46). Installer le runtime WebView2. Les utilisateurs fournissent leurs propres bibliothèques de trafic et SimConnect.

```powershell
.\build.ps1
node --check app.js
.\tests\remote.ps1
.\tests\satellite.ps1
.\package.ps1
```

Ne pas incorporer de modèles, de livrées ou de journaux personnels au dépôt. Les outils de test locaux sont décrits dans le guide. Le MSI s’installe pour le compte courant. Les binaires de cette version ne portent pas de signature Authenticode.

## Canal de mise à jour

Au lancement de la version installée, le PC consulte la release GitHub de tag **ife-flight-map-stable** dans MrPolochon/weblogbook. Sans manifeste valide ou hors ligne, il continue avec la version locale. Un MSI plus récent est vérifié, installé en mode passif puis l’application redémarre. Les écrans distants doivent recharger la page et rejoindre la nouvelle session.

Pour publier ultérieurement, incrémenter la version des sources, du guide et du MSI, renouveler le ProductCode en conservant l’UpgradeCode et tester la migration. Sur le profil Windows de signature, exécuter après compilation, en adaptant la version du fichier

```powershell
.\PublishUpdate.ps1 -Msi .\release\IFE-Flight-Map-1.7.2-x64.msi
```

Le script crée uniquement manifest.json. Conserver la clé privée DPAPI hors du dépôt et des archives. Vérifier l’origine de chaque build avant signature. Charger le nouveau MSI, puis remplacer manifest.json en dernier dans la release stable. Le manifeste lie le nom versionné et le SHA-256 du MSI à la clé publique RSA de l’application. En cas de perte de clé, prévoir un nouvel installateur distribué manuellement. Une branche ou un tag seul ne déclenche aucune installation.
