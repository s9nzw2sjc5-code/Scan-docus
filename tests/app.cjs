// Prueba completa en Chromium con datos INVENTADOS y un Google de mentira. Uso: node tests/app.cjs [carpeta de capturas]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..'), SHOTS = process.argv[2];
const tipos = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json', gz: 'application/octet-stream' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]).replace(/^\/Scan-docus\//, ''); if (!p) p = 'index.html';
  try { let b = fs.readFileSync(path.join(RAIZ, p)); if (p === 'drive.js') b = b.toString().replace(/GOOGLE_CLIENT_ID = '[^']*'/, "GOOGLE_CLIENT_ID = 'prueba.apps.googleusercontent.com'"); r.writeHead(200, { 'content-type': tipos[p.split('.').pop()] || 'text/plain' }); r.end(b); }
  catch (e) { r.writeHead(404); r.end(); }
});
let bien = 0, mal = 0; const ok = (c, t) => { c ? bien++ : mal++; console.log((c ? '✓ ' : '✗ ') + t); };
const PIN = '482915', papel = (titulo, l) => `<body style="margin:0;background:#fff;font:34px Arial;padding:60px;width:900px;height:1150px"><h2>${titulo}</h2>${l.map(x => `<p>${x}</p>`).join('')}`;
(async () => {
  await new Promise(r => srv.listen(0, r)); const URL_ = `http://localhost:${srv.address().port}/Scan-docus/`;
  const nav = await chromium.launch(), drive = new Map(), eventos = new Map(), apuntes = {}; let calendarios = 0, sinCal = false; const enviado = [], peticiones = []; let n = 0, ultimaAuth;
  const img = async (nombre, html) => { const p = await nav.newPage({ viewport: { width: 1020, height: 1270 } }); await p.setContent(html); const f = path.join(require('os').tmpdir(), nombre); await p.screenshot({ path: f }); await p.close(); return f; };
  const f = new Date(Date.now() + 25 * 864e5), dd = String(f.getDate()).padStart(2, '0'), mm = String(f.getMonth() + 1).padStart(2, '0'), iso = `${f.getFullYear()}-${mm}-${dd}`;
  const cita = await img('cita.png', papel('ORDEN DE CLINICA', ['Fecha de emision: 01/12/2026', `Fecha cita: ${dd}/${mm}/${f.getFullYear()}`, 'Hora: 08:50', 'Especialidad: Traumatologia', 'Hospital de Ejemplo']));
  const p1 = await img('p1.png', papel('INFORME CLINICO', ['Fecha: 02/12/2026', 'Servicio de Cardiologia', 'Dra. Laura Inventada Prueba', 'Todo correcto en la exploracion']));
  const p2 = await img('p2.png', papel('ANEXO', ['Segunda hoja de resultados', 'Colesterol normal', 'Tension normal']));
  const contexto = async () => {
    const c = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    c.on('request', r => peticiones.push(r.url()));
    await c.route('https://accounts.google.com/**', r => { const u = new URL(r.request().url()); ultimaAuth = u.searchParams; r.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}#state=${u.searchParams.get('state')}&access_token=falso&expires_in=3600&scope=${encodeURIComponent(u.searchParams.get('scope'))}` } }); });
    await c.route('https://www.googleapis.com/**', async r => {
      const q = r.request(), u = new URL(q.url()), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
      if (u.pathname.startsWith('/calendar/')) {
        const j = o => r.fulfill({ status: 200, headers: h, json: o }), no = c => r.fulfill({ status: c, headers: h, body: '' }), cuerpo = q.postData() || ''; if (cuerpo) enviado.push(cuerpo);
        if (u.pathname.endsWith('/calendars')) { calendarios++; sinCal = false; return j({ id: 'cal1@group.calendar.google.com' }); }
        const ev = u.pathname.split('/events/')[1]; if (sinCal) return no(404);
        if (q.method() === 'DELETE') { const habia = eventos.delete(ev); return no(habia ? 204 : 410); }
        if (q.method() === 'PUT') { if (!eventos.has(ev)) return no(404); eventos.set(ev, JSON.parse(cuerpo)); return j({}); }
        const e = JSON.parse(cuerpo); eventos.set(e.id, e); return j(e);
      }
      if (u.pathname.endsWith('/files/carpeta')) { if (q.method() === 'PATCH') Object.assign(apuntes, JSON.parse(q.postData()).appProperties); return r.fulfill({ status: 200, headers: h, json: { id: 'carpeta', appProperties: apuntes } }); }
      const json = o => r.fulfill({ status: 200, headers: h, json: o }), id = u.pathname.split('/files/')[1];
      if (u.searchParams.get('alt') === 'media') return r.fulfill({ status: 200, headers: h, body: drive.get(id).cuerpo });
      if (u.pathname.includes('/upload/')) { const b = q.postDataBuffer().toString('latin1'); const doc = /"doc":"([^"]+)"/.exec(b)[1], cuerpo = /\r\n\r\n(\{"app":"papeles"[\s\S]*?)\r\n--/.exec(b)[1], k = id || 'f' + ++n; drive.set(k, { doc, cuerpo }); return json({ id: k }); }
      if (q.method() === 'GET') return json({ files: /folder/.test(u.searchParams.get('q')) ? [] : [...drive].map(([k, v]) => ({ id: k, appProperties: { doc: v.doc } })) });
      return json({ id: 'carpeta' });
    });
    const p = await c.newPage(); p.dialogos = []; p.on('dialog', d => { p.dialogos.push(d.message()); d.accept(d.type() === 'prompt' ? PIN : undefined); });
    p.on('pageerror', e => ok(false, 'error en la página: ' + e.message)); p.on('console', m => { if (/Content Security/.test(m.text())) ok(false, m.text()); });
    await p.goto(URL_); return p;
  };
  const shot = (p, t) => SHOTS && p.screenshot({ path: path.join(SHOTS, t + '.png') });
  const datos = (p, i = 0) => p.evaluate(i => { const { titulo, texto, datos, cita, citaPendiente, nPag, subido } = docs[i]; return { titulo, texto, datos, cita, citaPendiente, nPag, subido }; }, i);
  const leido = p => p.waitForFunction(() => !leyendo && docs.length && docs.every(d => d.texto), null, { timeout: 120000 });

  const p = await contexto();
  await p.fill('#pin1', PIN); await p.fill('#pin2', PIN); await p.click('#pinCrear'); await p.waitForSelector('#claveTexto');
  const clave = await p.textContent('#claveTexto'); await p.check('#claveOk'); await p.click('#claveHecho'); await p.waitForSelector('#lista .vacio');

  // 1. Cita sin escribir el día: se lee del papel
  await p.click('#chips [data-c=Citas]'); await p.evaluate(() => { destinoFotos = 'nuevo'; });
  await p.setInputFiles('#fGaleria', cita); await p.waitForSelector('#pRecorte.on'); await p.click('#rTodo'); await p.click('#rOk'); await p.waitForSelector('#pNuevo.on');
  await shot(p, '1-nueva-cita'); await p.click('#nGuardar'); await p.waitForSelector('#pVer.on'); await leido(p); await p.waitForTimeout(400);
  let d = await datos(p); ok(d.cita?.fecha === iso && d.cita?.hora === '08:50', `cita rellenada sola: ${d.cita?.fecha} ${d.cita?.hora}`);
  ok(await p.isVisible('#vIcs'), 'ofrece añadirla al calendario'); await shot(p, '2-cita-leida'); await p.click('#vVolver');

  // 2. Añadir una página no borra lo leído ni lo corregido a mano
  await p.evaluate(() => { filtro = 'Salud'; pintar(); destinoFotos = 'nuevo'; });
  await p.setInputFiles('#fGaleria', p1); await p.waitForSelector('#pRecorte.on'); await p.click('#rTodo'); await p.click('#rOk'); await p.waitForSelector('#pNuevo.on'); await p.click('#nGuardar'); await p.waitForSelector('#pVer.on'); await leido(p); await p.waitForTimeout(400);
  d = await datos(p); ok(/cardiolog/i.test(d.datos.especialidad), 'lee la especialidad: ' + d.datos.especialidad + ' · ' + d.datos.medico);
  await p.click('#vEditar'); await p.fill('#xMedico', 'Dra. Corregida'); await p.evaluate(() => { destinoFotos = 'mas'; });
  await p.setInputFiles('#fGaleria', p2); await p.waitForSelector('#pRecorte.on'); await p.click('#rTodo'); await p.click('#rOk'); await p.waitForSelector('#pNuevo.on'); await p.click('#nGuardar'); await p.waitForSelector('#pVer.on');
  await p.waitForFunction(() => !leyendo && /Colesterol/i.test(docs[0].texto), null, { timeout: 120000 }).catch(() => {});
  d = await datos(p); ok(d.nPag === 2 && /Cardiolog/i.test(d.texto) && /Colesterol/i.test(d.texto), 'el texto conserva las dos páginas');
  ok(d.datos.medico === 'Dra. Corregida' && /cardiolog/i.test(d.datos.especialidad), 'respeta lo corregido a mano');

  // 3. Un documento que se quedó sin leer se puede leer después
  await p.evaluate(async () => { await actualizarMeta(docs[0], { texto: '', datos: null }); await abrirDoc(docs[0].id); }); await p.click('#vReleer'); await leido(p); await p.waitForTimeout(400);
  d = await datos(p); ok(/Cardiolog/i.test(d.texto), 'botón «Leerlo ahora»'); await p.click('#vVolver');

  // 4. Aviso de copia, copia y recuperación
  ok(!(await p.isVisible('#copiaYa')), 'sin aviso de copia el primer día');
  await p.evaluate(async () => { for (const d of docs) await actualizarMeta(d, { creado: Date.now() - 5 * 864e5, modificado: Date.now() - 5 * 864e5 }); filtro = 'todo'; pintar(); });
  ok(await p.isVisible('#copiaYa'), 'avisa a los días si no hay copia'); await shot(p, '3-aviso-copia');
  await p.click('#copiaYa'); await p.waitForSelector('#listoSi'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#listoSi')]); const copia = await dl.path();
  await p.waitForFunction(() => !document.querySelector('#copiaYa')); ok(true, 'el aviso desaparece al hacerla');
  ok(!/Traumatolog|Cardiolog|Inventada/i.test(fs.readFileSync(copia, 'latin1')), 'la copia no deja ver nada');
  await p.evaluate(async () => { await actualizarMeta(docs[0], { titulo: 'Cambiado después', modificado: Date.now() }); });
  const cop = path.join(require('os').tmpdir(), 'papeles-copia.json'); fs.copyFileSync(copia, cop); await p.setInputFiles('#fImport', cop); await p.waitForFunction(() => docs.length === 2); await p.waitForTimeout(800);
  ok(await p.evaluate(() => docs.some(d => d.titulo === 'Cambiado después')), 'recuperar una copia vieja no pisa cambios nuevos');

  // 5. Drive (de mentira): entrar, subir, no dejar el permiso en la dirección
  await p.click('#bAjustes'); await p.click('#dConectar'); await p.waitForFunction(() => typeof docs !== 'undefined' && docs.length === 2 && docs.every(d => d.subido), null, { timeout: 30000 });
  ok(ultimaAuth.get('redirect_uri') === URL_ && ultimaAuth.get('scope') === 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.app.created', 'pide solo el permiso mínimo y vuelve a la app');
  ok(drive.size === 2 && !p.url().includes('token'), 'sube los 2 documentos y limpia la dirección'); await shot(p, '4-drive');
  ok(![...drive.values()].some(x => /Traumatolog|Cardiolog|Inventada/i.test(x.cuerpo)), 'lo subido a Drive va cifrado');
  // 5b. Citas en Google Calendar: solo «Cita médica», día y hora
  const evs = () => [...eventos.values()], sinc = () => p.evaluate(async () => { await sincronizar(); });
  ok(calendarios === 1 && evs().length === 1 && evs()[0].start.dateTime === iso + 'T08:50:00' && evs()[0].end.dateTime === iso + 'T09:20:00', 'la cita pasa al calendario con su día y hora');
  ok(evs()[0].summary === 'Cita médica' && Object.keys(evs()[0]).sort().join() === 'end,id,reminders,start,status,summary,visibility' && !/Traumat|Hospital|Ejemplo|Cambiado|Orden/i.test(enviado.join()), 'no sale nada más que «Cita médica»');
  const conCita = async c => { await p.evaluate(async c => { const d = [...docs, ...papelera].find(x => x.cita); await actualizarMeta(d, c.cita ? { cita: { ...d.cita, ...c.cita } } : c); await recargar(); }, c); await sinc(); };
  await conCita({ cita: { hora: '23:45' } }); ok(evs().length === 1 && evs()[0].end.dateTime.endsWith('T00:15:00') && evs()[0].end.dateTime > evs()[0].start.dateTime, 'si cambia la hora, se corrige sin duplicar');
  await conCita({ cita: { sinHora: true } }); ok(evs()[0].start.date === iso && evs()[0].end.date > iso && !evs()[0].start.dateTime, 'sin hora conocida va como día completo');
  await conCita({ borrado: Date.now() }); ok(evs().length === 0, 'al borrar el papel se quita la cita');
  await conCita({ borrado: null }); ok(evs().length === 1, 'al recuperarlo vuelve');
  sinCal = true; await conCita({ cita: { sinHora: false, hora: '10:00' } }); await sinc(); ok(calendarios === 1 && await p.evaluate(() => !Agenda.activa && docs.every(d => d.subido)) && await p.isVisible('#dAgenda'), 'si ella borra el calendario no lo crea de nuevo, y Drive sigue');
  await p.click('#dAgenda'); await p.waitForFunction(() => typeof docs !== 'undefined' && docs.some(d => d.agenda), null, { timeout: 30000 }); ok(calendarios === 2, '«Pasar mis citas» lo vuelve a crear');
  // Permiso falsificado (estado que no coincide): se rechaza
  await p.goto('about:blank'); await p.goto(URL_ + '#state=otro&access_token=malo'); await p.waitForFunction(() => typeof docs !== 'undefined' && docs.length === 2); ok(await p.evaluate(() => !Drive.token), 'rechaza un permiso que no ha pedido la app');

  // 6. Móvil nuevo: clave de recuperación + traer de Drive
  const m = await contexto(); await m.click('#pinRecuperar'); await m.fill('#clave', clave); await m.fill('#pin1', PIN); await m.fill('#pin2', PIN); await m.click('#pinConClave'); await m.waitForSelector('#lista .vacio');
  await m.click('#bAjustes'); await m.click('#dConectar'); await m.waitForSelector('#dTraer');
  await m.evaluate(() => { Drive.token = null; }); await m.click('#dTraer'); // permiso caducado: va a Google y al volver sigue con lo que ibas a hacer
  await m.waitForFunction(() => typeof docs !== 'undefined' && docs.length === 2, null, { timeout: 30000 }); await m.waitForTimeout(1000);
  ok(/He traído 2/.test(m.dialogos.join()), 'en un móvil nuevo recupera los 2 desde Drive');
  ok(calendarios === 2 && eventos.size === 1, 'el móvil nuevo usa el mismo calendario y no duplica citas');
  ok(!peticiones.some(u => !u.startsWith('blob:') && !u.startsWith('data:') && !/^https?:\/\/(localhost|accounts\.google\.com|www\.googleapis\.com)[:/]/.test(u)), 'no llama a nadie más');
  await nav.close(); srv.close(); console.log(`\n${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
