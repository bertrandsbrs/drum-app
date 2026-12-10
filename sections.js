// Version : Lot T – 10/12/2026

// Sections colorées : modèle, dessin sur la partition, édition, plan du morceau.
// Utilise l'objet `api` d'alphaTab ; ne connaît pas la bibliothèque (app.js fait le lien).
// Une section : { debut, fin, type, nom } (index de mesures, 0 = mesure 1, fin incluse).

// Couleurs : fond pâle, texte foncé, bloc du plan (partition) ; `tuile` : couleur pleine pour les fonds sombres
const TYPES_SECTION = {
  intro: { libelle: 'Intro', fond: '#e9eaee', texte: '#4b5563', plan: '#9ca3af', tuile: '#8E98AC' },
  couplet: { libelle: 'Couplet', fond: '#dbeafe', texte: '#1e40af', plan: '#3b82f6', tuile: '#6A97F0' },
  prerefrain: { libelle: 'Pré-refrain', fond: '#ede9fe', texte: '#5b21b6', plan: '#8b5cf6', tuile: '#A98AE6' },
  refrain: { libelle: 'Refrain', fond: '#ffe4c7', texte: '#9a3412', plan: '#f97316', tuile: '#F08A4B' },
  pont: { libelle: 'Pont', fond: '#dcfce7', texte: '#166534', plan: '#22c55e', tuile: '#5DBB7A' },
  solo: { libelle: 'Solo', fond: '#fce7f3', texte: '#9d174d', plan: '#ec4899', tuile: '#E07BB4' },
  break: { libelle: 'Break', fond: '#fee2e2', texte: '#991b1b', plan: '#dc2626', tuile: '#E5605A' },
  outro: { libelle: 'Outro', fond: '#d4d4d8', texte: '#27272a', plan: '#52525b', tuile: '#A1A1AA' },
  autre: { libelle: 'Autre', fond: '#efe4c4', texte: '#6b4e0f', plan: '#a16207', tuile: '#D1A54A' }
};

const FOND_SOMBRE = '#101215'; // même valeur que --fond (style.css)

// Mélange de `couleur` sur le fond sombre (`part` de 0 à 1), au format #rrggbb
function melangerSurFond(couleur, part) {
  return '#' + [1, 3, 5].map((i) => {
    const haut = parseInt(couleur.slice(i, i + 2), 16);
    const bas = parseInt(FOND_SOMBRE.slice(i, i + 2), 16);
    return Math.round(haut * part + bas * (1 - part)).toString(16).padStart(2, '0');
  }).join('');
}

// Couleurs d'une section sur fond sombre (tuiles) : { plein, fond, bord }
function couleursTuile(type) {
  const plein = (TYPES_SECTION[type] || TYPES_SECTION.autre).tuile;
  return { plein: plein, fond: melangerSurFond(plein, 0.22), bord: melangerSurFond(plein, 0.45) };
}

let listeSections = [];
let partitionDessinee = false; // vrai quand la partition affichée peut recevoir les sections
let zonesNoms = []; // noms dessinés : { section, x, y, l, h } (pour les toucher en édition)
let rappelsSections = {}; // surChangement(liste), surChoixSection(section), surFinEdition(), surSelection(selection), compterMesuresJouees(debut, fin)
let suiteProposee = null; // mesure proposée par « À la suite » (index), ou null
let edition = null; // mode édition : { debut, fin, choisie } ; null hors édition
let dernierePosition = { index: 0, fraction: 0 };

// ---------- Modèle ----------

function copierSection(section) {
  return { debut: section.debut, fin: section.fin, type: section.type, nom: section.nom || '' };
}

// Remplace la liste (les entrées invalides ou qui se chevauchent sont ignorées)
function definirSections(liste) {
  const triees = (Array.isArray(liste) ? liste : [])
    .filter((s) => s && Number.isInteger(s.debut) && Number.isInteger(s.fin) && s.debut >= 0 && s.fin >= s.debut
      && Object.prototype.hasOwnProperty.call(TYPES_SECTION, s.type))
    .map(copierSection)
    .sort((a, b) => a.debut - b.debut);
  listeSections = triees.filter((s, i) => i === 0 || s.debut > triees[i - 1].fin);
}

