'use strict';
/* Copia en Google Drive: cada documento se sube CIFRADO a la carpeta «Papeles (cifrado)». Google no puede leerlo.
   Permiso «drive.file»: la app solo ve los archivos que ha creado ella. */
const GOOGLE_CLIENT_ID = '12365227419-1dl0g7to797dkkp3p3brriasa4tk522m.apps.googleusercontent.com'; // público: identifica la app, no es un secreto
const Drive = {
  scope: 'https://www.googleapis.com/auth/drive.file',
  scopeAgenda: 'https://www.googleapis.com/auth/calendar.app.created', // solo el calendario que crea esta app: no ve el resto de la agenda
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
    const p = { client_id: GOOGLE_CLIENT_ID, redirect_uri: this.vuelta, response_type: 'token', scope: this.scope + ' ' + this.scopeAgenda, state: estado };
    if (primeraVez) p.prompt = 'select_account consent'; // que elija cuenta: hay varias en el móvil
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
    localStorage.setItem('drive.on', '1');
    if (h.has('scope')) localStorage.setItem('agenda.on', h.get('scope').split(' ').includes(this.scopeAgenda) ? '1' : '');
    return { accion: g.accion };
  },
  desconectar() { this.token = null; localStorage.removeItem('drive.on'); ['drive.carpetas', 'agenda.on', 'agenda.id'].forEach(k => localStorage.removeItem(k)); },
  async api(url, opt = {}) {
    if (!this.tokenValido) throw Object.assign(new Error('Hace falta volver a entrar en Google'), { token: true });
    const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + this.token, ...(opt.headers || {}) } });
    if (r.status === 401) { this.token = null; throw Object.assign(new Error('Hace falta volver a entrar en Google'), { token: true }); }
    if (!r.ok) throw Object.assign(new Error((url.includes('/calendar/') ? 'Google Calendar' : 'Drive') + ' respondió ' + r.status), { status: r.status });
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

/* Citas en Google Calendar (y de ahí a Segundo Cerebro). Esto NO va cifrado, así que solo sale lo que ella eligió:
   «Cita médica», el día y la hora. Nunca el título, el centro, la especialidad ni el documento. */
const Agenda = {
  base: 'https://www.googleapis.com/calendar/v3/calendars',
  get activa() { return Drive.conectado && localStorage.getItem('agenda.on') === '1'; },
  json(metodo, datos) { return { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) }; },
  // El calendario «Papeles» se crea una vez. Su id se apunta en la carpeta de Drive para que un móvil nuevo use el mismo.
  async calendario() {
    const id = localStorage.getItem('agenda.id'); if (id && id !== 'nuevo') return id;
    const carpeta = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(await Drive.carpeta('Papeles (cifrado)')) + '?fields=id,appProperties';
    let cal = id === 'nuevo' ? '' : (await Drive.api(carpeta)).appProperties?.agenda;
    if (!cal) {
      cal = (await Drive.api(this.base, this.json('POST', { summary: 'Papeles', timeZone: 'Europe/Madrid' }))).id;
      localStorage.setItem('agenda.id', cal); // antes de apuntarlo en Drive: si eso falla, no se crea otro
      await Drive.api(carpeta, this.json('PATCH', { appProperties: { agenda: cal } }));
    }
    localStorage.setItem('agenda.id', cal); return cal;
  },
  async idEvento(docId) { return 'p' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(docId)))].map(b => b.toString(16).padStart(2, '0')).join(''); },
  // Lo que debería haber en el calendario para un documento ('' = nada). Una cita ya pasada se deja como esté.
  clave(d, hoy) {
    if (d.borrado || !d.cita?.fecha) return '';
    return d.cita.fecha < hoy ? d.agenda || '' : d.cita.fecha + (d.cita.sinHora ? '' : ' ' + d.cita.hora);
  },
  evento(clave) {
    const [fecha, hora] = clave.split(' '), mas = (iso, min) => new Date(Date.parse(iso + 'Z') + min * 60000).toISOString();
    const punto = x => ({ dateTime: x.slice(0, 19), timeZone: 'Europe/Madrid' });
    return { summary: 'Cita médica', status: 'confirmed', visibility: 'private', reminders: { useDefault: false, overrides: [] },
      ...(hora ? { start: punto(`${fecha}T${hora}:00`), end: punto(mas(`${fecha}T${hora}:00`, 30)) } : { start: { date: fecha }, end: { date: mas(fecha + 'T00:00:00', 1440).slice(0, 10) } }) };
  },
  async poner(docId, clave) {
    const id = await this.idEvento(docId), url = `${this.base}/${encodeURIComponent(await this.calendario())}/events`, ev = this.evento(clave);
    try { await Drive.api(`${url}/${id}`, this.json('PUT', ev)); }
    catch (e) {
      if (e.status !== 404) throw e;
      try { await Drive.api(url, this.json('POST', { id, ...ev })); }
      catch (e2) { // el calendario ya no existe: lo ha borrado ella. No se vuelve a crear sin que lo pida.
        if (e2.status === 404) { localStorage.setItem('agenda.on', ''); localStorage.setItem('agenda.id', 'nuevo'); throw Object.assign(new Error('El calendario «Papeles» ya no está en Google'), { sinCalendario: true }); }
        throw e2; }
    }
  },
  async quitar(evId) {
    try { await Drive.api(`${this.base}/${encodeURIComponent(await this.calendario())}/events/${evId}`, { method: 'DELETE' }); }
    catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } // ya no estaba
  },
};
