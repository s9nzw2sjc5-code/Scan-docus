'use strict';
/* Copia en Google Drive: cada documento se sube CIFRADO a la carpeta «Papeles (cifrado)». Google no puede leerlo.
   Permiso «drive.file»: la app solo ve los archivos que ha creado ella. */
const GOOGLE_CLIENT_ID = ''; // se rellena al crear el permiso en Google Cloud
const Drive = {
  scope: 'https://www.googleapis.com/auth/drive.file',
  token: null, caduca: 0,
  get configurado() { return !!GOOGLE_CLIENT_ID; },
  get conectado() { return localStorage.getItem('drive.on') === '1'; },
  get tokenValido() { return this.token && Date.now() < this.caduca - 60000; },
  // Entra en Google saliendo de la página y volviendo: las ventanas emergentes fallan en la app instalada del iPhone,
  // y así no hace falta cargar ningún script de Google. «accion» es lo que se hará al volver.
  get vuelta() { return location.origin + location.pathname.replace(/index\.html$/, ''); },
  pedirToken(primeraVez, accion) {
    const estado = Cifrado.b64(crypto.getRandomValues(new Uint8Array(18))).replace(/[+/=]/g, 'x');
    localStorage.setItem('drive.vuelta', JSON.stringify({ estado, accion: accion || 'subir', hora: Date.now() }));
    const p = { client_id: GOOGLE_CLIENT_ID, redirect_uri: this.vuelta, response_type: 'token', scope: this.scope, state: estado };
    if (primeraVez) p.prompt = 'consent';
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(p));
    return new Promise(() => {}); // la página se va a Google
  },
  // Al arrancar: si venimos de Google, recoge el permiso y lo borra de la dirección. Devuelve { accion, error } o null.
  recoger() {
    const h = new URLSearchParams(location.hash.slice(1)); if (!h.has('state')) return null;
    history.replaceState(null, '', location.pathname);
    let g = null; try { g = JSON.parse(localStorage.getItem('drive.vuelta')); } catch (e) {} localStorage.removeItem('drive.vuelta');
    if (!g || g.estado !== h.get('state') || Date.now() - g.hora > 15 * 60000) return { error: 'La entrada en Google ha caducado. Prueba otra vez.' };
    if (!h.get('access_token')) return { error: h.get('error') === 'access_denied' ? 'No has dado el permiso en Google' : 'Google respondió: ' + (h.get('error') || 'error') };
    if (h.has('scope') && !h.get('scope').split(' ').includes(this.scope)) return { error: 'Falta marcar el permiso de Drive en la pantalla de Google' };
    this.token = h.get('access_token'); this.caduca = Date.now() + (+h.get('expires_in') || 3600) * 1000;
    localStorage.setItem('drive.on', '1'); return { accion: g.accion };
  },
  desconectar() { this.token = null; localStorage.removeItem('drive.on'); localStorage.removeItem('drive.carpetas'); },
  async api(url, opt = {}) {
    if (!this.tokenValido) throw Object.assign(new Error('Hace falta volver a entrar en Google'), { token: true });
    const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + this.token, ...(opt.headers || {}) } });
    if (r.status === 401) { this.token = null; throw Object.assign(new Error('Hace falta volver a entrar en Google'), { token: true }); }
    if (!r.ok) throw new Error('Drive respondió ' + r.status);
    return r.status === 204 ? null : r.json();
  },
  async carpeta(nombre, padre) {
    const cache = JSON.parse(localStorage.getItem('drive.carpetas') || '{}'), clave = (padre || 'root') + '/' + nombre;
    if (cache[clave]) return cache[clave];
    const q = `name='${nombre.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and '${padre || 'root'}' in parents and trashed=false`;
    const l = await this.api('https://www.googleapis.com/drive/v3/files?fields=files(id)&q=' + encodeURIComponent(q));
    const id = l.files[0]?.id || (await this.api('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nombre, mimeType: 'application/vnd.google-apps.folder', parents: [padre || 'root'] }) })).id;
    cache[clave] = id; localStorage.setItem('drive.carpetas', JSON.stringify(cache)); return id;
  },
  // Sube o actualiza la copia CIFRADA de un documento. Nombre neutro: no revela de qué trata.
  async subir(doc, paqueteJSON, otraVez) {
    const carpeta = await this.carpeta('Papeles (cifrado)');
    const meta = { name: `papeles-${doc.id}.cifrado`, mimeType: 'application/octet-stream', appProperties: { papeles: '1', doc: doc.id } };
    let url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', metodo = 'POST';
    if (doc.driveId) { url = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(doc.driveId)}?uploadType=multipart&fields=id`; metodo = 'PATCH'; }
    else meta.parents = [carpeta];
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    fd.append('file', new Blob([paqueteJSON], { type: 'application/octet-stream' }));
    try { return (await this.api(url, { method: metodo, body: fd })).id; }
    catch (e) { if (doc.driveId && /404/.test(e.message)) return this.subir({ ...doc, driveId: null }, paqueteJSON);
      if (!doc.driveId && /404/.test(e.message) && !otraVez) { localStorage.removeItem('drive.carpetas'); return this.subir(doc, paqueteJSON, true); } // la carpeta ya no existe
      throw e; }
  },
  async aPapelera(driveId) { await this.api(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); },
  async listar() {
    const out = []; let page = '';
    const q = encodeURIComponent("appProperties has { key='papeles' and value='1' } and trashed=false");
    do { const r = await this.api(`https://www.googleapis.com/drive/v3/files?pageSize=200&fields=nextPageToken,files(id,appProperties)&q=${q}${page ? '&pageToken=' + page : ''}`); out.push(...r.files); page = r.nextPageToken; } while (page);
    return out;
  },
  async descargar(id) {
    if (!this.tokenValido) throw Object.assign(new Error('Hace falta volver a entrar en Google'), { token: true });
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: 'Bearer ' + this.token } });
    if (!r.ok) throw new Error('Drive respondió ' + r.status); return r.text();
  },
};

