// « Voir les combats » : joue n'importe quelle attaque à la demande, sur la cible et avec le camp choisis.
const VICTIM = 'e5';
/** from : case de départ, qui décide aussi de la variante de loin ou de près. */
export const ATTACK_LIST = [
  { id: 'p', type: 'p', from: 'd4', name: 'Pion', move: 'épée' },
  { id: 'n', type: 'n', from: 'd3', name: 'Cavalier', move: 'coup de sabot' },
  { id: 'k', type: 'k', from: 'd5', name: 'Roi', move: 'masse royale' },
  { id: 'b-far', type: 'b', from: 'b2', name: 'Fou, de loin', move: 'arbalète' },
  { id: 'r-far', type: 'r', from: 'e2', name: 'Tour, de loin', move: 'canon' },
  { id: 'q-far', type: 'q', from: 'b5', name: 'Dame, de loin', move: 'éventail lancé' },
  { id: 'b-near', type: 'b', from: 'd4', name: 'Fou, de près', move: 'coups de crosse' },
  { id: 'r-near', type: 'r', from: 'e4', name: 'Tour, de près', move: 'huile bouillante' },
  { id: 'q-near', type: 'q', from: 'd5', name: 'Dame, de près', move: 'éventail en main' },
];
const TARGETS = [['p', '♟', 'Pion'], ['n', '♞', 'Cavalier'], ['b', '♝', 'Fou'], ['r', '♜', 'Tour'], ['q', '♛', 'Dame']];

export class Gallery {
  /** root : section de la page ; stage : scène 3D. */
  constructor(root, stage) {
    this.stage = stage;
    this.color = 'w';
    this.victim = 'p';
    this.current = ATTACK_LIST[0];
    this.run = 0; // change à chaque lancement : les enchaînements dépassés s'arrêtent d'eux-mêmes
    this.chaining = false;
    this.targets = root.querySelector('#gallery-targets');
    this.chain = root.querySelector('#gallery-all');

    this.buttons = ATTACK_LIST.map((attack) => {
      const b = document.createElement('button');
      b.className = 'btn chip';
      const small = document.createElement('small');
      small.textContent = attack.move;
      b.append(attack.name, small);
      b.onclick = () => this.play(attack);
      return b;
    });
    root.querySelector('#gallery-attacks').replaceChildren(...this.buttons);

    this.targets.replaceChildren(...TARGETS.map(([type, glyph, name]) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      Object.assign(input, { type: 'radio', name: 'victim', value: type, checked: type === this.victim });
      input.setAttribute('aria-label', name);
      input.onchange = () => { this.victim = type; this.play(this.current); };
      const span = document.createElement('span');
      span.textContent = glyph;
      label.append(input, span);
      return label;
    }));
    root.querySelector('#gallery-swap').onclick = () => {
      this.color = this.color === 'w' ? 'b' : 'w';
      this.play(this.current);
    };
    this.chain.onclick = () => { if (this.chaining) this.rest(); else this.playAll(); };
  }

  open() {
    this.stage.setOrientation('w');
    this.rest();
  }

  close() { this.run++; this.chaining = false; }

  /** Les deux pièces face à face, à l'arrêt. */
  rest() {
    this.run++;
    this.chaining = false;
    this.#setUp();
    this.#show(false);
  }

  async play(attack) {
    this.chaining = false;
    const run = ++this.run;
    if (await this.#fight(attack, run)) this.rest();
  }

  async playAll() {
    this.chaining = true;
    const run = ++this.run;
    for (const attack of ATTACK_LIST) if (!await this.#fight(attack, run)) return;
    this.rest();
  }

  /** Renvoie faux si un autre lancement a pris la place de celui-ci. */
  async #fight(attack, run) {
    const { stage } = this;
    this.current = attack;
    this.#setUp();
    this.#show(true);
    await stage.clock.wait(0.35);
    if (run !== this.run) return false;
    await stage.animateMove({ from: attack.from, to: VICTIM, piece: attack.type, color: this.color, captured: this.victim, flags: 'c', san: '' });
    if (run !== this.run) return false;
    stage.clock.speed = 1;
    await stage.clock.wait(1.1);
    return run === this.run;
  }

  #setUp() {
    const foe = this.color === 'w' ? 'b' : 'w';
    this.stage.setPosition([[
      { type: this.current.type, color: this.color, square: this.current.from },
      { type: this.victim, color: foe, square: VICTIM },
    ]]);
    this.stage.mark();
    this.targets.dataset.color = foe;
  }

  #show(playing) {
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(playing && ATTACK_LIST[i] === this.current)));
    this.chain.textContent = this.chaining ? 'Arrêter' : 'Tout enchaîner';
  }
}
