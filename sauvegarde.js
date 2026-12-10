// Version : Lot Q – 10/12/2026

// Fichier de sauvegarde (construction, lecture, fusion), empreintes des fichiers et réglages en attente.
// Utilise bibliotheque.js ; ne connaît ni alphaTab ni l'interface (les feuilles et messages sont dans app.js).
// Fichier : { application: 'drumapp', format: 1, date, morceaux, playlists, enAttente }, sans les tablatures.
// Un morceau : { empreinte, idSauvegarde, titre, artiste, nomFichier, puis les réglages présents }.

const CLE_EN_ATTENTE = 'drumapp.enAttente';
const FORMAT_SAUVEGARDE = 1;
const REGLAGES_SAUVEGARDES = ['sections', 'piste', 'notation', 'vue', 'zoom', 'modeAffichage', 'note'];

// SHA-256 du contenu, en hexadécimal (calculée à la demande, jamais rangée dans les fiches)
async function empreinteFichier(arrayBuffer) {
  const resume = await crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(resume), (octet) => octet.toString(16).padStart(2, '0')).join('');
}

// ---------- Réglages en attente (morceaux pas encore dans la bibliothèque) ----------

function lireEnAttente() {
  try {
    const liste = JSON.parse(localStorage.getItem(CLE_EN_ATTENTE) || '[]');
    return Array.isArray(liste) ? liste : [];
  } catch (erreur) {
    return [];
  }
}

// Renvoie faux si le stockage a refusé
function ecrireEnAttente(liste) {
  try {
    localStorage.setItem(CLE_EN_ATTENTE, JSON.stringify(liste));
    return true;
  } catch (erreur) {
    return false;
  }
}

// ---------- Sauvegarde ----------

async function construireSauvegarde() {
  const morceaux = [];
  for (const fiche of await listerFichesCompletes()) {
    const entree = {
      empreinte: await empreinteFichier(fiche.fichier),
      idSauvegarde: fiche.id,
      titre: fiche.titre,
      artiste: fiche.artiste,
      nomFichier: fiche.nomFichier
    };
    REGLAGES_SAUVEGARDES.forEach((cle) => {
      if (fiche[cle] !== undefined) {
        entree[cle] = fiche[cle];
      }
    });
    morceaux.push(entree);
  }
  const playlists = [];
  for (const resume of await listerPlaylists()) {
    const playlist = await lirePlaylist(resume.id);
    if (playlist) {
      playlists.push(playlist);
    }
  }
  return {
    application: 'drumapp',
    format: FORMAT_SAUVEGARDE,
    date: new Date().toISOString(),
    morceaux: morceaux,
    playlists: playlists,
    enAttente: lireEnAttente()
  };
}

function nomFichierSauvegarde() {
  const date = new Date();
  const deux = (nombre) => String(nombre).padStart(2, '0');
  return 'drumapp-sauvegarde-' + date.getFullYear() + '-' + deux(date.getMonth() + 1) + '-' + deux(date.getDate()) + '.json';
}

// ---------- Restauration ----------

// Objet de la sauvegarde ; erreur si ce n'en est pas une (les entrées inutilisables sont écartées)
function lireSauvegarde(texte) {
  const objet = JSON.parse(texte);
  if (!objet || objet.application !== 'drumapp' || objet.format !== FORMAT_SAUVEGARDE
    || !Array.isArray(objet.morceaux) || !Array.isArray(objet.playlists)) {
    throw new Error('Pas une sauvegarde Drum App');
  }
  const entreeValide = (entree) => entree && typeof entree.empreinte === 'string';
  return {
    date: objet.date,
    morceaux: objet.morceaux.filter(entreeValide),
    playlists: objet.playlists.filter((p) => p && typeof p.id === 'string' && typeof p.nom === 'string' && Array.isArray(p.elements)),
    enAttente: Array.isArray(objet.enAttente) ? objet.enAttente.filter(entreeValide) : []
  };
}

