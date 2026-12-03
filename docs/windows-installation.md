# Installation Windows et identité visuelle

L’installateur propose un assistant en français : choix du dossier, installation,
puis lancement de VHF Radio depuis l’écran de fin. L’installation est effectuée
pour l’utilisateur courant par défaut. Les raccourcis Bureau et menu Démarrer
sont recréés après installation, y compris après une mise à jour qui remplace
une cible cassée ou un raccourci manquant. Le nom `VHF Radio.exe` et l’identifiant
de l’application sont conservés pour les mises à jour existantes.

Les images originales fournies sont dans `assets/branding`. Après modification,
exécuter `node scripts/generate-radio-icons.cjs` depuis la racine. Ce script
produit l’icône Windows multirésolution, l’icône distincte de l’installateur,
les icônes Android pour chaque densité et l’icône adaptative Android.
Il nécessite les dépendances de la racine (`sharp`). Les fichiers produits sont
versionnés : la compilation Windows ne dépend pas d’un chemin temporaire local.

La CI Windows vérifie une installation neuve, la présence de l’image dans le
programme installé et la réparation des raccourcis cassés puis supprimés.
Ces installations de test sont réservées à la machine jetable GitHub Actions.
La publication attend également la réussite des contrôles du site.

Les liens du site doivent être actualisés uniquement après publication effective
des nouvelles versions Windows et Android, afin de ne pas proposer un fichier absent.