function lireSections() {
  return listeSections.map(copierSection);
}

function sectionALaMesure(index) {
  return listeSections.find((s) => index >= s.debut && index <= s.fin) || null;
}

// Prochaine section après la mesure `index` : { section, dans } (nombre de mesures avant son début)
function prochaineSection(index) {
  const section = listeSections.find((s) => s.debut > index);
  return section ? { section: section, dans: section.debut - index } : null;
}

// « Couplet 1 », « Couplet 2 »… seulement si le type apparaît plusieurs fois
function nomAffiche(section) {
  if (section.type === 'autre') {
    return section.nom || TYPES_SECTION.autre.libelle;
  }
  const memeType = listeSections.filter((s) => s.type === section.type);
  const libelle = TYPES_SECTION[section.type].libelle;
  if (memeType.length < 2) {
    return libelle;
  }
  return libelle + ' ' + (memeType.findIndex((s) => s.debut === section.debut) + 1);
}

// Noms courts pour la barre étroite (« Cplt 2 »), même numérotation que nomAffiche
const NOMS_ABREGES = { intro: 'Intro', couplet: 'Cplt', prerefrain: 'PréRef', refrain: 'Ref', pont: 'Pont', solo: 'Solo', break: 'Break', outro: 'Outro' };

function nomAbrege(section) {
  if (section.type === 'autre') {
    const nom = section.nom || TYPES_SECTION.autre.libelle;
    return nom.length <= 6 ? nom : nom.slice(0, 5) + '.';
  }
  // Le numéro éventuel est ce que nomAffiche ajoute après le libellé
  return NOMS_ABREGES[section.type] + nomAffiche(section).slice(TYPES_SECTION[section.type].libelle.length);
}

function sectionEnConflit(debut, fin) {
  return listeSections.find((s) => debut <= s.fin && fin >= s.debut) || null;
}

// ---------- Dessin sur la partition ----------

function boiteMesure(index) {
  const reperes = api.renderer && api.renderer.boundsLookup;
  return (reperes && reperes.findMasterBarByIndex(index)) || null;
}

function creerCalque(id) {
  let calque = document.getElementById(id);
  if (!calque) {
    calque = document.createElement('div');
    calque.id = id;
  }
  return calque;
}

function creerBloc(parent, classe, x, y, l, h) {
  const bloc = document.createElement('div');
  bloc.className = classe;
  bloc.style.left = x + 'px';
  bloc.style.top = y + 'px';
  bloc.style.width = l + 'px';
  bloc.style.height = h + 'px';
  parent.append(bloc);
  return bloc;
}

// Calques dans #partition (ils suivent donc l'aperçu du pincement) :
// fonds sous le curseur jaune, noms entre le curseur et les notes (rien de la partition n'est recouvert)
function preparerCalques() {
  const partition = document.getElementById('partition');
  const fonds = creerCalque('fondsSections');
  const noms = creerCalque('nomsSections');
  if (partition.firstChild !== fonds) {
    partition.prepend(fonds);
  }
  const surface = partition.querySelector('.at-surface');
  partition.insertBefore(noms, surface);
  fonds.textContent = '';
  noms.textContent = '';
  zonesNoms = [];
  return { fonds: fonds, noms: noms };
}

