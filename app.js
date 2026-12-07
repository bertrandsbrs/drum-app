// Version : Lot B – 07/12/2026

let api = null;
let nomFichierCourant = '';
let batterieAffichee = false; // vrai si la partition affichée est une batterie
let lecteurPret = false; // vrai quand le son et le morceau sont prêts à jouer
let pisteBatterieCourante = null;
let nombreMesures = 0;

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

// ---------- Réglages mémorisés (localStorage) ----------

const CLE_REGLAGES = 'drumapp.reglages';
const REGLAGES_PAR_DEFAUT = { volumeMetronome: 80, metronomeActif: false };

// Renvoie l'objet des réglages (valeurs par défaut si rien n'est enregistré)
function lireReglages() {
  let enregistres = {};
  try {
    const texte = localStorage.getItem(CLE_REGLAGES);
    if (texte) {
      enregistres = JSON.parse(texte) || {};
    }
  } catch (erreur) {
    enregistres = {};
  }
  return Object.assign({}, REGLAGES_PAR_DEFAUT, enregistres);
}

function enregistrerReglage(cle, valeur) {
  try {
    const reglages = lireReglages();
    reglages[cle] = valeur;
    localStorage.setItem(CLE_REGLAGES, JSON.stringify(reglages));
  } catch (erreur) {
    // stockage indisponible : on continue sans mémoriser
  }
}

// ---------- Lecteur alphaTab ----------

function initialiserLecteur() {
  // alphaTab dessine dans #partition ; #zonePartition est l'élément qui défile
  const zone = document.getElementById('partition');
  const reglages = {
    core: { fontDirectory: 'lib/alphatab/font/' },
    display: { scale: 1 },
    player: {
      enablePlayer: true,
      soundFont: 'lib/alphatab/soundfont/sonivox.sf2',
      enableCursor: true,
      scrollElement: '#zonePartition',
      scrollMode: 'continuous'
    }
  };
  api = new alphaTab.AlphaTabApi(zone, reglages);

  api.scoreLoaded.on(surMorceauCharge);
  api.renderFinished.on(surAffichageTermine);
  api.error.on(surErreur);

  // Lecture
  api.soundFontLoad.on(surProgressionSon);
  api.soundFontLoaded.on(surSonCharge);
  api.playerReady.on(surLecteurPret);
  api.playerStateChanged.on(surEtatLecteur);
  api.playerPositionChanged.on(surPositionChangee);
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
  pisteBatterieCourante = pisteBatterie;
  nombreMesures = score.masterBars.length;
  construirePanneauMixage(score);
  afficherPositionMesure(1);
  if (!pisteBatterie) {
    batterieAffichee = false;
    majBoutonsLecture();
    definirChargement(false);
    definirPartitionVisible(false);
    afficherMessage('Aucune piste batterie dans ce fichier');
    return;
  }
  batterieAffichee = true;
  majBoutonsLecture();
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
  lecteurPret = false;
  majBoutonsLecture();
  masquerPositionMesure();
  viderPanneauMixage();
  definirPartitionVisible(false);
  definirChargement(false);
  afficherTitre('');
  afficherMessage('Impossible de lire ce fichier');
}

function chargerMorceau(arrayBuffer, nomFichier) {
  nomFichierCourant = nomFichier;
  batterieAffichee = false;
  lecteurPret = false;
  try {
    api.stop();
  } catch (erreur) {
    // rien à arrêter
  }
  majBoutonsLecture();
  afficherTitre(nomFichier);
  masquerMessage();
  definirChargement(true);
  try {
    api.load(new Uint8Array(arrayBuffer));
  } catch (erreur) {
    surErreur();
  }
}

// ---------- Lecture : boutons, curseur, position ----------

function majBoutonsLecture() {
  const actif = lecteurPret && batterieAffichee;
  document.getElementById('boutonLecture').disabled = !actif;
  document.getElementById('boutonStop').disabled = !actif;
  document.getElementById('boutonMixage').disabled = !batterieAffichee;
  if (!batterieAffichee) {
    fermerPanneaux();
  }
}

function surProgressionSon(evenement) {
  const etat = document.getElementById('etatSon');
  const pourcent = evenement.total > 0 ? Math.round((evenement.loaded / evenement.total) * 100) : 0;
  etat.textContent = 'Chargement du son… ' + pourcent + ' %';
  etat.hidden = false;
}

function surSonCharge() {
  document.getElementById('etatSon').hidden = true;
}

function surLecteurPret() {
  lecteurPret = true;
  majBoutonsLecture();
}

// Icône du bouton : pause pendant la lecture, triangle sinon
const ICONE_LECTURE = 'M8 5v14l11-7z';
const ICONE_PAUSE = 'M6 5h4v14H6zM14 5h4v14h-4z';

function surEtatLecteur(evenement) {
  const enLecture = evenement.state === alphaTab.synth.PlayerState.Playing;
  document.getElementById('iconeLecture').setAttribute('d', enLecture ? ICONE_PAUSE : ICONE_LECTURE);
  if (evenement.stopped) {
    afficherPositionMesure(1);
  }
}

// Met à jour « Mesure X / Y » à chaque déplacement (lecture ou toucher sur la partition)
function surPositionChangee(evenement) {
  const mesures = api.score ? api.score.masterBars : [];
  for (let i = 0; i < mesures.length; i++) {
    const debut = mesures[i].start;
    if (evenement.currentTick >= debut && evenement.currentTick < debut + mesures[i].calculateDuration()) {
      afficherPositionMesure(i + 1);
      return;
    }
  }
}

