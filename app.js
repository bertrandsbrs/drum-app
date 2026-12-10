// Version : Lot V – 10/12/2026

let api = null;
let nomFichierCourant = '';
let partitionAffichee = false; // vrai si une partition est affichée (quelle que soit la piste)
let pisteAffichee = null; // piste alphaTab dessinée
let notationChoisie = 'fichier'; // 'fichier' | 'partition' | 'tablature' | 'lesdeux'
let affichageMemorise = null; // { piste, notation, vue, zoom, modeAffichage } lus dans la fiche du morceau à ouvrir
let vueAOuvrir = false; // vrai tant que la vue d'ouverture du morceau (Structure ou partition) n'est pas appliquée
let titreCourant = ''; // titre (et artiste) du morceau ouvert
let noteCourante = ''; // note perso du morceau ouvert ('' = aucune)
let recalageApresPiste = false; // vrai : après le rendu, on ramène l'écran sur le curseur
let lecteurPret = false; // vrai quand le son et le morceau sont prêts à jouer
let pisteBatterieCourante = null;
let nombreMesures = 0;
let zoomActuel = 100; // en pourcentage (30 à 300)
let modeAffichageActuel = 'page'; // 'page' (vertical) ou 'horizontal'
let lectureEnCours = false; // vrai pendant la lecture (pas en pause ni à l'arrêt)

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

// Cache la partition (utile pour ne pas laisser l'ancienne après un fichier illisible)
function definirPartitionVisible(visible) {
  document.getElementById('zonePartition').classList.toggle('cachee', !visible);
}

function afficherTitre(texte) {
  document.getElementById('titreMorceau').textContent = texte;
  document.getElementById('titreBarre').textContent = texte;
}

// ---------- Réglages mémorisés (localStorage) ----------

const CLE_REGLAGES = 'drumapp.reglages';
const REGLAGES_PAR_DEFAUT = { zoom: 100, modeAffichage: 'page', volumeMetronome: 80, metronomeActif: false, decalageCompteMs: 0, sensibiliteCompte: 50, vibrationCompte: true, playlistEnCours: null, decompteMesures: 1, progressionTemps: false, boucleSurTuiles: false };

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
    display: {
      scale: zoomActuel / 100,
      layoutMode: layoutDuMode(modeAffichageActuel),
      // Marges réduites (par défaut [35, 35]) pour voir plus de portées
      padding: [14, 6], // 14 : les numéros de mesure à 3 chiffres ne sont pas rognés
      systemPaddingTop: 4,
      systemPaddingBottom: 4
    },
    // Pas d'en-tête dans la partition : le titre et l'artiste sont dans le menu
    notation: {
      elements: {
        scoreTitle: false,
        scoreSubTitle: false,
        scoreArtist: false,
        scoreAlbum: false,
        scoreWords: false,
        scoreMusic: false,
        scoreWordsAndMusic: false,
        scoreCopyright: false
      }
    },
    player: {
      enablePlayer: true,
      soundFont: 'lib/alphatab/soundfont/sonivox.sf2',
      enableCursor: true,
      scrollElement: '#zonePartition',
      scrollMode: 'continuous',
      // Seule la boucle de l'app (appui long) fixe la plage de lecture : un toucher ou un glissé ne la change pas
      enablePlaybackRangeSelection: false
    }
  };
  api = new alphaTab.AlphaTabApi(zone, reglages);

  api.scoreLoaded.on(surMorceauCharge);
  api.renderFinished.on(surAffichageTermine);
  // Les positions des mesures ne sont à jour qu'à cet instant (pas à renderFinished)
  api.postRenderFinished.on(surPositionsMesuresPretes);
  api.error.on(surErreur);

  // Lecture
  api.soundFontLoad.on(surProgressionSon);
  api.soundFontLoaded.on(surSonCharge);
  api.playerReady.on(surLecteurPret);
  api.playerStateChanged.on(surEtatLecteur);
  api.playerPositionChanged.on(surPositionChangee);
  api.playerPositionChanged.on(suivreDepartCompte);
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
  changerTempo(100); // chaque morceau repart à 100 %
  // Titre et artiste, sinon nom du fichier
  const titre = (score.title || '').trim();
  const artiste = (score.artist || '').trim();
  titreCourant = titre && artiste ? titre + ' – ' + artiste : titre || nomFichierCourant;
  afficherTitre(titreCourant);
  mettreAJourFicheCourante(titre || nomSansExtension(nomFichierCourant), artiste);

  const pisteBatterie = trouverPisteBatterie(score);
  pisteBatterieCourante = pisteBatterie;
  nombreMesures = score.masterBars.length;
  construirePanneauMixage(score);
  afficherPositionMesure(1);
  if (score.tracks.length === 0) {
    partitionAffichee = false;
    majBoutonsLecture();
    definirChargement(false);
    definirPartitionVisible(false);
    afficherMessage('Aucune piste dans ce fichier');
    return;
  }
  // Piste et notation mémorisées avec le morceau, sinon batterie, sinon 1re piste
  const memorise = affichageMemorise || {};
  pisteAffichee = score.tracks[memorise.piste] || pisteBatterie || score.tracks[0];
  notationChoisie = notationValide(memorise.notation);
  partitionAffichee = true;
  majBoutonsLecture();
  definirPartitionVisible(true);
  dessinerPisteAffichee();
}

function surAffichageTermine() {
  appliquerDefilementApresZoom();
  recalerSurCurseurApresMode();
  if (lectureEnCours) {
    recalerSurCurseur(150); // zoom ou rotation pendant la lecture : la mesure en cours reste visible
  }
  if (!partitionAffichee) {
    return; // on garde le message d'erreur
  }
  definirChargement(false);
  masquerMessage();
}

function surPositionsMesuresPretes() {
  controlerAjustement();
  controlerAjustementEcran();
  if (partitionAffichee) {
    dessinerSections();
    rafraichirPastilleSuivant();
    construireStructure(); // fin de chargement, de changement de piste ou de zoom : grille à jour
    if (vueAOuvrir) {
      // Première mise en page du morceau : on ouvre sur la vue mémorisée (une seule fois)
      vueAOuvrir = false;
      if (vueVoulueALOuverture()) {
        afficherStructure(true);
        afficherPositionMesure(dernierePosition.index + 1);
      }
    }
  }
  if (recalageApresPiste) {
    recalageApresPiste = false;
    recalerSurCurseur(100); // nouvelle piste ou notation : la mesure en cours reste à l'écran
  }
}

function surErreur() {
  quitterEditionSections();
  definirSections([]);
  effacerDessinSections();
  annulerImportCourant();
  partitionAffichee = false;
  pisteAffichee = null;
  lecteurPret = false;
  majBoutonsLecture();
  masquerPositionMesure();
  viderPanneauMixage();
  definirPartitionVisible(false);
  definirChargement(false);
  afficherTitre('');
  afficherMessage('Impossible de lire ce fichier');
}

// Vue d'ouverture : celle mémorisée dans la fiche ; absente = Structure si le morceau a des sections, sinon partition.
// Un fichier ouvert hors bibliothèque s'ouvre toujours sur la partition.
function vueVoulueALOuverture() {
  if (!idMorceauCourant || titreSeulAffiche()) {
    return false;
  }
  const vue = (affichageMemorise || {}).vue;
  if (vue === 'structure' || vue === 'partition') {
    return vue === 'structure';
  }
  return lireSections().length > 0;
}

function chargerMorceau(arrayBuffer, nomFichier) {
  ajustement = null;
  ajustementEcran = null;
  vueAOuvrir = true;
  nomFichierCourant = nomFichier;
  partitionAffichee = false;
  pisteAffichee = null;
  recalageApresPiste = false;
  lecteurPret = false;
  annulerCompteEnCours();
  retirerBoucle();
  retablirTempoOrigine();
  quitterEditionSections();
  rangPosition = -1;
  afficherStructure(false); // un nouveau morceau s'ouvre toujours sur la partition
  majPositionStructure(0);
  definirSections([]);
  effacerDessinSections();
  definirNoteCourante('');
  try {
    api.stop();
  } catch (erreur) {
    // rien à arrêter
  }
  majBoutonsLecture();
  afficherTitre(nomFichier);
  masquerMessage();
  definirChargement(true);
  appliquerZoomEtModeMemorises(); // avant le chargement : un seul rendu, au bon zoom
  try {
    api.load(new Uint8Array(arrayBuffer));
  } catch (erreur) {
    surErreur();
  }
}

// ---------- Lecture : boutons, curseur, position ----------