function dessinerSections() {
  if (!api.score) {
    return;
  }
  partitionDessinee = true;
  const calques = preparerCalques();

  listeSections.forEach((section) => {
    let lignePrecedente = null;
    for (let i = section.debut; i <= section.fin; i++) {
      const boite = boiteMesure(i);
      if (!boite) {
        continue;
      }
      const zone = boite.visualBounds;
      creerBloc(calques.fonds, 'fondSection', zone.x, zone.y, zone.w, zone.h).style.background = TYPES_SECTION[section.type].fond;

      // Nom au-dessus de la 1re mesure, répété (plus discret) à chaque nouvelle ligne
      const ligne = boite.staffSystemBounds;
      if (lignePrecedente === null || ligne !== lignePrecedente) {
        const nom = document.createElement('div');
        nom.className = 'nomSection' + (lignePrecedente === null ? '' : ' suite');
        nom.textContent = nomAffiche(section);
        nom.style.left = (zone.x + 12) + 'px'; // à droite du numéro de mesure
        nom.style.top = Math.max(0, boite.lineAlignedBounds.y - 17) + 'px';
        nom.style.color = TYPES_SECTION[section.type].texte;
        nom.style.background = TYPES_SECTION[section.type].fond;
        calques.noms.append(nom);
        zonesNoms.push({ section: section, x: nom.offsetLeft, y: nom.offsetTop, l: nom.offsetWidth, h: nom.offsetHeight });
      }
      lignePrecedente = ligne;
    }
  });

  dessinerSelection();
  dessinerPlan();
  majPositionSections(dernierePosition.index, dernierePosition.fraction);
}

// Nouveau morceau, ou partition non affichée : plus rien à montrer
function effacerDessinSections() {
  partitionDessinee = false;
  zonesNoms = [];
  ['fondsSections', 'nomsSections', 'selectionSections'].forEach((id) => {
    const calque = document.getElementById(id);
    if (calque) {
      calque.textContent = '';
    }
  });
  dernierePosition = { index: 0, fraction: 0 };
  document.getElementById('infosSection').textContent = '';
  majSuiteBarre('', null);
  dessinerPlan();
}

// ---------- Plan du morceau et prochaine section ----------

function dessinerPlan() {
  const plan = document.getElementById('planMorceau');
  const total = api.score ? api.score.masterBars.length : 0;
  const visible = partitionDessinee && listeSections.length > 0 && total > 0;
  plan.hidden = !visible;
  document.getElementById('conteneur').classList.toggle('avecPlan', visible);
  const blocs = document.getElementById('blocsPlan');
  blocs.textContent = '';
  if (!visible) {
    return;
  }
  const ajouterVide = (nombre) => {
    if (nombre > 0) {
      const vide = document.createElement('span');
      vide.className = 'blocPlan vide';
      vide.style.flexGrow = nombre;
      blocs.append(vide);
    }
  };
  let suivante = 0; // première mesure pas encore représentée
  listeSections.forEach((section) => {
    if (section.debut >= total) {
      return;
    }
    ajouterVide(section.debut - suivante);
    const fin = Math.min(section.fin, total - 1);
    const bloc = document.createElement('button');
    bloc.type = 'button';
    bloc.className = 'blocPlan';
    bloc.style.flexGrow = fin - section.debut + 1;
    bloc.style.setProperty('--couleur', TYPES_SECTION[section.type].plan);
    bloc.setAttribute('aria-label', 'Aller à ' + nomAffiche(section));
    bloc.addEventListener('click', () => {
      if (!edition && rappelsSections.surChoixSection) {
        rappelsSections.surChoixSection(copierSection(section));
      }
    });
    blocs.append(bloc);
    suivante = fin + 1;
  });
  ajouterVide(total - suivante);
}

// `index` : mesure en cours ; `fraction` : avancement dans cette mesure (0 à 1) ;
// `suite` (facultatif) : ce qui vient ensuite, { section, dans }, { boucle: true, dans } ou null ;
// absent = prochaine section dans l'ordre écrit
function majPositionSections(index, fraction, suite) {
  dernierePosition = { index: index, fraction: fraction };
  const total = api.score ? api.score.masterBars.length : 0;
  if (total > 0) {
    document.getElementById('reperePlan').style.left = (Math.min(1, (index + fraction) / total) * 100) + '%';
  }
  let prochaine = null;
  if (partitionDessinee) {
    prochaine = suite !== undefined ? suite : prochaineSection(index);
  }
  let texte = '';
  if (prochaine) {
    texte = (prochaine.boucle ? '🔁' : '→ ' + nomAffiche(prochaine.section))
      + (prochaine.dans > 1 ? ' dans ' + prochaine.dans : '');
  }
  const infos = document.getElementById('infosSection');
  if (infos.textContent !== texte) {
    infos.textContent = texte;
  }
  majSuiteBarre(texte, prochaine);
}

