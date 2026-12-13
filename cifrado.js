'use strict';
/* Cifrado de todo lo que guarda Papeles.
   - Una clave de datos aleatoria (AES-GCM 256) cifra cada documento, en el móvil y en Drive.
   - En el móvil esa clave se guarda envuelta con tu PIN (PBKDF2-SHA256, 600.000 vueltas).
   - La «clave de recuperación» es la clave de datos escrita en texto: sirve para abrir las copias en otro móvil.
   Sin el PIN o la clave de recuperación, nadie (ni Google, ni quien aloje la app) puede leer los documentos. */
const Cifrado = {
  clave: null,          // CryptoKey de datos, solo en memoria mientras está desbloqueada
  ITER: 600000,
  b64: buf => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
  deB64: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)),
  // Clave de recuperación legible: 32 bytes en base32 (A-Z, 2-7) en grupos de 4.
  aTexto(bytes) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '', s = ''; bytes.forEach(b => bits += b.toString(2).padStart(8, '0'));
    for (let i = 0; i < bits.length; i += 5) s += A[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return s.match(/.{1,4}/g).join('-'); },
  deTexto(t) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; const limpio = t.toUpperCase().replace(/[^A-Z2-7]/g, ''); let bits = '';
    for (const c of limpio) bits += A.indexOf(c).toString(2).padStart(5, '0');
    const out = new Uint8Array(32); for (let i = 0; i < 32; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8) || '0', 2);
    if (limpio.length !== 52) throw new Error('La clave de recuperación no está completa'); return out; },
  async kek(pin, sal) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sal, iterations: this.ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  async importar(raw) { this.clave = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); },
  // Crea (o recupera) la clave y la guarda envuelta con el PIN. Devuelve el texto de recuperación.
  async preparar(pin, rawExistente) {
    const raw = rawExistente || crypto.getRandomValues(new Uint8Array(32));
    const sal = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const envuelta = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.kek(pin, sal), raw);
    await Ajustes.poner('llave', { sal: this.b64(sal), iv: this.b64(iv), envuelta: this.b64(envuelta), iter: this.ITER });
    await this.importar(raw);
    const texto = this.aTexto(raw); raw.fill(0); return texto;
  },
  async desbloquear(pin) {
    const l = await Ajustes.leer('llave');
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.deB64(l.iv) }, await this.kek(pin, this.deB64(l.sal)), this.deB64(l.envuelta)));
    await this.importar(raw); raw.fill(0);
  },
  async cambiarPin(viejo, nuevo) {
    const l = await Ajustes.leer('llave');
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.deB64(l.iv) }, await this.kek(viejo, this.deB64(l.sal)), this.deB64(l.envuelta)));
    await this.preparar(nuevo, raw);
  },
  async verRecuperacion(pin) {
    const l = await Ajustes.leer('llave');
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.deB64(l.iv) }, await this.kek(pin, this.deB64(l.sal)), this.deB64(l.envuelta)));
    const t = this.aTexto(raw); raw.fill(0); return t;
  },
  async cifrar(bytes) { // -> Uint8Array iv(12)+datos
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.clave, bytes));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
  },
  async descifrar(buf) { const b = new Uint8Array(buf); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, this.clave, b.subarray(12))); },
  async cifrarJSON(o) { return this.cifrar(new TextEncoder().encode(JSON.stringify(o))); },
  async descifrarJSON(b) { return JSON.parse(new TextDecoder().decode(await this.descifrar(b))); },
};

/* Ajustes locales (no secretos salvo la llave envuelta) */
const Ajustes = {
  db: null,
  abrir() { return new Promise((ok, mal) => { const r = indexedDB.open('papeles-seguro', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('ajustes'); };
    r.onsuccess = () => { this.db = r.result; ok(r.result); }; r.onerror = () => mal(r.error); }); },
  op(store, modo, fn) { return new Promise((ok, mal) => { const t = this.db.transaction(store, modo); const req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req && req.result); t.onerror = () => mal(t.error); t.onabort = () => mal(t.error || new Error('Sin espacio en el móvil')); }); },
  leer(k) { return this.op('ajustes', 'readonly', s => s.get(k)); },
  poner(k, v) { return this.op('ajustes', 'readwrite', s => s.put(v, k)); },
};
