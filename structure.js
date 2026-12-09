// Version : Lot N – 09/12/2026

// Vue Structure : grille de mesures, une rangée par section, et suivi de la lecture.
// Utilise l'objet `api` d'alphaTab et les fonctions de sections.js (lireSections, nomAffiche, TYPES_SECTION,
// editionSectionsActive, choisirMesureEdition, modifierSectionEdition).
// Ne connaît pas la bibliothèque : app.js fait le lien (rappels surChoixMesure, surChoixSection, surModifierSections).
// Depuis le Lot N, c'est aussi le point d'entrée de l'édition des sections sur les tuiles.

const MESURES_PAR_GROUPE = 4;

let rappelsStructure = {}; // surChoixMesure(index), surChoixSection(section), surModifierSections()
let signatureStructure = ''; // contenu de la grille actuelle (évite de la refaire pour rien)
let casesStructure = []; // case de chaque mesure
let rangeesStructure = []; // rangée de chaque mesure : { element, nom }
let mesureEnCoursStructure = -1; // index de la mesure marquée en jaune
let positionStructure = 0; // dernière position reçue (pour remarquer la mesure après une reconstruction)
let boutonModifierStructure = null; // bouton « Modifier les sections » en bas de la grille
let casesChoisiesStructure = []; // cases marquées « choisie » pendant l'édition
let avanceeStructure = 0; // dernière avancée posée dans la case en cours (0 à 1)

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

// `nombre` : nombre de mesures de la rangée, affiché après le nom (« · 8 mes. »)
// `section` : la section de la rangée (son en-tête devient un bouton), ou null hors section
function creerRangee(libelle, couleurs, nombre, section) {
  const rangee = document.createElement('div');
  rangee.className = 'rangeeStructure';
  const entete = document.createElement(section ? 'button' : 'div');
  entete.className = 'enteteStructure';
  if (section) {
    entete.type = 'button';
    entete.classList.add('enteteBouton');
    const debutSection = section.debut;
    entete.addEventListener('click', () => {
      if (editionSectionsActive()) {
        modifierSectionEdition(debutSection); // en édition : feuille de modification de la section
      } else if (rappelsStructure.surChoixSection) {
        rappelsStructure.surChoixSection(section); // sinon : le curseur va au début de la section
      }
    });
  }
  const nom = document.createElement('span');
  nom.className = 'nomStructure';
  nom.textContent = libelle;
  if (couleurs) {
    nom.style.color = couleurs.texte;
  }
  const total = document.createElement('span');
  total.className = 'totalStructure';
  total.textContent = ' · ' + nombre + ' mes.';
  entete.append(nom, total);
  const cases = document.createElement('div');
  cases.className = 'casesStructure';
  rangee.append(entete, cases);
  return { element: rangee, nom: nom, cases: cases };
}

// Ajoute les mesures debut..fin (incluses) à une rangée, groupées par 4
function remplirRangee(rangee, debut, fin, section) {
  let groupe = null;
  for (let i = debut; i <= fin; i++) {
    if (!groupe || (i - debut) % MESURES_PAR_GROUPE === 0) {
      groupe = document.createElement('div');
      groupe.className = 'groupeStructure';
      rangee.cases.append(groupe);
    }
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'caseStructure';
    // Numéro = position dans la rangée (recommence à 1 à chaque section)
    bouton.textContent = String(i - debut + 1);
    bouton.setAttribute('aria-label', 'Mesure ' + (i - debut + 1)
      + (section ? ' de ' + nomAffiche(section) : ' hors section') + ', n° ' + (i + 1));
    if (section) {
      const couleurs = TYPES_SECTION[section.type];
      bouton.style.setProperty('--fond', couleurs.fond);
      bouton.style.setProperty('--bord', couleurs.texte);
      bouton.style.setProperty('--texte', couleurs.texte);
    }
    const index = i;
    bouton.addEventListener('click', () => {
      if (editionSectionsActive()) {
        choisirMesureEdition(index); // en édition : choix de la 1re puis de la dernière mesure
      } else if (rappelsStructure.surChoixMesure) {
        rappelsStructure.surChoixMesure(index);
      }
    });
    groupe.append(bouton);
    casesStructure[i] = bouton;
    rangeesStructure[i] = rangee;
  }
}

// Refait la grille depuis les mesures du morceau et les sections posées
function construireStructure() {
  const total = api && api.score ? api.score.masterBars.length : 0;
  const sections = lireSections();
  const signature = total + '|' + JSON.stringify(sections);
  if (signature === signatureStructure) {
    return;
  }
  signatureStructure = signature;
  const grille = document.getElementById('grilleStructure');
  grille.textContent = '';
  casesStructure = [];
  rangeesStructure = [];
  casesChoisiesStructure = [];
  boutonModifierStructure = null;
  mesureEnCoursStructure = -1;
  if (total === 0) {
    return;
  }

  // Ligne de résumé au-dessus de la grille : « 72 mesures · 11 sections »
  const nombreSections = sections.filter((section) => section.debut < total).length;
  const resume = document.createElement('p');
  resume.className = 'resumeStructure';
  resume.textContent = total + (total > 1 ? ' mesures' : ' mesure')
    + (nombreSections > 0 ? ' · ' + nombreSections + (nombreSections > 1 ? ' sections' : ' section') : '');
  grille.append(resume);

  // Une rangée par section, et des rangées « — » pour les mesures qui n'en ont pas
  let suivante = 0; // première mesure pas encore placée
  const horsSection = (debut, fin) => {
    if (fin >= debut) {
      const rangee = creerRangee('—', null, fin - debut + 1, null);
      rangee.element.classList.add('horsSection');
      remplirRangee(rangee, debut, fin, null);
      grille.append(rangee.element);
    }
  };
  sections.forEach((section) => {
    if (section.debut >= total) {
      return;
    }
    horsSection(suivante, section.debut - 1);
    const fin = Math.min(section.fin, total - 1);
    const rangee = creerRangee(nomAffiche(section), TYPES_SECTION[section.type], fin - section.debut + 1, section);
    rangee.element.dataset.debut = String(section.debut);
    remplirRangee(rangee, section.debut, fin, section);
    grille.append(rangee.element);
    suivante = fin + 1;
  });
  horsSection(suivante, total - 1);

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
  marquerMesure(positionStructure);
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

function marquerMesure(index) {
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

// `index` : mesure en cours (0 = mesure 1). Appelée à chaque changement de position.
function majPositionStructure(index) {
  positionStructure = index;
  if (index === mesureEnCoursStructure && casesStructure[index] && casesStructure[index].classList.contains('enCours')) {
    return; // rien n'a changé : pas de travail à chaque tick
  }
  marquerMesure(index);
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

// Mesures choisies pendant l'édition (`selection` : { debut, fin } ou null) : bord épais bleu
function marquerSelectionStructure(selection) {
  casesChoisiesStructure.forEach((c) => c.classList.remove('choisie'));
  casesChoisiesStructure = [];
  if (!selection) {
    return;
  }
  for (let i = selection.debut; i <= selection.fin; i++) {
    const c = casesStructure[i];
    if (c) {
      c.classList.add('choisie');
      casesChoisiesStructure.push(c);
    }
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
