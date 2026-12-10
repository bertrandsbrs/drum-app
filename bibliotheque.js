// Version : Lot Q – 10/12/2026

// Bibliothèque des morceaux importés : IndexedDB, base « drumapp », magasin « morceaux ».
// Champs d'un morceau (dans l'ordre) : id, titre, artiste, nomFichier, dateImport (ISO), fichier (ArrayBuffer),
// sections (tableau, absent = aucune section), piste (index dans le fichier, absent = batterie, sinon 1re piste),
// notation ('fichier' | 'partition' | 'tablature' | 'lesdeux', absent = 'fichier'),
// vue ('structure' | 'partition', Lot M ; absent = 'structure' si le morceau a des sections, sinon 'partition'),
// zoom (50 à 300 par 10) et modeAffichage ('page' | 'horizontal'), Lot P ; absents = dernier réglage utilisé,
// note (texte de 200 caractères au plus, Lot Q ; absent ou '' = pas de note).
// Depuis le Lot K (base version 2), un second magasin « playlists » garde les playlists (voir plus bas).

const NOM_BASE = 'drumapp';
const VERSION_BASE = 2;
const NOM_MAGASIN = 'morceaux';
const NOM_MAGASIN_PLAYLISTS = 'playlists';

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
      // Version 2 : magasin des playlists, sans toucher aux morceaux
      if (!base.objectStoreNames.contains(NOM_MAGASIN_PLAYLISTS)) {
        base.createObjectStore(NOM_MAGASIN_PLAYLISTS, { keyPath: 'id' });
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
    .map((m) => ({ id: m.id, titre: m.titre, artiste: m.artiste, nomFichier: m.nomFichier, dateImport: m.dateImport, note: m.note }))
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

// Remplace la vue d'ouverture (« structure » ou « partition »), sans toucher aux autres champs
function enregistrerVue(id, vue) {
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau) {
        morceau.vue = vue;
        magasin.put(morceau);
      }
    };
  });
}

// Remplace le zoom et le mode page / ligne d'un morceau, sans toucher aux autres champs
function enregistrerZoomEtMode(id, zoom, modeAffichage) {
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau) {
        morceau.zoom = zoom;
        morceau.modeAffichage = modeAffichage;
        magasin.put(morceau);
      }
    };
  });
}

// Remplace la note d'un morceau ('' = pas de note), sans toucher aux autres champs
function enregistrerNote(id, note) {
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau) {
        morceau.note = note;
        magasin.put(morceau);
      }
    };
  });
}

// Toutes les fiches complètes, fichiers compris (lecture seule, pour la sauvegarde)
function listerFichesCompletes() {
  return dansMagasin('readonly', (magasin) => magasin.getAll());
}

// Restauration : remplace seulement les réglages présents dans `reglages`, jamais le fichier ni le titre
function appliquerReglagesMorceau(id, reglages) {
  const cles = ['sections', 'piste', 'notation', 'vue', 'zoom', 'modeAffichage', 'note'];
  return dansMagasin('readwrite', (magasin) => {
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const morceau = lecture.result;
      if (morceau) {
        cles.forEach((cle) => {
          if (reglages[cle] !== undefined) {
            morceau[cle] = reglages[cle];
          }
        });
        magasin.put(morceau);
      }
    };
  });
}

// Un morceau au contenu identique (même renommé) : { id, titre, artiste }, sinon null
async function chercherDoublon(contenu) {
  const cherche = new Uint8Array(contenu);
  const morceaux = await dansMagasin('readonly', (magasin) => magasin.getAll());
  const identique = morceaux.find((morceau) => {
    if (!morceau.fichier || morceau.fichier.byteLength !== cherche.length) {
      return false;
    }
    const octets = new Uint8Array(morceau.fichier);
    return octets.every((octet, i) => octet === cherche[i]);
  });
  return identique ? { id: identique.id, titre: identique.titre, artiste: identique.artiste } : null;
}

// ---------- Playlists (Lot K) ----------
// Fiche d'une playlist (champs dans l'ordre) : id, nom, date ('AAAA-MM-JJ' ou ''), dateCreation (ISO),
// elements (tableau), position (index de l'élément en cours, 0 par défaut).
// Un élément : { type: 'morceau', idMorceau, titre, joue } | { type: 'titre', titre, joue } | { type: 'separateur', nom }.
// Supprimer un morceau de la bibliothèque ne touche pas aux playlists (l'élément garde son titre).

// Comme dansMagasin, sur le magasin « playlists »
async function dansMagasinPlaylists(mode, action) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const transaction = base.transaction(NOM_MAGASIN_PLAYLISTS, mode);
    let resultat;
    try {
      resultat = action(transaction.objectStore(NOM_MAGASIN_PLAYLISTS));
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

// Liste des playlists triées par date puis nom, sans le détail des éléments (nombre = morceaux et titres, sans les séparateurs)
async function listerPlaylists() {
  const playlists = await dansMagasinPlaylists('readonly', (magasin) => magasin.getAll());
  return playlists
    .map((p) => ({
      id: p.id,
      nom: p.nom,
      date: p.date || '',
      nombre: (p.elements || []).filter((e) => e.type !== 'separateur').length
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
}

// Une playlist complète, ou undefined si elle n'existe plus
function lirePlaylist(id) {
  return dansMagasinPlaylists('readonly', (magasin) => magasin.get(id));
}

// Écrit la fiche entière
function enregistrerPlaylist(playlist) {
  return dansMagasinPlaylists('readwrite', (magasin) => magasin.put(playlist));
}

function supprimerPlaylist(id) {
  return dansMagasinPlaylists('readwrite', (magasin) => magasin.delete(id));
}
