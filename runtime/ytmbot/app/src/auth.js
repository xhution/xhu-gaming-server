import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const DAYS = 90;
const WINDOW_MS = 10 * 60_000;
const MAX_TRIES = 8;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // utan tecken som är lätta att blanda ihop
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const clean = code => String(code).toLowerCase().replace(/[^a-z0-9]/g, '');

export const newCode = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');

/** En slumpad kod som skapas på datorn. Inloggningen sparas i en signerad kaka. */
export class Auth {
  #tries = new Map();

  constructor({ file, code = '', now = Date.now } = {}) {
    Object.assign(this, { file, now });
    try { this.data = JSON.parse(readFileSync(file, 'utf8')); } catch { /* första starten */ }
    const own = clean(code).length >= 12 ? code : '';
    // En ändrad egen kod loggar ut alla, precis som Byt kod.
    if (!this.data?.secret || (own ? this.data.code !== own : !this.data.code || this.data.own)) this.renew(own);
  }

  // Ny kod och ny signeringsnyckel: alla som var inloggade åker ut.
  renew(own = '') {
    this.data = { code: own || newCode(), own: Boolean(own), secret: randomBytes(32).toString('hex') };
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.data), { mode: 0o600 });
  }

  get code() { return this.data.code; }
  #sign(expires) { return createHmac('sha256', this.data.secret).update(String(expires)).digest('base64url'); }

  login(code, address, secure = true) {
    const now = this.now();
    for (const [key, entry] of this.#tries) if (entry.until < now) this.#tries.delete(key);
    const entry = this.#tries.get(address) ?? { count: 0, until: now + WINDOW_MS };
    if (entry.count >= MAX_TRIES || (this.#tries.size > 5000 && !entry.count)) return { error: 'För många försök. Vänta tio minuter.', status: 429 };
    if (!same(clean(code), clean(this.code))) {
      entry.count++;
      this.#tries.set(address, entry);
      return { error: 'Fel kod.', status: 401 };
    }
    this.#tries.delete(address);
    const expires = now + DAYS * 86_400_000;
    return { cookie: `xhu=${expires}.${this.#sign(expires)}; Path=/; Max-Age=${DAYS * 86_400}; HttpOnly; ${secure ? 'Secure; ' : ''}SameSite=Lax` };
  }

  check(header = '') {
    const [, expires, signature] = header.match(/(?:^|;\s*)xhu=(\d+)\.([\w-]+)/) ?? [];
    return Boolean(expires) && Number(expires) > this.now() && same(signature, this.#sign(expires));
  }
}
