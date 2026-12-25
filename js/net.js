// Liaison directe entre les deux navigateurs (WebRTC, via PeerJS).
// Le service public de PeerJS ne sert qu'à la mise en relation ; les coups passent ensuite de navigateur à navigateur.

const PREFIX = 'echecs-voix-';
const PING = 2500;
const DEAD = 9000;
const DIAL_TIMEOUT = 14000;

export const makeCode = () => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => abc[x % abc.length]).join('');
};
export const validCode = (code) => /^[a-z0-9]{6,20}$/.test(code);

/** Serveur de mise en relation local, uniquement pour les tests sur cette machine (?signal=9000). */
function localOptions() {
  const port = new URLSearchParams(location.search).get('signal');
  if (!port || !['localhost', '127.0.0.1'].includes(location.hostname)) return {};
  return { host: 'localhost', port: Number(port), path: '/', config: { iceServers: [] } };
}

/**
 * Événements : onStatus('connecting' | 'waiting' | 'connected' | 'offline' | 'busy' | 'unsupported'), onMessage(objet).
 * La liaison se rétablit seule : veille du téléphone, changement de réseau, rechargement de la page.
 */
export class Link {
  constructor({ role, code, clientId, onStatus, onMessage }) {
    Object.assign(this, { role, code, clientId, onStatus, onMessage });
    this.conn = null; // liaison établie
    this.dialing = null; // tentative en cours
    this.peer = null;
    this.lastSeen = 0;
    this.status = '';
    this.retryAt = 0;
    this.closed = false;
  }

  start() {
    if (!window.RTCPeerConnection || !window.Peer) { this.#set('unsupported'); return; }
    this.#set('connecting');
    this.#open();
    this.timer = setInterval(() => this.#tick(), PING);
    this.wake = () => {
      if (document.visibilityState !== 'visible') return;
      // Au retour de veille, laisse une chance à la liaison avant de la refaire.
      this.lastSeen = Math.max(this.lastSeen, Date.now() - DEAD + 3500);
      this.retryAt = 0;
      this.#tick();
    };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
  }

  stop() {
    this.closed = true;
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    this.peer?.destroy();
  }

  get live() { return Boolean(this.conn?.open); }

  send(message) {
    if (!this.live) return false;
    try { this.conn.send(message); return true; } catch { return false; }
  }

  #set(status) {
    if (this.closed || this.status === status) return;
    this.status = status;
    this.onStatus(status);
  }

  #open() {
    this.peer?.destroy();
    this.dialing = null;
    const id = this.role === 'host' ? PREFIX + this.code : undefined;
    const peer = new window.Peer(id, { debug: 0, ...localOptions() });
    this.peer = peer;
    const current = (fn) => (...args) => { if (this.peer === peer && !this.closed) fn(...args); };

    peer.on('open', current(() => {
      if (this.live) return;
      this.#set('waiting');
      if (this.role === 'guest') this.#dial();
    }));
    peer.on('connection', current((conn) => {
      if (this.role === 'host') this.#welcome(conn); else conn.close();
    }));
    peer.on('error', current((e) => {
      if (e.type === 'peer-unavailable') { // l'hôte n'a pas la page ouverte pour l'instant
        this.dialing = null;
        this.retryAt = Date.now() + PING;
        this.#set('waiting');
        return;
      }
      if (e.type === 'browser-incompatible') { this.#set('unsupported'); return; }
      if (this.live) return; // la mise en relation est tombée, mais la partie continue
      this.retryAt = Date.now() + 3000;
      this.broken = true;
      if (e.type === 'unavailable-id') { this.idRefused = (this.idRefused || 0) + 1; if (this.idRefused > 4) this.#set('busy'); }
      else if (e.type !== 'webrtc') this.#set('offline');
    }));
  }

  #tick() {
    if (this.closed || this.status === 'unsupported') return;
    if (this.conn) {
      if (this.live && Date.now() - this.lastSeen < DEAD) {
        this.send({ t: 'ping' });
        // Reste joignable : l'autre doit pouvoir nous retrouver après une coupure.
        if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
        return;
      }
      this.#drop();
    }
    if (Date.now() < this.retryAt) return;
    if (this.broken || this.peer.destroyed) { this.broken = false; this.#open(); return; }
    if (this.peer.disconnected) { this.peer.reconnect(); this.retryAt = Date.now() + 5000; this.broken = true; return; }
    if (this.role === 'guest' && this.peer.open) {
      if (this.dialing && Date.now() - this.dialing.since > DIAL_TIMEOUT) { this.dialing.conn.close(); this.dialing = null; }
      if (!this.dialing) this.#dial();
    }
  }

  #drop() {
    const conn = this.conn;
    this.conn = null;
    this.remoteId = null;
    try { conn?.close(); } catch { /* déjà fermée */ }
    this.#set('waiting');
  }

  #adopt(conn) {
    this.conn = conn;
    this.dialing = null;
    this.broken = false;
    this.idRefused = 0;
    this.lastSeen = Date.now();
    conn.on('close', () => { if (this.conn === conn) this.#drop(); });
    this.#set('connected');
  }

  #receive(conn, data) {
    if (this.conn !== conn || this.closed || !data || typeof data !== 'object') return;
    this.lastSeen = Date.now();
    if (data.t !== 'ping') this.onMessage(data);
  }

  #dial() {
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    if (!conn) return;
    this.dialing = { conn, since: Date.now() };
    conn.on('open', () => conn.send({ t: 'hello', id: this.clientId }));
    conn.on('data', (data) => {
      if (data?.t === 'welcome' && this.dialing?.conn === conn) { this.#adopt(conn); return; }
      if (data?.t === 'busy' && this.dialing?.conn === conn) {
        this.dialing = null;
        this.retryAt = Date.now() + 4000;
        conn.close();
        this.#set('busy');
        return;
      }
      this.#receive(conn, data);
    });
    conn.on('close', () => { if (this.dialing?.conn === conn) this.dialing = null; });
    conn.on('error', () => { if (this.dialing?.conn === conn) this.dialing = null; });
  }

  /** Un seul adversaire à la fois ; le même appareil peut revenir et remplacer son ancienne liaison. */
  #welcome(conn) {
    conn.on('data', (data) => {
      if (data?.t === 'hello' && this.conn !== conn) {
        const known = data.id === this.remoteId;
        if (this.live && !known && Date.now() - this.lastSeen < DEAD) {
          conn.send({ t: 'busy' });
          setTimeout(() => conn.close(), 800);
          return;
        }
        const old = this.conn;
        this.conn = null;
        old?.close();
        this.status = ''; // une nouvelle liaison doit toujours redéclencher la synchronisation
        conn.send({ t: 'welcome' });
        this.remoteId = data.id;
        this.#adopt(conn);
        return;
      }
      this.#receive(conn, data);
    });
  }
}
