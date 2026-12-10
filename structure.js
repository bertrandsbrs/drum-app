// Version : Lot S – 10/12/2026

// Vue Structure : grille de mesures, une rangée par section, et suivi de la lecture.
// Utilise l'objet `api` d'alphaTab et les fonctions de sections.js (lireSections, nomAffiche, TYPES_SECTION,
// editionSectionsActive, choisirMesureEdition, modifierSectionEdition).
// Ne connaît pas la bibliothèque : app.js fait le lien (rappels surChoixMesure, surChoixSection, surModifierSections).
// Depuis le Lot N, c'est aussi le point d'entrée de l'édition des sections sur les tuiles.
// Depuis le Lot O : appui long (boucle), rappels surAppuiLongRang(rang) et surAppuiLongSection(section, debut, fin).
// Depuis le Lot Q : note du morceau sous le résumé (definirNoteStructure), rappel surModifierNote().

const MESURES_PAR_GROUPE = 4;

let rappelsStructure = {}; // surChoixRang(rang), surChoixMesure(index), surChoixSection(section), surModifierSections(), lireMesuresJouees()
let signatureStructure = ''; // contenu de la grille actuelle (évite de la refaire pour rien)
let casesStructure = []; // tuile de chaque mesure jouée (indexée par rang joué)
let rangeesStructure = []; // rangée de chaque mesure jouée : { element, nom, section, premierRang, nombre }
let rangsParIndexStructure = []; // pour chaque mesure écrite, les rangs joués de ses passages
let mesuresJoueesStructure = []; // [{ index, debut, fin }] dans l'ordre de lecture
let mesureEnCoursStructure = -1; // rang joué en cours
let positionStructure = 0; // dernier rang reçu (pour remarquer la tuile après une reconstruction)
let boutonModifierStructure = null; // bouton « Modifier les sections » en bas de la grille
let casesChoisiesStructure = []; // cases marquées « choisie » pendant l'édition
let avanceeStructure = 0; // dernière avancée posée dans la case en cours (0 à 1)
let boucleStructure = { boucle: null, choix: null }; // boucle à marquer sur les tuiles

// ---------- Appui long (boucle) ----------

const DUREE_APPUI_LONG_MS = 500;
const BOUGE_MAX_PX = 10;
let toucherAIgnorer = false; // vrai après un appui long : le clic qui suit ne doit rien faire

// Le clic qui suit un appui long est avalé, où qu'il tombe
document.addEventListener('click', (evenement) => {
  if (!toucherAIgnorer) {
    return;
  }
  toucherAIgnorer = false;
  evenement.stopPropagation();
  evenement.preventDefault();
}, true);
document.addEventListener('pointerdown', () => {
  toucherAIgnorer = false;
}, true);

// `action(x, y)` après 500 ms sans bouger de plus de 10 px. Rien pendant l'édition des sections.
// Un 2e doigt (pincement) ou un défilement annule l'appui.
function brancherAppuiLong(element, action) {
  let appui = null; // { minuteur, x, y }
  const annuler = () => {
    if (appui) {
      clearTimeout(appui.minuteur);
      appui = null;
    }
  };
  element.addEventListener('pointerdown', (evenement) => {
    annuler();
    if (!evenement.isPrimary || evenement.button !== 0 || editionSectionsActive()) {
      return;
    }
    const x = evenement.clientX;
    const y = evenement.clientY;
    appui = {
      x: x,
      y: y,
      minuteur: setTimeout(() => {
        appui = null;
        toucherAIgnorer = true;
        if (navigator.vibrate) {
          navigator.vibrate(30);
        }
        action(x, y);
      }, DUREE_APPUI_LONG_MS)
    };
  });
  element.addEventListener('pointermove', (evenement) => {
    if (appui && Math.hypot(evenement.clientX - appui.x, evenement.clientY - appui.y) > BOUGE_MAX_PX) {
      annuler();
    }
  });
  element.addEventListener('pointerup', annuler);
  element.addEventListener('pointercancel', annuler);
  element.addEventListener('pointerleave', annuler);
  element.addEventListener('scroll', annuler);
  element.addEventListener('contextmenu', (evenement) => evenement.preventDefault());
}

