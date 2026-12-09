// Version : Lot K – 09/12/2026

// Playlists : écran de la liste, écran d'une playlist (contenu, ordre en glissant), choix d'une playlist.
// Utilise les fonctions de bibliotheque.js ; ne connaît pas alphaTab.
// app.js donne les rappels : surOuverture(), partitionAffichee(), surRetourPartition(), afficherMessage(texte).

let rappelsPlaylists = {};
let playlistOuverte = null; // fiche de la playlist affichée
let cataloguePlaylist = new Map(); // morceaux de la bibliothèque : id -> { titre, artiste }
let idMenuListe = null; // playlist dont le menu « ⋯ » est ouvert
let idSuppressionListe = null; // playlist dont la suppression attend confirmation
let indexRetrait = null; // élément dont le retrait attend confirmation
let glisser = null; // glissement en cours

// ---------- Outils ----------

function dateAffichee(date) {
  const morceaux = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  return morceaux ? morceaux[3] + '/' + morceaux[2] + '/' + morceaux[1] : '';
}

function texteNombre(nombre) {
  return nombre + (nombre > 1 ? ' morceaux' : ' morceau');
}

function creerBoutonPlaylist(parent, texte, classe, action, etiquette) {
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = classe || '';
  bouton.textContent = texte;
  if (etiquette) {
    bouton.setAttribute('aria-label', etiquette);
  }
  bouton.addEventListener('click', action);
  parent.append(bouton);
  return bouton;
}

function messagePlaylist(texte) {
  if (rappelsPlaylists.afficherMessage) {
    rappelsPlaylists.afficherMessage(texte);
  }
}

function playlistsVisible() {
  return !document.getElementById('ecranPlaylists').hidden || !document.getElementById('ecranPlaylist').hidden;
}

function masquerPlaylists() {
  fermerFeuillePlaylist();
  document.getElementById('ecranPlaylists').hidden = true;
  document.getElementById('ecranPlaylist').hidden = true;
}

// Petit formulaire dans l'écran (pas de boîte native) : nom obligatoire, date facultative
function afficherFormulaire(conteneur, options) {
  conteneur.textContent = '';
  conteneur.hidden = false;
  const formulaire = document.createElement('form');
  formulaire.className = 'formulairePl';
  formulaire.noValidate = true;
  const etiquetteNom = document.createElement('label');
  etiquetteNom.textContent = 'Nom';
  const champNom = document.createElement('input');
  champNom.type = 'text';
  champNom.maxLength = 80;
  champNom.value = options.nom || '';
  etiquetteNom.append(champNom);
  const etiquetteDate = document.createElement('label');
  etiquetteDate.textContent = 'Date (facultative)';
  const champDate = document.createElement('input');
  champDate.type = 'date';
  champDate.value = options.date || '';
  etiquetteDate.append(champDate);
  const erreur = document.createElement('p');
  erreur.className = 'erreurPl';
  erreur.setAttribute('role', 'alert');
  const boutons = document.createElement('div');
  boutons.className = 'boutonsPl';
  const valider = document.createElement('button');
  valider.type = 'submit';
  valider.textContent = options.valider;
  boutons.append(valider);
  const fermer = () => {
    conteneur.hidden = true;
    conteneur.textContent = '';
  };
  creerBoutonPlaylist(boutons, 'Annuler', 'gris', fermer);
  formulaire.append(etiquetteNom, etiquetteDate, erreur, boutons);
  formulaire.addEventListener('submit', (evenement) => {
    evenement.preventDefault();
    const nom = champNom.value.trim();
    if (!nom) {
      erreur.textContent = 'Le nom est obligatoire.';
      champNom.focus();
      return;
    }
    fermer();
    options.surValider(nom, champDate.value || '');
  });
  conteneur.append(formulaire);
  champNom.focus();
}

function nouvellePlaylist(nom, date) {
  return {
    id: nouvelIdentifiant(),
    nom: nom,
    date: date || '',
    dateCreation: new Date().toISOString(),
    elements: [],
    position: 0
  };
}

