# drum-app

Lecteur de partitions de batterie (Guitar Pro / MusicXML) pour Android, utilisable hors connexion.

Adresse de l'app : https://bertrandsbrs.github.io/drum-app/

## Hors connexion et mise à jour (règle à suivre à chaque lot)

L'app fonctionne sans réseau grâce au service worker `sw.js`, qui garde une copie de tous les fichiers (cache `drumapp-vN`).

- **À chaque modification d'un fichier de l'app**, augmenter `VERSION_CACHE` dans `sw.js` (`drumapp-v1` → `drumapp-v2`…). Sans ça, le téléphone garde l'ancienne version.
- **Tout nouveau fichier** de l'app doit être ajouté à la liste `FICHIERS` de `sw.js`.
- Sur le téléphone : après publication (1 à 2 min), ouvrir l'app ; un bandeau « Nouvelle version disponible – Recharger » apparaît. Si rien ne s'affiche, fermer complètement l'app et la rouvrir deux fois.

## Bibliothèque embarquée

- alphaTab 1.9.0 (`@coderline/alphatab`, licence MPL-2.0), copiée dans `lib/alphatab/` : script, police Bravura, soundfont Sonivox. Ne pas modifier à la main.