// Boucle posée (`boucle` : { rangDebut, rangFin }) ou début en attente de la fin (`choix` : rang)
function marquerBoucleStructure(boucle, choix) {
  boucleStructure = { boucle: boucle, choix: choix };
  casesStructure.forEach((c, rang) => {
    c.classList.toggle('dansBoucle', !!boucle && rang >= boucle.rangDebut && rang <= boucle.rangFin);
    c.classList.toggle('debutBoucle', rang === choix);
  });
}

// ---------- Note du morceau ----------

let noteStructure = ''; // note du morceau ouvert ('' = aucune)

function definirNoteStructure(texte) {
  noteStructure = texte || '';
  placerNoteStructure();
}

// Pose, met à jour ou retire la note sous la ligne de résumé, sans refaire la grille
function placerNoteStructure() {
  const grille = document.getElementById('grilleStructure');
  const resume = grille.querySelector('.resumeStructure');
  let note = grille.querySelector('.noteStructure');
  if (!noteStructure || !resume) {
    if (note) {
      note.remove();
    }
    return;
  }
  if (!note) {
    note = document.createElement('button');
    note.type = 'button';
    note.className = 'noteStructure';
    note.append(document.createElement('span'));
    note.addEventListener('click', () => {
      if (!editionSectionsActive() && rappelsStructure.surModifierNote) {
        rappelsStructure.surModifierNote();
      }
    });
    resume.after(note);
  }
  note.firstChild.textContent = noteStructure;
}

// ---------- Affichage ----------

function structureVisible() {
  return !document.getElementById('vueStructure').hidden;
}

// Montre ou cache la grille. La partition reste rendue derrière (jamais display: none).
function afficherStructure(visible) {
  const vue = document.getElementById('vueStructure');
  if (!visible === vue.hidden) {
    return;
  }
  vue.hidden = !visible;
  document.getElementById('zonePartition').classList.toggle('sousStructure', visible);
  document.body.classList.toggle('vueStructure', visible);
  majBoutonVue(visible);
  if (visible) {
    garderCaseVisible();
  }
}

// Le bouton de la barre montre la vue où l'on va : grille si la partition est affichée, partition si la Structure l'est
const ICONE_VOIR_STRUCTURE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3 4h4v4H3zM9 4h4v4H9zM15 4h6v4h-6zM3 10h6v4H3zM11 10h5v4h-5zM18 10h3v4h-3zM3 16h4v4H3zM9 16h4v4H9z"/></svg>';
const ICONE_VOIR_PARTITION = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3 3h18v2H3zM3 7h18v2H3zM3 11h18v2H3zM3 15h18v2H3zM3 19h18v2H3z"/></svg>';

function majBoutonVue(structureAffichee) {
  const bouton = document.getElementById('boutonVueStructure');
  bouton.innerHTML = structureAffichee ? ICONE_VOIR_PARTITION : ICONE_VOIR_STRUCTURE;
  bouton.setAttribute('aria-label', structureAffichee ? 'Voir la partition' : 'Voir la structure');
}

// ---------- Construction de la grille ----------
// Une tuile par mesure JOUÉE (tâche 50) : reprises, 1re / 2e fins, D.S. / coda dépliées, dans l'ordre de lecture.
// Les tuiles, les rangées et la mesure en cours sont indexées par RANG JOUÉ ; `index` = mesure écrite (0 = mesure 1).
// Les sections restent posées sur les mesures écrites : une section couvre tous ses passages.