// ---------- Feuille du bas (choix, ajout) ----------

function fermerFeuillePlaylist() {
  document.getElementById('feuillePlaylists').hidden = true;
  document.getElementById('voileFeuillePlaylist').hidden = true;
}

// Ouvre la feuille avec un titre ; `construire(corps)` la remplit
function ouvrirFeuillePlaylist(titre, construire) {
  const feuille = document.getElementById('feuillePlaylists');
  feuille.textContent = '';
  const entete = document.createElement('h2');
  entete.textContent = titre;
  const corps = document.createElement('div');
  corps.className = 'corpsFeuillePl';
  feuille.append(entete, corps);
  construire(corps);
  document.getElementById('voileFeuillePlaylist').hidden = false;
  feuille.hidden = false;
}

// Liste des morceaux de la bibliothèque ; `surChoix(morceau)` à chaque toucher
async function remplirChoixMorceaux(corps, surChoix) {
  let morceaux = [];
  try {
    morceaux = await listerMorceaux();
  } catch (erreur) {
    morceaux = [];
  }
  if (morceaux.length === 0) {
    const vide = document.createElement('p');
    vide.textContent = 'La bibliothèque est vide.';
    corps.append(vide);
    return;
  }
  const liste = document.createElement('div');
  liste.className = 'choixPl';
  morceaux.forEach((morceau) => {
    const bouton = document.createElement('button');
    bouton.type = 'button';
    const titre = document.createElement('span');
    titre.textContent = morceau.titre;
    bouton.append(titre);
    if (morceau.artiste) {
      const artiste = document.createElement('small');
      artiste.textContent = morceau.artiste;
      bouton.append(artiste);
    }
    bouton.addEventListener('click', () => surChoix(morceau, bouton));
    liste.append(bouton);
  });
  corps.append(liste);
}

// ---------- Écran « Playlists » : la liste ----------

async function rafraichirListePlaylists() {
  let listes = [];
  try {
    listes = await listerPlaylists();
  } catch (erreur) {
    messagePlaylist('Playlists indisponibles');
  }
  const ul = document.getElementById('listePlaylists');
  ul.textContent = '';
  document.getElementById('playlistsVides').hidden = listes.length > 0;
  listes.forEach((liste) => {
    const ligne = document.createElement('li');
    ligne.className = 'playlist';
    if (liste.id === idSuppressionListe) {
      const question = document.createElement('span');
      question.className = 'questionPl';
      question.textContent = 'Supprimer « ' + liste.nom + ' » ?';
      ligne.append(question);
      creerBoutonPlaylist(ligne, 'Supprimer', 'rouge', () => supprimerListe(liste.id));
      creerBoutonPlaylist(ligne, 'Annuler', 'gris', () => {
        idSuppressionListe = null;
        rafraichirListePlaylists();
      });
    } else {
      const ouvrir = document.createElement('button');
      ouvrir.type = 'button';
      ouvrir.className = 'ouvrirPl';
      const nom = document.createElement('span');
      nom.className = 'nomPl';
      nom.textContent = liste.nom;
      ouvrir.append(nom);
      const details = [dateAffichee(liste.date), texteNombre(liste.nombre)].filter(Boolean).join(' · ');
      const sous = document.createElement('span');
      sous.className = 'sousPl';
      sous.textContent = details;
      ouvrir.append(sous);
      ouvrir.addEventListener('click', () => ouvrirPlaylist(liste.id));
      ligne.append(ouvrir);
      creerBoutonPlaylist(ligne, '⋯', 'gris', () => {
        idMenuListe = idMenuListe === liste.id ? null : liste.id;
        rafraichirListePlaylists();
      }, 'Actions pour ' + liste.nom);
      if (liste.id === idMenuListe) {
        const actions = document.createElement('div');
        actions.className = 'actionsPl';
        creerBoutonPlaylist(actions, 'Dupliquer', 'gris', () => dupliquerListe(liste.id));
        creerBoutonPlaylist(actions, 'Supprimer', 'rouge', () => {
          idSuppressionListe = liste.id;
          idMenuListe = null;
          rafraichirListePlaylists();
        });
        ligne.append(actions);
      }
    }
    ul.append(ligne);
  });
}

