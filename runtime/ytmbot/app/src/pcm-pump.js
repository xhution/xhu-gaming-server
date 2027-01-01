import { Readable } from 'node:stream';

// 20 ms ljud: 48 kHz, stereo, 16 bitar.
export const FRAME_BYTES = 3840;
const FRAME_MS = 20;
const PREBUFFER_FRAMES = 3;
const MAX_BUFFER_FRAMES = 15;
const TRIM_TO_FRAMES = 4;

/**
 * Jämn ljudström som aldrig tystnar helt.
 *
 * Windows skickar inga ljudpaket alls när ytm-rs är pausat eller byter låt, och
 * @discordjs/voice avslutar uppspelningen efter några uteblivna paket. Pumpen
 * lämnar därför alltid en ruta var 20:e ms: musik om det finns, annars tystnad.
 */
export class PcmPump extends Readable {
  #chunks = [];
  #bytes = 0;
  #primed = false;
  #wanted = false;
  #timer = null;
  #start = 0;
  #sent = 0;
  #gain;

  constructor({ volume = 100 } = {}) {
    super({ highWaterMark: FRAME_BYTES * 3 });
    this.volume = volume;
  }

  set volume(percent) { this.#gain = Math.min(150, Math.max(0, percent)) / 100; }
  get volume() { return Math.round(this.#gain * 100); }
  get bufferedFrames() { return Math.floor(this.#bytes / FRAME_BYTES); }

  feed(chunk) {
    this.#chunks.push(chunk);
    this.#bytes += chunk.length;
    // Håll strömmen live: släng det äldsta om vi halkat efter.
    if (this.#bytes > MAX_BUFFER_FRAMES * FRAME_BYTES) {
      const excess = this.#bytes - TRIM_TO_FRAMES * FRAME_BYTES;
      this.#take(excess - (excess % 4)); // hela samplingspar, annars blir det brus
    }
  }

  // Ny källa: gamla rester får inte förskjuta samplingarna.
  reset() {
    this.#chunks = [];
    this.#bytes = 0;
    this.#primed = false;
  }

  #take(size) {
    const out = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      const head = this.#chunks[0];
      const count = Math.min(head.length, size - offset);
      head.copy(out, offset, 0, count);
      offset += count;
      if (count === head.length) this.#chunks.shift();
      else this.#chunks[0] = head.subarray(count);
    }
    this.#bytes -= size;
    return out;
  }

  nextFrame() {
    if (!this.#primed && this.bufferedFrames >= PREBUFFER_FRAMES) this.#primed = true;
    if (this.#primed && this.#bytes < FRAME_BYTES) this.#primed = false;
    if (!this.#primed) return Buffer.alloc(FRAME_BYTES);
    const frame = this.#take(FRAME_BYTES);
    if (this.#gain !== 1) {
      for (let i = 0; i < FRAME_BYTES; i += 2) {
        const sample = Math.round(frame.readInt16LE(i) * this.#gain);
        frame.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), i);
      }
    }
    return frame;
  }

  #tick() {
    const due = Math.floor((performance.now() - this.#start) / FRAME_MS);
    // Efter ett längre stopp (vila, hög last) hoppar vi fram i stället för att spruta ikapp.
    if (due - this.#sent > 10) this.#sent = due - 1;
    while (this.#sent < due) {
      this.#sent++;
      const frame = this.nextFrame();
      if (this.#wanted) this.#wanted = this.push(frame);
    }
  }

  _read() {
    this.#wanted = true;
    if (!this.#timer) {
      this.#start = performance.now();
      this.#timer = setInterval(() => this.#tick(), 10);
    }
  }

  _destroy(error, callback) {
    clearInterval(this.#timer);
    this.reset();
    callback(error);
  }
}