// Compare la sauvegarde à la bibliothèque, sans rien écrire
async function preparerRestauration(sauvegarde) {
  const locaux = new Map(); // empreinte -> ids des morceaux de la bibliothèque
  for (const fiche of await listerFichesCompletes()) {
    const empreinte = await empreinteFichier(fiche.fichier);
    if (!locaux.has(empreinte)) {
      locaux.set(empreinte, []);
    }
    locaux.get(empreinte).push(fiche.id);
  }
  const dejaDecrits = new Set(sauvegarde.morceaux.map((entree) => entree.empreinte));
  // Les morceaux, puis les réglages en attente qui ne les doublent pas
  const entrees = sauvegarde.morceaux.concat(sauvegarde.enAttente.filter((entree) => !dejaDecrits.has(entree.empreinte)));
  const reconnus = [];
  const aMettreEnAttente = [];
  entrees.forEach((entree) => {
    let ids = locaux.get(entree.empreinte);
    if (!ids) {
      aMettreEnAttente.push(entree);
      return;
    }
    // Doublons gardés avec des réglages différents : chaque entrée retrouve d'abord son propre morceau
    const memes = entrees.filter((autre) => autre.empreinte === entree.empreinte);
    if (memes.length > 1) {
      ids = ids.includes(entree.idSauvegarde)
        ? [entree.idSauvegarde]
        : ids.filter((id) => !memes.some((autre) => autre.idSauvegarde === id));
    }
    reconnus.push({ entree: entree, ids: ids });
  });
  return { date: sauvegarde.date, reconnus: reconnus, aMettreEnAttente: aMettreEnAttente, playlists: sauvegarde.playlists };
}

// Fusion : réglages des morceaux reconnus, mise en attente des autres, puis playlists (même id = remplacée)
async function restaurer(preparation) {
  const traduction = new Map(); // idSauvegarde -> id à mettre dans les playlists
  for (const reconnu of preparation.reconnus) {
    for (const id of reconnu.ids) {
      await appliquerReglagesMorceau(id, reconnu.entree);
    }
    if (reconnu.ids.length > 0) {
      const meme = reconnu.ids.includes(reconnu.entree.idSauvegarde);
      traduction.set(reconnu.entree.idSauvegarde, meme ? reconnu.entree.idSauvegarde : reconnu.ids[0]);
    }
  }

  const attente = new Map(lireEnAttente().map((entree) => [entree.empreinte, entree]));
  preparation.reconnus.forEach((reconnu) => attente.delete(reconnu.entree.empreinte));
  preparation.aMettreEnAttente.forEach((entree) => attente.set(entree.empreinte, entree));
  // Une seule entrée par empreinte : les playlists d'un doublon non gardé visent celle qui reste
  preparation.aMettreEnAttente.forEach((entree) => {
    traduction.set(entree.idSauvegarde, attente.get(entree.empreinte).idSauvegarde);
  });
  if (!ecrireEnAttente(Array.from(attente.values()))) {
    throw new Error('Réglages en attente non enregistrés');
  }

  for (const playlist of preparation.playlists) {
    const elements = playlist.elements.map((element) => (
      element.type === 'morceau' && traduction.has(element.idMorceau)
        ? Object.assign({}, element, { idMorceau: traduction.get(element.idMorceau) })
        : element
    ));
    await enregistrerPlaylist(Object.assign({}, playlist, { elements: elements }));
  }
}

// Fichier qui vient d'être importé : s'il est attendu, lui rend ses réglages et le relie aux playlists.
// Renvoie l'entrée appliquée, sinon null.
async function appliquerAttente(morceau) {
  const attente = lireEnAttente();
  if (attente.length === 0) {
    return null;
  }
  const empreinte = await empreinteFichier(morceau.fichier);
  const entree = attente.find((e) => e.empreinte === empreinte);
  if (!entree) {
    return null;
  }
  await appliquerReglagesMorceau(morceau.id, entree);
  for (const resume of await listerPlaylists()) {
    const playlist = await lirePlaylist(resume.id);
    let reliee = false;
    ((playlist && playlist.elements) || []).forEach((element) => {
      if (element.type === 'morceau' && element.idMorceau === entree.idSauvegarde) {
        element.idMorceau = morceau.id;
        reliee = true;
      }
    });
    if (reliee) {
      await enregistrerPlaylist(playlist);
    }
  }
  ecrireEnAttente(lireEnAttente().filter((e) => e.empreinte !== empreinte));
  return entree;
}