async function dupliquerListe(id) {
  idMenuListe = null;
  try {
    const source = await lirePlaylist(id);
    if (source) {
      const copie = nouvellePlaylist(source.nom + ' (copie)', source.date);
      copie.elements = (source.elements || []).map((e) => {
        const element = Object.assign({}, e);
        if (element.type !== 'separateur') {
          element.joue = false;
        }
        return element;
      });
      await enregistrerPlaylist(copie);
    }
  } catch (erreur) {
    messagePlaylist('Duplication impossible');
  }
  rafraichirListePlaylists();
}

async function supprimerListe(id) {
  idSuppressionListe = null;
  try {
    await supprimerPlaylist(id);
  } catch (erreur) {
    messagePlaylist('Suppression impossible');
  }
  rafraichirListePlaylists();
}

function afficherListe() {
  document.getElementById('ecranPlaylist').hidden = true;
  document.getElementById('ecranPlaylists').hidden = false;
  document.getElementById('boutonFermerPlaylists').hidden = !(rappelsPlaylists.partitionAffichee && rappelsPlaylists.partitionAffichee());
  idMenuListe = null;
  idSuppressionListe = null;
  playlistOuverte = null;
  const formulaire = document.getElementById('formulairePlaylist');
  formulaire.hidden = true;
  formulaire.textContent = '';
  rafraichirListePlaylists();
}

// Entrée du menu ☰ : arrête la lecture, comme la bibliothèque
function afficherPlaylists() {
  if (rappelsPlaylists.surOuverture) {
    rappelsPlaylists.surOuverture();
  }
  afficherListe();
}

// ---------- Écran d'une playlist ----------

async function ouvrirPlaylist(id) {
  let fiche = null;
  try {
    fiche = await lirePlaylist(id);
  } catch (erreur) {
    fiche = null;
  }
  if (!fiche) {
    afficherListe();
    return;
  }
  if (!Array.isArray(fiche.elements)) {
    fiche.elements = [];
  }
  playlistOuverte = fiche;
  indexRetrait = null;
  document.getElementById('ecranPlaylists').hidden = true;
  document.getElementById('ecranPlaylist').hidden = false;
  document.getElementById('formulaireEntete').hidden = true;
  await dessinerPlaylist();
}

function sauverPlaylist() {
  return enregistrerPlaylist(playlistOuverte).catch(() => messagePlaylist('Playlist non enregistrée'));
}

function dessinerEntete() {
  document.getElementById('nomPlaylist').textContent = playlistOuverte.nom;
  const date = dateAffichee(playlistOuverte.date);
  const sous = document.getElementById('datePlaylist');
  sous.textContent = date;
  sous.hidden = !date;
}

async function dessinerPlaylist() {
  if (!playlistOuverte) {
    return;
  }
  try {
    const morceaux = await listerMorceaux();
    cataloguePlaylist = new Map(morceaux.map((m) => [m.id, m]));
  } catch (erreur) {
    cataloguePlaylist = new Map();
  }
  dessinerEntete();
  const ul = document.getElementById('elementsPlaylist');
  ul.textContent = '';
  document.getElementById('playlistVide').hidden = playlistOuverte.elements.length > 0;
  let numero = 0;
  playlistOuverte.elements.forEach((element, index) => {
    if (element.type !== 'separateur') {
      numero++;
    }
    ul.append(creerLigneElement(element, index, numero));
  });
}