// Barre du bas : même texte que la pastille, dans la couleur de la section annoncée (ambre pour la boucle)
function majSuiteBarre(texte, prochaine) {
  const suivant = document.getElementById('suivantBarre');
  if (!suivant) {
    return;
  }
  if (suivant.textContent !== texte) {
    suivant.textContent = texte;
  }
  suivant.style.color = prochaine && prochaine.section ? couleursTuile(prochaine.section.type).plein
    : prochaine ? 'var(--accent)' : '';
}

// ---------- Édition ----------

function editionSectionsActive() {
  return edition !== null;
}

function consigne(texte) {
  document.getElementById('consigneSections').textContent = texte;
}

function consigneDeDepart() {
  consigne('Touche la 1re mesure (ou le nom d’une section)');
}

function commencerEditionSections() {
  edition = { debut: null, fin: null, choisie: null };
  document.getElementById('bandeauSections').hidden = false;
  // Voile dans la partition : on peut toujours la faire défiler, mais un toucher ne déplace pas la lecture
  const voile = creerCalque('voileSections');
  document.getElementById('partition').append(voile);
  voile.onclick = toucherEnEdition;
  ['mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointerup'].forEach((type) => {
    voile['on' + type] = (evenement) => evenement.stopPropagation();
  });
  consigneDeDepart();
}

function quitterEditionSections() {
  if (!edition) {
    return;
  }
  edition = null;
  fermerFeuilleSection();
  dessinerSelection();
  const voile = document.getElementById('voileSections');
  if (voile) {
    voile.remove();
  }
  masquerALaSuite();
  document.getElementById('bandeauSections').hidden = true;
  if (rappelsSections.surFinEdition) {
    rappelsSections.surFinEdition();
  }
}

// Mesure touchée (coordonnées dans #partition), ou null
function mesureAuPoint(x, y) {
  const total = api.score ? api.score.masterBars.length : 0;
  for (let i = 0; i < total; i++) {
    const boite = boiteMesure(i);
    if (!boite) {
      continue;
    }
    const zone = boite.realBounds;
    if (x >= zone.x && x < zone.x + zone.w && y >= zone.y && y < zone.y + zone.h) {
      return i;
    }
  }
  return null;
}

function toucherEnEdition(evenement) {
  evenement.stopPropagation();
  const cadre = evenement.currentTarget.getBoundingClientRect();
  const x = evenement.clientX - cadre.left;
  const y = evenement.clientY - cadre.top;

  // Le nom d'une section (avec une marge pour le doigt)
  const marge = 10;
  const nom = zonesNoms.find((z) => x >= z.x - marge && x <= z.x + z.l + marge && y >= z.y - marge && y <= z.y + z.h + marge);
  if (nom && edition.debut === null) {
    ouvrirFeuilleModification(nom.section);
    return;
  }
  const index = mesureAuPoint(x, y);
  if (index === null) {
    return;
  }
  choisirMesureEdition(index);
}

// Une mesure choisie en édition (sur la partition ou sur les tuiles) : 1re mesure, puis dernière, puis choix du type
function choisirMesureEdition(index) {
  if (!edition) {
    return;
  }
  masquerALaSuite();
  if (edition.choisie || edition.fin !== null) {
    annulerChoixSection(); // panneau ouvert : un toucher ailleurs recommence
  }
  if (edition.debut === null) {
    const occupee = sectionALaMesure(index);
    if (occupee) {
      consigne('Déjà dans « ' + nomAffiche(occupee) + ' » : touche son nom pour la modifier');
      return;
    }
    edition.debut = index;
    consigne('Touche la dernière mesure');
    dessinerSelection();
    return;
  }
  const debut = Math.min(edition.debut, index);
  const fin = Math.max(edition.debut, index);
  const conflit = sectionEnConflit(debut, fin);
  if (conflit) {
    annulerChoixSection();
    consigne('Impossible : chevauche « ' + nomAffiche(conflit) + ' ». Recommence.');
    return;
  }
  edition.debut = debut;
  edition.fin = fin;
  dessinerSelection();
  consigne('Choisis le type');
  ouvrirFeuilleCreation();
}