function majBoutonsLecture() {
  // Pendant l'édition des sections, la lecture et le compte sont indisponibles
  const actif = lecteurPret && partitionAffichee && !editionSectionsActive() && !titreSeulAffiche();
  // Les sections sont rangées avec le morceau : il faut une fiche dans la bibliothèque
  document.getElementById('boutonSections').disabled = !(partitionAffichee && idMorceauCourant);
  document.getElementById('boutonNote').disabled = document.getElementById('boutonSections').disabled;
  document.getElementById('boutonLecture').disabled = !actif;
  document.getElementById('boutonStop').disabled = !actif;
  document.getElementById('boutonCompte').disabled = !actif;
  document.getElementById('boutonReglagesCompte').disabled = !actif;
  if (!actif) {
    annulerCompteEnCours();
  }
  majBoutonModifierStructure();
  majBandeauBoucle(); // caché pendant l'édition des sections
  document.getElementById('boutonMixage').disabled = !partitionAffichee;
  document.getElementById('boutonZoomAjuster').disabled = !partitionAffichee || titreSeulAffiche();
  document.getElementById('boutonAjusterEcran').disabled = document.getElementById('boutonZoomAjuster').disabled;
  document.getElementById('boutonVueStructure').disabled = !partitionAffichee || editionSectionsActive() || titreSeulAffiche();
  // Ajouter à une playlist : il faut un morceau de la bibliothèque ouvert
  document.getElementById('boutonAjouterPlaylist').disabled = !(partitionAffichee && idMorceauCourant);
  if (!partitionAffichee) {
    afficherStructure(false);
  }
  document.getElementById('boutonPistes').disabled = !(partitionAffichee && choixAffichagePossible());
  if (!partitionAffichee) {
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
  if (partitionAffichee) {
    construireStructure(); // la table des temps (reprises) est sûrement prête : la grille suit l'ordre joué
    rafraichirPastilleSuivant();
  }
}

// Icône du bouton : pause pendant la lecture, triangle sinon
const ICONE_LECTURE = 'M8 5v14l11-7z';
const ICONE_PAUSE = 'M6 5h4v14H6zM14 5h4v14h-4z';

function surEtatLecteur(evenement) {
  const enLecture = evenement.state === alphaTab.synth.PlayerState.Playing;
  lectureEnCours = enLecture;
  document.getElementById('iconeLecture').setAttribute('d', enLecture ? ICONE_PAUSE : ICONE_LECTURE);
  if (evenement.stopped) {
    afficherRetourStop();
    if (tempoCompteActif) {
      vitesseAReinitialiser = true; // tempo compté gardé jusqu'au prochain lancement normal
    }
    recalerSurCurseur(150); // l'écran revient sur la nouvelle position
  }
  if (!enLecture) {
    mesureDepart = null;
  }
  document.getElementById('iconePastille').setAttribute('d', enLecture ? ICONE_PAUSE : ICONE_LECTURE);
  if (enLecture) {
    marquerElementJoue(); // playlist : l'élément passe à « joué »
    entrerPleinEcran();
  } else {
    sortirPleinEcran();
  }
}

// Après un Stop : on affiche la mesure où revient la lecture
// (départ du compte, sinon début de la boucle, sinon mesure 1)
function afficherRetourStop() {
  let rang = 0;
  if (rangRetourStop >= 0) {
    rang = rangRetourStop;
  } else if (boucle) {
    rang = boucle.rangDebut;
  }
  rangRetourStop = -1;
  const mesure = rang > 0 ? listeMesuresJouees()[rang] : null;
  const index = mesure ? mesure.index : 0;
  afficherPositionMesure(index + 1, mesure ? rang : undefined);
  majSectionsAuRang(index, 0, rang);
  if (mesure) {
    majPositionStructureAuRang(rang);
  } else {
    majPositionStructure(0);
  }
  majAvanceeStructure(0);
  majSuivantPlaylist(index);
}

// ----- Ticks de lecture et mesures écrites (reprises) -----
// alphaTab compte le temps JOUÉ : une mesure répétée (reprise, D.S.) occupe deux fois sa place dans la lecture.
// `masterBar.start` est la position ÉCRITE, qui ne convient pas pour comparer ou donner un tick de lecture.
// On passe par la table des temps d'alphaTab (api.tickCache), avec l'ancien calcul en secours.

let pistesDuMorceauCache = { score: null, pistes: null };

function pistesDuMorceau() {
  if (pistesDuMorceauCache.score !== api.score) {
    pistesDuMorceauCache = { score: api.score, pistes: new Set(api.score.tracks.map((piste) => piste.index)) };
  }
  return pistesDuMorceauCache.pistes;
}

// Mesure jouée au tick de lecture donné : { index, fraction } (index de la mesure écrite, fraction de 0 à 1), ou null
function mesureAuTick(tick) {
  if (!api || !api.score) {
    return null;
  }
  try {
    if (api.tickCache) {
      const resultat = api.tickCache.findBeat(pistesDuMorceau(), tick);
      const passage = resultat && resultat.masterBar;
      if (passage && passage.masterBar && passage.end > passage.start) {
        const fraction = (tick - passage.start) / (passage.end - passage.start);
        return { index: passage.masterBar.index, fraction: Math.min(1, Math.max(0, fraction)) };
      }
    }
  } catch (erreur) {
    // table des temps indisponible : on retombe sur la position écrite
  }
  const mesures = api.score.masterBars;
  for (let i = 0; i < mesures.length; i++) {
    const duree = mesures[i].calculateDuration();
    if (tick >= mesures[i].start && tick < mesures[i].start + duree) {
      return { index: i, fraction: (tick - mesures[i].start) / duree };
    }
  }
  return null;
}

// Passage de lecture de la mesure `index` (le 1er si elle est répétée) : { debut, fin } en ticks de lecture
function passageDeLaMesure(index) {
  const mesure = api.score.masterBars[index];
  try {
    if (api.tickCache) {
      const passage = api.tickCache.getMasterBar(mesure);
      if (passage && passage.end > passage.start) {
        return { debut: passage.start, fin: passage.end };
      }
    }
  } catch (erreur) {
    // secours ci-dessous
  }
  return { debut: mesure.start, fin: mesure.start + mesure.calculateDuration() };
}

// Tick de lecture du début de la mesure `index` (1er passage)
function tickDeLaMesure(index) {
  return passageDeLaMesure(index).debut;
}

// Mesures JOUÉES, dans l'ordre de lecture (reprises dépliées) : [{ index, debut, fin }]
// (`index` = mesure écrite, `debut` / `fin` = ticks de lecture). Source : la table des temps d'alphaTab
// (`api.tickCache.masterBars`) ; secours : une entrée par mesure écrite. Mise en cache quand elle vient de la table.
let mesuresJoueesCache = { score: null, liste: null };

function listeMesuresJouees() {
  if (!api || !api.score) {
    return [];
  }
  if (mesuresJoueesCache.score === api.score && mesuresJoueesCache.liste) {
    return mesuresJoueesCache.liste;
  }
  try {
    const table = api.tickCache && api.tickCache.masterBars;
    if (table && table.length) {
      const liste = table.map((passage) => ({ index: passage.masterBar.index, debut: passage.start, fin: passage.end }));
      mesuresJoueesCache = { score: api.score, liste: liste };
      return liste;
    }
  } catch (erreur) {
    // table des temps indisponible : on retombe sur les mesures écrites
  }
  return api.score.masterBars.map((mesure, i) => ({ index: i, debut: mesure.start, fin: mesure.start + mesure.calculateDuration() }));
}

// Rang (dans listeMesuresJouees) de la mesure jouée au tick de lecture donné, ou -1
function rangJoueAuTick(tick) {
  const liste = listeMesuresJouees();
  let bas = 0;
  let haut = liste.length - 1;
  while (bas <= haut) {
    const milieu = (bas + haut) >> 1;
    if (tick < liste[milieu].debut) {
      haut = milieu - 1;
    } else if (tick >= liste[milieu].fin) {
      bas = milieu + 1;
    } else {
      return milieu;
    }
  }
  return -1;
}

// ----- Prochaine section dans l'ordre joué (reprises, D.S. / coda), limitée à la boucle s'il y en a une -----

let rangPosition = -1; // rang joué de la position affichée (-1 si inconnu)

// { section, dans }, { boucle: true, dans } (rien d'autre avant le retour au début de la boucle) ou null.
// `index` : mesure écrite en cours, pour le secours en ordre écrit quand le rang est inconnu.
function prochaineSectionJouee(rang, index) {
  const liste = listeMesuresJouees();
  if (!liste[rang]) {
    return prochaineSection(index === undefined ? dernierePosition.index : index);
  }
  let fin = liste.length - 1;
  if (boucle) {
    rang = Math.min(boucle.rangFin, Math.max(boucle.rangDebut, rang)); // alphaTab peut déborder d'un instant
    fin = boucle.rangFin;
  }
  const courante = sectionALaMesure(liste[rang].index);
  for (let r = rang + 1; r <= fin; r++) {
    const section = sectionALaMesure(liste[r].index);
    if (section && (!courante || section.debut !== courante.debut)) {
      return { section: section, dans: r - rang };
    }
  }
  return boucle ? { boucle: true, dans: boucle.rangFin - rang + 1 } : null;
}

// Plan du morceau et pastille ; `rang` : passage connu, sinon celui du tick de lecture
function majSectionsAuRang(index, fraction, rang) {
  rangPosition = rang >= 0 ? rang : rangJoueAuTick(api.tickPosition);
  const suite = prochaineSectionJouee(rangPosition, index);
  majPositionSections(index, fraction, suite);
  annoncerSection(suite);
}

// Met à jour « Mesure X / Y » à chaque déplacement (lecture ou toucher sur la partition)
function surPositionChangee(evenement) {
  const position = mesureAuTick(evenement.currentTick);
  if (!position) {
    return;
  }
  const i = position.index;
  const rang = rangJoueAuTick(evenement.currentTick);
  afficherPositionMesure(i + 1, rang >= 0 ? rang : undefined);
  majSectionsAuRang(i, position.fraction, rang);
  if (rang >= 0) {
    majPositionStructureAuRang(rang);
  } else {
    majPositionStructure(i);
  }
  majAvanceeStructure(position.fraction);
  majSuivantPlaylist(i);
  majTempoPanneau();
}

// Vue Structure, mesure dans une section : « Refrain 2 · 3/8 » (position dans la section) ; sinon « M 27/80 »
// En vue Structure, la position est celle de la tuile dans sa rangée (rang joué : « Couplet · 6/8 » au 2e passage)
const LARGEUR_NOMS_COMPLETS_PX = 600; // même seuil que la mise en page de #zoneInfos (style.css)
let dernierAffichageMesure = null; // arguments du dernier affichage (refait à la rotation)

function afficherPositionMesure(numero, rang) {
  dernierAffichageMesure = { numero: numero, rang: rang };
  const position = document.getElementById('positionMesure');
  let info = null;
  if (structureVisible()) {
    info = infoRangeeStructure(rang === undefined ? rangPourMesureStructure(numero - 1) : rang);
  }
  // Barre étroite : nom abrégé ; la pastille garde toujours le nom complet
  const texte = (nom) => info && info.section
    ? nom(info.section) + ' · ' + info.position + '/' + info.total
    : 'M ' + numero + '/' + nombreMesures;
  position.textContent = texte(window.innerWidth < LARGEUR_NOMS_COMPLETS_PX ? nomAbrege : nomAffiche);
  position.hidden = false;
  document.getElementById('pastilleMesure').textContent = texte(nomAffiche);
}

function masquerPositionMesure() {
  document.getElementById('positionMesure').hidden = true;
}

function lectureOuPause() {
  if (decompteEnCours) {
    annulerCompteEnCours(); // ▶ pendant le décompte : on annule, rien ne part
    return;
  }
  annulerCompteEnCours();
  fermerCalibrage();
  arreterTestMicro();
  // Lancement normal après un Stop : on revient au tempo choisi
  if (vitesseAReinitialiser && !lectureEnCours) {
    retablirTempoOrigine();
  }
  if (lectureEnCours) {
    api.playPause();
    return;
  }
  let rang = rangJoueAuTick(api.tickPosition);
  if (boucle && (rang < boucle.rangDebut || rang > boucle.rangFin)) {
    rang = boucle.rangDebut;
    allerAuRang(rang);
  }
  const mesure = listeMesuresJouees()[rang];
  const mesures = decompteChoisi();
  if (mesures > 0 && lancerDecompte(mesure ? mesure.index : indexMesureALaPosition(api.tickPosition), mesures)) {
    return;
  }
  api.playPause();
}

function arreterLecture() {
  annulerCompteEnCours();
  fermerCalibrage();
  arreterTestMicro();
  rangRetourStop = tempoCompteActif ? rangDepartCompte : -1; // lu par afficherRetourStop
  api.stop();
  // Après un départ au compte, Stop ramène à la mesure de départ
  if (tempoCompteActif && api.score && api.score.masterBars[mesureDepartCompte]) {
    vitesseAReinitialiser = true;
    const passage = listeMesuresJouees()[rangDepartCompte]; // le passage d'où le compte est parti
    api.tickPosition = passage ? passage.debut : tickDeLaMesure(mesureDepartCompte);
  }
}

// ---------- Départ au compte des baguettes ----------

const DELAI_DEMARRAGE_DEFAUT_MS = 30; // estimation avant la première mesure (affinée à chaque départ)
const TICKS_PAR_NOIRE = 960; // résolution d'alphaTab

let ecouteCompteActive = false; // vrai pendant l'écoute du micro
let lancementCompte = null; // départ programmé : { minuteur, annule }
let mesureDepartCompte = 0; // index de la mesure de départ (0 = mesure 1)
let rangDepartCompte = -1; // rang joué de départ (le bon passage d'une reprise), -1 si inconnu
let rangRetourStop = -1; // Stop après un départ au compte : rang à réafficher
let tempoCompteActif = false; // vrai : la vitesse de lecture est imposée par le compte
let vitesseAReinitialiser = false; // vrai : le prochain appui sur Lecture revient au tempo du fichier
// Délai mesuré entre play() et le premier son traité, gardé d'une session à l'autre (0 à 999 ms)
const delaiMemorise = lireReglages().delaiDemarrageMs;
let delaiDemarrageMesure = Number.isFinite(delaiMemorise) && delaiMemorise >= 0 && delaiMemorise <= 999;
let delaiDemarrageMs = delaiDemarrageMesure ? delaiMemorise : DELAI_DEMARRAGE_DEFAUT_MS;
let mesureDepart = null; // mesure en cours du vrai départ (voir suivreDepartCompte)

// Contexte audio d'alphaTab (null s'il n'existe pas encore)
function contexteSonLecteur() {
  try {
    return (api.player && api.player.output && api.player.output.context) || null;
  } catch (erreur) {
    return null;
  }
}

// Réveille le son d'alphaTab pendant l'appui (évite d'attendre ce réveil au moment du départ)
function activerSonLecteur() {
  try {
    api.player.output.activate();
  } catch (erreur) {
    // le son se réveillera au lancement
  }
}

// Retard entre le son calculé et le son entendu (latence de base + latence de sortie)
function latenceSortieMs() {
  const contexte = contexteSonLecteur();
  if (!contexte) {
    return 0;
  }
  const base = typeof contexte.baseLatency === 'number' ? contexte.baseLatency : 0;
  const sortie = typeof contexte.outputLatency === 'number' ? contexte.outputLatency : 0;
  return (base + sortie) * 1000;
}

// Retard aller-retour mesuré par le calibrage (null s'il n'a jamais été fait)
function latenceCalibreeMs() {
  const valeur = lireReglages().latenceAllerRetourMs;
  return Number.isFinite(valeur) ? valeur : null;
}

// Estimation grossière du retard du micro (utilisée tant que le calibrage n'est pas fait)
function estimerLatenceEntreeMs() {
  const contexte = contexteSonLecteur();
  const tampon = contexte && typeof contexte.baseLatency === 'number' ? contexte.baseLatency * 1000 : 10;
  return Math.min(60, Math.max(5, tampon + 10));
}

function indexMesureALaPosition(tick) {
  const position = mesureAuTick(tick);
  return position ? position.index : 0;
}

// Tempo du fichier (noires par minute) au début de la mesure `index`, changements de tempo précédents compris
function tempoALaMesure(score, index) {
  let tempo = score.tempo;
  const mesures = score.masterBars;
  for (let i = 0; i <= index && i < mesures.length; i++) {
    const automatisations = mesures[i].tempoAutomations || [];
    automatisations.forEach((automatisation) => {
      if (i < index || automatisation.ratioPosition <= 0) {
        tempo = automatisation.value;
      }
    });
  }
  return tempo > 0 ? tempo : 120;
}

// Lance `action` à l'instant voulu (horloge performance.now) : minuteur grossier, puis attente fine
function programmerAuMoment(instant, action) {
  const tache = { minuteur: null, annule: false, fait: false };
  const attendre = () => {
    if (tache.annule) {
      return;
    }
    const reste = instant - performance.now();
    if (reste > 25) {
      tache.minuteur = setTimeout(attendre, reste - 20);
      return;
    }
    while (performance.now() < instant) {
      // attente fine (au plus ~25 ms)
    }
    tache.fait = true;
    action();
  };
  attendre();
  return tache;
}

// ----- Bandeau d'écoute et affichage du tempo -----

function allumerVoyants(nombre) {
  document.querySelectorAll('#bandeauCompte .voyant').forEach((voyant, index) => {
    voyant.classList.toggle('allume', index < nombre);
  });
}

let minuteursDepartVisuel = []; // voyant vert puis fermeture du bandeau

function texteBandeauCompte(texte) {
  document.querySelector('#bandeauCompte .texteCompte').textContent = texte;
}

function afficherBandeauCompte(visible) {
  minuteursDepartVisuel.forEach(clearTimeout);
  minuteursDepartVisuel = [];
  document.getElementById('bandeauCompte').hidden = !visible;
  document.getElementById('boutonCompte').setAttribute('aria-pressed', visible ? 'true' : 'false');
  document.getElementById('boutonAnnulerCompte').hidden = false;
  document.querySelectorAll('#bandeauCompte .voyant').forEach((voyant) => voyant.classList.remove('depart'));
  if (visible) {
    allumerVoyants(0);
    texteBandeauCompte('Ouverture du micro…');
  }
}

// Au moment où le 1er temps s'entend : 4e voyant vert, vibration, puis fermeture du bandeau
function signalerDepart(instant) {
  minuteursDepartVisuel.push(setTimeout(() => {
    const voyants = document.querySelectorAll('#bandeauCompte .voyant');
    voyants[voyants.length - 1].classList.add('depart');
    texteBandeauCompte('C\u2019est parti !');
    document.getElementById('boutonAnnulerCompte').hidden = true;
    document.getElementById('boutonCompte').setAttribute('aria-pressed', 'false');
    if (lireReglages().vibrationCompte && navigator.vibrate) {
      navigator.vibrate(60);
    }
    minuteursDepartVisuel.push(setTimeout(() => afficherBandeauCompte(false), 700));
  }, Math.max(0, instant - performance.now())));
}

function afficherTempoCompte(tempo) {
  const etiquette = document.getElementById('tempoCompte');
  etiquette.textContent = '♩ = ' + tempo;
  etiquette.hidden = false;
  document.getElementById('ecartCompte').hidden = true;
  document.getElementById('boutonTempoOrigine').hidden = false;
  majAffichageTempo();
}

// Quitte le tempo compté : retour au tempo du fichier, au pourcentage choisi (panneau Répétition)
function retablirTempoOrigine() {
  tempoCompteActif = false;
  vitesseAReinitialiser = false;
  mesureDepart = null;
  try {
    api.playbackSpeed = tempoChoisi / 100;
  } catch (erreur) {
    // lecteur pas encore prêt
  }
  document.getElementById('tempoCompte').hidden = true;
  document.getElementById('ecartCompte').hidden = true;
  document.getElementById('boutonTempoOrigine').hidden = true;
  majAffichageTempo();
}

// ----- Messages du compte (non bloquants) -----

const MESSAGES_COMPTE = {
  'delai': 'Aucun compte entendu',
  'micro-refuse': 'Autorise le micro dans les réglages de Chrome pour utiliser le compte',
  'micro-indisponible': 'Micro indisponible'
};
let minuteurMessageCompte = null;

function masquerMessageCompte() {
  clearTimeout(minuteurMessageCompte);
  document.getElementById('messageCompteBarre').hidden = true;
  const message = document.getElementById('messageCompte');
  if (message) {
    message.remove();
  }
}

function afficherMessageCompte(texte) {
  masquerMessageCompte();
  montrerBarre();
  const barre = document.getElementById('messageCompteBarre');
  const long = texte === MESSAGES_COMPTE['micro-refuse']; // trop long pour la barre
  barre.textContent = long ? 'Micro refusé' : texte;
  barre.hidden = false;
  minuteurMessageCompte = setTimeout(masquerMessageCompte, 6000);
  if (!long) {
    return;
  }
  const message = document.createElement('div');
  message.id = 'messageCompte';
  message.setAttribute('role', 'status');
  message.textContent = texte;
  message.addEventListener('click', masquerMessageCompte);
  document.getElementById('conteneur').append(message);
}

// ----- Écoute -----

// Bouton baguettes : lance l'écoute, ou l'annule si elle est en cours
function attendreCompte() {
  if (ecouteCompteActive || lancementCompte || decompteEnCours) {
    annulerCompteEnCours();
    return;
  }
  if (!lecteurPret || !partitionAffichee || !api.score) {
    return;
  }
  fermerPanneaux();
  masquerMessageCompte();
  if (lectureEnCours) {
    api.pause(); // la position reste là où on en était
  }
  // Jamais calibré : on le propose une fois (on peut passer)
  if (latenceCalibreeMs() === null && !calibragePasse) {
    ouvrirCalibrage(true);
    return;
  }
  mesureDepartCompte = indexMesureALaPosition(api.tickPosition);
  rangDepartCompte = rangJoueAuTick(api.tickPosition);
  if (boucle && (rangDepartCompte < boucle.rangDebut || rangDepartCompte > boucle.rangFin)) {
    rangDepartCompte = boucle.rangDebut; // curseur hors de la boucle : départ au début de la boucle
    mesureDepartCompte = listeMesuresJouees()[rangDepartCompte].index;
    allerAuRang(rangDepartCompte);
  }
  activerSonLecteur();
  ecouteCompteActive = true;
  afficherBandeauCompte(true);
  const calibree = latenceCalibreeMs();
  let microPret = false;
  demarrerEcouteCompte({
    sensibilite: sensibiliteCompte(),
    delaiMaxMs: 20000,
    // Calibré : on retire tout l'aller-retour (la sortie n'est alors plus retirée au lancement)
    latenceEntreeMs: calibree !== null ? calibree : estimerLatenceEntreeMs()
  }, {
    surNiveau: () => {
      if (!microPret) {
        microPret = true;
        texteBandeauCompte('Compte 4 coups…');
      }
    },
    surCoup: (numero) => allumerVoyants(numero),
    surCompteValide: lancerAuCompte,
    surAbandon: surAbandonCompte
  });
}

function surAbandonCompte(raison) {
  ecouteCompteActive = false;
  afficherBandeauCompte(false);
  if (MESSAGES_COMPTE[raison]) {
    afficherMessageCompte(MESSAGES_COMPTE[raison]);
  }
}

// Annule l'écoute ou le départ programmé (sans toucher à la lecture)
function annulerCompteEnCours() {
  annulerDecompte();
  if (lancementCompte) {
    lancementCompte.annule = true;
    clearTimeout(lancementCompte.minuteur);
    lancementCompte = null;
    afficherBandeauCompte(false);
    retablirTempoOrigine();
  }
  if (minuteursDepartVisuel.length) {
    afficherBandeauCompte(false);
  }
  if (ecouteCompteActive) {
    arreterEcouteCompte(); // rappelle surAbandonCompte('annule')
  }
}

// Compte validé (micro déjà fermé) : départ sur le « 1 » qui suit le 4e coup, au tempo compté
function lancerAuCompte(resultat) {
  ecouteCompteActive = false;
  allumerVoyants(4);
  if (!api.score || !lecteurPret || !partitionAffichee) {
    afficherBandeauCompte(false);
    return;
  }
  const mesures = api.score.masterBars;
  const passageJoue = listeMesuresJouees()[rangDepartCompte] || null;
  const index = passageJoue ? passageJoue.index : Math.min(mesureDepartCompte, mesures.length - 1);
  const tempoFichier = tempoALaMesure(api.score, index);
  const vitesse = Math.min(8, Math.max(0.125, resultat.tempoBpm / tempoFichier)); // limites d'alphaTab
  api.playbackSpeed = vitesse;
  const passageDepart = passageJoue
    ? { debut: passageJoue.debut, fin: passageJoue.fin }
    : passageDeLaMesure(index);
  api.tickPosition = passageDepart.debut;
  tempoCompteActif = true;
  vitesseAReinitialiser = false;
  afficherTempoCompte(Math.round(tempoFichier * vitesse));

  const decalageReglage = Number(lireReglages().decalageCompteMs) || 0;
  const calibree = latenceCalibreeMs() !== null;
  // Calibré : la latence de sortie est déjà comprise dans l'instant du dernier coup
  const sortie = calibree ? 0 : latenceSortieMs();
  const retardEcoute = calibree ? latenceSortieMs() : 0; // pour le voyant vert et la vibration
  const cible = resultat.instantDernierCoup + resultat.intervalleMs; // instant visé pour le 1er temps
  const prevu = { cible: cible, sortie: sortie, decalageReglage: decalageReglage, delaiUtilise: delaiDemarrageMs };
  const tache = programmerAuMoment(cible - sortie - delaiDemarrageMs - decalageReglage, () => {
    lancementCompte = null;
    const appel = performance.now();
    api.play();
    signalerDepart(prevu.cible - prevu.decalageReglage + retardEcoute);
    mesureDepart = {
      appel: appel,
      cible: prevu.cible - prevu.decalageReglage,
      sortie: prevu.sortie,
      delaiUtilise: prevu.delaiUtilise,
      tickDepart: passageDepart.debut,
      tickFin: passageDepart.fin,
      msParNoire: 60000 / (tempoFichier * vitesse),
      debut: null,
      nombre: 0
    };
  });
  lancementCompte = tache.fait ? null : tache; // déjà parti si l'instant était dépassé
}

// ----- Mesure du vrai départ (affine le délai de démarrage d'alphaTab) -----

// alphaTab annonce la position au fil des échantillons joués : on en déduit l'instant du premier son
function suivreDepartCompte(evenement) {
  const suivi = mesureDepart;
  if (!suivi) {
    return;
  }
  const maintenant = performance.now();
  if (maintenant - suivi.appel > 1500 || evenement.currentTick >= suivi.tickFin) {
    terminerMesureDepart();
    return;
  }
  if (evenement.currentTick <= suivi.tickDepart) {
    return; // pas encore parti
  }
  const ecoule = ((evenement.currentTick - suivi.tickDepart) / TICKS_PAR_NOIRE) * suivi.msParNoire;
  const debut = maintenant - ecoule;
  if (suivi.debut === null || debut < suivi.debut) {
    suivi.debut = debut;
  }
  suivi.nombre++;
}

function terminerMesureDepart() {
  const suivi = mesureDepart;
  mesureDepart = null;
  if (!suivi || suivi.nombre < 2) {
    return;
  }
  const delai = Math.max(0, suivi.debut - suivi.appel); // la mesure peut tomber ~1 ms avant l'appel
  if (delai < 1000) {
    delaiDemarrageMs = delaiDemarrageMesure ? (delaiDemarrageMs + delai) / 2 : delai;
    delaiDemarrageMesure = true;
    enregistrerReglage('delaiDemarrageMs', Math.min(999, Math.round(delaiDemarrageMs)));
  }
  const ecart = Math.round(suivi.debut + suivi.sortie - suivi.cible); // > 0 : parti en retard
  const etiquette = document.getElementById('ecartCompte');
  etiquette.textContent = 'départ ' + (ecart >= 0 ? '+' : '') + ecart + ' ms';
  etiquette.hidden = false;
  console.info('Départ au compte : écart ' + ecart + ' ms, délai de démarrage alphaTab ' + Math.round(delai)
    + ' ms (prévu ' + Math.round(suivi.delaiUtilise) + ' ms), latence de sortie ' + Math.round(suivi.sortie) + ' ms');
}

function sensibiliteCompte() {
  const valeur = Number(lireReglages().sensibiliteCompte);
  return Number.isFinite(valeur) ? valeur : 50;
}

// ----- Calibrage : aller-retour haut-parleur + micro -----

const CLICS_CALIBRAGE = 8;
const INTERVALLE_CALIBRAGE_MS = 600; // 100 BPM
const SENSIBILITE_CALIBRAGE = 40; // peu sensible : les baguettes sont proches, le clic de l'app doit être ignoré

let calibrage = null; // mesure en cours : { minuteurs, sons, contexte, ecoute }
let calibragePasse = false; // vrai : « Passer » touché, on ne repropose pas pendant cette session
let calibrageAvantCompte = false; // vrai : écran ouvert par le bouton baguettes
let contexteDeSecours = null; // seulement si le contexte audio d'alphaTab est inaccessible

function texteCalibrage(texte) {
  document.getElementById('etatCalibrage').textContent = texte;
}

function ouvrirCalibrage(avantCompte) {
  annulerCompteEnCours();
  fermerPanneaux();
  calibrageAvantCompte = avantCompte;
  const actuel = latenceCalibreeMs();
  texteCalibrage(actuel === null ? '' : 'Valeur actuelle : ' + actuel + ' ms');
  document.getElementById('boutonCommencerCalibrage').textContent = actuel === null ? 'Commencer' : 'Recommencer';
  document.getElementById('boutonCommencerCalibrage').disabled = false;
  document.getElementById('boutonPasserCalibrage').textContent = avantCompte ? 'Passer' : 'Fermer';
  document.getElementById('ecranCalibrage').hidden = false;
}

// Coupe les clics, les minuteurs et le micro
function arreterCalibrage() {
  const mesure = calibrage;
  if (!mesure) {
    return;
  }
  calibrage = null;
  mesure.minuteurs.forEach(clearTimeout);
  mesure.sons.forEach((son) => {
    try {
      son.stop();
      son.disconnect();
    } catch (erreur) {
      // déjà arrêté
    }
  });
  if (mesure.ecoute) {
    arreterEcouteCompte();
  }
}

function fermerCalibrage() {
  arreterCalibrage();
  document.getElementById('ecranCalibrage').hidden = true;
}

function finirCalibrage(texte) {
  arreterCalibrage();
  texteCalibrage(texte);
  const bouton = document.getElementById('boutonCommencerCalibrage');
  bouton.textContent = 'Recommencer';
  bouton.disabled = false;
}

// Temps d'un contexte audio (s) → horloge performance.now() (même calcul que compte.js)
function instantDuContexte(contexte, temps) {
  const repere = contexte.getOutputTimestamp ? contexte.getOutputTimestamp() : null;
  if (repere && repere.performanceTime > 0 && repere.contextTime > 0) {
    return repere.performanceTime + (temps - repere.contextTime - (contexte.outputLatency || 0)) * 1000;
  }
  return performance.now() - (contexte.currentTime - temps) * 1000;
}

// Clic grave à attaque douce : audible, mais le détecteur (au-dessus de 1,5 kHz) ne le prend pas pour une baguette
function programmerClic(contexte, temps) {
  const son = contexte.createOscillator();
  const volume = contexte.createGain();
  son.frequency.value = 440;
  volume.gain.setValueAtTime(0, temps);
  volume.gain.linearRampToValueAtTime(0.35, temps + 0.01);
  volume.gain.setValueAtTime(0.35, temps + 0.05);
  volume.gain.linearRampToValueAtTime(0, temps + 0.08);
  son.connect(volume);
  volume.connect(contexte.destination);
  son.start(temps);
  son.stop(temps + 0.09);
  return son;
}

async function commencerCalibrage() {
  arreterCalibrage();
  const mesure = { minuteurs: [], sons: [], contexte: null, ecoute: false };
  calibrage = mesure;
  document.getElementById('boutonCommencerCalibrage').disabled = true;
  texteCalibrage('Préparation…');

  // Les clics passent par la même sortie que la partition
  activerSonLecteur();
  let contexte = contexteSonLecteur();
  if (!contexte) {
    contexteDeSecours = contexteDeSecours || new AudioContext({ latencyHint: 'interactive' });
    contexte = contexteDeSecours;
  }
  mesure.contexte = contexte;

  // Autorisation du micro obtenue avant les clics (micro refermé aussitôt)
  try {
    await contexte.resume();
    const flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    flux.getTracks().forEach((piste) => piste.stop());
  } catch (erreur) {
    if (calibrage === mesure) {
      const refuse = erreur && (erreur.name === 'NotAllowedError' || erreur.name === 'SecurityError');
      finirCalibrage(MESSAGES_COMPTE[refuse ? 'micro-refuse' : 'micro-indisponible']);
    }
    return;
  }
  if (calibrage !== mesure) {
    return; // écran fermé entre-temps
  }

  const premier = contexte.currentTime + 1;
  for (let i = 0; i < CLICS_CALIBRAGE; i++) {
    const temps = premier + (i * INTERVALLE_CALIBRAGE_MS) / 1000;
    mesure.sons.push(programmerClic(contexte, temps));
    mesure.minuteurs.push(setTimeout(() => {
      const reconnus = mesure.coups ? ' – coups : ' + mesure.coups + ' / 4' : '';
      mesure.numeroClic = i + 1;
      texteCalibrage((i < 2 ? 'Écoute… ' : 'Tape ! ') + (i + 1) + ' / ' + CLICS_CALIBRAGE + reconnus);
    }, 1000 + i * INTERVALLE_CALIBRAGE_MS));
  }
  // Écoute ouverte juste après le 2e clic : les 2 premiers coups ne comptent pas
  mesure.minuteurs.push(setTimeout(() => ecouterCalibrage(mesure, premier), 1000 + INTERVALLE_CALIBRAGE_MS + 150));
}

function ecouterCalibrage(mesure, premier) {
  mesure.ecoute = true;
  demarrerEcouteCompte({
    sensibilite: SENSIBILITE_CALIBRAGE,
    delaiMaxMs: (CLICS_CALIBRAGE - 2) * INTERVALLE_CALIBRAGE_MS + 800,
    latenceEntreeMs: 0 // on veut l'instant brut
  }, {
    surCoup: (numero) => {
      mesure.coups = numero;
      texteCalibrage('Tape ! ' + mesure.numeroClic + ' / ' + CLICS_CALIBRAGE + ' – coups : ' + numero + ' / 4');
    },
    surCompteValide: (resultat) => {
      mesure.ecoute = false;
      if (calibrage !== mesure) {
        return;
      }
      enregistrerCalibrage(resultat, instantDuContexte(mesure.contexte, premier));
    },
    surAbandon: (raison) => {
      mesure.ecoute = false;
      if (calibrage !== mesure) {
        return;
      }
      finirCalibrage(raison === 'delai' || raison === 'annule'
        ? '4 coups réguliers non reconnus. Tape plus fort, près du téléphone.'
        : MESSAGES_COMPTE[raison]);
    }
  });
}

// Écart moyen entre les 4 coups entendus et les clics joués
function enregistrerCalibrage(resultat, instantPremierClic) {
  const periode = INTERVALLE_CALIBRAGE_MS;
  if (Math.abs(resultat.intervalleMs - periode) > periode * 0.05) {
    finirCalibrage('Coups pas calés sur les clics. Recommence.');
    return;
  }
  // Moyenne des 4 coups (compte.js donne le 4e instant ajusté : moyenne + 1,5 intervalle)
  const moyenne = resultat.instantDernierCoup - 1.5 * resultat.intervalleMs;
  // Peu importe lesquels des clics 3 à 8 ont été suivis : le reste de la division par la période donne le retard
  let ecart = (moyenne - 1.5 * periode - instantPremierClic) % periode;
  ecart = (ecart + periode) % periode;
  if (ecart > periode * 0.75) {
    ecart -= periode; // plage admise : un peu en avance jusqu'à 450 ms de retard
  }
  if (ecart < -60) {
    finirCalibrage('Mesure incohérente. Tape bien en même temps que les clics.');
    return;
  }
  const valeur = Math.max(0, Math.round(ecart));
  enregistrerReglage('latenceAllerRetourMs', valeur);
  finirCalibrage('Retard mesuré : ' + valeur + ' ms');
  document.getElementById('boutonPasserCalibrage').textContent = 'Fermer';
  calibrageAvantCompte = false;
}

// « Passer » (avant un compte : on enchaîne sur l'écoute) ou « Fermer »
function passerCalibrage() {
  const enchainer = calibrageAvantCompte;
  calibrageAvantCompte = false;
  fermerCalibrage();
  if (enchainer) {
    calibragePasse = true;
    attendreCompte();
  }
}

// ----- Panneau de réglages et test du micro -----

const DUREE_TEST_MICRO_MS = 60000;
const DECALAGE_MAX_MS = 150;
const DECALAGE_PAS_MS = 5;

let testMicro = null; // test en cours (objet unique : ignore les rappels d'un ancien test)

function arreterTestMicro() {
  if (!testMicro) {
    return;
  }
  testMicro = null;
  arreterEcouteCompte();
  viderVumetre();
}

function viderVumetre() {
  document.getElementById('niveauVumetre').style.width = '0';
  document.getElementById('seuilVumetre').hidden = true;
}

function texteTestMicro(texte) {
  document.getElementById('etatTestMicro').textContent = texte;
}

// Écoute « à blanc » : vumètre + seuil, et indique si 4 coups seraient reconnus (rien ne démarre)
function demarrerTestMicro(message) {
  arreterTestMicro();
  const test = { fin: performance.now() + DUREE_TEST_MICRO_MS };
  testMicro = test;
  document.getElementById('boutonRelancerMicro').hidden = true;
  texteTestMicro(message || 'Trait rouge = seuil. Le bruit doit rester à sa gauche.');
  ecouterTest(test);
}

function ecouterTest(test) {
  demarrerEcouteCompte({
    sensibilite: sensibiliteCompte(),
    delaiMaxMs: Math.max(1000, test.fin - performance.now())
  }, {
    surNiveau: (niveau, seuil) => {
      if (testMicro !== test) {
        return;
      }
      document.getElementById('niveauVumetre').style.width = (niveau * 100) + '%';
      const trait = document.getElementById('seuilVumetre');
      trait.style.left = 'calc(' + (seuil * 100) + '% - 1px)';
      trait.hidden = false;
    },
    surCoup: (numero) => {
      // le « Compte reconnu » reste lisible 2,5 s
      if (testMicro === test && performance.now() > (test.reconnuJusqua || 0)) {
        texteTestMicro('Coups entendus : ' + numero + ' / 4');
      }
    },
    surCompteValide: (resultat) => {
      if (testMicro !== test) {
        return;
      }
      test.reconnuJusqua = performance.now() + 2500;
      texteTestMicro('✔ Compte reconnu à ' + Math.round(resultat.tempoBpm) + ' BPM');
      if (performance.now() < test.fin - 1000) {
        ecouterTest(test);
      } else {
        terminerTestMicro('');
      }
    },
    surAbandon: (raison) => {
      if (testMicro === test) {
        terminerTestMicro(raison === 'delai' ? 'Micro coupé.' : MESSAGES_COMPTE[raison] || '');
      }
    }
  });
}

function terminerTestMicro(texte) {
  testMicro = null;
  viderVumetre();
  if (texte) {
    texteTestMicro(texte);
  }
  document.getElementById('boutonRelancerMicro').hidden = false;
}

function afficherDecalage() {
  const decalage = Number(lireReglages().decalageCompteMs) || 0;
  let texte = 'aucune correction';
  if (decalage !== 0) {
    texte = 'départ ' + Math.abs(decalage) + ' ms plus ' + (decalage > 0 ? 'tôt' : 'tard');
  }
  document.getElementById('valeurDecalage').textContent = texte;
  document.getElementById('boutonPartTropTot').disabled = decalage <= -DECALAGE_MAX_MS;
  document.getElementById('boutonPartTropTard').disabled = decalage >= DECALAGE_MAX_MS;
}

// decalageCompteMs positif = la partition part plus tôt
function changerDecalage(pas) {
  const actuel = Number(lireReglages().decalageCompteMs) || 0;
  enregistrerReglage('decalageCompteMs', Math.min(DECALAGE_MAX_MS, Math.max(-DECALAGE_MAX_MS, actuel + pas)));
  afficherDecalage();
}

function basculerReglagesCompte() {
  annulerCompteEnCours();
  masquerMessageCompte();
  basculerPanneau('panneauCompte');
  if (document.getElementById('panneauCompte').hidden) {
    return;
  }
  if (lectureEnCours) {
    api.pause(); // le micro n'écoute pas pendant la lecture
  }
  document.getElementById('sensibiliteCompte').value = sensibiliteCompte();
  document.getElementById('valeurSensibilite').textContent = sensibiliteCompte();
  document.getElementById('vibrationCompte').checked = !!lireReglages().vibrationCompte;
  const latence = latenceCalibreeMs();
  document.getElementById('valeurCalibrage').textContent = latence === null
    ? 'Calibrage jamais fait'
    : 'Retard calibré : ' + latence + ' ms';
  afficherDecalage();
  demarrerTestMicro();
}

function initialiserCompte() {
  document.getElementById('boutonCompte').addEventListener('click', attendreCompte);
  document.getElementById('boutonAnnulerCompte').addEventListener('click', annulerCompteEnCours);
  document.getElementById('boutonTempoOrigine').addEventListener('click', retablirTempoOrigine);

  document.getElementById('boutonCommencerCalibrage').addEventListener('click', commencerCalibrage);
  document.getElementById('boutonPasserCalibrage').addEventListener('click', passerCalibrage);

  document.getElementById('boutonReglagesCompte').addEventListener('click', basculerReglagesCompte);
  const curseur = document.getElementById('sensibiliteCompte');
  curseur.addEventListener('input', () => {
    document.getElementById('valeurSensibilite').textContent = curseur.value;
    enregistrerReglage('sensibiliteCompte', Number(curseur.value));
  });
  curseur.addEventListener('change', () => demarrerTestMicro()); // le micro repart avec la nouvelle valeur
  document.getElementById('boutonRelancerMicro').addEventListener('click', () => demarrerTestMicro());
  document.getElementById('boutonPartTropTot').addEventListener('click', () => changerDecalage(-DECALAGE_PAS_MS));
  document.getElementById('boutonPartTropTard').addEventListener('click', () => changerDecalage(DECALAGE_PAS_MS));
  document.getElementById('vibrationCompte').addEventListener('change', (evenement) => {
    enregistrerReglage('vibrationCompte', evenement.target.checked);
  });
  document.getElementById('boutonRefaireCalibrage').addEventListener('click', () => {
    if (lectureEnCours) {
      api.pause();
    }
    ouvrirCalibrage(false);
  });

  // App en arrière-plan : le micro est coupé et rien ne démarre tout seul
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      annulerCompteEnCours();
      if (testMicro || calibrage) {
        fermerPanneaux();
      }
    }
  });
}