function creerLigneElement(element, index, numero) {
  const ligne = document.createElement('li');
  ligne.className = 'elementPl ' + element.type;
  ligne.dataset.index = String(index);
  if (index === indexRetrait) {
    const question = document.createElement('span');
    question.className = 'questionPl';
    question.textContent = 'Retirer « ' + (element.titre || element.nom) + ' » ?';
    ligne.append(question);
    creerBoutonPlaylist(ligne, 'Retirer', 'rouge', () => retirerElement(index));
    creerBoutonPlaylist(ligne, 'Annuler', 'gris', () => {
      indexRetrait = null;
      dessinerPlaylist();
    });
    return ligne;
  }
  if (element.type === 'separateur') {
    const nom = document.createElement('span');
    nom.className = 'nomSeparateur';
    nom.textContent = element.nom;
    ligne.append(nom);
  } else {
    const num = document.createElement('span');
    num.className = 'numeroPl';
    num.textContent = String(numero);
    const corps = document.createElement('div');
    corps.className = 'corpsElementPl';
    const dansBibliotheque = element.type === 'morceau' && cataloguePlaylist.has(element.idMorceau);
    const titre = document.createElement('span');
    titre.className = 'titreElementPl';
    titre.textContent = dansBibliotheque ? cataloguePlaylist.get(element.idMorceau).titre : element.titre;
    corps.append(titre);
    if (!dansBibliotheque) {
      const mention = document.createElement('small');
      mention.textContent = 'sans tablature';
      corps.append(mention);
      creerBoutonPlaylist(corps, 'Lier', 'gris petit', () => ouvrirLiaison(index));
    }
    ligne.append(num, corps);
  }
  creerBoutonPlaylist(ligne, '✕', 'gris', () => {
    indexRetrait = index;
    dessinerPlaylist();
  }, 'Retirer de la playlist');
  const poignee = document.createElement('button');
  poignee.type = 'button';
  poignee.className = 'poigneePl gris';
  poignee.textContent = '≡';
  poignee.setAttribute('aria-label', 'Déplacer');
  poignee.addEventListener('pointerdown', (evenement) => commencerGlisser(evenement, ligne));
  ligne.append(poignee);
  return ligne;
}

async function retirerElement(index) {
  indexRetrait = null;
  const courant = playlistOuverte.elements[playlistOuverte.position];
  playlistOuverte.elements.splice(index, 1);
  const nouvelle = playlistOuverte.elements.indexOf(courant);
  playlistOuverte.position = nouvelle >= 0 ? nouvelle : Math.min(playlistOuverte.position, Math.max(0, playlistOuverte.elements.length - 1));
  await sauverPlaylist();
  dessinerPlaylist();
}

// ---------- Ordre : glisser la poignée ----------

function placerLigneGlissee() {
  const g = glisser;
  const centre = g.y - g.decalage + g.ligne.offsetHeight / 2;
  let avant = null;
  for (const frere of g.liste.children) {
    if (frere === g.ligne) {
      continue;
    }
    const zone = frere.getBoundingClientRect();
    if (centre < zone.top + zone.height / 2) {
      avant = frere;
      break;
    }
  }
  if (avant !== g.ligne.nextElementSibling) {
    g.liste.insertBefore(g.ligne, avant);
  }
  // La ligne suit le doigt : on la place d'après sa position naturelle
  g.ligne.style.transform = '';
  const naturelle = g.ligne.getBoundingClientRect().top;
  g.ligne.style.transform = 'translateY(' + (g.y - g.decalage - naturelle) + 'px)';
}

function boucleGlisser() {
  const g = glisser;
  if (!g) {
    return;
  }
  // Défilement automatique près des bords de l'écran
  const cadre = g.defilement.getBoundingClientRect();
  const BORD = 70;
  const BAS = 120; // la barre « Ajouter » occupe le bas
  if (g.y < cadre.top + BORD) {
    g.defilement.scrollTop -= Math.ceil((cadre.top + BORD - g.y) / 6);
  } else if (g.y > cadre.bottom - BAS) {
    g.defilement.scrollTop += Math.ceil((g.y - (cadre.bottom - BAS)) / 6);
  }
  placerLigneGlissee();
  g.image = requestAnimationFrame(boucleGlisser);
}

