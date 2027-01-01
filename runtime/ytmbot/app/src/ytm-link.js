import WebSocket from 'ws';

const PORT = 26540;
const text = value => typeof value === 'string' ? value : '';
const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
// Omslag visas i webbläsaren, så bara https släpps igenom.
const cover = value => /^https:\/\//.test(text(value)) ? value : null;

/** ytm-rs egen styrkanal (Stream Deck i inställningarna). Ger kö, omslag och låttid. */
export class YtmLink {
  #socket = null;
  #timer = null;
  #closed = false;

  constructor({ url = `ws://127.0.0.1:${PORT}`, retry = 5000 } = {}) {
    Object.assign(this, { url, retry });
    this.state = null;
  }

  connect() {
    if (this.#socket || this.#closed) return;
    clearTimeout(this.#timer);
    const socket = new WebSocket(this.url, { handshakeTimeout: 3000, maxPayload: 2_000_000 });
    this.#socket = socket;
    socket.on('message', data => {
      let s;
      try { s = JSON.parse(data); } catch { return; }
      if (!s || s.event || !('playing' in s)) return;
      this.state = {
        id: text(s.id), title: text(s.title), artist: text(s.artist), cover: cover(s.cover_url), playing: Boolean(s.playing),
        position: integer(s.position), duration: integer(s.duration), shuffle: Boolean(s.shuffle), repeat: text(s.repeat), liked: Boolean(s.liked),
        queue: (Array.isArray(s.up_next) ? s.up_next : []).slice(0, 50).map(q => ({ index: integer(q.index), id: text(q.id), title: text(q.title), artist: text(q.artist), cover: cover(q.cover_url), duration: integer(q.duration) })),
      };
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      this.#socket = null;
      this.state = null;
      if (!this.#closed) this.#timer = setTimeout(() => this.connect(), this.retry);
    });
  }

  get ready() { return this.#socket?.readyState === WebSocket.OPEN && this.state !== null; }

  send(command) {
    if (!this.ready) return false;
    this.#socket.send(JSON.stringify(command));
    return true;
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#socket?.terminate();
  }
}