// ---------- Répétition : tempo ralenti ----------

const TEMPO_MIN = 25;
const TEMPO_MAX = 150;
const TEMPO_PAS = 5;

let tempoChoisi = 100; // en pourcentage ; non enregistré (100 % à chaque morceau)

function changerTempo(pourcent) {
  const arrondi = Math.round(Number(pourcent) / TEMPO_PAS) * TEMPO_PAS;
  tempoChoisi = Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, arrondi || 100));
  if (!tempoCompteActif) { // sinon le tempo compté reste ; le choix s'applique au retour
    try {
      api.playbackSpeed = tempoChoisi / 100;
    } catch (erreur) {
      // lecteur pas encore prêt
    }
  }
  majAffichageTempo();
}

// « Tempo : 75 % · ♩ = 90 » dans le panneau (rien à faire s'il est fermé)
function majTempoPanneau() {
  if (document.getElementById('panneauRepetition').hidden) {
    return;
  }
  let texte = 'Tempo : ' + tempoChoisi + ' %';
  if (api && api.score && partitionAffichee) {
    const tempo = tempoALaMesure(api.score, dernierePosition.index);
    texte += ' · ♩ = ' + Math.round((tempo * tempoChoisi) / 100);
  }
  const libelle = document.getElementById('libelleTempo');
  if (libelle.textContent !== texte) {
    libelle.textContent = texte;
  }
}