function bougerGlisser(evenement) {
  if (glisser && evenement.pointerId === glisser.pointeur) {
    glisser.y = evenement.clientY;
  }
}

async function finirGlisser(evenement) {
  const g = glisser;
  if (!g || evenement.pointerId !== g.pointeur) {
    return;
  }
  glisser = null;
  cancelAnimationFrame(g.image);
  g.poignee.removeEventListener('pointermove', bougerGlisser);
  g.poignee.removeEventListener('pointerup', finirGlisser);
  g.poignee.removeEventListener('pointercancel', finirGlisser);
  try {
    g.poignee.releasePointerCapture(g.pointeur);
  } catch (erreur) {
    // déjà relâché
  }
  g.ligne.style.transform = '';
  g.ligne.classList.remove('enGlissement');
  const ordre = Array.from(g.liste.children).map((l) => Number(l.dataset.index));
  const anciens = playlistOuverte.elements;
  if (ordre.some((ancien, nouveau) => ancien !== nouveau)) {
    const courant = anciens[playlistOuverte.position];
    playlistOuverte.elements = ordre.map((i) => anciens[i]);
    const place = playlistOuverte.elements.indexOf(courant);
    playlistOuverte.position = place >= 0 ? place : 0;
    await sauverPlaylist();
  }
  dessinerPlaylist();
}

function commencerGlisser(evenement, ligne) {
  if (glisser || (evenement.pointerType === 'mouse' && evenement.button !== 0)) {
    return;
  }
  evenement.preventDefault();
  const poignee = evenement.currentTarget;
  poignee.setPointerCapture(evenement.pointerId);
  const zone = ligne.getBoundingClientRect();
  glisser = {
    ligne: ligne,
    poignee: poignee,
    pointeur: evenement.pointerId,
    y: evenement.clientY,
    decalage: evenement.clientY - zone.top,
    liste: ligne.parentElement,
    defilement: document.getElementById('ecranPlaylist'),
    image: 0
  };
  ligne.classList.add('enGlissement');
  poignee.addEventListener('pointermove', bougerGlisser);
  poignee.addEventListener('pointerup', finirGlisser);
  poignee.addEventListener('pointercancel', finirGlisser);
  glisser.image = requestAnimationFrame(boucleGlisser);
}

// ---------- Ajouter, lier ----------

async function ajouterElement(element) {
  playlistOuverte.elements.push(element);
  await sauverPlaylist();
  dessinerPlaylist();
}

function ouvrirFeuilleAjout() {
  if (!playlistOuverte) {
    return;
  }
  ouvrirFeuillePlaylist('Ajouter', (corps) => {
    const choix = document.createElement('div');
    choix.className = 'choixPl';
    creerBoutonPlaylist(choix, 'Morceau de la bibliothèque', '', ouvrirFeuilleMorceaux);
    creerBoutonPlaylist(choix, 'Titre sans tablature', '', ouvrirFeuilleTitre);
    creerBoutonPlaylist(choix, 'Séparateur', '', ouvrirFeuilleSeparateur);
    corps.append(choix);
  });
}

// On peut ajouter plusieurs morceaux avant de fermer (le même morceau peut aussi être ajouté deux fois)
function ouvrirFeuilleMorceaux() {
  ouvrirFeuillePlaylist('Ajouter des morceaux', (corps) => {
    const etat = document.createElement('p');
    etat.className = 'etatFeuillePl';
    etat.setAttribute('role', 'status');
    let ajoutes = 0;
    const pied = document.createElement('div');
    pied.className = 'boutonsPl';
    creerBoutonPlaylist(pied, 'Terminé', '', fermerFeuillePlaylist);
    corps.prepend(etat);
    remplirChoixMorceaux(corps, async (morceau) => {
      await ajouterElement({ type: 'morceau', idMorceau: morceau.id, titre: morceau.titre, joue: false });
      ajoutes++;
      etat.textContent = '« ' + morceau.titre + ' » ajouté (' + ajoutes + ')';
    }).then(() => corps.append(pied));
  });
}

