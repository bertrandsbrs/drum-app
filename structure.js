// Version : Lot J – 09/12/2026

// Vue Structure : grille de mesures, une rangée par section, et suivi de la lecture.
// Utilise l'objet `api` d'alphaTab et les fonctions de sections.js (lireSections, nomAffiche, TYPES_SECTION).
// Ne connaît pas la bibliothèque : app.js fait le lien (rappel surChoixMesure).

const MESURES_PAR_GROUPE = 4;

let rappelsStructure = {}; // surChoixMesure(index)
let signatureStructure = ''; // contenu de la grille actuelle (évite de la refaire pour rien)
let casesStructure = []; // case de chaque mesure
let rangeesStructure = []; // rangée de chaque mesure : { element, nom }
let mesureEnCoursStructure = -1; // index de la mesure marquée en jaune
let positionStructure = 0; // dernière position reçue (pour remarquer la mesure après une reconstruction)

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
  document.getElementById('boutonVueStructure').setAttribute('aria-pressed', visible ? 'true' : 'false');
  if (visible) {
    garderCaseVisible();
  }
}

// ---------- Construction de la grille ----------

function creerRangee(libelle, couleurs) {
  const rangee = document.createElement('div');
  rangee.className = 'rangeeStructure';
  const nom = document.createElement('span');
  nom.className = 'nomStructure';
  nom.textContent = libelle;
  if (couleurs) {
    nom.style.color = couleurs.texte;
  }
  const cases = document.createElement('div');
  cases.className = 'casesStructure';
  rangee.append(nom, cases);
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
    bouton.textContent = String(i + 1);
    bouton.setAttribute('aria-label', 'Mesure ' + (i + 1));
    if (section) {
      const couleurs = TYPES_SECTION[section.type];
      bouton.style.setProperty('--fond', couleurs.fond);
      bouton.style.setProperty('--bord', couleurs.texte);
      bouton.style.setProperty('--texte', couleurs.texte);
    }
    const index = i;
    bouton.addEventListener('click', () => {
      if (rappelsStructure.surChoixMesure) {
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
  mesureEnCoursStructure = -1;
  if (total === 0) {
    return;
  }

  // Une rangée par section, et des rangées « — » pour les mesures qui n'en ont pas
  let suivante = 0; // première mesure pas encore placée
  const horsSection = (debut, fin) => {
    if (fin >= debut) {
      const rangee = creerRangee('—', null);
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
    const rangee = creerRangee(nomAffiche(section), TYPES_SECTION[section.type]);
    rangee.element.dataset.debut = String(section.debut);
    remplirRangee(rangee, section.debut, fin, section);
    grille.append(rangee.element);
    suivante = fin + 1;
  });
  horsSection(suivante, total - 1);

  if (sections.length === 0) {
    const aide = document.createElement('p');
    aide.className = 'aideStructure';
    aide.textContent = 'Pose des sections (☰ → Sections) pour voir la structure.';
    grille.append(aide);
  }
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
    const ancienneRangee = rangeesStructure[mesureEnCoursStructure];
    if (ancienneRangee) {
      ancienneRangee.element.classList.remove('enCours');
    }
  }
  mesureEnCoursStructure = index;
  const nouvelle = casesStructure[index];
  if (nouvelle) {
    nouvelle.classList.add('enCours');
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

function initialiserStructure(rappels) {
  rappelsStructure = rappels || {};
}