// Panneau et barre : « 75 % » seulement si le tempo diffère de 100 % et que le tempo compté n'est pas affiché
function majAffichageTempo() {
  const etiquette = document.getElementById('tempoRepetition');
  etiquette.textContent = tempoChoisi + ' %';
  etiquette.hidden = tempoChoisi === 100 || !document.getElementById('tempoCompte').hidden;
  document.getElementById('curseurTempo').value = tempoChoisi;
  document.getElementById('boutonTempoMoins').disabled = tempoChoisi <= TEMPO_MIN;
  document.getElementById('boutonTempoPlus').disabled = tempoChoisi >= TEMPO_MAX;
  majTempoPanneau();
}

// ---------- Répétition : décompte avant la lecture ----------

let decompteEnCours = null; // { sons, minuteurs, depart }

function decompteChoisi() {
  const valeur = Number(lireReglages().decompteMesures);
  return valeur === 0 || valeur === 2 ? valeur : 1;
}

function afficherChoixDecompte() {
  const choisi = decompteChoisi();
  document.querySelectorAll('#choixDecompte button').forEach((bouton) => {
    bouton.setAttribute('aria-pressed', Number(bouton.dataset.mesures) === choisi ? 'true' : 'false');
  });
}

// Clic du décompte : le 1er temps de chaque mesure est plus aigu et plus fort
function programmerClicDecompte(contexte, temps, fort) {
  const son = contexte.createOscillator();
  const volume = contexte.createGain();
  son.frequency.value = fort ? 1600 : 1000;
  volume.gain.setValueAtTime(0, temps);
  volume.gain.linearRampToValueAtTime(fort ? 0.6 : 0.35, temps + 0.003);
  volume.gain.exponentialRampToValueAtTime(0.001, temps + 0.06);
  son.connect(volume);
  volume.connect(contexte.destination);
  son.start(temps);
  son.stop(temps + 0.07);
  return son;
}

// Joue `mesuresDeClic` mesures de clics puis lance la lecture. Faux si le son n'est pas disponible.
// Temps comptés en noires (comme le compte des baguettes : approximatif en 6/8).
function lancerDecompte(index, mesuresDeClic) {
  activerSonLecteur();
  const contexte = contexteSonLecteur();
  if (!contexte || !api.score || !api.score.masterBars[index]) {
    return false;
  }
  fermerPanneaux();
  masquerMessageCompte();
  const decompte = { sons: [], minuteurs: [], depart: null };
  decompteEnCours = decompte;
  afficherBandeauCompte(true);
  document.getElementById('boutonCompte').setAttribute('aria-pressed', 'false');
  texteBandeauCompte('Décompte…');

  const programmer = () => {
    if (decompteEnCours !== decompte) {
      return; // annulé pendant le réveil du son
    }
    const parMesure = api.score.masterBars[index].timeSignatureNumerator || 4;
    const duree = 60 / (tempoALaMesure(api.score, index) * api.playbackSpeed); // secondes par temps
    const total = parMesure * mesuresDeClic;
    const premier = contexte.currentTime + 0.15;
    const sortie = latenceSortieMs();
    // Instant (horloge performance.now) où un son programmé à `temps` s'entend
    const entendu = (temps) => performance.now() + (temps - contexte.currentTime) * 1000 + sortie;
    for (let i = 0; i < total; i++) {
      const temps = premier + i * duree;
      const dansMesure = i % parMesure;
      decompte.sons.push(programmerClicDecompte(contexte, temps, dansMesure === 0));
      decompte.minuteurs.push(setTimeout(() => allumerVoyants(Math.min(4, dansMesure + 1)),
        Math.max(0, entendu(temps) - performance.now())));
    }
    // La musique tombe un temps après le dernier clic
    const cible = entendu(premier + total * duree);
    decompte.depart = programmerAuMoment(cible - sortie - delaiDemarrageMs, () => {
      decompteEnCours = null;
      decompte.minuteurs.forEach(clearTimeout);
      afficherBandeauCompte(false);
      api.play();
    });
  };

  if (contexte.state === 'running') {
    programmer();
  } else {
    contexte.resume().then(programmer, () => {
      annulerDecompte();
      api.play();
    });
  }
  return true;
}

