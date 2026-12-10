// Version : Lot V – 10/12/2026
const VERSION_CACHE = 'drumapp-v21';
// Règle : à chaque modification d'un fichier de l'app, augmenter le numéro ci-dessus (v2, v3…)
// et ajouter ici tout nouveau fichier. Sinon le téléphone garde l'ancienne version (voir README).

// Tous les fichiers nécessaires pour jouer sans réseau (chemins relatifs à sw.js)
const FICHIERS = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'bibliotheque.js',
  'compte.js',
  'sections.js',
  'structure.js',
  'playlists.js',
  'sauvegarde.js',
  'manifest.json',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/icone-maskable-512.png',
  'lib/alphatab/alphaTab.min.js',
  'lib/alphatab/font/Bravura.woff2',
  'lib/alphatab/font/Bravura.woff',
  'lib/alphatab/font/Bravura.otf',
  'lib/alphatab/font/Bravura.eot',
  'lib/alphatab/font/Bravura.svg',
  'lib/alphatab/soundfont/sonivox.sf2'
];

// Installation : tout mettre en cache (en ignorant le cache HTTP du navigateur)
self.addEventListener('install', (evenement) => {
  evenement.waitUntil(
    caches.open(VERSION_CACHE).then((cache) =>
      cache.addAll(FICHIERS.map((fichier) => new Request(fichier, { cache: 'reload' })))
    )
  );
});

// Activation : supprimer les anciens caches de l'app
self.addEventListener('activate', (evenement) => {
  evenement.waitUntil(
    caches.keys()
      .then((noms) => Promise.all(
        noms
          .filter((nom) => nom.startsWith('drumapp-') && nom !== VERSION_CACHE)
          .map((nom) => caches.delete(nom))
      ))
      .then(() => self.clients.claim())
  );
});

// Une nouvelle version attend : on ne la lance que quand l'utilisateur touche « Recharger »
self.addEventListener('message', (evenement) => {
  if (evenement.data && evenement.data.type === 'PASSER_A_LA_VERSION') {
    self.skipWaiting();
  }
});

// Cache d'abord, réseau sinon
self.addEventListener('fetch', (evenement) => {
  const requete = evenement.request;
  if (requete.method !== 'GET' || new URL(requete.url).origin !== self.location.origin) {
    return;
  }
  evenement.respondWith(
    caches.open(VERSION_CACHE).then((cache) =>
      cache.match(requete, { ignoreSearch: true }).then((reponse) => {
        if (reponse) {
          return reponse;
        }
        return fetch(requete).catch(() => {
          // Hors connexion et page inconnue : on rend la page d'accueil de l'app
          if (requete.mode === 'navigate') {
            return cache.match('index.html');
          }
          return Response.error();
        });
      })
    )
  );
});