function ouvrirFeuilleTitre() {
  ouvrirFeuillePlaylist('Titre sans tablature', (corps) => {
    const formulaire = document.createElement('form');
    formulaire.className = 'formulairePl';
    formulaire.noValidate = true;
    const etiquette = document.createElement('label');
    etiquette.textContent = 'Titre';
    const champ = document.createElement('input');
    champ.type = 'text';
    champ.maxLength = 120;
    etiquette.append(champ);
    const erreur = document.createElement('p');
    erreur.className = 'erreurPl';
    const boutons = document.createElement('div');
    boutons.className = 'boutonsPl';
    const valider = document.createElement('button');
    valider.type = 'submit';
    valider.textContent = 'Ajouter';
    boutons.append(valider);
    creerBoutonPlaylist(boutons, 'Annuler', 'gris', fermerFeuillePlaylist);
    formulaire.append(etiquette, erreur, boutons);
    formulaire.addEventListener('submit', (evenement) => {
      evenement.preventDefault();
      const titre = champ.value.trim();
      if (!titre) {
        erreur.textContent = 'Le titre est obligatoire.';
        return;
      }
      fermerFeuillePlaylist();
      ajouterElement({ type: 'titre', titre: titre, joue: false });
    });
    corps.append(formulaire);
    champ.focus();
  });
}

function ouvrirFeuilleSeparateur() {
  ouvrirFeuillePlaylist('Séparateur', (corps) => {
    const choix = document.createElement('div');
    choix.className = 'choixPl';
    ['Pause', 'Rappel', 'Set 2'].forEach((nom) => {
      creerBoutonPlaylist(choix, nom, '', () => {
        fermerFeuillePlaylist();
        ajouterElement({ type: 'separateur', nom: nom });
      });
    });
    corps.append(choix);
    const formulaire = document.createElement('form');
    formulaire.className = 'formulairePl';
    formulaire.noValidate = true;
    const etiquette = document.createElement('label');
    etiquette.textContent = 'Autre (texte libre)';
    const champ = document.createElement('input');
    champ.type = 'text';
    champ.maxLength = 60;
    etiquette.append(champ);
    const erreur = document.createElement('p');
    erreur.className = 'erreurPl';
    const boutons = document.createElement('div');
    boutons.className = 'boutonsPl';
    const valider = document.createElement('button');
    valider.type = 'submit';
    valider.textContent = 'Ajouter';
    boutons.append(valider);
    formulaire.append(etiquette, erreur, boutons);
    formulaire.addEventListener('submit', (evenement) => {
      evenement.preventDefault();
      const nom = champ.value.trim();
      if (!nom) {
        erreur.textContent = 'Écris un texte.';
        return;
      }
      fermerFeuillePlaylist();
      ajouterElement({ type: 'separateur', nom: nom });
    });
    corps.append(formulaire);
  });
}

// « Lier » : l'élément devient un morceau de la bibliothèque (le titre est celui du morceau choisi)
function ouvrirLiaison(index) {
  ouvrirFeuillePlaylist('Lier à un morceau', (corps) => {
    remplirChoixMorceaux(corps, async (morceau) => {
      const ancien = playlistOuverte.elements[index];
      if (!ancien) {
        return;
      }
      playlistOuverte.elements[index] = { type: 'morceau', idMorceau: morceau.id, titre: morceau.titre, joue: !!ancien.joue };
      fermerFeuillePlaylist();
      await sauverPlaylist();
      dessinerPlaylist();
    });
  });
}

// ---------- Ajouter un morceau à une playlist depuis la bibliothèque ou ☰ ----------

