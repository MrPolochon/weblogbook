# Validation locale de la version 1.7.2

## Résultats

- Compilation x64 et syntaxe JavaScript validées. Démarrage WebView2, HUD, cycle de veille complet, réglages, six lieux météo et tuiles testés en simulation. Cache partagé et conservé au redémarrage.
- SimConnect simulé, coupure et reprise, pause, immobilité, alertes cockpit, perte réseau et lecture de journaux IVAO de test. La réception en direct d’une demande de contact dépend des lignes accessibles du client IVAO.
- Rappel géré par le Host. Tests du prochain point GPS, données périmées, rayon, import de 220 points et refus de modification par un client distant. Trace GPS avec points supplémentaires par changement de cap de 10°.
- Sous 5 000 ft MSL, coupure sans rappel différé. Reprise à 5 000 ft. Lecture et arrêt acceptés par PlaySoundW sur alerte de point simulée. Dans Edge en mode silencieux, décodage, fréquences 660 et 880 Hz, 15 lectures, boucle, blocage navigateur et acquittement validés. Deux clients locaux ont partagé les alertes.
- Manifeste signé validé sur le MSI du build. Versions identiques, manifeste modifié et contenu corrompu rejetés. Le canal stable est à publier ultérieurement.

## Bibliothèques installées sur la machine de test

Le test AllMtl vérifie les dossiers de livrées puis construit un exemple par variante. Il trouve 9 229 dossiers sur 9 229, charge 366 variantes sur 384 et lit au moins une texture pour 356 exemples. Le contrôle ne valide pas visuellement chaque livrée. BC7 dépend de la prise en charge BPTC du GPU et du navigateur.

- Fichiers référencés introuvables pour A5, C25A, CC19, CP10, DHC2, E300, FDCT, G21T, PC6, PTS1, SAVG et VL3.
- Format ou référence non pris en charge pour B732, B734, B735, B735w et DA62. Variante invisible sans géométrie exploitable.
- Échantillons sans texture lue pour A33E, A343, BE36_KBAI, CN35, DR40, E175, EUFI single, F100, GLID et H64.
- Sélection locale vérifiée pour B789 Air Tahiti Nui FSLTL et IVAO, AT76 Air Tahiti et A20N Lufthansa IVAO. Le B789 FSLTL fournit 125 maillages et 214 pistes. AT46 Amelia F-HLIA utilise une décoration adaptée, synchronisée sur les clients.

## À vérifier en conditions réelles

Installer sur une machine de test, essayer la mise à niveau depuis la 1.7.1, vérifier la sortie haut-parleur du PC et du téléphone après interaction et le fonctionnement en vol connecté avec le FMS choisi. Vérifier la mise à jour complète une fois une version supérieure disponible sur le canal stable. Aucun changement apporté à l’installation active lors de ces tests.