// Coupe les clics et ferme le bandeau, sans lancer la lecture
function annulerDecompte() {
  const decompte = decompteEnCours;
  if (!decompte) {
    return;
  }
  decompteEnCours = null;
  decompte.minuteurs.forEach(clearTimeout);
  if (decompte.depart) {
    decompte.depart.annule = true;
    clearTimeout(decompte.depart.minuteur);
  }
  decompte.sons.forEach((son) => {
    try {
      son.stop();
      son.disconnect();
    } catch (erreur) {
      // déjà arrêté
    }
  });
  afficherBandeauCompte(false);
}

// ---------- Répétition : boucle ----------
// Rangs = positions dans listeMesuresJouees() (rangFin inclus). La boucle n'est pas enregistrée.

let boucle = null; // { rangDebut, rangFin, section }
let choixBoucle = null; // rang de début choisi par un 1er appui long, en attente de la fin
let tempsSurligne = null; // 1er temps surligné sur la partition (sert à effacer le surlignage)

function poserBoucle(rangDebut, rangFin, section) {
  if (rangFin < rangDebut) {
    [rangDebut, rangFin] = [rangFin, rangDebut];
  }
  const liste = listeMesuresJouees();
  if (!lecteurPret || !partitionAffichee || !liste[rangDebut] || !liste[rangFin]) {
    return;
  }
  retirerBoucle();
  annulerCompteEnCours();
  boucle = { rangDebut: rangDebut, rangFin: rangFin, section: section || null };
  api.playbackRange = { startTick: liste[rangDebut].debut, endTick: liste[rangFin].fin }; // place aussi au début
  api.isLooping = true;
  allerAuRang(rangDebut);
  surlignerBoucle();
  majBoucle();
}

// Retire la boucle (ou annule le choix en cours) ; une lecture en cours continue
function retirerBoucle() {
  if (boucle) {
    try {
      api.playbackRange = null;
      api.isLooping = false;
    } catch (erreur) {
      // lecteur pas encore prêt
    }
  }
  boucle = null;
  choixBoucle = null;
  effacerSurlignageBoucle();
  majBoucle();
  rafraichirPastilleSuivant();
}

// 1er appui long = début, 2e = fin
function choisirBorneBoucle(rang) {
  if (!lecteurPret || !partitionAffichee || rang < 0) {
    return;
  }
  if (choixBoucle !== null) {
    poserBoucle(choixBoucle, rang, null);
    return;
  }
  retirerBoucle();
  annulerCompteEnCours();
  choixBoucle = rang;
  majBoucle();
}

function majBoucle() {
  marquerBoucleStructure(boucle, choixBoucle);
  majBandeauBoucle();
}

function majBandeauBoucle() {
  const bandeau = document.getElementById('bandeauBoucle');
  let texte = '';
  if (choixBoucle !== null) {
    texte = '🔁 Choisis la fin…';
  } else if (boucle) {
    const liste = listeMesuresJouees();
    const debut = liste[boucle.rangDebut].index + 1;
    const fin = liste[boucle.rangFin].index + 1;
    const numeros = debut === fin ? 'n° ' + debut : 'n° ' + debut + ' à ' + fin;
    texte = '🔁 ' + (boucle.section ? nomAffiche(boucle.section) + ' (' + numeros + ')' : numeros);
  }
  document.getElementById('texteBoucle').textContent = texte;
  // Option « Boucle sur les tuiles » : la boucle posée se voit sur les tuiles, le ✕ passe dans la barre du bas
  const surTuiles = !!boucle && optionActive('boucleSurTuiles');
  bandeau.hidden = !texte || editionSectionsActive() || surTuiles;
  document.getElementById('boutonBoucleBarre').hidden = !surTuiles || editionSectionsActive();
}

// Surlignage sur la partition (mesures écrites) ; rien si la fin précède le début dans l'ordre écrit
function surlignerBoucle() {
  const liste = listeMesuresJouees();
  const debut = liste[boucle.rangDebut].index;
  const fin = liste[boucle.rangFin].index;
  if (fin < debut || !pisteAffichee) {
    return;
  }
  try {
    const mesures = pisteAffichee.staves[0].bars;
    const premiers = mesures[debut].voices[0].beats;
    const derniers = mesures[fin].voices[0].beats;
    tempsSurligne = premiers[0];
    api.highlightPlaybackRange(premiers[0], derniers[derniers.length - 1]);
  } catch (erreur) {
    // pas de surlignage : le bandeau suffit
  }
}

function effacerSurlignageBoucle() {
  if (!tempsSurligne) {
    return;
  }
  try {
    // Même temps au début et à la fin : plus rien de surligné, même après un nouveau rendu
    api.highlightPlaybackRange(tempsSurligne, tempsSurligne);
  } catch (erreur) {
    // rien à effacer
  }
  tempsSurligne = null;
}

// Appui long sur la partition : la mesure sous le doigt, à sa 1re occurrence jouée
function appuiLongPartition(x, y) {
  if (!partitionAffichee) {
    return;
  }
  // Le relâchement du doigt ne doit pas déplacer le curseur (rétabli au prochain toucher)
  api.settings.player.enableSeekToClick = false;
  const cadre = document.getElementById('partition').getBoundingClientRect();
  const index = mesureAuPoint(x - cadre.left, y - cadre.top);
  if (index === null) {
    return;
  }
  choisirBorneBoucle(listeMesuresJouees().findIndex((mesure) => mesure.index === index));
}

function initialiserRepetition() {
  const curseur = document.getElementById('curseurTempo');
  curseur.addEventListener('input', () => changerTempo(Number(curseur.value)));
  document.getElementById('boutonTempoMoins').addEventListener('click', () => changerTempo(tempoChoisi - TEMPO_PAS));
  document.getElementById('boutonTempoCent').addEventListener('click', () => changerTempo(100));
  document.getElementById('boutonTempoPlus').addEventListener('click', () => changerTempo(tempoChoisi + TEMPO_PAS));
  const ouvrir = () => {
    basculerPanneau('panneauRepetition');
    majAffichageTempo();
  };
  document.getElementById('boutonRepetition').addEventListener('click', ouvrir);
  document.getElementById('tempoRepetition').addEventListener('click', ouvrir);
  document.querySelectorAll('#choixDecompte button').forEach((bouton) => {
    bouton.addEventListener('click', () => {
      enregistrerReglage('decompteMesures', Number(bouton.dataset.mesures));
      afficherChoixDecompte();
    });
  });
  afficherChoixDecompte();
  document.getElementById('boutonRetirerBoucle').addEventListener('click', retirerBoucle);
  brancherAppuiLong(document.getElementById('zonePartition'), appuiLongPartition);
  document.addEventListener('pointerdown', () => {
    api.settings.player.enableSeekToClick = true;
  }, true);
}

// ---------- Options d'affichage (panneau ☰ « Affichage ») ----------

const OPTIONS_AFFICHAGE = { progressionTemps: 'optionProgressionTemps', boucleSurTuiles: 'optionBoucleSurTuiles' };
const MESURES_ANNONCE = 2; // la section suivante s'annonce 2 mesures avant

// La classe sur <body> dit si l'option est active (même si le stockage est indisponible)
function optionActive(cle) {
  return document.body.classList.contains(cle);
}

// Option « annonce » : en-tête de la section qui arrive et texte de la barre en gras, hors boucle
function annoncerSection(suite) {
  const annonce = optionActive('boucleSurTuiles') && !boucle && rangPosition >= 0
    && !!suite && !!suite.section && suite.dans <= MESURES_ANNONCE;
  annoncerSectionStructure(annonce ? rangPosition + suite.dans : -1);
  document.getElementById('suivantBarre').classList.toggle('annoncee', annonce);
}

// Nombre de temps de la mesure écrite `index` (numérateur), 4 si inconnu
function tempsDeLaMesure(index) {
  const mesure = api && api.score && api.score.masterBars[index];
  return (mesure && mesure.timeSignatureNumerator) || 4;
}

function initialiserAffichage() {
  const reglages = lireReglages();
  Object.entries(OPTIONS_AFFICHAGE).forEach(([cle, id]) => {
    const interrupteur = document.getElementById(id);
    interrupteur.checked = reglages[cle] === true;
    document.body.classList.toggle(cle, interrupteur.checked);
    interrupteur.addEventListener('change', () => {
      enregistrerReglage(cle, interrupteur.checked);
      document.body.classList.toggle(cle, interrupteur.checked);
      // La vue suit tout de suite
      majTempsStructure();
      majBandeauBoucle();
      rafraichirPastilleSuivant();
    });
  });
  document.getElementById('boutonAffichage').addEventListener('click', () => basculerPanneau('panneauAffichage'));
  document.getElementById('boutonBoucleBarre').addEventListener('click', retirerBoucle);
}

// ---------- Zoom ----------

const ZOOM_MIN = 30;
const ZOOM_MAX = 300;
const ZOOM_PAS = 10;

let centreZoom = null; // point fixe du zoom (px dans la zone) ; null = centre de la zone
let defilementApresZoom = null; // défilement à appliquer quand le nouveau rendu est fini

// Ramène une valeur de zoom à un multiple de 10 % entre 30 et 300 (100 si invalide)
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
  majBoutonsZoomBarre();
}

// − / Ajuster / + de la barre : ils agissent sur les tuiles en vue Structure, sinon sur la partition
function majBoutonsZoomBarre() {
  const tuiles = structureVisible();
  const hauteur = hauteurTuilesAffichee();
  document.getElementById('boutonZoomMoins').disabled = tuiles ? hauteur <= ECHELLE_TUILES[0] : zoomActuel <= ZOOM_MIN;
  document.getElementById('boutonZoomPlus').disabled = tuiles
    ? hauteur >= ECHELLE_TUILES[ECHELLE_TUILES.length - 1] : zoomActuel >= ZOOM_MAX;
  const ajuste = tuiles && !tailleTuilesChoisie();
  document.getElementById('boutonAjusterEcran').setAttribute('aria-pressed', ajuste ? 'true' : 'false');
}

// ----- Taille des tuiles (clé `tailleTuiles` ; absente ou null = « Ajuster ») -----

function tailleTuilesChoisie() {
  const valeur = lireReglages().tailleTuiles;
  return ECHELLE_TUILES.includes(valeur) ? valeur : null;
}

function choisirTailleTuiles(hauteur) {
  enregistrerReglage('tailleTuiles', hauteur);
  miseEnPageStructure();
  garderCaseVisible();
}

// `sens` : -1 ou 1 ; on part de la hauteur affichée, même si elle vient d'« Ajuster »
function changerTailleTuiles(sens) {
  const hauteur = hauteurTuilesAffichee();
  const suivante = sens > 0
    ? ECHELLE_TUILES.find((valeur) => valeur > hauteur)
    : ECHELLE_TUILES.filter((valeur) => valeur < hauteur).pop();
  if (suivante) {
    choisirTailleTuiles(suivante);
  }
}

// Pincement sur la grille : hauteur de l'échelle la plus proche de « hauteur de départ × écartement »
function initialiserPincementTuiles() {
  const vue = document.getElementById('vueStructure');
  let geste = null; // { distance, hauteur }
  vue.addEventListener('touchstart', (evenement) => {
    geste = evenement.touches.length === 2
      ? { distance: distanceEntreDoigts(evenement.touches), hauteur: hauteurTuilesAffichee() }
      : null;
  }, { passive: true });
  vue.addEventListener('touchmove', (evenement) => {
    if (!geste || evenement.touches.length !== 2) {
      return;
    }
    evenement.preventDefault();
    const rapport = distanceEntreDoigts(evenement.touches) / geste.distance;
    if (Math.abs(rapport - 1) < 0.08) {
      return; // deux doigts posés sans écarter : on reste ajusté
    }
    const visee = geste.hauteur * rapport;
    const proche = ECHELLE_TUILES.reduce((a, b) => (Math.abs(b - visee) < Math.abs(a - visee) ? b : a));
    if (proche !== hauteurTuilesAffichee()) {
      choisirTailleTuiles(proche);
    }
  }, { passive: false });
  const fin = () => {
    geste = null;
  };
  vue.addEventListener('touchend', fin);
  vue.addEventListener('touchcancel', fin);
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
  if (partitionAffichee) {
    api.render();
  } else {
    defilementApresZoom = null;
  }
  memoriserZoomEtMode();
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
  document.getElementById('boutonZoomMoins').addEventListener('click', () => {
    if (structureVisible()) {
      changerTailleTuiles(-1);
    } else {
      changerZoom(zoomActuel - ZOOM_PAS);
    }
  });
  document.getElementById('boutonZoomPlus').addEventListener('click', () => {
    if (structureVisible()) {
      changerTailleTuiles(1);
    } else {
      changerZoom(zoomActuel + ZOOM_PAS);
    }
  });
  document.getElementById('boutonZoomValeur').addEventListener('click', () => changerZoom(100));
  document.getElementById('boutonZoomAjuster').addEventListener('click', ajusterZoomLargeur);
  document.getElementById('boutonAjusterEcran').addEventListener('click', () => {
    if (structureVisible()) {
      choisirTailleTuiles(null);
    } else {
      ajusterPartitionEcran();
    }
  });
  initialiserPincementTuiles();
}

// ----- « Ajuster » : 4 mesures dans la largeur de l'écran -----

const MESURES_DANS_LA_LARGEUR = 4;
const RENDUS_AJUSTEMENT_MAX = 3;

let ajustement = null; // mode page, contrôle après rendu : { zoom, rendus, zoomValable }

// Lignes de la partition telles qu'elles sont dessinées (positions des mesures d'alphaTab)
function lignesDessinees() {
  const positions = api && api.renderer && api.renderer.boundsLookup;
  return positions ? positions.staffSystems.filter((ligne) => ligne.bars.length > 0) : [];
}

