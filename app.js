// Version : Lot D – 07/12/2026

let api = null;
let nomFichierCourant = '';
let batterieAffichee = false; // vrai si la partition affichée est une batterie
let lecteurPret = false; // vrai quand le son et le morceau sont prêts à jouer
let pisteBatterieCourante = null;
let nombreMesures = 0;
let zoomActuel = 100; // en pourcentage (50 à 300)
let modeAffichageActuel = 'page'; // 'page' (vertical) ou 'horizontal'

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
const REGLAGES_PAR_DEFAUT = { zoom: 100, modeAffichage: 'page', volumeMetronome: 80, metronomeActif: false };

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
  zoomActuel = zoomValide(lireReglages().zoom);
  modeAffichageActuel = modeValide(lireReglages().modeAffichage);
  appliquerClasseMode();
  // alphaTab dessine dans #partition ; #zonePartition est l'élément qui défile
  const zone = document.getElementById('partition');
  const reglages = {
    core: { fontDirectory: 'lib/alphatab/font/' },
    display: { scale: zoomActuel / 100, layoutMode: layoutDuMode(modeAffichageActuel) },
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
  mettreAJourFicheCourante(titre || nomSansExtension(nomFichierCourant), artiste);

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
  appliquerDefilementApresZoom();
  recalerSurCurseurApresMode();
  if (!batterieAffichee) {
    return; // on garde le message « Aucune piste batterie »
  }
  definirChargement(false);
  masquerMessage();
}

function surErreur() {
  annulerImportCourant();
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

// ---------- Zoom ----------

const ZOOM_MIN = 50;
const ZOOM_MAX = 300;
const ZOOM_PAS = 10;

let centreZoom = null; // point fixe du zoom (px dans la zone) ; null = centre de la zone
let defilementApresZoom = null; // défilement à appliquer quand le nouveau rendu est fini

// Ramène une valeur de zoom à un multiple de 10 % entre 50 et 300 (100 si invalide)
function zoomValide(valeur) {
  const nombre = Number(valeur);
  if (!isFinite(nombre) || nombre <= 0) {
    return 100;
  }
  const arrondi = Math.round(nombre / ZOOM_PAS) * ZOOM_PAS;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, arrondi));
}

function afficherZoom() {
  document.getElementById('boutonZoomValeur').textContent = zoomActuel + ' %';
  document.getElementById('boutonZoomMoins').disabled = zoomActuel <= ZOOM_MIN;
  document.getElementById('boutonZoomPlus').disabled = zoomActuel >= ZOOM_MAX;
}

// Change le zoom sans arrêter la lecture ; garde au même endroit le point `centreZoom`
function changerZoom(nouveauZoom) {
  const ancienZoom = zoomActuel;
  zoomActuel = zoomValide(nouveauZoom);
  const centre = centreZoom;
  centreZoom = null;
  enregistrerReglage('zoom', zoomActuel);
  afficherZoom();
  if (zoomActuel === ancienZoom) {
    return;
  }

  // Défilement visé : le point choisi (par défaut le centre de la zone) reste sous le même pixel
  const zone = document.getElementById('zonePartition');
  const cx = centre ? centre.x : zone.clientWidth / 2;
  const cy = centre ? centre.y : zone.clientHeight / 2;
  const rapport = zoomActuel / ancienZoom;
  defilementApresZoom = {
    gauche: Math.max(0, (zone.scrollLeft + cx) * rapport - cx),
    haut: Math.max(0, (zone.scrollTop + cy) * rapport - cy)
  };

  api.settings.display.scale = zoomActuel / 100;
  api.updateSettings();
  if (batterieAffichee) {
    api.render();
  } else {
    defilementApresZoom = null;
  }
}

// Appelé à la fin du rendu : replace la partition là où l'œil la regardait
function appliquerDefilementApresZoom() {
  if (!defilementApresZoom) {
    return;
  }
  const zone = document.getElementById('zonePartition');
  zone.scrollLeft = defilementApresZoom.gauche;
  zone.scrollTop = defilementApresZoom.haut;
  defilementApresZoom = null;
}

function initialiserZoom() {
  afficherZoom();
  document.getElementById('boutonZoomMoins').addEventListener('click', () => changerZoom(zoomActuel - ZOOM_PAS));
  document.getElementById('boutonZoomPlus').addEventListener('click', () => changerZoom(zoomActuel + ZOOM_PAS));
  document.getElementById('boutonZoomValeur').addEventListener('click', () => changerZoom(100));
}

// ---------- Mode d'affichage : page verticale / ligne horizontale ----------

let recalageApresMode = false; // vrai : après le rendu, on ramène l'écran sur le curseur

