// Version : Lot E – 07/12/2026

// Écoute du micro et détection d'un compte de 4 coups de baguettes réguliers.
// Ne connaît ni alphaTab ni l'interface : tout passe par les rappels.
//
// demarrerEcouteCompte(options, rappels)
//   options : { sensibilite (0–100, défaut 50), delaiMaxMs (défaut 20000), latenceEntreeMs (défaut : estimée par le micro, sinon 0) }
//   rappels : surCoup(numero 1–4), surNiveau(niveau 0–1, seuil 0–1), surCompteValide(resultat), surAbandon(raison)
//   resultat : { tempoBpm, intervalleMs, instantDernierCoup } (instantDernierCoup dans l'horloge performance.now(),
//              corrigé de la latence d'entrée)
//   raison : 'delai' | 'micro-refuse' | 'micro-indisponible' | 'annule'
// arreterEcouteCompte() : annule l'écoute en cours (rappel surAbandon('annule')).

(function () {
  // Règles de validation d'un compte
  const NOMBRE_COUPS = 4;
  const ECART_MAX = 0.12; // chaque intervalle à moins de 12 % de la moyenne
  const TEMPO_MIN = 40;
  const TEMPO_MAX = 240;
  const SILENCE_RELANCE_S = 2; // un coup après plus de 2 s de silence relance la série à 1

  let ecoute = null; // écoute en cours (une seule à la fois)

  // ---------- Traitement du son (exécuté dans l'AudioWorklet, jamais dans la page) ----------

  function codeDuDetecteur() {
    class DetecteurCoups extends AudioWorkletProcessor {
      constructor(options) {
        super();
        const reglages = options.processorOptions || {};
        const fe = sampleRate;
        this.actif = true;
        this.sensibilite(reglages.sensibilite);

        // Passe-haut 1,5 kHz (deux étages Butterworth = pente de 24 dB/octave) : garde le claquement des baguettes
        const w0 = 2 * Math.PI * 1500 / fe;
        const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
        const a0 = 1 + alpha;
        const cosw = Math.cos(w0);
        this.b0 = (1 + cosw) / 2 / a0;
        this.b1 = -(1 + cosw) / a0;
        this.b2 = this.b0;
        this.a1 = -2 * cosw / a0;
        this.a2 = (1 - alpha) / a0;
        this.etages = [[0, 0, 0, 0], [0, 0, 0, 0]]; // x1, x2, y1, y2 de chaque étage

        // Enveloppe : montée immédiate, retombée en ~5 ms
        this.enveloppe = 0;
        this.retombee = Math.exp(-1 / (fe * 0.005));
        // Bruit ambiant : suit l'enveloppe, monte lentement (~1,5 s), descend vite (~60 ms)
        this.bruit = 0;
        this.montee = 1 - Math.exp(-1 / (fe * 1.5));
        this.descente = 1 - Math.exp(-1 / (fe * 0.06));
        this.apprentissage = Math.round(fe * 0.3); // 300 ms pour mesurer le bruit avant de détecter
        this.suiviRapide = 1 - Math.exp(-1 / (fe * 0.05));
        this.plancher = 0.002; // amplitude minimale d'un coup (évite les déclenchements dans le silence)

        // Netteté : l'enveloppe doit venir de sous la moitié du seuil 3 ms plus tôt
        this.historique = new Float32Array(Math.max(1, Math.round(fe * 0.003)));
        this.indexHistorique = 0;

        this.refractaire = Math.round(fe * 0.08);
        this.attente = 0;

        // Brièveté : 25 ms après l'attaque, l'enveloppe doit être retombée sous 35 % de son pic
        // (un claquement de baguettes est très bref ; caisse claire, cymbale ou guitare durent plus longtemps)
        this.dureeConfirmation = Math.round(fe * 0.025);
        this.confirmation = 0;
        this.pic = 0;
        this.debutCoup = 0;

        // Niveau envoyé ~20 fois par seconde pour un vumètre
        this.periodeNiveau = Math.round(fe * 0.05);
        this.compteurNiveau = 0;
        this.maxNiveau = 0;

        this.port.onmessage = (evenement) => {
          const message = evenement.data || {};
          if (message.type === 'sensibilite') {
            this.sensibilite(message.valeur);
          } else if (message.type === 'arret') {
            this.actif = false;
          }
        };
      }

      // Sensibilité 0–100 → écart au bruit : 24 dB (peu sensible) à 6 dB (très sensible), 15 dB à 50
      sensibilite(valeur) {
        let s = Number(valeur);
        if (!isFinite(s)) {
          s = 50;
        }
        s = Math.min(100, Math.max(0, s));
        this.rapportSeuil = Math.pow(10, (24 - 0.18 * s) / 20);
      }

      process(entrees, sorties) {
        const canal = entrees[0] && entrees[0][0];
        if (!this.actif) {
          return false;
        }
        if (!canal) {
          return true;
        }
        const e1 = this.etages[0];
        const e2 = this.etages[1];
        for (let i = 0; i < canal.length; i++) {
          // Filtre passe-haut, étage 1 puis étage 2
          const x = canal[i];
          const y1 = this.b0 * x + this.b1 * e1[0] + this.b2 * e1[1] - this.a1 * e1[2] - this.a2 * e1[3];
          e1[1] = e1[0]; e1[0] = x; e1[3] = e1[2]; e1[2] = y1;
          const y = this.b0 * y1 + this.b1 * e2[0] + this.b2 * e2[1] - this.a1 * e2[2] - this.a2 * e2[3];
          e2[1] = e2[0]; e2[0] = y1; e2[3] = e2[2]; e2[2] = y;

          const amplitude = y < 0 ? -y : y;
          this.enveloppe = amplitude > this.enveloppe ? amplitude : this.enveloppe * this.retombee;
          const env = this.enveloppe;
          const envAvant = this.historique[this.indexHistorique];
          this.historique[this.indexHistorique] = env;
          this.indexHistorique = (this.indexHistorique + 1) % this.historique.length;
          if (env > this.maxNiveau) {
            this.maxNiveau = env;
          }

          const seuil = Math.max(this.bruit * this.rapportSeuil, this.plancher);
          if (this.apprentissage > 0) {
            this.apprentissage--;
            this.bruit += (env - this.bruit) * this.suiviRapide;
          } else if (this.attente > 0) {
            this.attente--; // période réfractaire : ni détection ni mise à jour du bruit
            if (this.confirmation > 0) {
              if (env > this.pic) {
                this.pic = env;
              }
              this.confirmation--;
              if (this.confirmation === 0 && env < this.pic * 0.35) {
                // Instant du coup = début de l'attaque, à l'échantillon près, en secondes (horloge du contexte audio)
                this.port.postMessage({ type: 'coup', temps: this.debutCoup / sampleRate });
              }
            }
          } else if (env >= seuil && envAvant < seuil * 0.5) {
            this.attente = this.refractaire;
            this.confirmation = this.dureeConfirmation;
            this.pic = env;
            this.debutCoup = currentFrame + i;
          } else {
            this.bruit += (env - this.bruit) * (env > this.bruit ? this.montee : this.descente);
          }
        }

        this.compteurNiveau += canal.length;
        if (this.compteurNiveau >= this.periodeNiveau) {
          const seuil = Math.max(this.bruit * this.rapportSeuil, this.plancher);
          this.port.postMessage({ type: 'niveau', niveau: this.maxNiveau, seuil: seuil });
          this.compteurNiveau = 0;
          this.maxNiveau = 0;
        }
        return true;
      }
    }
    registerProcessor('detecteur-coups', DetecteurCoups);
  }

  // ---------- Outils ----------

  // Amplitude → 0–1 sur une échelle de −60 dB à 0 dB (pour un vumètre)
  function versNiveau(amplitude) {
    if (!(amplitude > 0)) {
      return 0;
    }
    const db = 20 * Math.log10(amplitude);
    return Math.min(1, Math.max(0, (db + 60) / 60));
  }

  // Temps du contexte audio (s) → horloge performance.now() (ms) au moment où le son a été traité
  function tempsAudioVersPerformance(contexte, temps) {
    const repere = contexte.getOutputTimestamp ? contexte.getOutputTimestamp() : null;
    if (repere && repere.performanceTime > 0 && repere.contextTime > 0) {
      // le repère donne le moment où l'échantillon sort du haut-parleur : on retire la latence de sortie
      const sortie = contexte.outputLatency || 0;
      return repere.performanceTime + (temps - repere.contextTime - sortie) * 1000;
    }
    return performance.now() - (contexte.currentTime - temps) * 1000;
  }

  // La série (temps en s) est-elle régulière ? (intervalles à ±12 % de leur moyenne, tempo 40–240)
  function serieReguliere(serie) {
    if (serie.length < 2) {
      return true;
    }
    const intervalles = [];
    for (let i = 1; i < serie.length; i++) {
      intervalles.push(serie[i] - serie[i - 1]);
    }
    const moyenne = intervalles.reduce((somme, valeur) => somme + valeur, 0) / intervalles.length;
    const tempo = 60 / moyenne;
    if (!(tempo >= TEMPO_MIN && tempo <= TEMPO_MAX)) {
      return false;
    }
    return intervalles.every((valeur) => Math.abs(valeur - moyenne) < ECART_MAX * moyenne);
  }

  // Droite des moindres carrés sur les 4 coups : intervalle et instant du 4e coup moins sensibles à un coup un peu décalé
  function ajusterSerie(serie) {
    const n = serie.length;
    const moyenneK = (n - 1) / 2;
    const moyenneT = serie.reduce((somme, valeur) => somme + valeur, 0) / n;
    let numerateur = 0;
    let denominateur = 0;
    serie.forEach((temps, k) => {
      numerateur += (k - moyenneK) * (temps - moyenneT);
      denominateur += (k - moyenneK) * (k - moyenneK);
    });
    const intervalle = numerateur / denominateur;
    return { intervalle: intervalle, dernier: moyenneT + intervalle * (n - 1 - moyenneK) };
  }

  function codeErreurMicro(erreur) {
    const nom = erreur && erreur.name;
    return nom === 'NotAllowedError' || nom === 'SecurityError' || nom === 'PermissionDeniedError'
      ? 'micro-refuse'
      : 'micro-indisponible';
  }

  // ---------- Écoute ----------

  // Ferme tout (micro coupé en premier), puis prévient l'appelant
  function terminer(session, raison, resultat) {
    if (session.termine) {
      return;
    }
    session.termine = true;
    if (ecoute === session) {
      ecoute = null;
    }
    clearTimeout(session.minuteur);
    if (session.flux) {
      session.flux.getTracks().forEach((piste) => piste.stop());
    }
    if (session.noeud) {
      session.noeud.port.postMessage({ type: 'arret' });
      session.noeud.port.onmessage = null;
      session.noeud.disconnect();
    }
    if (session.source) {
      session.source.disconnect();
    }
    if (session.contexte && session.contexte.state !== 'closed') {
      session.contexte.close().catch(() => {});
    }
    const rappels = session.rappels;
    try {
      if (resultat) {
        if (rappels.surCompteValide) {
          rappels.surCompteValide(resultat);
        }
      } else if (rappels.surAbandon) {
        rappels.surAbandon(raison);
      }
    } catch (erreur) {
      console.error(erreur);
    }
  }

  function signalerCoup(session, numero) {
    if (session.rappels.surCoup) {
      try {
        session.rappels.surCoup(numero);
      } catch (erreur) {
        console.error(erreur);
      }
    }
  }

  // Nouveau coup détecté (temps en s, horloge du contexte audio)
  function recevoirCoup(session, temps) {
    const serie = session.coups;
    if (serie.length > 0 && temps - serie[serie.length - 1] > SILENCE_RELANCE_S) {
      serie.length = 0;
    }
    serie.push(temps);
    if (serie.length > NOMBRE_COUPS) {
      serie.shift();
    }
    // La série glisse : on oublie les plus anciens coups tant qu'elle n'est pas régulière
    while (serie.length > 1 && !serieReguliere(serie)) {
      serie.shift();
    }
    signalerCoup(session, serie.length);

    if (serie.length === NOMBRE_COUPS) {
      const ajustement = ajusterSerie(serie);
      const instant = tempsAudioVersPerformance(session.contexte, ajustement.dernier) - session.latenceEntreeMs;
      terminer(session, null, {
        tempoBpm: 60 / ajustement.intervalle,
        intervalleMs: ajustement.intervalle * 1000,
        instantDernierCoup: instant
      });
    }
  }

  function recevoirMessage(session, message) {
    if (session.termine || !message) {
      return;
    }
    if (message.type === 'coup') {
      recevoirCoup(session, message.temps);
    } else if (message.type === 'niveau' && session.rappels.surNiveau) {
      try {
        session.rappels.surNiveau(versNiveau(message.niveau), versNiveau(message.seuil));
      } catch (erreur) {
        console.error(erreur);
      }
    }
  }

  async function ouvrirMicro(session) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !session.contexte.audioWorklet) {
      terminer(session, 'micro-indisponible');
      return;
    }
    let flux;
    try {
      flux = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        }
      });
    } catch (erreur) {
      terminer(session, codeErreurMicro(erreur));
      return;
    }
    if (session.termine) {
      flux.getTracks().forEach((piste) => piste.stop());
      return;
    }
    session.flux = flux;

    // Latence d'entrée : celle fournie par l'appelant, sinon celle annoncée par le micro
    if (session.latenceEntreeMs === null) {
      const piste = flux.getAudioTracks()[0];
      const infos = piste && piste.getSettings ? piste.getSettings() : {};
      session.latenceEntreeMs = typeof infos.latency === 'number' ? infos.latency * 1000 : 0;
    }

    const adresse = URL.createObjectURL(new Blob(['(' + codeDuDetecteur.toString() + ')();'], { type: 'text/javascript' }));
    try {
      await session.contexte.audioWorklet.addModule(adresse);
      if (session.termine) {
        return;
      }
      session.source = session.contexte.createMediaStreamSource(flux);
      session.noeud = new AudioWorkletNode(session.contexte, 'detecteur-coups', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { sensibilite: session.sensibilite }
      });
      session.noeud.port.onmessage = (evenement) => recevoirMessage(session, evenement.data);
      session.source.connect(session.noeud);
      session.noeud.connect(session.contexte.destination); // sortie muette : garantit que le traitement tourne
      if (session.contexte.state !== 'running') {
        await session.contexte.resume();
      }
    } catch (erreur) {
      terminer(session, 'micro-indisponible');
    } finally {
      URL.revokeObjectURL(adresse);
    }
  }

  function demarrerEcouteCompte(options, rappels) {
    if (ecoute) {
      terminer(ecoute, 'annule');
    }
    const reglages = options || {};
    const sensibilite = Number.isFinite(reglages.sensibilite) ? reglages.sensibilite : 50;
    const delaiMaxMs = Number.isFinite(reglages.delaiMaxMs) ? reglages.delaiMaxMs : 20000;
    const session = {
      rappels: rappels || {},
      sensibilite: sensibilite,
      latenceEntreeMs: Number.isFinite(reglages.latenceEntreeMs) ? reglages.latenceEntreeMs : null,
      coups: [],
      termine: false,
      contexte: null,
      flux: null,
      source: null,
      noeud: null,
      minuteur: null
    };
    ecoute = session;
    session.minuteur = setTimeout(() => terminer(session, 'delai'), delaiMaxMs);

    // Contexte créé tout de suite (pendant l'appui de l'utilisateur) pour qu'il ait le droit de démarrer
    try {
      const Contexte = window.AudioContext || window.webkitAudioContext;
      session.contexte = new Contexte({ latencyHint: 'interactive' });
    } catch (erreur) {
      setTimeout(() => terminer(session, 'micro-indisponible'), 0);
      return;
    }
    ouvrirMicro(session);
  }

  function arreterEcouteCompte() {
    if (ecoute) {
      terminer(ecoute, 'annule');
    }
  }

  window.demarrerEcouteCompte = demarrerEcouteCompte;
  window.arreterEcouteCompte = arreterEcouteCompte;
})();