function medianeMesuresParLigne(lignes) {
  const nombres = lignes.map((ligne) => ligne.bars.length).sort((a, b) => a - b);
  const milieu = nombres.length >> 1;
  return nombres.length % 2 ? nombres[milieu] : (nombres[milieu - 1] + nombres[milieu]) / 2;
}

// Arrondi à 10 % vers le bas, entre 30 et 300
function zoomArrondiEnDessous(valeur) {
  const arrondi = Math.floor((valeur + 0.001) / ZOOM_PAS) * ZOOM_PAS;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, arrondi));
}

// Point fixe : début de la ligne en cours (mode ligne : de la mesure en cours) s'il est à l'écran, sinon centre
function pointFixeAjustement() {
  const zone = document.getElementById('zonePartition');
  const partition = document.getElementById('partition');
  const index = dernierePosition.index;
  const ligne = lignesDessinees().find((l) => l.bars.some((mesure) => mesure.index === index));
  if (!ligne) {
    return null;
  }
  const horizontal = modeAffichageActuel === 'horizontal';
  const cadre = horizontal ? ligne.bars.find((mesure) => mesure.index === index).realBounds : ligne.realBounds;
  const x = partition.offsetLeft + cadre.x - zone.scrollLeft;
  const y = partition.offsetTop + cadre.y - zone.scrollTop;
  if (horizontal) {
    return x >= 0 && x < zone.clientWidth ? { x: x, y: 0 } : null;
  }
  return y >= 0 && y < zone.clientHeight ? { x: 0, y: y } : null;
}

function appliquerZoomAjuste(zoom) {
  centreZoom = pointFixeAjustement();
  changerZoom(zoom);
}

// Un toucher : zoom qui met 4 mesures dans la largeur. Ce n'est pas un mode, le zoom reste réglable.
function ajusterZoomLargeur() {
  const lignes = lignesDessinees();
  if (!partitionAffichee || lignes.length === 0) {
    return;
  }
  ajustement = null;
  if (modeAffichageActuel === 'horizontal') {
    const mesures = lignes[0].bars;
    const comptees = mesures.length > 1 ? mesures.slice(1) : mesures; // la 1re porte la clé
    const moyenne = comptees.reduce((total, mesure) => total + mesure.realBounds.w, 0) / comptees.length;
    const largeur = document.getElementById('zonePartition').clientWidth;
    appliquerZoomAjuste(zoomArrondiEnDessous(zoomActuel * largeur / (MESURES_DANS_LA_LARGEUR * moyenne)));
    return;
  }
  const zoomVise = zoomArrondiEnDessous(zoomActuel * medianeMesuresParLigne(lignes) / MESURES_DANS_LA_LARGEUR);
  if (zoomVise === zoomActuel) {
    ajustement = { zoom: zoomActuel, rendus: 0, zoomValable: null };
    controlerAjustement(); // rien à redessiner : on contrôle tout de suite
    return;
  }
  ajustement = { zoom: zoomVise, rendus: 1, zoomValable: null };
  appliquerZoomAjuste(zoomVise);
}

// Mode page : les lignes ne s'habillent pas proportionnellement au zoom, on corrige de 10 % (3 rendus au plus)
function controlerAjustement() {
  const etape = ajustement;
  if (!etape) {
    return;
  }
  ajustement = null;
  const lignes = lignesDessinees();
  // Zoom ou mode changé à la main entre-temps : on laisse faire
  if (zoomActuel !== etape.zoom || modeAffichageActuel !== 'page' || lignes.length === 0) {
    return;
  }
  const mediane = medianeMesuresParLigne(lignes);
  if (mediane === MESURES_DANS_LA_LARGEUR) {
    return;
  }
  let suivant;
  if (mediane < MESURES_DANS_LA_LARGEUR) {
    // Valeur correcte ; on tente 10 % de moins s'il reste de quoi revenir en arrière
    if (etape.zoomValable !== null || etape.rendus > RENDUS_AJUSTEMENT_MAX - 2) {
      return;
    }
    suivant = zoomValide(zoomActuel - ZOOM_PAS);
    etape.zoomValable = zoomActuel;
  } else if (etape.zoomValable !== null) {
    appliquerZoomAjuste(etape.zoomValable); // l'essai a mis trop de mesures : retour
    return;
  } else {
    suivant = zoomValide(zoomActuel + ZOOM_PAS);
  }
  if (suivant === zoomActuel || etape.rendus >= RENDUS_AJUSTEMENT_MAX) {
    return;
  }
  ajustement = { zoom: suivant, rendus: etape.rendus + 1, zoomValable: etape.zoomValable };
  appliquerZoomAjuste(suivant);
}

// ----- « Ajuster » : toute la partition à l'écran -----

let ajustementEcran = null; // contrôle après rendu : { zoom, rendus, zoomValable }

// Place prise et place disponible : en hauteur en mode page, en largeur en mode ligne
function mesurerPartition() {
  const lignes = lignesDessinees();
  if (!partitionAffichee || lignes.length === 0) {
    return null;
  }
  const zone = document.getElementById('zonePartition');
  const partition = document.getElementById('partition');
  const horizontal = modeAffichageActuel === 'horizontal';
  const total = Math.max(...lignes.map((ligne) => (horizontal
    ? partition.offsetLeft + ligne.realBounds.x + ligne.realBounds.w
    : partition.offsetTop + ligne.realBounds.y + ligne.realBounds.h)));
  return { total: total, dispo: horizontal ? zone.clientWidth : zone.clientHeight };
}

function appliquerZoomEcran(zoom, rendus, zoomValable) {
  ajustementEcran = { zoom: zoom, rendus: rendus, zoomValable: zoomValable };
  centreZoom = null;
  changerZoom(zoom);
  defilementApresZoom = { gauche: 0, haut: 0 }; // on montre le début
}

// Zoom à essayer. En page, agrandir ajoute aussi des lignes : la hauteur suit à peu près le carré du zoom.
function zoomEstime(mesure) {
  const rapport = mesure.dispo / mesure.total;
  const page = modeAffichageActuel === 'page';
  return zoomArrondiEnDessous(zoomActuel * (page && rapport > 1 ? Math.sqrt(rapport) : rapport));
}

// Un toucher : le plus grand zoom qui fait tout tenir. Ce n'est pas un mode, le zoom reste réglable.
function ajusterPartitionEcran() {
  const mesure = mesurerPartition();
  if (!mesure) {
    return;
  }
  ajustement = null;
  const zone = document.getElementById('zonePartition');
  zone.scrollLeft = 0;
  zone.scrollTop = 0;
  const zoomVise = zoomEstime(mesure);
  if (zoomVise === zoomActuel) {
    ajustementEcran = { zoom: zoomActuel, rendus: 0, zoomValable: null };
    controlerAjustementEcran(); // rien à redessiner : on contrôle tout de suite
    return;
  }
  appliquerZoomEcran(zoomVise, 1, mesure.total <= mesure.dispo && zoomVise > zoomActuel ? zoomActuel : null);
}

// Les lignes s'habillent autrement à chaque zoom : trop grand = −10 % ; de la place = on essaie plus grand
function controlerAjustementEcran() {
  const etape = ajustementEcran;
  if (!etape) {
    return;
  }
  ajustementEcran = null;
  const mesure = mesurerPartition();
  if (!mesure || zoomActuel !== etape.zoom) {
    return; // zoom changé à la main entre-temps
  }
  if (mesure.total > mesure.dispo) {
    if (zoomActuel <= ZOOM_MIN) {
      afficherMessageBibliotheque('Trop long pour tenir à l’écran');
      return;
    }
    let suivant = zoomValide(zoomActuel - ZOOM_PAS);
    // Un zoom qui tenait est connu : on y retourne plutôt que de multiplier les rendus
    if (etape.zoomValable !== null && (suivant <= etape.zoomValable || etape.rendus >= RENDUS_AJUSTEMENT_MAX)) {
      suivant = etape.zoomValable;
    }
    appliquerZoomEcran(suivant, etape.rendus + 1, etape.zoomValable);
    ajustementEcran.depasse = true;
    return;
  }
  // Il reste de la place : on essaie plus grand (sauf si le cran au-dessus vient déjà de dépasser)
  if (etape.rendus < RENDUS_AJUSTEMENT_MAX && zoomActuel < ZOOM_MAX && !etape.depasse) {
    const suivant = Math.max(zoomEstime(mesure), zoomValide(zoomActuel + ZOOM_PAS));
    appliquerZoomEcran(suivant, etape.rendus + 1, zoomActuel);
  }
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
  if (partitionAffichee) {
    recalageApresMode = true;
    api.render();
  }
  memoriserZoomEtMode();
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

// ---------- Zoom et mode par morceau ----------

const DELAI_MEMOIRE_AFFICHAGE_MS = 1000;
const affichageRecent = new Map(); // id -> { zoom, modeAffichage } changés depuis l'ouverture de l'app
const ecrituresAffichage = new Map(); // id -> minuteur de l'écriture en attente

function ecrireZoomEtMode(id) {
  clearTimeout(ecrituresAffichage.get(id));
  ecrituresAffichage.delete(id);
  const valeurs = affichageRecent.get(id);
  enregistrerZoomEtMode(id, valeurs.zoom, valeurs.modeAffichage)
    .catch(() => afficherMessageBibliotheque('Zoom non enregistré'));
}

// Après chaque changement : une seule écriture, 1 s après le dernier, dans le morceau ouvert à ce moment-là
function memoriserZoomEtMode() {
  const id = idMorceauCourant;
  if (!id) {
    return;
  }
  affichageRecent.set(id, { zoom: zoomActuel, modeAffichage: modeAffichageActuel });
  clearTimeout(ecrituresAffichage.get(id));
  ecrituresAffichage.set(id, setTimeout(() => ecrireZoomEtMode(id), DELAI_MEMOIRE_AFFICHAGE_MS));
}

// Zoom et mode du morceau qu'on ouvre, sinon dernier réglage utilisé. Pas de rendu ici : api.load le fait.
function appliquerZoomEtModeMemorises() {
  const reglages = lireReglages();
  // Un changement fait pendant la session l'emporte sur une fiche lue à l'avance (playlists)
  const memorise = affichageRecent.get(idMorceauCourant) || affichageMemorise || {};
  zoomActuel = zoomValide(memorise.zoom || reglages.zoom);
  modeAffichageActuel = modeValide(memorise.modeAffichage || reglages.modeAffichage);
  api.settings.display.scale = zoomActuel / 100;
  api.settings.display.layoutMode = layoutDuMode(modeAffichageActuel);
  api.updateSettings();
  afficherZoom();
  appliquerClasseMode();
  const zone = document.getElementById('zonePartition');
  zone.scrollLeft = 0;
  zone.scrollTop = 0;
  centreZoom = null;
  defilementApresZoom = null;
  recalageApresMode = false;
}

// App mise en arrière-plan ou fermée avant la fin du délai : on écrit tout de suite
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    Array.from(ecrituresAffichage.keys()).forEach(ecrireZoomEtMode);
  }
});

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

// ---------- Panneaux (menu, métronome, mixage, compte) ----------

function fermerPanneaux() {
  fermerCalibrage();
  arreterTestMicro();
  document.getElementById('panneauCompte').hidden = true;
  document.getElementById('menuPrincipal').hidden = true;
  document.getElementById('voileMenu').hidden = true;
  document.getElementById('panneauMetronome').hidden = true;
  document.getElementById('panneauMixage').hidden = true;
  document.getElementById('panneauPistes').hidden = true;
  document.getElementById('panneauRepetition').hidden = true;
  document.getElementById('panneauAffichage').hidden = true;
}

// Ouvre le panneau demandé (et ferme l'autre) ; un second appui le referme
function basculerPanneau(idPanneau) {
  const panneau = document.getElementById(idPanneau);
  const aOuvrir = panneau.hidden;
  fermerPanneaux();
  panneau.hidden = !aOuvrir;
  document.getElementById('voileMenu').hidden = document.getElementById('menuPrincipal').hidden;
}

function initialiserMenu() {
  document.getElementById('boutonMenu').addEventListener('click', () => basculerPanneau('menuPrincipal'));
  document.getElementById('voileMenu').addEventListener('click', fermerPanneaux);
  // Ces entrées referment le menu (leur action propre est branchée ailleurs)
  ['boutonBibliotheque', 'boutonPlaylists', 'boutonAjouterPlaylist', 'boutonOuvrir', 'boutonTempoOrigine'].forEach((id) => {
    document.getElementById(id).addEventListener('click', fermerPanneaux);
  });
}

// ---------- Sections : lien entre la partition (sections.js) et la bibliothèque ----------

function ouvrirEditionSections() {
  if (!partitionAffichee || !idMorceauCourant) {
    return;
  }
  annulerCompteEnCours();
  fermerPanneaux();
  // L'édition se fait dans la vue affichée (partition ou Structure)
  if (lectureEnCours) {
    api.pause();
  }
  commencerEditionSections();
  majBoutonsLecture();
}

function sauverSections(sections) {
  construireStructure();
  rafraichirPastilleSuivant();
  afficherPositionMesure(dernierePosition.index + 1); // « Refrain 2 · 3/8 » dépend des sections
  if (boucle && boucle.section) {
    // La section de la boucle a pu être modifiée ou supprimée
    const ancienne = boucle.section;
    boucle.section = sections.find((s) => s.debut === ancienne.debut && s.fin === ancienne.fin) || null;
    majBandeauBoucle();
  }
  if (!idMorceauCourant) {
    return;
  }
  enregistrerSections(idMorceauCourant, sections)
    .catch(() => afficherMessageBibliotheque('Sections non enregistrées'));
}

// Toucher un bloc du plan : la lecture va au début de la section et l'écran y défile
function allerALaSection(section) {
  const mesure = api.score && api.score.masterBars[section.debut];
  if (!mesure) {
    return;
  }
  if (boucle && horsBoucle(rangJoueAuTick(tickDeLaMesure(section.debut)))) {
    allerAuRang(boucle.rangDebut);
    return;
  }
  annulerCompteEnCours();
  api.tickPosition = tickDeLaMesure(section.debut);
  afficherPositionMesure(section.debut + 1);
  majSectionsAuRang(section.debut, 0, rangJoueAuTick(tickDeLaMesure(section.debut)));
  majPositionStructure(section.debut);
  majSuivantPlaylist(section.debut);
  recalerSurCurseur(120);
}