function modeValide(mode) {
  return mode === 'horizontal' ? 'horizontal' : 'page';
}

function layoutDuMode(mode) {
  return mode === 'horizontal' ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page;
}

// Classe CSS qui règle le sens du défilement + texte du bouton
function appliquerClasseMode() {
  const zone = document.getElementById('zonePartition');
  const horizontal = modeAffichageActuel === 'horizontal';
  zone.classList.toggle('modeHorizontal', horizontal);
  zone.classList.toggle('modePage', !horizontal);
  const bouton = document.getElementById('boutonModeAffichage');
  bouton.textContent = horizontal ? 'Ligne' : 'Page';
  bouton.setAttribute('aria-label', horizontal
    ? "Mode ligne horizontale, toucher pour passer en page verticale"
    : "Mode page verticale, toucher pour passer en ligne horizontale");
}

function changerModeAffichage(mode) {
  const nouveauMode = modeValide(mode);
  if (nouveauMode === modeAffichageActuel) {
    return;
  }
  modeAffichageActuel = nouveauMode;
  enregistrerReglage('modeAffichage', nouveauMode);
  appliquerClasseMode();
  defilementApresZoom = null;

  const zone = document.getElementById('zonePartition');
  zone.scrollLeft = 0;
  zone.scrollTop = 0;
  api.settings.display.layoutMode = layoutDuMode(nouveauMode);
  api.updateSettings();
  if (batterieAffichee) {
    recalageApresMode = true;
    api.render();
  }
}

// Après le changement de mode : la mesure en cours reste à l'écran, même à l'arrêt
function recalerSurCurseurApresMode() {
  if (!recalageApresMode) {
    return;
  }
  recalageApresMode = false;
  try {
    api.scrollToCursor();
  } catch (erreur) {
    // pas de curseur affiché : on reste au début
  }
}

function initialiserModeAffichage() {
  document.getElementById('boutonModeAffichage').addEventListener('click', () => {
    changerModeAffichage(modeAffichageActuel === 'page' ? 'horizontal' : 'page');
  });
}

// ---------- Zoom au pincement ----------

let pincement = null; // geste en cours : { distanceDepart, zoomDepart, rapport, x, y }

function distanceEntreDoigts(touches) {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

function commencerPincement(evenement) {
  const zone = document.getElementById('zonePartition');
  const cadre = zone.getBoundingClientRect();
  const touches = evenement.touches;
  // milieu des deux doigts, en pixels dans la zone visible
  const x = (touches[0].clientX + touches[1].clientX) / 2 - cadre.left;
  const y = (touches[0].clientY + touches[1].clientY) / 2 - cadre.top;
  pincement = { distanceDepart: distanceEntreDoigts(touches), zoomDepart: zoomActuel, rapport: 1, x: x, y: y };
  const partition = document.getElementById('partition');
  partition.style.transformOrigin = (zone.scrollLeft + x) + 'px ' + (zone.scrollTop + y) + 'px';
  partition.classList.add('enPincement');
}

function bougerPincement(evenement) {
  if (!pincement || evenement.touches.length !== 2) {
    return;
  }
  evenement.preventDefault();
  const brut = (distanceEntreDoigts(evenement.touches) / pincement.distanceDepart) * pincement.zoomDepart;
  const zoomVise = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, brut));
  pincement.rapport = zoomVise / pincement.zoomDepart;
  document.getElementById('partition').style.transform = 'scale(' + pincement.rapport + ')';
}

// Au relâchement : on retire l'aperçu puis on applique le zoom arrondi à 10 %
function terminerPincement() {
  if (!pincement) {
    return;
  }
  const geste = pincement;
  pincement = null;
  const partition = document.getElementById('partition');
  partition.style.transform = '';
  partition.style.transformOrigin = '';
  partition.classList.remove('enPincement');
  const zoomFinal = zoomValide(geste.zoomDepart * geste.rapport);
  if (zoomFinal !== zoomActuel) {
    centreZoom = { x: geste.x, y: geste.y };
    changerZoom(zoomFinal);
  }
}

function initialiserPincement() {
  const zone = document.getElementById('zonePartition');
  zone.addEventListener('touchstart', (evenement) => {
    if (evenement.touches.length === 2) {
      commencerPincement(evenement);
    } else if (pincement) {
      terminerPincement(); // un 3e doigt arrive : on valide le geste
    }
  }, { passive: true });
  zone.addEventListener('touchmove', bougerPincement, { passive: false });
  const fin = (evenement) => {
    if (evenement.touches.length < 2) {
      terminerPincement();
    }
  };
  zone.addEventListener('touchend', fin);
  zone.addEventListener('touchcancel', fin);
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
  initialiserZoom();
  initialiserPincement();
  initialiserModeAffichage();
}