function afficherPositionMesure(numero) {
  const position = document.getElementById('positionMesure');
  position.textContent = 'Mesure ' + numero + ' / ' + nombreMesures;
  position.hidden = false;
}

function masquerPositionMesure() {
  document.getElementById('positionMesure').hidden = true;
}

function lectureOuPause() {
  api.playPause();
}

function arreterLecture() {
  api.stop();
}

// ---------- Panneaux (métronome, mixage) ----------

function fermerPanneaux() {
  document.getElementById('panneauMetronome').hidden = true;
  document.getElementById('panneauMixage').hidden = true;
}

// Ouvre le panneau demandé (et ferme l'autre) ; un second appui le referme
function basculerPanneau(idPanneau) {
  const panneau = document.getElementById(idPanneau);
  const aOuvrir = panneau.hidden;
  fermerPanneaux();
  panneau.hidden = !aOuvrir;
}

// ---------- Métronome ----------

function appliquerMetronome() {
  const reglages = lireReglages();
  const volume = reglages.metronomeActif ? reglages.volumeMetronome / 100 : 0;
  api.metronomeVolume = volume;
  const bouton = document.getElementById('boutonMetronome');
  bouton.setAttribute('aria-pressed', reglages.metronomeActif ? 'true' : 'false');
}

function basculerMetronome() {
  enregistrerReglage('metronomeActif', !lireReglages().metronomeActif);
  appliquerMetronome();
}

function changerVolumeMetronome(pourcent) {
  enregistrerReglage('volumeMetronome', pourcent);
  document.getElementById('valeurVolumeMetronome').textContent = pourcent + ' %';
  appliquerMetronome();
}

function initialiserMetronome() {
  const reglages = lireReglages();
  const curseur = document.getElementById('volumeMetronome');
  curseur.value = reglages.volumeMetronome;
  document.getElementById('valeurVolumeMetronome').textContent = reglages.volumeMetronome + ' %';
  appliquerMetronome();

  // 🔔 active / coupe le clic ; « ▾ » ouvre le réglage du volume
  document.getElementById('boutonMetronome').addEventListener('click', basculerMetronome);
  document.getElementById('boutonVolumeClic').addEventListener('click', () => basculerPanneau('panneauMetronome'));
  curseur.addEventListener('input', () => changerVolumeMetronome(Number(curseur.value)));
}

// ---------- Mixage ----------

function viderPanneauMixage() {
  document.getElementById('listePistes').textContent = '';
}

// Liste toutes les pistes (batterie en premier), tout est audible au départ
function construirePanneauMixage(score) {
  const liste = document.getElementById('listePistes');
  liste.textContent = '';
  const pistes = score.tracks.slice();
  const batterie = trouverPisteBatterie(score);
  if (batterie) {
    pistes.splice(pistes.indexOf(batterie), 1);
    pistes.unshift(batterie);
  }
  try {
    api.changeTrackMute(score.tracks, false);
  } catch (erreur) {
    // lecteur pas encore initialisé : rien à remettre
  }

  pistes.forEach((piste) => {
    const ligne = document.createElement('label');
    ligne.className = 'lignePiste';
    const nom = document.createElement('span');
    const estBatterie = piste === batterie;
    nom.textContent = (estBatterie ? '🥁 ' : '') + (piste.name || 'Piste ' + (piste.index + 1));
    const interrupteur = document.createElement('input');
    interrupteur.type = 'checkbox';
    interrupteur.checked = true;
    interrupteur.dataset.index = piste.index;
    interrupteur.dataset.batterie = estBatterie ? '1' : '0';
    interrupteur.setAttribute('aria-label', 'Son de la piste ' + nom.textContent);
    interrupteur.addEventListener('change', () => {
      api.changeTrackMute([piste], !interrupteur.checked);
    });
    ligne.append(nom, interrupteur);
    liste.append(ligne);
  });
}

// Applique « audible » ou « muet » selon une règle (piste → vrai si audible)
function appliquerMixage(regleAudible) {
  if (!api.score) {
    return;
  }
  document.querySelectorAll('#listePistes input').forEach((interrupteur) => {
    const piste = api.score.tracks[Number(interrupteur.dataset.index)];
    const audible = regleAudible(interrupteur.dataset.batterie === '1');
    interrupteur.checked = audible;
    api.changeTrackMute([piste], !audible);
  });
}

function initialiserMixage() {
  document.getElementById('boutonBatterieSeule').addEventListener('click', () => appliquerMixage((estBatterie) => estBatterie));
  document.getElementById('boutonToutSaufBatterie').addEventListener('click', () => appliquerMixage((estBatterie) => !estBatterie));
  document.getElementById('boutonToutAudible').addEventListener('click', () => appliquerMixage(() => true));
}

function initialiserCommandes() {
  document.getElementById('boutonLecture').addEventListener('click', lectureOuPause);
  document.getElementById('boutonStop').addEventListener('click', arreterLecture);
  document.getElementById('boutonMixage').addEventListener('click', () => basculerPanneau('panneauMixage'));
  initialiserMetronome();
  initialiserMixage();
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
initialiserCommandes();