// Vue Structure : toucher une case place seulement le curseur (la lecture n'est pas lancée)
// Vue Structure : toucher une tuile (ou l'en-tête d'une rangée) place le curseur sur ce PASSAGE précis (rang joué)
function allerAuRang(rang) {
  // Boucle posée : alphaTab garde le curseur dedans, on l'affiche donc au début de la boucle
  if (boucle && horsBoucle(rang)) {
    rang = boucle.rangDebut;
  }
  const mesure = listeMesuresJouees()[rang];
  if (!api || !api.score || !mesure) {
    return;
  }
  annulerCompteEnCours();
  api.tickPosition = mesure.debut;
  afficherPositionMesure(mesure.index + 1, rang);
  majSectionsAuRang(mesure.index, 0, rang);
  majPositionStructureAuRang(rang);
  majSuivantPlaylist(mesure.index);
}

function horsBoucle(rang) {
  return !!boucle && (rang < boucle.rangDebut || rang > boucle.rangFin);
}

function allerALaMesure(index) {
  const mesure = api && api.score && api.score.masterBars[index];
  if (!mesure) {
    return;
  }
  if (boucle && horsBoucle(rangJoueAuTick(tickDeLaMesure(index)))) {
    allerAuRang(boucle.rangDebut);
    return;
  }
  annulerCompteEnCours();
  api.tickPosition = tickDeLaMesure(index);
  afficherPositionMesure(index + 1);
  majSectionsAuRang(index, 0, rangJoueAuTick(tickDeLaMesure(index)));
  majPositionStructure(index);
  majSuivantPlaylist(index);
}

// Bouton « Vue structure » de la barre : bascule entre la partition et la grille
function basculerVueStructure() {
  if (!partitionAffichee || editionSectionsActive()) {
    return;
  }
  fermerPanneaux();
  vueAOuvrir = false; // un choix fait à la main l'emporte sur la vue d'ouverture
  if (structureVisible()) {
    afficherStructure(false);
    recalerSurCurseur(100); // la partition revient sur la mesure en cours
  } else {
    construireStructure();
    afficherStructure(true);
  }
  afficherPositionMesure(dernierePosition.index + 1); // le texte de la barre et de la pastille change tout de suite
  if (idMorceauCourant) {
    enregistrerVue(idMorceauCourant, structureVisible() ? 'structure' : 'partition')
      .catch(() => afficherMessageBibliotheque('Vue non enregistrée'));
  }
}

function initialiserLienStructure() {
  initialiserStructure({
    lireMesuresJouees: listeMesuresJouees,
    lireTailleTuiles: tailleTuilesChoisie,
    lireTempsMesure: tempsDeLaMesure,
    surTailleTuiles: majBoutonsZoomBarre,
    enLecture: () => lectureEnCours,
    surChoixRang: allerAuRang,
    surChoixMesure: allerALaMesure,
    surChoixSection: allerALaSection,
    surModifierSections: ouvrirEditionSections,
    surModifierNote: ouvrirFeuilleNote,
    surAppuiLongRang: choisirBorneBoucle,
    surAppuiLongSection: (section, rangDebut, rangFin) => poserBoucle(rangDebut, rangFin, section)
  });
  document.getElementById('boutonVueStructure').addEventListener('click', basculerVueStructure);
}

function initialiserLienSections() {
  initialiserSections({
    surChangement: sauverSections,
    surChoixSection: allerALaSection,
    compterMesuresJouees: (debut, fin) => listeMesuresJouees().filter((m) => m.index >= debut && m.index <= fin).length,
    surSelection: marquerSelectionStructure,
    surFinEdition: majBoutonsLecture
  });
  document.getElementById('boutonSections').addEventListener('click', ouvrirEditionSections);
}

// ---------- Note du morceau ----------

function definirNoteCourante(note) {
  noteCourante = typeof note === 'string' ? note.slice(0, 200) : '';
  definirNoteStructure(noteCourante);
}

// Feuille du bas ; « Annuler » ou toucher le voile ne change rien
function ouvrirFeuilleNote() {
  const id = idMorceauCourant;
  if (!partitionAffichee || !id) {
    return;
  }
  fermerPanneaux();
  ouvrirFeuillePlaylist('Note – ' + titreCourant, (corps) => {
    const zone = document.createElement('textarea');
    zone.rows = 3;
    zone.maxLength = 200;
    zone.value = noteCourante;
    zone.setAttribute('aria-label', 'Note du morceau');
    const boutons = document.createElement('div');
    boutons.className = 'boutonsPl';
    creerBoutonPlaylist(boutons, 'Enregistrer', '', () => {
      fermerFeuillePlaylist();
      enregistrerNoteMorceau(id, zone.value.trim());
    });
    creerBoutonPlaylist(boutons, 'Annuler', 'gris', fermerFeuillePlaylist);
    corps.append(zone, boutons);
  });
}

function enregistrerNoteMorceau(id, note) {
  if (id === idMorceauCourant) {
    definirNoteCourante(note);
  }
  enregistrerNote(id, note)
    .then(oublierFicheSuivante)
    .catch(() => afficherMessageBibliotheque('Note non enregistrée'));
}

// ---------- Sauvegarde et restauration ----------

// Partage Android si le navigateur l'accepte, sinon téléchargement
async function sauvegarderDonnees() {
  fermerPanneaux();
  let sauvegarde = null;
  let fichier = null;
  try {
    Array.from(ecrituresAffichage.keys()).forEach(ecrireZoomEtMode); // zoom changé à l'instant
    sauvegarde = await construireSauvegarde();
    fichier = new File([JSON.stringify(sauvegarde)], nomFichierSauvegarde(), { type: 'application/json' });
  } catch (erreur) {
    afficherMessageBibliotheque('Sauvegarde impossible sur ce navigateur');
    return;
  }
  const pret = 'Sauvegarde prête (' + texteNombre(sauvegarde.morceaux.length) + ', '
    + sauvegarde.playlists.length + (sauvegarde.playlists.length > 1 ? ' playlists)' : ' playlist)');
  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    try {
      await navigator.share({ files: [fichier], title: 'Sauvegarde Drum App' });
      afficherMessageBibliotheque(pret);
      return;
    } catch (erreur) {
      if (erreur.name === 'AbortError') {
        return; // partage annulé
      }
      // type de fichier refusé au partage : on télécharge
    }
  }
  telechargerFichier(fichier);
  afficherMessageBibliotheque(pret);
}

function telechargerFichier(fichier) {
  const adresse = URL.createObjectURL(fichier);
  const lien = document.createElement('a');
  lien.href = adresse;
  lien.download = fichier.name;
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 10000);
}

// Fichier choisi : on vérifie, on montre le résumé, rien n'est écrit avant « Restaurer »
async function ouvrirSauvegardeChoisie(fichier) {
  let sauvegarde = null;
  try {
    sauvegarde = lireSauvegarde(await fichier.text());
  } catch (erreur) {
    afficherMessageBibliotheque('Ce fichier n’est pas une sauvegarde Drum App');
    return;
  }
  let preparation = null;
  try {
    preparation = await preparerRestauration(sauvegarde);
  } catch (erreur) {
    afficherMessageBibliotheque('Restauration impossible sur ce navigateur');
    return;
  }
  const date = new Date(preparation.date);
  const titre = isNaN(date) ? 'Restaurer la sauvegarde ?' : 'Restaurer la sauvegarde du ' + date.toLocaleDateString('fr-FR') + ' ?';
  fermerPanneaux();
  ouvrirFeuillePlaylist(titre, (corps) => {
    const nombre = preparation.reconnus.length;
    const playlists = preparation.playlists.length;
    const resume = document.createElement('p');
    resume.textContent = nombre + (nombre > 1 ? ' morceaux reconnus' : ' morceau reconnu') + ' · '
      + preparation.aMettreEnAttente.length + ' à réimporter · ' + playlists + (playlists > 1 ? ' playlists' : ' playlist');
    const avertissement = document.createElement('p');
    avertissement.textContent = 'Les réglages des morceaux reconnus seront remplacés.';
    const boutons = document.createElement('div');
    boutons.className = 'boutonsPl';
    creerBoutonPlaylist(boutons, 'Restaurer', '', () => {
      fermerFeuillePlaylist();
      appliquerRestauration(preparation);
    });
    creerBoutonPlaylist(boutons, 'Annuler', 'gris', fermerFeuillePlaylist);
    corps.append(resume, avertissement, boutons);
  });
}

async function appliquerRestauration(preparation) {
  try {
    arreterLecture();
  } catch (erreur) {
    // rien à arrêter
  }
  quitterEditionSections();
  Array.from(ecrituresAffichage.keys()).forEach(ecrireZoomEtMode);
  let message = 'Restauration faite';
  try {
    await restaurer(preparation);
  } catch (erreur) {
    message = 'Restauration incomplète'; // ce qui est écrit reste écrit
  }
  affichageRecent.clear(); // les fiches font de nouveau foi
  const ouvertReconnu = preparation.reconnus.some((reconnu) => reconnu.ids.includes(idMorceauCourant));
  if (ouvertReconnu && !titreSeulAffiche()) {
    const surBibliotheque = bibliothequeVisible();
    await ouvrirMorceauBibliotheque(idMorceauCourant, true);
    if (surBibliotheque) {
      document.getElementById('ecranBibliotheque').hidden = false;
    }
  }
  await rafraichirApresRestauration();
  await rafraichirBibliotheque();
  afficherMessageBibliotheque(message);
}

function initialiserNoteEtSauvegarde() {
  document.getElementById('boutonNote').addEventListener('click', ouvrirFeuilleNote);
  document.getElementById('boutonSauvegarder').addEventListener('click', sauvegarderDonnees);
  const champ = document.getElementById('champSauvegarde');
  document.getElementById('boutonRestaurer').addEventListener('click', () => {
    fermerPanneaux();
    champ.click();
  });
  champ.addEventListener('change', () => {
    const fichier = champ.files[0];
    if (fichier) {
      ouvrirSauvegardeChoisie(fichier);
    }
    champ.value = ''; // permet de rechoisir le même fichier
  });
}

// ---------- Playlists : lien entre playlists.js et le reste de l'app ----------

function initialiserLienPlaylists() {
  initialiserPlaylists({
    // Ouvrir les playlists arrête la lecture, comme la bibliothèque
    surOuverture: () => {
      fermerPanneaux();
      quitterEditionSections();
      try {
        arreterLecture();
      } catch (erreur) {
        // rien à arrêter
      }
    },
    partitionAffichee: () => partitionAffichee,
    surRetourPartition: masquerBibliotheque,
    afficherMessage: afficherMessageBibliotheque,
    // Jeu d'une playlist (Lot L)
    surChangementElement: () => {
      fermerPanneaux();
      quitterEditionSections();
      retirerBoucle();
      afficherStructure(false);
      try {
        arreterLecture();
      } catch (erreur) {
        // rien à arrêter
      }
    },
    ouvrirMorceau: (id, fichePrete) => ouvrirMorceauBibliotheque(id, true, fichePrete),
    afficherBibliotheque: afficherBibliotheque,
    surChangementPlaylist: () => {
      majBoutonsLecture();
      rafraichirPastilleSuivant();
    },
    memoriserPlaylistEnCours: (valeur) => enregistrerReglage('playlistEnCours', valeur),
    lirePlaylistEnCours: () => lireReglages().playlistEnCours
  });
  document.getElementById('boutonPlaylists').addEventListener('click', afficherPlaylists);
  document.getElementById('boutonAjouterPlaylist').addEventListener('click', () => {
    if (idMorceauCourant) {
      ouvrirChoixPlaylist(idMorceauCourant);
    }
  });
}

// Pastille de lecture et barre du bas : « Suivant : Titre » à la place de la prochaine section,
// dans la dernière section du morceau (ou s'il n'y a pas de section) et seulement pendant une playlist
function majSuivantPlaylist(index) {
  const texte = texteSuivantPlaylist();
  if (texte && !prochaineSectionJouee(rangPosition, index)) {
    document.getElementById('infosSection').textContent = texte;
    const suivant = document.getElementById('suivantBarre');
    suivant.textContent = texte;
    suivant.style.color = ''; // pas une section : couleur normale
  }
}

// Après un changement (playlist, sections, boucle, rendu) : la pastille reprend son texte
function rafraichirPastilleSuivant() {
  if (!api || !api.score) {
    return;
  }
  const passage = listeMesuresJouees()[rangPosition];
  const rang = passage && passage.index === dernierePosition.index ? rangPosition : -1;
  majSectionsAuRang(dernierePosition.index, dernierePosition.fraction, rang);
  majSuivantPlaylist(dernierePosition.index);
}

// ---------- Lecture en plein écran ----------

const DUREE_BARRE_MS = 3000;
let minuteurBarre = null;

function enPleinEcran() {
  return document.body.classList.contains('pleinEcran');
}

function entrerPleinEcran() {
  if (enPleinEcran()) {
    return;
  }
  fermerPanneaux();
  document.body.classList.remove('barreVisible');
  document.body.classList.add('pleinEcran');
  document.getElementById('voileLecture').hidden = false;
  document.getElementById('pastilleLecture').hidden = false;
  recalerSurCurseur(60);
}

function sortirPleinEcran() {
  clearTimeout(minuteurBarre);
  document.body.classList.remove('pleinEcran', 'barreVisible');
  document.getElementById('voileLecture').hidden = true;
  document.getElementById('pastilleLecture').hidden = true;
}

function panneauOuvert() {
  return Array.from(document.querySelectorAll('.panneau')).some((panneau) => !panneau.hidden);
}

// Pendant la lecture : la barre revient 3 s (plus longtemps tant qu'un panneau est ouvert)
function montrerBarre() {
  if (!enPleinEcran()) {
    return;
  }
  document.body.classList.add('barreVisible');
  clearTimeout(minuteurBarre);
  minuteurBarre = setTimeout(() => {
    if (panneauOuvert()) {
      montrerBarre();
    } else {
      document.body.classList.remove('barreVisible');
    }
  }, DUREE_BARRE_MS);
}

function initialiserPleinEcran() {
  document.getElementById('boutonPastilleLecture').addEventListener('click', lectureOuPause);
  document.getElementById('boutonPastilleStop').addEventListener('click', arreterLecture);
  document.getElementById('voileLecture').addEventListener('click', () => {
    fermerPanneaux();
    montrerBarre();
  });
  // Chaque appui dans les barres ou dans un panneau relance les 3 s
  document.addEventListener('pointerdown', (evenement) => {
    if (evenement.target.closest('#barreOutils, #barreBas, #bandeauPlaylist, .panneau')) {
      montrerBarre();
    }
  });
}

