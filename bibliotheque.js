// Version : Lot I – 08/12/2026

// Bibliothèque des morceaux importés : IndexedDB, base « drumapp », magasin « morceaux ».
// Champs d'un morceau (dans l'ordre) : id, titre, artiste, nomFichier, dateImport (ISO), fichier (ArrayBuffer),
// sections (tableau, absent = aucune section), piste (index dans le fichier, absent = batterie, sinon 1re piste),
// notation ('fichier' | 'partition' | 'tablature' | 'lesdeux', absent = 'fichier').

const NOM_BASE = 'drumapp';
const VERSION_BASE = 1;
const NOM_MAGASIN = 'morceaux';

function ouvrirBase() {
  return new Promise((resoudre, rejeter) => {
    if (!window.indexedDB) {
      rejeter(new Error('IndexedDB indisponible'));
      return;
    }
    const demande = indexedDB.open(NOM_BASE, VERSION_BASE);
    demande.onupgradeneeded = () => {
      const base = demande.result;
      if (!base.objectStoreNames.contains(NOM_MAGASIN)) {
        base.createObjectStore(NOM_MAGASIN, { keyPath: 'id' });
      }
    };
    demande.onsuccess = () => resoudre(demande.result);
    demande.onerror = () => rejeter(demande.error);
  });
}

// Exécute `action(magasin)` dans une transaction et renvoie son résultat une fois la transaction terminée
async function dansMagasin(mode, action) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const transaction = base.transaction(NOM_MAGASIN, mode);
    let resultat;
    try {
      resultat = action(transaction.objectStore(NOM_MAGASIN));
    } catch (erreur) {
      base.close();
      rejeter(erreur);
      return;
    }
    transaction.oncomplete = () => {
      base.close();
      resoudre(resultat && 'result' in resultat ? resultat.result : resultat);
    };
    transaction.onerror = () => {
      base.close();
      rejeter(transaction.error);
    };
    transaction.onabort = () => {
      base.close();
      rejeter(transaction.error || new Error('Transaction annulée'));
    };
  });
}

function nouvelIdentifiant() {
  if (window.crypto && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function nomSansExtension(nomFichier) {
  return nomFichier.replace(/\.[^.]*$/, '');
}

// Enregistre un fichier (objet File) et renvoie le morceau créé, contenu compris
async function ajouterMorceau(fichier) {
  const contenu = await fichier.arrayBuffer();
  const morceau = {
    id: nouvelIdentifiant(),
    titre: nomSansExtension(fichier.name),
    artiste: '',
    nomFichier: fichier.name,
    dateImport: new Date().toISOString(),
    fichier: contenu
  };
  await dansMagasin('readwrite', (magasin) => magasin.put(morceau));
  return morceau;
}

// Liste des morceaux triés par titre, sans le contenu des fichiers
async function listerMorceaux() {
  const morceaux = await dansMagasin('readonly', (magasin) => magasin.getAll());
  return morceaux
    .map((m) => ({ id: m.id, titre: m.titre, artiste: m.artiste, nomFichier: m.nomFichier, dateImport: m.dateImport }))
    .sort((a, b) => a.titre.localeCompare(b.titre, 'fr', { sensitivity: 'base' }));
}

// Un morceau complet (avec son fichier), ou undefined s'il n'existe plus
function lireMorceau(id) {
  return dansMagasin('readonly', (magasin) => magasin.get(id));
}

function supprimerMorceau(id) {
  return dansMagasin('readwrite', (magasin) => magasin.delete(id));
}

// Met à jour titre et artiste d'un morceau (lus dans la partition après chargement)
function mettreAJourMorceau(id, titre, artiste) {
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau && (morceau.titre !== titre || morceau.artiste !== artiste)) {
        morceau.titre = titre;
        morceau.artiste = artiste;
        magasin.put(morceau);
      }
    };
  });
}

// Remplace les sections d'un morceau, sans toucher aux autres champs
function enregistrerSections(id, sections) {
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau) {
        morceau.sections = sections;
        magasin.put(morceau);
      }
    };
  });
}

// Remplace la piste affichée et la notation d'un morceau, sans toucher aux autres champs
function enregistrerAffichage(id, piste, notation) {
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau) {
        morceau.piste = piste;
        morceau.notation = notation;
        magasin.put(morceau);
      }
    };
  });
}