// `nombre` : nombre de tuiles de la rangée, affiché après le nom (« · 8 mes. »)
// `section` : la section de la rangée (son en-tête devient un bouton), ou null hors section
// `premierRang` : rang joué de sa 1re tuile (toucher l'en-tête = aller à ce passage)
function creerRangee(libelle, couleurs, nombre, section, premierRang) {
  const rangee = document.createElement('div');
  rangee.className = 'rangeeStructure';
  const entete = document.createElement(section ? 'button' : 'div');
  entete.className = 'enteteStructure';
  if (section) {
    entete.type = 'button';
    entete.classList.add('enteteBouton');
    const debutSection = section.debut;
    brancherAppuiLong(entete, () => {
      if (rappelsStructure.surAppuiLongSection) {
        rappelsStructure.surAppuiLongSection(section, premierRang, premierRang + nombre - 1); // cette rangée
      }
    });
    entete.addEventListener('click', () => {
      if (editionSectionsActive()) {
        modifierSectionEdition(debutSection); // en édition : feuille de modification de la section
      } else if (rappelsStructure.surChoixRang) {
        rappelsStructure.surChoixRang(premierRang); // sinon : le curseur va au début de ce passage
      } else if (rappelsStructure.surChoixSection) {
        rappelsStructure.surChoixSection(section);
      }
    });
  }
  const nom = document.createElement('span');
  nom.className = 'nomStructure';
  nom.textContent = libelle;
  if (couleurs) {
    rangee.style.setProperty('--pleinTuile', couleurs.plein); // carré, nom et tuile en cours
  }
  const total = document.createElement('span');
  total.className = 'totalStructure';
  total.textContent = ' · ' + nombre + ' mes.';
  entete.append(nom, total);
  const cases = document.createElement('div');
  cases.className = 'casesStructure';
  rangee.append(entete, cases);
  return { element: rangee, nom: nom, cases: cases, section: section, premierRang: premierRang, nombre: nombre };
}

// Ajoute les tuiles des rangs `rangs` (liste de rangs joués) à une rangée, groupées par 4
function remplirRangee(rangee, rangs, section) {
  let groupe = null;
  rangs.forEach((rang, position) => {
    const index = mesuresJoueesStructure[rang].index;
    if (!groupe || position % MESURES_PAR_GROUPE === 0) {
      groupe = document.createElement('div');
      groupe.className = 'groupeStructure';
      rangee.cases.append(groupe);
    }
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'caseStructure';
    // Numéro = position dans la rangée (recommence à 1 à chaque section)
    bouton.textContent = String(position + 1);
    bouton.setAttribute('aria-label', 'Mesure ' + (position + 1)
      + (section ? ' de ' + nomAffiche(section) : ' hors section') + ', n° ' + (index + 1));
    if (section) {
      const couleurs = couleursTuile(section.type);
      bouton.style.setProperty('--fondTuile', couleurs.fond);
      bouton.style.setProperty('--bordTuile', couleurs.bord);
    }
    bouton.addEventListener('click', () => {
      if (editionSectionsActive()) {
        choisirMesureEdition(index); // en édition : choix de la 1re puis de la dernière mesure (écrites)
      } else if (rappelsStructure.surChoixRang) {
        rappelsStructure.surChoixRang(rang); // le passage touché, pas forcément le 1er
      } else if (rappelsStructure.surChoixMesure) {
        rappelsStructure.surChoixMesure(index);
      }
    });
    brancherAppuiLong(bouton, () => {
      if (rappelsStructure.surAppuiLongRang) {
        rappelsStructure.surAppuiLongRang(rang);
      }
    });
    groupe.append(bouton);
    casesStructure[rang] = bouton;
    rangeesStructure[rang] = rangee;
    if (!rangsParIndexStructure[index]) {
      rangsParIndexStructure[index] = [];
    }
    rangsParIndexStructure[index].push(rang);
  });
}

// Mesures jouées : donnée par app.js (table des temps d'alphaTab) ; sans elle, une entrée par mesure écrite
function lireListeJouee(total) {
  const liste = rappelsStructure.lireMesuresJouees ? rappelsStructure.lireMesuresJouees() : null;
  if (liste && liste.length) {
    return liste;
  }
  const ecrites = [];
  for (let i = 0; i < total; i++) {
    ecrites.push({ index: i });
  }
  return ecrites;
}