// ---------- Défilement en avance ----------

const MARGE_HAUT_PX = 20; // place au-dessus de la ligne en cours (bande du plan du morceau, Lot H)
const POSITION_MESURE_LIGNE = 0.22; // mode ligne : la mesure en cours à 22 % depuis la gauche

// alphaTab ajoute ces décalages à la position de la mesure en cours quand il défile
function reglerDefilement() {
  const zone = document.getElementById('zonePartition');
  api.settings.player.scrollOffsetY = -MARGE_HAUT_PX;
  api.settings.player.scrollOffsetX = -Math.round(zone.clientWidth * POSITION_MESURE_LIGNE);
}

let minuteurRecalage = null;

function recalerSurCurseur(delaiMs) {
  clearTimeout(minuteurRecalage);
  minuteurRecalage = setTimeout(() => {
    try {
      api.scrollToCursor();
    } catch (erreur) {
      // pas de curseur affiché
    }
  }, delaiMs);
}

function initialiserDefilement() {
  reglerDefilement();
  // Rotation ou changement de taille : on recalcule
  window.addEventListener('resize', () => {
    reglerDefilement();
    // Noms abrégés ou complets selon la nouvelle largeur (texte seul, sans nouveau rendu)
    if (dernierAffichageMesure && !document.getElementById('positionMesure').hidden) {
      afficherPositionMesure(dernierAffichageMesure.numero, dernierAffichageMesure.rang);
    }
    if (lectureEnCours) {
      recalerSurCurseur(300);
    }
  });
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
  document.getElementById('boutonBatterieSeule').hidden = !batterie;
  document.getElementById('boutonToutSaufBatterie').hidden = !batterie;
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
    nom.textContent = (estBatterie ? '🥁 ' : '') + nomPiste(piste);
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

// ---------- Piste affichée et notation ----------

// display.staveProfile et portées à montrer pour chaque choix (null = comme le fichier)
const NOTATIONS = {
  fichier: { profil: 'Default', portees: null },
  partition: { profil: 'Score', portees: { partition: true, tablature: false } },
  tablature: { profil: 'Tab', portees: { partition: false, tablature: true } },
  lesdeux: { profil: 'ScoreTab', portees: { partition: true, tablature: true } }
};
const porteesDuFichier = new WeakMap(); // réglage d'origine de chaque portée

function notationValide(notation) {
  return Object.prototype.hasOwnProperty.call(NOTATIONS, notation) ? notation : 'fichier';
}

function nomPiste(piste) {
  return (piste.name || '').trim() || 'Piste ' + (piste.index + 1);
}

function estPisteBatterie(piste) {
  return piste.staves.length > 0 && piste.staves[0].isPercussion;
}

// Vrai pour une guitare, une basse… (le fichier donne un accordage)
function estPisteACordes(piste) {
  return !estPisteBatterie(piste) && piste.staves.some((portee) => portee.tuning.length > 0);
}

// Le choix a-t-il un sens pour cette piste ?
function notationPossible(piste, notation) {
  if (estPisteBatterie(piste)) {
    return false;
  }
  return notation === 'fichier' || notation === 'partition' || estPisteACordes(piste);
}

// Rien à choisir : une seule piste, et sans cordes
function choixAffichagePossible() {
  const pistes = api.score ? api.score.tracks : [];
  return pistes.length > 1 || (pistes.length === 1 && estPisteACordes(pistes[0]));
}

// Règle alphaTab pour la piste et le choix en cours, puis dessine cette seule piste
function dessinerPisteAffichee() {
  const piste = pisteAffichee;
  const notation = notationPossible(piste, notationChoisie) ? notationChoisie : 'fichier';
  const reglage = NOTATIONS[notation];
  piste.staves.forEach((portee) => {
    if (!porteesDuFichier.has(portee)) {
      porteesDuFichier.set(portee, { partition: portee.showStandardNotation, tablature: portee.showTablature });
    }
    // Le profil seul ne suffit pas : alphaTab ne dessine que les portées activées dans le fichier
    const voulu = reglage.portees || porteesDuFichier.get(portee);
    portee.showStandardNotation = voulu.partition;
    portee.showTablature = voulu.tablature && portee.tuning.length > 0;
  });
  api.settings.display.staveProfile = alphaTab.StaveProfile[reglage.profil];
  api.updateSettings();
  afficherTitre(titreCourant + ' · ' + nomPiste(piste));
  api.renderTracks([piste]);
}

// Changement demandé par l'utilisateur : la lecture continue, seule la partition change
function changerAffichage(piste, notation) {
  fermerPanneaux();
  if (!partitionAffichee || (piste === pisteAffichee && notation === notationChoisie)) {
    return;
  }
  retirerBoucle(); // le rendu change
  pisteAffichee = piste;
  notationChoisie = notation;
  defilementApresZoom = null;
  recalageApresPiste = true;
  dessinerPisteAffichee();
  if (idMorceauCourant) {
    enregistrerAffichage(idMorceauCourant, piste.index, notation)
      .catch(() => afficherMessageBibliotheque('Choix d’affichage non enregistré'));
  }
}

function construirePanneauPistes() {
  const liste = document.getElementById('choixPistes');
  liste.textContent = '';
  api.score.tracks.forEach((piste) => {
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'choixPiste';
    bouton.setAttribute('aria-pressed', piste === pisteAffichee ? 'true' : 'false');
    const nom = document.createElement('span');
    nom.textContent = nomPiste(piste);
    if (estPisteBatterie(piste)) {
      // Icône baguettes : la même que sur le bouton du compte
      bouton.append(document.querySelector('#boutonCompte svg').cloneNode(true));
    }
    bouton.append(nom);
    bouton.addEventListener('click', () => changerAffichage(piste, notationChoisie));
    liste.append(bouton);
  });
  document.querySelectorAll('#choixNotation button').forEach((bouton) => {
    const possible = notationPossible(pisteAffichee, bouton.dataset.notation);
    // Choix mémorisé sans objet pour cette piste : c'est « Comme le fichier » qui est dessiné
    const actif = notationPossible(pisteAffichee, notationChoisie) ? notationChoisie : 'fichier';
    bouton.disabled = !possible;
    bouton.setAttribute('aria-pressed', possible && bouton.dataset.notation === actif ? 'true' : 'false');
  });
}

function initialiserPistes() {
  document.getElementById('boutonPistes').addEventListener('click', () => {
    construirePanneauPistes();
    basculerPanneau('panneauPistes');
  });
  document.querySelectorAll('#choixNotation button').forEach((bouton) => {
    bouton.addEventListener('click', () => changerAffichage(pisteAffichee, bouton.dataset.notation));
  });
}

function initialiserCommandes() {
  document.getElementById('boutonLecture').addEventListener('click', lectureOuPause);
  document.getElementById('boutonStop').addEventListener('click', arreterLecture);
  initialiserCompte();
  document.getElementById('boutonMixage').addEventListener('click', () => basculerPanneau('panneauMixage'));
  initialiserMetronome();
  initialiserMixage();
  initialiserPistes();
  initialiserZoom();
  initialiserPincement();
  initialiserModeAffichage();
  initialiserMenu();
  initialiserPleinEcran();
  initialiserDefilement();
  initialiserLienSections();
  initialiserLienStructure();
  initialiserLienPlaylists();
  initialiserRepetition();
  initialiserAffichage();
  initialiserNoteEtSauvegarde();
}

// ---------- Ouverture d'un fichier ----------

// « Importer » : si le même contenu est déjà dans la bibliothèque, on demande avant de rien changer
async function ouvrirFichierChoisi(fichier) {
  let doublon = null;
  try {
    doublon = await chercherDoublon(await fichier.arrayBuffer());
  } catch (erreur) {
    doublon = null; // base indisponible : import sans message
  }
  if (doublon) {
    demanderImportDoublon(fichier, doublon);
    return;
  }
  await importerFichier(fichier);
}

// Feuille du bas « Déjà dans la bibliothèque » ; Annuler (ou toucher le voile) ne change rien
function demanderImportDoublon(fichier, doublon) {
  fermerPanneaux(); // le menu ☰ passerait au-dessus de la feuille
  ouvrirFeuillePlaylist('Déjà dans la bibliothèque', (corps) => {
    const texte = document.createElement('p');
    const nom = doublon.artiste ? doublon.titre + ' – ' + doublon.artiste : doublon.titre;
    texte.textContent = '« ' + nom + ' » est déjà dans la bibliothèque.';
    const boutons = document.createElement('div');
    boutons.className = 'boutonsPl';
    const garder = document.createElement('button');
    garder.type = 'button';
    garder.textContent = 'Garder les deux';
    garder.addEventListener('click', () => {
      fermerFeuillePlaylist();
      importerFichier(fichier);
    });
    const annuler = document.createElement('button');
    annuler.type = 'button';
    annuler.className = 'gris';
    annuler.textContent = 'Annuler';
    annuler.addEventListener('click', fermerFeuillePlaylist);
    boutons.append(garder, annuler);
    corps.append(texte, boutons);
  });
}

// Enregistre le fichier dans la bibliothèque, puis l'ouvre
async function importerFichier(fichier) {
  let contenu = null;
  let reprise = null; // réglages restaurés qui attendaient ce fichier
  quitterPlaylist(true);
  idMorceauCourant = null;
  idImportEnCours = null;
  affichageMemorise = null;
  try {
    const morceau = await ajouterMorceau(fichier);
    idMorceauCourant = morceau.id;
    idImportEnCours = morceau.id;
    contenu = morceau.fichier;
    try {
      reprise = await appliquerAttente(morceau);
    } catch (erreur) {
      reprise = null; // import normal
    }
    if (reprise) {
      affichageMemorise = {
        piste: reprise.piste,
        notation: reprise.notation,
        vue: reprise.vue,
        zoom: reprise.zoom,
        modeAffichage: reprise.modeAffichage
      };
    }
  } catch (erreur) {
    afficherMessageBibliotheque('Morceau non enregistré dans la bibliothèque');
  }
  try {
    if (!contenu) {
      contenu = await fichier.arrayBuffer();
    }
    masquerBibliotheque();
    chargerMorceau(contenu, fichier.name);
    if (reprise) {
      definirSections(reprise.sections);
      definirNoteCourante(reprise.note);
      afficherMessageBibliotheque('Réglages restaurés pour ce morceau');
    }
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
  montrerBarre();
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
  quitterEditionSections();
  try {
    arreterLecture();
  } catch (erreur) {
    // rien à arrêter
  }
  idEnConfirmation = null;
  document.getElementById('boutonFermerBibliotheque').hidden = !partitionAffichee;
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
      const ajouter = document.createElement('button');
      ajouter.type = 'button';
      ajouter.className = 'ajouterPlaylist';
      ajouter.setAttribute('aria-label', 'Ajouter « ' + morceau.titre + ' » à une playlist');
      ajouter.textContent = '+';
      ajouter.addEventListener('click', () => ouvrirChoixPlaylist(morceau.id));
      ligne.append(ouvrir, ajouter, supprimer);
    }
    liste.append(ligne);
  });
}

// `depuisPlaylist` : ouverture par le bandeau de playlist (sinon on quitte la playlist) ;
// `fichePrete` : fiche déjà lue à l'avance. Renvoie vrai si le morceau est ouvert.
async function ouvrirMorceauBibliotheque(id, depuisPlaylist, fichePrete) {
  try {
    const morceau = fichePrete || await lireMorceau(id);
    if (!morceau) {
      await rafraichirBibliotheque();
      return false;
    }
    if (!depuisPlaylist) {
      quitterPlaylist(true);
    }
    idMorceauCourant = id;
    idImportEnCours = null;
    masquerBibliotheque();
    affichageMemorise = {
      piste: morceau.piste,
      notation: morceau.notation,
      vue: morceau.vue,
      zoom: morceau.zoom,
      modeAffichage: morceau.modeAffichage
    };
    chargerMorceau(morceau.fichier, morceau.nomFichier);
    definirSections(morceau.sections); // dessinées à la fin du rendu
    definirNoteCourante(morceau.note);
    return true;
  } catch (erreur) {
    afficherMessageBibliotheque('Impossible de lire ce morceau');
    return false;
  }
}

async function supprimerMorceauConfirme(id) {
  idEnConfirmation = null;
  try {
    await supprimerMorceau(id);
    if (idMorceauCourant === id) {
      idMorceauCourant = null;
      definirSections([]);
      effacerDessinSections();
      definirNoteCourante('');
      majBoutonsLecture();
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
    if (playlistsVisible()) {
      masquerPlaylists(); // les écrans de playlists sont au-dessus de la bibliothèque
      afficherBibliotheque();
    } else if (bibliothequeVisible() && partitionAffichee) {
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

// ---------- Écran toujours allumé ----------

let verrouEcran = null; // verrou « Screen Wake Lock » en cours, ou null
let demandeVerrouEnCours = false;

// Demande à Android de ne pas éteindre l'écran (essai silencieux : si l'API manque ou refuse, rien ne change)
async function garderEcranAllume() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') {
    return;
  }
  if (verrouEcran || demandeVerrouEnCours) {
    return;
  }
  demandeVerrouEnCours = true;
  try {
    const verrou = await navigator.wakeLock.request('screen');
    verrouEcran = verrou;
    // Android relâche le verrou en arrière-plan : on le redemande dès que l'app est visible
    verrou.addEventListener('release', () => {
      if (verrouEcran === verrou) {
        verrouEcran = null;
      }
      garderEcranAllume();
    });
  } catch (erreur) {
    // refusé (certaines versions demandent un geste) : on réessaie au premier toucher
  } finally {
    demandeVerrouEnCours = false;
  }
}

function initialiserEcranAllume() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      garderEcranAllume();
    }
  });
  document.addEventListener('pointerdown', garderEcranAllume, { once: true });
}

// ---------- Démarrage ----------

enregistrerServiceWorker();
initialiserLecteur();
initialiserOuverture();
initialiserCommandes();
initialiserBibliotheque();
proposerReprise();
initialiserEcranAllume();
garderEcranAllume();