// Mesures choisies éclairées pendant l'édition
function dessinerSelection() {
  const calque = creerCalque('selectionSections');
  calque.textContent = '';
  if (!edition || edition.debut === null) {
    if (rappelsSections.surSelection) {
      rappelsSections.surSelection(null);
    }
    return;
  }
  document.getElementById('partition').append(calque);
  const fin = edition.fin === null ? edition.debut : edition.fin;
  if (rappelsSections.surSelection) {
    rappelsSections.surSelection({ debut: edition.debut, fin: fin });
  }
  for (let i = edition.debut; i <= fin; i++) {
    const boite = boiteMesure(i);
    if (boite) {
      const zone = boite.visualBounds;
      creerBloc(calque, 'mesureChoisie', zone.x, zone.y, zone.w, zone.h);
    }
  }
}

function annulerChoixSection() {
  masquerALaSuite();
  edition.debut = null;
  edition.fin = null;
  edition.choisie = null;
  fermerFeuilleSection();
  dessinerSelection();
  consigneDeDepart();
}

// ----- Panneau du bas : choix du type, renommer, supprimer -----

function fermerFeuilleSection() {
  const feuille = document.getElementById('feuilleSection');
  feuille.hidden = true;
  feuille.textContent = '';
}

function creerBouton(parent, texte, classe, action) {
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = classe;
  bouton.textContent = texte;
  bouton.addEventListener('click', action);
  parent.append(bouton);
  return bouton;
}

// Boutons de type aux couleurs de la palette + champ texte pour « Autre »
function remplirTypes(feuille, nomActuel, typeActuel, choisir) {
  const grille = document.createElement('div');
  grille.className = 'grilleTypes';
  const saisie = document.createElement('div');
  saisie.className = 'saisieAutre';
  saisie.hidden = typeActuel !== 'autre';
  const champ = document.createElement('input');
  champ.type = 'text';
  champ.maxLength = 30;
  champ.placeholder = 'Nom de la section';
  champ.value = nomActuel;
  champ.setAttribute('aria-label', 'Nom de la section');
  saisie.append(champ);
  const valider = () => choisir('autre', champ.value.trim());
  creerBouton(saisie, typeActuel === 'autre' ? 'Renommer' : 'OK', 'boutonSimple', valider);
  champ.addEventListener('keydown', (evenement) => {
    if (evenement.key === 'Enter') {
      valider();
    }
  });
  Object.keys(TYPES_SECTION).forEach((type) => {
    const couleurs = TYPES_SECTION[type];
    const bouton = creerBouton(grille, couleurs.libelle, 'boutonType' + (type === typeActuel ? ' actuel' : ''), () => {
      if (type === 'autre') {
        saisie.hidden = false;
        champ.focus();
      } else {
        choisir(type, '');
      }
    });
    bouton.style.background = couleurs.fond;
    bouton.style.color = couleurs.texte;
    bouton.style.borderColor = couleurs.plan;
  });
  feuille.append(grille, saisie);
}

function titreFeuille(feuille, texte) {
  const titre = document.createElement('p');
  titre.className = 'titreFeuille';
  titre.textContent = texte;
  feuille.append(titre);
}

function texteMesures(debut, fin) {
  const nombre = fin - debut + 1;
  const numeros = debut === fin ? '(n° ' + (debut + 1) + ')' : '(n° ' + (debut + 1) + ' à ' + (fin + 1) + ')';
  // Avec une reprise, la section est jouée plus de fois qu'elle n'est écrite : « 8 mesures jouées (n° 3 à 6) »
  const jouees = rappelsSections.compterMesuresJouees ? rappelsSections.compterMesuresJouees(debut, fin) : nombre;
  if (jouees !== nombre) {
    return jouees + ' mesures jouées ' + numeros;
  }
  return (nombre === 1 ? '1 mesure ' : nombre + ' mesures ') + numeros;
}