// Refait la grille depuis les mesures jouées du morceau et les sections posées
function construireStructure() {
  const total = api && api.score ? api.score.masterBars.length : 0;
  const sections = lireSections();
  const liste = total === 0 ? [] : lireListeJouee(total);
  const signature = total + '|' + liste.length + '|' + liste.map((m) => m.index).join(',') + '|' + JSON.stringify(sections);
  if (signature === signatureStructure) {
    return;
  }
  signatureStructure = signature;
  mesuresJoueesStructure = liste;
  const grille = document.getElementById('grilleStructure');
  grille.textContent = '';
  casesStructure = [];
  rangeesStructure = [];
  rangsParIndexStructure = [];
  casesChoisiesStructure = [];
  boutonModifierStructure = null;
  mesureEnCoursStructure = -1;
  if (total === 0) {
    return;
  }

  // Ligne de résumé au-dessus de la grille : « 72 mesures · 11 sections » (mesures jouées)
  const nombreSections = sections.filter((section) => section.debut < total).length;
  const resume = document.createElement('p');
  resume.className = 'resumeStructure';
  resume.textContent = liste.length + (liste.length > 1 ? ' mesures' : ' mesure')
    + (nombreSections > 0 ? ' · ' + nombreSections + (nombreSections > 1 ? ' sections' : ' section') : '');
  grille.append(resume);
  placerNoteStructure();

  // Une rangée par section (nouvelle rangée seulement quand la section change), « — » hors section
  const sectionDe = (index) => sections.find((s) => index >= s.debut && index <= s.fin) || null;
  const groupes = []; // { section, rangs }
  liste.forEach((mesure, rang) => {
    const section = sectionDe(mesure.index);
    const dernier = groupes[groupes.length - 1];
    if (dernier && (dernier.section ? dernier.section.debut : -1) === (section ? section.debut : -1)) {
      dernier.rangs.push(rang);
    } else {
      groupes.push({ section: section, rangs: [rang] });
    }
  });
  groupes.forEach((groupe) => {
    const section = groupe.section;
    const rangee = section
      ? creerRangee(nomAffiche(section), couleursTuile(section.type), groupe.rangs.length, section, groupe.rangs[0])
      : creerRangee('—', null, groupe.rangs.length, null, groupe.rangs[0]);
    if (section) {
      rangee.element.dataset.debut = String(section.debut);
    } else {
      rangee.element.classList.add('horsSection');
    }
    remplirRangee(rangee, groupe.rangs, section);
    grille.append(rangee.element);
  });

  if (sections.length === 0) {
    const aide = document.createElement('p');
    aide.className = 'aideStructure';
    aide.textContent = 'Pas encore de section : touche « Modifier les sections ».';
    grille.append(aide);
  }
  boutonModifierStructure = document.createElement('button');
  boutonModifierStructure.type = 'button';
  boutonModifierStructure.className = 'boutonModifierStructure';
  boutonModifierStructure.textContent = '✎ Modifier les sections';
  boutonModifierStructure.addEventListener('click', () => {
    if (rappelsStructure.surModifierSections) {
      rappelsStructure.surModifierSections();
    }
  });
  grille.append(boutonModifierStructure);
  majBoutonModifierStructure();
  marquerBoucleStructure(boucleStructure.boucle, boucleStructure.choix);
  marquerMesure(positionStructure < liste.length ? positionStructure : 0);
}

// Position d'un rang dans sa rangée, pour la barre et la pastille : { section, position, total } (section null hors section)
function infoRangeeStructure(rang) {
  const rangee = rangeesStructure[rang];
  if (!rangee) {
    return null;
  }
  return { section: rangee.section, position: rang - rangee.premierRang + 1, total: rangee.nombre };
}

// Rang à utiliser pour la mesure écrite `index` : la mesure en cours si c'est elle, sinon son 1er passage
function rangPourMesureStructure(index) {
  const courant = mesuresJoueesStructure[mesureEnCoursStructure];
  if (courant && courant.index === index) {
    return mesureEnCoursStructure;
  }
  const rangs = rangsParIndexStructure[index];
  return rangs && rangs.length ? rangs[0] : -1;
}

// ---------- Suivi de la lecture ----------

// Fait défiler la grille pour garder la case en cours visible (seulement si la vue est affichée)
function garderCaseVisible() {
  const vue = document.getElementById('vueStructure');
  const caseEnCours = casesStructure[mesureEnCoursStructure];
  if (vue.hidden || !caseEnCours) {
    return;
  }
  const cadre = vue.getBoundingClientRect();
  const boite = caseEnCours.getBoundingClientRect();
  const marge = 90; // place pour la pastille de lecture en bas
  if (boite.top < cadre.top + 8) {
    vue.scrollTop += boite.top - cadre.top - 16;
  } else if (boite.bottom > cadre.bottom - marge) {
    vue.scrollTop += boite.bottom - cadre.bottom + marge;
  }
}

