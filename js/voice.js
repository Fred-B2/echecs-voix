// Micro (reconnaissance vocale du navigateur) et annonces parlées.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export class Voice {
  static supported = Boolean(Recognition);

  /** onInterim(texte), onResult(textes[]), onEnd(), onError(message) */
  constructor(handlers) {
    this.on = handlers;
    this.speak = true;
    this.active = null;
  }

  get listening() { return Boolean(this.active); }

  toggle() { if (this.active) this.stop(); else this.start(); }

  start() {
    if (!Recognition || this.active) return;
    window.speechSynthesis?.cancel();
    const rec = new Recognition();
    rec.lang = 'fr-FR';
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = false;
    let heard = [];
    let failed = false;
    let finished = false;

    // Safari sur iPhone n'envoie pas toujours de résultat « final » : on garde la dernière transcription reçue.
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(limit);
      this.active = null;
      this.on.onEnd();
      if (heard.length) this.on.onResult(heard);
      else if (!failed) this.on.onError('Je n’ai rien entendu. Touchez le micro et réessayez.');
    };
    let silence;
    rec.onresult = (e) => {
      const result = e.results[e.results.length - 1];
      heard = Array.from(result, (r) => r.transcript.trim()).filter(Boolean);
      this.on.onInterim(heard[0] || '');
      clearTimeout(silence);
      if (result.isFinal) { rec.stop(); finish(); } else silence = setTimeout(() => { rec.stop(); finish(); }, 1600);
    };
    rec.onerror = (e) => {
      if (e.error === 'aborted' || e.error === 'no-speech') return;
      failed = true;
      this.on.onError({
        'not-allowed': 'Micro refusé. Autorisez-le dans les réglages du navigateur pour jouer à la voix.',
        'service-not-allowed': 'Dictée indisponible. Sur iPhone, activez Réglages › Général › Clavier › Dictée, et ouvrez le jeu dans Safari.',
        'audio-capture': 'Aucun micro détecté.',
        network: 'La reconnaissance vocale a besoin d’Internet.',
      }[e.error] || 'La reconnaissance vocale a échoué. Réessayez.');
    };
    rec.onend = finish;
    const limit = setTimeout(() => { try { rec.stop(); } catch { /* déjà arrêtée */ } setTimeout(finish, 700); }, 9000);
    this.active = rec;
    try {
      rec.start();
    } catch {
      failed = true;
      finish();
      this.on.onError('Le micro n’a pas pu démarrer. Réessayez.');
    }
  }

  stop() { try { this.active?.stop(); } catch { /* déjà arrêtée */ } }

  /** iPhone n'autorise la parole qu'après un premier appel lancé par un geste. */
  prime() {
    if (this.primed || !window.speechSynthesis) return;
    this.primed = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  say(text) {
    if (!this.speak || !window.speechSynthesis || this.active) return;
    // « a4 » isolé se lit mal : majuscule et espace donnent « A 4 ».
    const u = new SpeechSynthesisUtterance(text.replace(/\b([a-h])([1-8])\b/g, (_, f, r) => `${f.toUpperCase()} ${r}`));
    u.lang = 'fr-FR';
    u.rate = 1.05;
    const fr = speechSynthesis.getVoices().find((v) => v.lang.startsWith('fr'));
    if (fr) u.voice = fr;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}