// ---------- Ouverture d'un fichier ----------

// « Importer » : enregistre le fichier dans la bibliothèque, puis l'ouvre
async function ouvrirFichierChoisi(fichier) {
  let contenu = null;
  idMorceauCourant = null;
  idImportEnCours = null;
  try {
    const morceau = await ajouterMorceau(fichier);
    idMorceauCourant = morceau.id;
    idImportEnCours = morceau.id;
    contenu = morceau.fichier;
  } catch (erreur) {
    afficherMessageBibliotheque('Morceau non enregistré dans la bibliothèque');
  }
  try {
    if (!contenu) {
      contenu = await fichier.arrayBuffer();
    }
    masquerBibliotheque();
    chargerMorceau(contenu, fichier.name);
  } catch (erreur) {
    masquerBibliotheque();
    surErreur();
  }
  rafraichirBibliotheque();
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

// ---------- Bibliothèque des morceaux ----------

let idMorceauCourant = null; // morceau de la bibliothèque actuellement ouvert
let idImportEnCours = null; // morceau qu'on vient d'importer et qui n'est pas encore chargé
let idEnConfirmation = null; // morceau dont on demande la confirmation de suppression
let minuteurMessageBibliotheque = null;

function afficherMessageBibliotheque(texte) {
  const message = document.getElementById('messageBibliotheque');
  message.textContent = texte;
  message.hidden = false;
  clearTimeout(minuteurMessageBibliotheque);
  minuteurMessageBibliotheque = setTimeout(() => {
    message.hidden = true;
  }, 5000);
}

function bibliothequeVisible() {
  return !document.getElementById('ecranBibliotheque').hidden;
}

function afficherBibliotheque() {
  fermerPanneaux();
  try {
    arreterLecture();
  } catch (erreur) {
    // rien à arrêter
  }
  idEnConfirmation = null;
  document.getElementById('boutonFermerBibliotheque').hidden = !batterieAffichee;
  document.getElementById('ecranBibliotheque').hidden = false;
  rafraichirBibliotheque();
}

function masquerBibliotheque() {
  document.getElementById('ecranBibliotheque').hidden = true;
}

// Dessine la liste des morceaux (titre + artiste, toucher = ouvrir, corbeille = supprimer)
async function rafraichirBibliotheque() {
  let morceaux = [];
  try {
    morceaux = await listerMorceaux();
  } catch (erreur) {
    afficherMessageBibliotheque('Bibliothèque indisponible sur ce navigateur');
  }
  const liste = document.getElementById('listeMorceaux');
  liste.textContent = '';
  document.getElementById('bibliothequeVide').hidden = morceaux.length > 0;

  morceaux.forEach((morceau) => {
    const ligne = document.createElement('li');
    ligne.className = 'morceau';
    ligne.dataset.id = morceau.id;
    if (morceau.id === idEnConfirmation) {
      const question = document.createElement('span');
      question.className = 'questionSuppression';
      question.textContent = 'Supprimer « ' + morceau.titre + ' » ?';
      const oui = document.createElement('button');
      oui.type = 'button';
      oui.className = 'confirmerSuppression';
      oui.textContent = 'Supprimer';
      oui.addEventListener('click', () => supprimerMorceauConfirme(morceau.id));
      const non = document.createElement('button');
      non.type = 'button';
      non.className = 'refuserSuppression';
      non.textContent = 'Annuler';
      non.addEventListener('click', () => {
        idEnConfirmation = null;
        rafraichirBibliotheque();
      });
      ligne.append(question, oui, non);
    } else {
      const ouvrir = document.createElement('button');
      ouvrir.type = 'button';
      ouvrir.className = 'ouvrirMorceau';
      const titre = document.createElement('span');
      titre.className = 'titreMorceauListe';
      titre.textContent = morceau.titre;
      ouvrir.append(titre);
      if (morceau.artiste) {
        const artiste = document.createElement('span');
        artiste.className = 'artisteMorceauListe';
        artiste.textContent = morceau.artiste;
        ouvrir.append(artiste);
      }
      ouvrir.addEventListener('click', () => ouvrirMorceauBibliotheque(morceau.id));
      const supprimer = document.createElement('button');
      supprimer.type = 'button';
      supprimer.className = 'supprimerMorceau';
      supprimer.setAttribute('aria-label', 'Supprimer ' + morceau.titre);
      supprimer.textContent = '🗑';
      supprimer.addEventListener('click', () => {
        idEnConfirmation = morceau.id;
        rafraichirBibliotheque();
      });
      ligne.append(ouvrir, supprimer);
    }
    liste.append(ligne);
  });
}

async function ouvrirMorceauBibliotheque(id) {
  try {
    const morceau = await lireMorceau(id);
    if (!morceau) {
      await rafraichirBibliotheque();
      return;
    }
    idMorceauCourant = id;
    idImportEnCours = null;
    masquerBibliotheque();
    chargerMorceau(morceau.fichier, morceau.nomFichier);
  } catch (erreur) {
    afficherMessageBibliotheque('Impossible de lire ce morceau');
  }
}

async function supprimerMorceauConfirme(id) {
  idEnConfirmation = null;
  try {
    await supprimerMorceau(id);
    if (idMorceauCourant === id) {
      idMorceauCourant = null;
    }
  } catch (erreur) {
    afficherMessageBibliotheque('Suppression impossible');
  }
  rafraichirBibliotheque();
}

// Après chargement : titre et artiste lus dans la partition sont reportés dans la fiche
function mettreAJourFicheCourante(titre, artiste) {
  idImportEnCours = null;
  if (!idMorceauCourant) {
    return;
  }
  // alphaTab renvoie parfois des espaces insécables : on les remplace par de simples espaces
  const propre = (texte) => texte.replace(/\s+/g, ' ').trim();
  mettreAJourMorceau(idMorceauCourant, propre(titre), propre(artiste))
    .then(rafraichirBibliotheque)
    .catch(() => {});
}

// Fichier illisible juste après un import : on ne le garde pas dans la bibliothèque
function annulerImportCourant() {
  if (!idImportEnCours) {
    return;
  }
  const id = idImportEnCours;
  idImportEnCours = null;
  if (idMorceauCourant === id) {
    idMorceauCourant = null;
  }
  supprimerMorceau(id).then(rafraichirBibliotheque).catch(() => {});
}

function initialiserBibliotheque() {
  // Stockage persistant : évite que le navigateur efface les morceaux
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  document.getElementById('boutonBibliotheque').addEventListener('click', () => {
    if (bibliothequeVisible() && batterieAffichee) {
      masquerBibliotheque();
    } else {
      afficherBibliotheque();
    }
  });
  document.getElementById('boutonFermerBibliotheque').addEventListener('click', masquerBibliotheque);
  afficherBibliotheque(); // écran de départ
}

// ---------- Hors connexion (service worker) ----------

// Petit bandeau en bas de l'écran : « Nouvelle version disponible – Recharger »
function afficherBandeauMiseAJour(travailleur) {
  if (document.getElementById('bandeauMiseAJour')) {
    return;
  }
  const bandeau = document.createElement('div');
  bandeau.id = 'bandeauMiseAJour';
  bandeau.setAttribute('role', 'status');
  bandeau.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:5000;display:flex;align-items:center;'
    + 'justify-content:space-between;gap:12px;padding:8px 14px;background:#1c1c1e;color:#ffffff;font-weight:600';
  const texte = document.createElement('span');
  texte.textContent = 'Nouvelle version disponible';
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.textContent = 'Recharger';
  bouton.style.cssText = 'min-width:44px;min-height:44px;padding:0 14px;font:inherit;font-weight:600;color:#ffffff;'
    + 'background:#0a63c9;border:none;border-radius:8px;cursor:pointer';
  bouton.addEventListener('click', () => travailleur.postMessage({ type: 'PASSER_A_LA_VERSION' }));
  bandeau.append(texte, bouton);
  document.body.append(bandeau);
}

function enregistrerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    return;
  }
  const etaitControle = !!navigator.serviceWorker.controller;
  let rechargementEnCours = false;
  // La nouvelle version a pris la main : on recharge (pas à la toute première installation)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (etaitControle && !rechargementEnCours) {
      rechargementEnCours = true;
      window.location.reload();
    }
  });
  navigator.serviceWorker.register('sw.js').then((enregistrement) => {
    if (enregistrement.waiting && navigator.serviceWorker.controller) {
      afficherBandeauMiseAJour(enregistrement.waiting);
    }
    enregistrement.addEventListener('updatefound', () => {
      const nouveau = enregistrement.installing;
      nouveau.addEventListener('statechange', () => {
        if (nouveau.state === 'installed' && navigator.serviceWorker.controller) {
          afficherBandeauMiseAJour(nouveau);
        }
      });
    });
    // App restée ouverte longtemps : on cherche une nouvelle version au retour
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        enregistrement.update().catch(() => {});
      }
    });
  }).catch(() => {
    // pas de service worker : l'app marche quand même, avec le réseau
  });
}

// ---------- Démarrage ----------

enregistrerServiceWorker();
initialiserLecteur();
initialiserOuverture();
initialiserCommandes();
initialiserBibliotheque();