async function ajouterMorceauAPlaylist(idPlaylist, idMorceau, nouvelle) {
  const morceaux = await listerMorceaux();
  const morceau = morceaux.find((m) => m.id === idMorceau);
  if (!morceau) {
    messagePlaylist('Morceau introuvable');
    return;
  }
  const playlist = nouvelle || (await lirePlaylist(idPlaylist));
  if (!playlist) {
    messagePlaylist('Playlist introuvable');
    return;
  }
  playlist.elements.push({ type: 'morceau', idMorceau: morceau.id, titre: morceau.titre, joue: false });
  await enregistrerPlaylist(playlist);
  messagePlaylist('Ajouté à « ' + playlist.nom + ' »');
}

// Feuille : choisir une playlist (ou en créer une) pour le morceau `idMorceau`
async function ouvrirChoixPlaylist(idMorceau) {
  let listes = [];
  try {
    listes = await listerPlaylists();
  } catch (erreur) {
    messagePlaylist('Playlists indisponibles');
    return;
  }
  ouvrirFeuillePlaylist('Ajouter à une playlist', (corps) => {
    const choix = document.createElement('div');
    choix.className = 'choixPl';
    listes.forEach((liste) => {
      const bouton = document.createElement('button');
      bouton.type = 'button';
      const nom = document.createElement('span');
      nom.textContent = liste.nom;
      bouton.append(nom);
      const date = dateAffichee(liste.date);
      if (date) {
        const sous = document.createElement('small');
        sous.textContent = date;
        bouton.append(sous);
      }
      bouton.addEventListener('click', () => {
        fermerFeuillePlaylist();
        ajouterMorceauAPlaylist(liste.id, idMorceau).catch(() => messagePlaylist('Ajout impossible'));
      });
      choix.append(bouton);
    });
    corps.append(choix);
    const zoneFormulaire = document.createElement('div');
    zoneFormulaire.hidden = true;
    creerBoutonPlaylist(corps, 'Nouvelle playlist', 'plein', () => {
      afficherFormulaire(zoneFormulaire, {
        valider: 'Créer et ajouter',
        surValider: (nom, date) => {
          fermerFeuillePlaylist();
          ajouterMorceauAPlaylist(null, idMorceau, nouvellePlaylist(nom, date)).catch(() => messagePlaylist('Ajout impossible'));
        }
      });
    });
    corps.append(zoneFormulaire);
  });
}

// ---------- Mise en route ----------

function initialiserPlaylists(rappels) {
  rappelsPlaylists = rappels || {};
  document.getElementById('boutonFermerPlaylists').addEventListener('click', () => {
    masquerPlaylists();
    if (rappelsPlaylists.surRetourPartition) {
      rappelsPlaylists.surRetourPartition();
    }
  });
  document.getElementById('boutonNouvellePlaylist').addEventListener('click', () => {
    afficherFormulaire(document.getElementById('formulairePlaylist'), {
      valider: 'Créer',
      surValider: async (nom, date) => {
        const playlist = nouvellePlaylist(nom, date);
        try {
          await enregistrerPlaylist(playlist);
          await ouvrirPlaylist(playlist.id);
        } catch (erreur) {
          messagePlaylist('Création impossible');
        }
      }
    });
  });
  document.getElementById('boutonRetourListe').addEventListener('click', afficherListe);
  document.getElementById('boutonModifierPlaylist').addEventListener('click', () => {
    if (!playlistOuverte) {
      return;
    }
    afficherFormulaire(document.getElementById('formulaireEntete'), {
      nom: playlistOuverte.nom,
      date: playlistOuverte.date,
      valider: 'Enregistrer',
      surValider: async (nom, date) => {
        playlistOuverte.nom = nom;
        playlistOuverte.date = date;
        await sauverPlaylist();
        dessinerPlaylist();
      }
    });
  });
  document.getElementById('boutonAjouterElement').addEventListener('click', ouvrirFeuilleAjout);
  document.getElementById('voileFeuillePlaylist').addEventListener('click', fermerFeuillePlaylist);
}
