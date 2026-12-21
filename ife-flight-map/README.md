# IFE Flight Map 1.9.2 — Sim Rate

[Compilation Windows et tests](https://github.com/MrPolochon/weblogbook/actions/runs/50779944760)

Le panneau Sim Rate affiche la vitesse déclarée par MSFS. Le facteur est visible sur la carte et dans la fiche du vol. « Retour à 1× » est réservé au propriétaire en Solo ou Host. Les appareils associés en Wi-Fi peuvent consulter la valeur.

Le bouton demande une correction sur le fil de réception SimConnect. L'application envoie une seule commande SIM_RATE_INCR ou SIM_RATE_DECR à la fois et attend une mesure différente avant la suivante. Seule la réception de 1× confirme le retour à la normale. Une valeur absente, trop ancienne ou inattendue arrête la correction. Le bouton reste indisponible en démonstration et hors connexion.

## Compilation reproductible à partir de la version stable précédente

Dans le dossier sim-rate sur Windows x64 avec PowerShell 7, .NET Framework 4.8, Node.js et NuGet, exécuter la commande suivante dans un nouveau dossier de sortie.

    ./Build.ps1 -Output ./build192

La compilation exige le manifeste signé 1.9.1 et vérifie le SHA-256 du MSI avant extraction. Elle conserve les fonctions de la base, notamment les alertes Step Climb, et ajoute la télémétrie ainsi que le panneau de contrôle. Le mode local de compatibilité avec -LocalTestMsi produit uniquement des fichiers de test. Mono.Cecil est utilisé comme outil de compilation.

## Publication du MSI vérifié

Le candidat créé par GitHub Actions provient du commit 2091868a54b44acfeec86e109a444a2524af04b1. Son empreinte SHA-256 est A03B261A7E63CA7304FD13FF43F30BF7C696DF8C3F67C57336543F8B2062342E.

Pour cette compilation précise, extraire le paquet de publication sur le profil Windows de signature et réunir IFE-Flight-Map-1.9.2-x64.msi, ife-public.xml et Publier.ps1 dans le même dossier. La clé privée reste sur son PC. PowerShell 7 et GitHub CLI authentifié sont nécessaires pour publier automatiquement.

    pwsh -File .\Publier.ps1 -VerifierSeulement
    pwsh -File .\Publier.ps1

Le script vérifie les empreintes, signe le manifeste localement puis contrôle la signature avec la clé publique de l'application. Il contrôle le canal ife-flight-map-stable, envoie le MSI et vérifie le téléchargement avant de remplacer manifest.json. En l'absence de GitHub CLI, le manifeste signé peut être publié depuis GitHub Releases après le MSI. Une branche ou un artefact GitHub Actions ne déclenche aucune mise à jour des postes.

## Validation

Tests automatisés de la logique de vitesse, du pont SimConnect, de l'interface et des droits Solo / Host / récepteur. Le contrôle dans MSFS 2024 reste à faire en vol simulé. Vérifier le passage de 4× à 1× puis de 0,5× à 1×, la perte de connexion, la lecture seule à distance et le maintien des alertes Step Climb.