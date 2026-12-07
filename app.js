// Version : Lot A – 07/12/2026

let api = null;
let nomFichierCourant = '';
let batterieAffichee = false; // vrai si la partition affichée est une batterie

// ---------- Messages et indicateur ----------

function afficherMessage(texte) {
  const message = document.getElementById('messageAccueil');
  message.textContent = texte;
  message.hidden = false;
}

function masquerMessage() {
  document.getElementById('messageAccueil').hidden = true;
}

function definirChargement(actif) {
  document.getElementById('indicateurChargement').hidden = !actif;
}

// Cache la partition (utile pour ne pas laisser l'ancienne ou une piste non-batterie)
function definirPartitionVisible(visible) {
  document.getElementById('zonePartition').classList.toggle('cachee', !visible);
}

function afficherTitre(texte) {
  document.getElementById('titreMorceau').textContent = texte;
}

// ---------- Lecteur alphaTab ----------

function initialiserLecteur() {
  const zone = document.getElementById('zonePartition');
  const reglages = {
    core: { fontDirectory: 'lib/alphatab/font/' },
    display: { scale: 1 }
  };
  api = new alphaTab.AlphaTabApi(zone, reglages);

  api.scoreLoaded.on(surMorceauCharge);
  api.renderFinished.on(surAffichageTermine);
  api.error.on(surErreur);
}

// Renvoie la première piste dont la portée est percussion, sinon null
function trouverPisteBatterie(score) {
  for (const piste of score.tracks) {
    if (piste.staves.length > 0 && piste.staves[0].isPercussion) {
      return piste;
    }
  }
  return null;
}

function surMorceauCharge(score) {
  // Titre et artiste, sinon nom du fichier
  const titre = (score.title || '').trim();
  const artiste = (score.artist || '').trim();
  if (titre && artiste) {
    afficherTitre(titre + ' – ' + artiste);
  } else {
    afficherTitre(titre || nomFichierCourant);
  }

  const pisteBatterie = trouverPisteBatterie(score);
  if (!pisteBatterie) {
    batterieAffichee = false;
    definirChargement(false);
    definirPartitionVisible(false);
    afficherMessage('Aucune piste batterie dans ce fichier');
    return;
  }
  batterieAffichee = true;
  definirPartitionVisible(true);
  api.renderTracks([pisteBatterie]);
}

function surAffichageTermine() {
  if (!batterieAffichee) {
    return; // on garde le message « Aucune piste batterie »
  }
  definirChargement(false);
  masquerMessage();
}

function surErreur() {
  batterieAffichee = false;
  definirPartitionVisible(false);
  definirChargement(false);
  afficherTitre('');
  afficherMessage('Impossible de lire ce fichier');
}

function chargerMorceau(arrayBuffer, nomFichier) {
  nomFichierCourant = nomFichier;
  batterieAffichee = false;
  afficherTitre(nomFichier);
  masquerMessage();
  definirChargement(true);
  try {
    api.load(new Uint8Array(arrayBuffer));
  } catch (erreur) {
    surErreur();
  }
}

// ---------- Ouverture d'un fichier ----------

async function ouvrirFichierChoisi(fichier) {
  try {
    const contenu = await fichier.arrayBuffer();
    chargerMorceau(contenu, fichier.name);
  } catch (erreur) {
    surErreur();
  }
}

function initialiserOuverture() {
  const bouton = document.getElementById('boutonOuvrir');
  const champ = document.getElementById('champFichier');

  bouton.addEventListener('click', () => champ.click());
  champ.addEventListener('change', () => {
    const fichier = champ.files[0];
    if (fichier) {
      ouvrirFichierChoisi(fichier);
    }
    champ.value = ''; // permet de rouvrir le même fichier
  });
}

// ---------- Démarrage ----------

initialiserLecteur();
initialiserOuverture();