// Feuille de modification de la section qui commence à la mesure `debut` (en-tête touché sur les tuiles)
function modifierSectionEdition(debut) {
  if (!edition || edition.debut !== null) {
    return;
  }
  const section = listeSections.find((s) => s.debut === debut);
  if (section) {
    ouvrirFeuilleModification(section);
  }
}

// « À la suite » : après une création, propose de commencer la section suivante juste après
function masquerALaSuite() {
  suiteProposee = null;
  const bouton = document.getElementById('boutonALaSuite');
  if (bouton) {
    bouton.hidden = true;
  }
}

function proposerALaSuite(fin) {
  const total = api && api.score ? api.score.masterBars.length : 0;
  const suivante = fin + 1;
  if (!edition || suivante >= total || sectionALaMesure(suivante)) {
    return;
  }
  suiteProposee = suivante;
  document.getElementById('boutonALaSuite').hidden = false;
}

function commencerALaSuite() {
  if (!edition || suiteProposee === null) {
    return;
  }
  const debut = suiteProposee;
  masquerALaSuite();
  edition.debut = debut;
  edition.fin = null;
  dessinerSelection();
  consigne('Touche la dernière mesure');
}

function ouvrirFeuilleCreation() {
  const feuille = document.getElementById('feuilleSection');
  fermerFeuilleSection();
  titreFeuille(feuille, 'Nouvelle section : ' + texteMesures(edition.debut, edition.fin));
  remplirTypes(feuille, '', null, (type, nom) => {
    listeSections.push({ debut: edition.debut, fin: edition.fin, type: type, nom: nom });
    listeSections.sort((a, b) => a.debut - b.debut);
    const finCreee = edition.fin;
    enregistrerModification();
    proposerALaSuite(finCreee);
  });
  creerBouton(feuille, 'Annuler', 'boutonSimple gris', annulerChoixSection);
  feuille.hidden = false;
}

function ouvrirFeuilleModification(section) {
  annulerChoixSection();
  edition.choisie = section;
  const feuille = document.getElementById('feuilleSection');
  titreFeuille(feuille, nomAffiche(section) + ' : ' + texteMesures(section.debut, section.fin));
  remplirTypes(feuille, section.nom, section.type, (type, nom) => {
    section.type = type;
    section.nom = nom;
    enregistrerModification();
  });
  const actions = document.createElement('div');
  actions.className = 'actionsFeuille';
  creerBouton(actions, 'Supprimer', 'boutonSimple rouge', () => confirmerSuppressionSection(section));
  creerBouton(actions, 'Annuler', 'boutonSimple gris', annulerChoixSection);
  feuille.append(actions);
  feuille.hidden = false;
}

// Confirmation dans l'app (pas de boîte native)
function confirmerSuppressionSection(section) {
  const feuille = document.getElementById('feuilleSection');
  feuille.textContent = '';
  titreFeuille(feuille, 'Supprimer « ' + nomAffiche(section) + ' » ?');
  const actions = document.createElement('div');
  actions.className = 'actionsFeuille';
  creerBouton(actions, 'Supprimer', 'boutonSimple rouge', () => {
    listeSections = listeSections.filter((s) => s !== section);
    enregistrerModification();
  });
  creerBouton(actions, 'Annuler', 'boutonSimple gris', annulerChoixSection);
  feuille.append(actions);
}

// Chaque changement est redessiné et enregistré tout de suite
function enregistrerModification() {
  annulerChoixSection();
  dessinerSections();
  if (rappelsSections.surChangement) {
    rappelsSections.surChangement(lireSections());
  }
}

function initialiserSections(rappels) {
  rappelsSections = rappels || {};
  document.getElementById('boutonTerminerSections').addEventListener('click', quitterEditionSections);
  document.getElementById('boutonALaSuite').addEventListener('click', commencerALaSuite);
}