// Grise les tuiles avant le rang en cours, et les rangées entièrement jouées.
// Ne touche qu'aux tuiles entre l'ancien et le nouveau rang (pas toute la grille à chaque tick).
function marquerJouees(ancien, nouveau) {
  const avant = casesStructure[ancien] ? ancien : 0;
  const apres = casesStructure[nouveau] ? nouveau : 0; // sans position : aucune tuile jouée
  const rangees = new Set();
  for (let rang = Math.min(avant, apres); rang <= Math.max(avant, apres); rang++) {
    if (casesStructure[rang]) {
      casesStructure[rang].classList.toggle('jouee', rang < apres);
      rangees.add(rangeesStructure[rang]);
    }
  }
  rangees.forEach((rangee) => {
    rangee.element.classList.toggle('jouee', rangee.premierRang + rangee.nombre <= apres);
  });
}

function marquerMesure(index) {
  marquerJouees(mesureEnCoursStructure, index);
  const ancienne = casesStructure[mesureEnCoursStructure];
  if (ancienne) {
    ancienne.classList.remove('enCours');
    ancienne.style.removeProperty('--avancee');
    const ancienneRangee = rangeesStructure[mesureEnCoursStructure];
    if (ancienneRangee) {
      ancienneRangee.element.classList.remove('enCours');
    }
  }
  mesureEnCoursStructure = index;
  const nouvelle = casesStructure[index];
  avanceeStructure = 0;
  if (nouvelle) {
    nouvelle.classList.add('enCours');
    nouvelle.style.setProperty('--avancee', '0');
    const rangee = rangeesStructure[index];
    if (rangee && !rangee.element.classList.contains('horsSection')) {
      rangee.element.classList.add('enCours');
    }
  }
}

// `index` : mesure écrite en cours (0 = mesure 1) ; marque la tuile en cours si c'est elle, sinon son 1er passage.
function majPositionStructure(index) {
  const rang = rangPourMesureStructure(index);
  majPositionStructureAuRang(rang >= 0 ? rang : index);
}

// `rang` : rang joué en cours (suivi de la lecture, toucher d'une tuile). Appelée à chaque changement de position.
function majPositionStructureAuRang(rang) {
  positionStructure = rang;
  if (rang === mesureEnCoursStructure && casesStructure[rang] && casesStructure[rang].classList.contains('enCours')) {
    return; // rien n'a changé : pas de travail à chaque tick
  }
  marquerMesure(rang);
  garderCaseVisible();
}

// « Modifier les sections » : caché pendant l'édition, désactivé hors bibliothèque (comme ☰ → Sections)
function majBoutonModifierStructure() {
  if (!boutonModifierStructure) {
    return;
  }
  boutonModifierStructure.hidden = editionSectionsActive();
  boutonModifierStructure.disabled = document.getElementById('boutonSections').disabled;
}

// Mesures choisies pendant l'édition (`selection` : { debut, fin } ou null) : bord épais ambre
function marquerSelectionStructure(selection) {
  casesChoisiesStructure.forEach((c) => c.classList.remove('choisie'));
  casesChoisiesStructure = [];
  if (!selection) {
    return;
  }
  for (let i = selection.debut; i <= selection.fin; i++) {
    // toutes les tuiles de la mesure écrite (ses différents passages)
    (rangsParIndexStructure[i] || []).forEach((rang) => {
      const c = casesStructure[rang];
      if (c) {
        c.classList.add('choisie');
        casesChoisiesStructure.push(c);
      }
    });
  }
}

// `fraction` : avancement dans la mesure en cours (0 à 1) ; barre dans la case, rien si la vue est cachée
function majAvanceeStructure(fraction) {
  if (!structureVisible()) {
    return;
  }
  const caseEnCours = casesStructure[mesureEnCoursStructure];
  if (!caseEnCours) {
    return;
  }
  const valeur = Math.round(Math.max(0, Math.min(1, fraction || 0)) * 100) / 100;
  if (valeur === avanceeStructure) {
    return; // pas de travail inutile à chaque tick
  }
  avanceeStructure = valeur;
  caseEnCours.style.setProperty('--avancee', String(valeur));
}

function initialiserStructure(rappels) {
  rappelsStructure = rappels || {};
}
