'use strict';
/* Papeles — escáner de documentos. Todo se guarda CIFRADO con tu PIN en el móvil y, si quieres, en tu Google Drive. */

const CARPETAS = [
  { id: 'Trabajo', nombre: 'Trabajo', ico: '💼' },
  { id: 'Salud', nombre: 'Salud', ico: '❤️' },
  { id: 'Casa', nombre: 'Casa', ico: '🏠' },
  { id: 'Citas', nombre: 'Citas médicas', ico: '🩺' },
];
const ICONO_PDF = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 72"><rect width="56" height="72" fill="#fff"/><rect x="8" y="40" width="40" height="18" rx="3" fill="#b3402e"/><text x="28" y="53" font-family="Arial" font-size="12" font-weight="bold" fill="#fff" text-anchor="middle">PDF</text><path d="M10 12h36M10 20h36M10 28h24" stroke="#ccc" stroke-width="3"/></svg>');
const nombreCarpeta = id => (CARPETAS.find(c => c.id === id) || {}).nombre || id;
const $ = s => document.querySelector(s);
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fechaBonita = iso => iso ? new Date(iso + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cargando = (on, txt) => { $('#cargando').classList.toggle('on', on); $('#cargando').textContent = txt || 'Un momento…'; };
const aBlob = (c, q = 0.82) => new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
const imgSegura = u => /^data:image\/(jpeg|png|svg\+xml)[;,]/.test(u || '') ? u : ICONO_PDF;
const carpetaSegura = c => CARPETAS.some(x => x.id === c) ? c : 'Casa';

/* ---------- Almacén cifrado ---------- */
// Registro en IndexedDB: { id, meta: cifrado(JSON), paginas: [{w,h,ct}], pdf: ct|null }
const CAMPOS_META = ['id', 'creado', 'titulo', 'carpeta', 'fecha', 'nota', 'cita', 'miniatura', 'texto', 'datos', 'pdfNombre', 'driveId', 'subido', 'borrado', 'tituloAuto', 'modificado', 'citaPendiente', 'agenda', 'lectura'];
async function guardarDoc(plano) {
  const meta = {}; CAMPOS_META.forEach(k => meta[k] = plano[k]);
  const rec = { id: plano.id, meta: await Cifrado.cifrarJSON(meta), pdf: null, paginas: [] };
  for (const p of plano.paginas) rec.paginas.push({ w: p.w, h: p.h, ct: await Cifrado.cifrar(new Uint8Array(await p.blob.arrayBuffer())) });
  if (plano.pdf) rec.pdf = await Cifrado.cifrar(new Uint8Array(await plano.pdf.arrayBuffer()));
  await Ajustes.op('docs', 'readwrite', s => s.put(rec));
}
async function actualizarMeta(d, cambios) { // cambia solo los datos, sin volver a cifrar las páginas
  Object.assign(d, cambios);
  const rec = await Ajustes.op('docs', 'readonly', s => s.get(d.id)); if (!rec) return;
  const meta = {}; CAMPOS_META.forEach(k => meta[k] = d[k]);
  rec.meta = await Cifrado.cifrarJSON(meta);
  await Ajustes.op('docs', 'readwrite', s => s.put(rec));
}
async function cargarDocs() {
  const recs = await Ajustes.op('docs', 'readonly', s => s.getAll()), out = [];
  for (const r of recs) { try { const m = await Cifrado.descifrarJSON(r.meta); m.carpeta = carpetaSegura(m.carpeta); out.push({ ...m, nPag: r.paginas.length, esPdf: !!r.pdf }); } catch (e) { console.warn('doc ilegible', r.id); } }
  return out;
}
async function descifrarDoc(d) {
  const r = await Ajustes.op('docs', 'readonly', s => s.get(d.id));
  const paginas = []; for (const p of r.paginas) paginas.push({ w: p.w, h: p.h, blob: new Blob([await Cifrado.descifrar(p.ct)], { type: 'image/jpeg' }) });
  const pdf = r.pdf ? new File([await Cifrado.descifrar(r.pdf)], d.pdfNombre || (d.titulo + '.pdf'), { type: 'application/pdf' }) : null;
  return { ...d, paginas, pdf };
}
// Paquete para Drive y copias: las partes YA van cifradas; sin tu clave no se puede leer nada.
async function paquete(id) {
  const r = await Ajustes.op('docs', 'readonly', s => s.get(id)), b = Cifrado.b64;
  return JSON.stringify({ app: 'papeles', v: 2, id: r.id, meta: b(r.meta), pdf: r.pdf ? b(r.pdf) : null, paginas: r.paginas.map(p => ({ w: p.w, h: p.h, ct: b(p.ct) })) });
}
async function desempaquetar(json) {
  const j = typeof json === 'string' ? JSON.parse(json) : json; if (j.app !== 'papeles' || j.v !== 2) throw new Error('No es un documento de Papeles');
  const u = Cifrado.deB64, rec = { id: String(j.id), meta: u(j.meta), pdf: j.pdf ? u(j.pdf) : null, paginas: (j.paginas || []).map(p => ({ w: +p.w, h: +p.h, ct: u(p.ct) })) };
  const meta = await Cifrado.descifrarJSON(rec.meta); // si la clave no es la buena, falla aquí
  if (meta.id !== rec.id) throw new Error('Documento alterado');
  // No pises con una copia vieja algo que has cambiado después en este móvil
  const aqui = await Ajustes.op('docs', 'readonly', s => s.get(rec.id));
  if (aqui) { try { const m = await Cifrado.descifrarJSON(aqui.meta); if (!m.borrado && (m.modificado || 0) > (meta.modificado || 0)) return meta; } catch (e) {} }
  await Ajustes.op('docs', 'readwrite', s => s.put(rec)); return meta;
}

/* ---------- Estado ---------- */
let docs = [], filtro = 'todo', sesion = null, abierto = null;
const vista = { agrupar: localStorage.getItem('vista.agrupar') || 'mes', mes: '', esp: '', med: '' };
let papelera = [];
async function recargar() {
  const todos = (await cargarDocs()).sort((a, b) => (b.creado || 0) - (a.creado || 0));
  docs = todos.filter(d => !d.borrado); papelera = todos.filter(d => d.borrado);
  pintar(); pintarPapelera();
}
async function vaciarCaducados(todo) {
  for (const d of papelera.filter(d => todo || Date.now() - d.borrado > 30 * 864e5)) {
    if (d.driveId) { const cola = JSON.parse(localStorage.getItem('drive.borrar') || '[]'); cola.push(d.driveId); localStorage.setItem('drive.borrar', JSON.stringify(cola)); }
    if (d.agenda) { const cola = JSON.parse(localStorage.getItem('agenda.borrar') || '[]'); cola.push(await Agenda.idEvento(d.id)); localStorage.setItem('agenda.borrar', JSON.stringify(cola)); }
    await Ajustes.op('docs', 'readwrite', s => s.delete(d.id));
  }
}
function pintarPapelera() {
  $('#papeleraCaja').innerHTML = `<b>🗑️ Papelera</b><p class="nota">${papelera.length ? 'Lo borrado se guarda 30 días por si te equivocas.' : 'Vacía. Lo que borres se guarda aquí 30 días.'}</p>` +
    papelera.map(d => `<div class="cita"><span>${esc(d.titulo)}<br><span class="nota">borrado el ${fechaBonita(new Date(d.borrado).toISOString().slice(0, 10))}</span></span><button class="btn" data-restaurar="${esc(d.id)}">Recuperar</button></div>`).join('') +
    (papelera.length ? '<div class="fila" style="margin-bottom:0"><button class="btn r" id="bVaciar">Vaciar papelera</button></div>' : '');
}
document.addEventListener('click', async e => {
  const r = e.target.closest('[data-restaurar]');
  if (r) { const d = papelera.find(x => x.id === r.dataset.restaurar); if (d) { await actualizarMeta(d, { borrado: null, subido: false }); await recargar(); sincronizar(); } }
  if (e.target.id === 'bVaciar' && confirm('¿Borrar para siempre lo que hay en la papelera?')) { await vaciarCaducados(true); await recargar(); sincronizar(); }
});

/* ---------- PIN y bloqueo ---------- */
/* Seguir dentro: la clave de datos se guarda en este móvil como clave NO exportable de WebCrypto
   (el navegador la usa pero nunca deja leerla ni copiarla). Caduca tras N días sin abrir la app. */
const diasMantener = async () => { const v = await Ajustes.leer('mantenerDias'); return v === undefined ? 7 : v; };
async function guardarSesion() {
  const dias = await diasMantener();
  if (dias > 0 && Cifrado.clave) await Ajustes.poner('sesion', { clave: Cifrado.clave, ultimo: Date.now() }).catch(() => {});
  else await Ajustes.poner('sesion', null);
}
async function recordarSesion() {
  try {
    const s = await Ajustes.leer('sesion'), dias = await diasMantener();
    if (!s || !s.clave || !dias || Date.now() - s.ultimo > dias * 864e5) { if (s) await Ajustes.poner('sesion', null); return false; }
    Cifrado.clave = s.clave; await desbloqueada(); return true;
  } catch (e) { return false; }
}
const olvidarSesion = () => Ajustes.poner('sesion', null).catch(() => {});
let vuelveDeGoogle = null;
async function inicio() {
  vuelveDeGoogle = Drive.recoger();
  await Ajustes.abrir();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (await recordarSesion()) return;
  pantallaPin((await Ajustes.leer('llave')) ? 'abrir' : 'crear');
}
function avisoInstalar() {
  const ios = /iPhone|iPad/.test(navigator.userAgent), instalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!ios || instalada) return '';
  if (/CriOS|FxiOS|EdgiOS|GSA\//.test(navigator.userAgent)) return `<div class="avisoPin">⚠️ <b>Ábrela en Safari.</b> En el iPhone, Chrome no puede instalarla y lo que guardes aquí no pasa a Safari ni a la app. Copia el enlace y pégalo en Safari.<button class="btn" id="copiarEnlace" style="display:block;margin-top:10px">Copiar enlace</button></div>`;
  return `<div class="avisoPin">📲 <b>Primero instálala:</b> botón Compartir ⬆️ → «Añadir a pantalla de inicio», y ábrela desde ese icono. Safari y la app guardan los datos por separado.</div>`;
}
function pantallaPin(modo) {
  const c = $('#pinCuerpo');
  if (modo === 'abrir') c.innerHTML = `<h2>🔒 Papeles</h2><p class="nota">Escribe tu PIN para abrir tus documentos.</p>
    <input id="pin1" type="password" inputmode="numeric" autocomplete="current-password" placeholder="PIN"><button class="btn p ancho" id="pinOk">Abrir</button><p class="error" id="pinError"></p>
    <p class="nota"><button class="enlace" id="pinOlvido">He olvidado el PIN</button></p>`;
  else if (modo === 'crear') c.innerHTML = `${avisoInstalar()}<h2>🔒 Protege tus papeles</h2><p class="nota">Todo lo que guardes irá cifrado con este PIN. Usa al menos 6 cifras y que no sea tu fecha de nacimiento.</p>
    <input id="pin1" type="password" inputmode="numeric" autocomplete="new-password" placeholder="PIN nuevo"><input id="pin2" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Repite el PIN">
    <button class="btn p ancho" id="pinCrear">Crear PIN</button><p class="error" id="pinError"></p>
    <p class="nota"><button class="enlace" id="pinRecuperar">Ya usaba Papeles en otro móvil: tengo mi clave de recuperación</button></p>`;
  else c.innerHTML = `${avisoInstalar()}<h2>🔑 Recuperar</h2><p class="nota">Escribe tu clave de recuperación (52 letras y números) y elige un PIN para este móvil. Después podrás traer tus documentos de Drive o de una copia.</p>
    <textarea id="clave" rows="3" placeholder="XXXX-XXXX-…" autocapitalize="characters" autocomplete="off" spellcheck="false"></textarea>
    <input id="pin1" type="password" inputmode="numeric" placeholder="PIN nuevo"><input id="pin2" type="password" inputmode="numeric" placeholder="Repite el PIN">
    <button class="btn p ancho" id="pinConClave">Recuperar</button><p class="error" id="pinError"></p><p class="nota"><button class="enlace" id="pinVolver">Volver</button></p>`;
  mostrar('pPin'); setTimeout(() => $('#pin1')?.focus(), 100);
}
const espera = () => { const n = +localStorage.getItem('pin.fallos') || 0, hasta = +localStorage.getItem('pin.hasta') || 0; return { n, s: Math.max(0, Math.ceil((hasta - Date.now()) / 1000)) }; };
function pinValido(p1, p2) {
  if (p1.length < 6) return 'El PIN debe tener al menos 6 caracteres.';
  if (/^(\d)\1+$/.test(p1) || '01234567890123'.includes(p1) || '98765432109876'.includes(p1)) return 'Ese PIN es demasiado fácil de adivinar.';
  if (p2 !== undefined && p1 !== p2) return 'Los dos PIN no coinciden.';
  return '';
}
document.addEventListener('click', async e => {
  const id = e.target.id, err = m => { const el = $('#pinError'); if (el) el.textContent = m; };
  if (id === 'pinOk') {
    const { n, s } = espera(); if (s) return err(`Demasiados intentos. Espera ${s} s.`);
    cargando(true, 'Abriendo…');
    try { await Cifrado.desbloquear($('#pin1').value); localStorage.removeItem('pin.fallos'); localStorage.removeItem('pin.hasta'); await desbloqueada(); }
    catch (x) { const f = n + 1; localStorage.setItem('pin.fallos', f); if (f >= 5) localStorage.setItem('pin.hasta', Date.now() + 30000 * 2 ** (f - 5)); err('PIN incorrecto.'); $('#pin1').value = ''; }
    finally { cargando(false); }
  }
  if (id === 'pinCrear') {
    const m = pinValido($('#pin1').value, $('#pin2').value); if (m) return err(m);
    cargando(true, 'Preparando el cifrado…');
    try { mostrarClave(await Cifrado.preparar($('#pin1').value), true); } finally { cargando(false); }
  }
  if (id === 'pinRecuperar') pantallaPin('recuperar');
  if (id === 'pinVolver') pantallaPin('crear');
  if (id === 'pinOlvido') alert('Sin el PIN no se pueden abrir los documentos de este móvil (están cifrados).\n\nSi tienes tu clave de recuperación y copia en Drive o en un archivo: borra los datos de la app (Ajustes del iPhone › Safari › Avanzado › Datos de sitios web) y al abrirla elige «tengo mi clave de recuperación».');
  if (id === 'pinConClave') {
    const m = pinValido($('#pin1').value, $('#pin2').value); if (m) return err(m);
    let raw; try { raw = Cifrado.deTexto($('#clave').value); } catch (x) { return err(x.message); }
    cargando(true, 'Preparando…'); try { await Cifrado.preparar($('#pin1').value, raw); await desbloqueada(); } finally { cargando(false); }
  }
  if (id === 'claveHecho') { if ($('#claveOk') && !$('#claveOk').checked) return alert('Marca la casilla cuando la tengas guardada.'); if (docs.length || !$('#claveOk')) mostrar('pAjustes'); else await desbloqueada(); }
  if (id === 'claveCopiar') { try { await navigator.clipboard.writeText($('#claveTexto').textContent); e.target.textContent = 'Copiada ✓'; } catch (x) {} }
  if (id === 'copiarEnlace') { try { await navigator.clipboard.writeText(location.href.split('#')[0]); e.target.textContent = 'Copiado ✓ Ahora pégalo en Safari'; } catch (x) {} }
  if (id === 'bBloquear') { await olvidarSesion(); location.reload(); }
  if (id === 'bAjustes') { mostrar('pAjustes'); pintarDrive(); $('#selMantener').value = String(await diasMantener()); }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'selMantener') return;
  await Ajustes.poner('mantenerDias', +e.target.value); await guardarSesion();
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pin1' && $('#pinOk')) $('#pinOk').click(); });
function mostrarClave(texto, primera) {
  $('#pinCuerpo').innerHTML = `<h2>🔑 Tu clave de recuperación</h2>
    <p class="nota">${primera ? 'Es la única forma de abrir tus copias si cambias de móvil u olvidas el PIN. <b>Nadie más la tiene.</b> ' : ''}Apúntala en papel o guárdala en el llavero de contraseñas del iPhone. No la mandes por WhatsApp ni la guardes en Drive.</p>
    <div class="clave" id="claveTexto">${esc(texto)}</div>
    <button class="btn" id="claveCopiar">Copiar</button>
    ${primera ? '<label class="check"><input type="checkbox" id="claveOk"> Ya la tengo guardada</label><button class="btn p ancho" id="claveHecho">Empezar</button>' : '<button class="btn p ancho" id="claveHecho">Cerrar</button>'}`;
  mostrar('pPin');
}
async function desbloqueada() {
  await guardarSesion();
  await recargar(); await vaciarCaducados(false); await recargar(); mostrar(null);
  const instalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch (e) {}
  $('#avisoGuardar').innerHTML = !instalada && /iPhone|iPad/.test(navigator.userAgent) ? `<div class="aviso"><b>Instálala antes de guardar nada:</b> Compartir ⬆️ → «Añadir a pantalla de inicio». Si la usas solo desde Safari, el iPhone puede borrar los documentos tras unas semanas sin abrirla.</div>` : '';
  window.addEventListener('online', sincronizar);
  await releerViejos().catch(e => console.warn('releer', e));
  const g = vuelveDeGoogle; vuelveDeGoogle = null;
  if (g) { mostrar('pAjustes'); $('#selMantener').value = String(await diasMantener()); if (g.error) { errorDrive = g.error; pintarDrive(); return; } if (g.accion === 'traer') return traerDeDrive(); }
  sincronizar();
}
// Bloqueo automático: al volver tras 2 minutos fuera, pide el PIN otra vez.
let salida = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { salida = Date.now(); return; }
  if (!Cifrado.clave || !salida) return;
  diasMantener().then(async dias => {
    if (!dias) { if (Date.now() - salida > 120000) location.reload(); return; }
    const s = await Ajustes.leer('sesion');
    if (!s || Date.now() - s.ultimo > dias * 864e5) { await olvidarSesion(); location.reload(); } else guardarSesion();
  });
});

/* ---------- Lista principal ---------- */
function pintar() {
  pintarDrive();
  const q = $('#buscar').value.trim();
  $('#chips').innerHTML = CARPETAS.map(c => `<button class="chip ${filtro === c.id ? 'on' : ''}" data-c="${c.id}" style="background:var(--${c.id}-s);color:var(--${c.id})"><span class="ico">${c.ico}</span><span class="nom" style="color:var(--tinta)">${esc(c.nombre)}</span><span class="n">${docs.filter(d => d.carpeta === c.id).length}</span></button>`).join('')
    + `<button class="chip todo ${filtro === 'todo' ? 'on' : ''}" data-c="todo">${filtro === 'todo' ? 'Viendo todos los documentos' : '‹ Ver todos'} <span class="n">${docs.length}</span></button>`;
  const h = new Date().getHours(); $('#saludo').textContent = h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
  const hoy = hoyISO();
  const prox = docs.map(d => ({ d, f: d.cita?.fecha || d.datos?.proxima, h: d.cita?.hora || d.datos?.proximaHora || '' })).filter(x => x.f && x.f >= hoy).sort((a, b) => (a.f + a.h).localeCompare(b.f + b.h));
  $('#proximas').innerHTML = prox.length && (filtro === 'todo' || filtro === 'Citas') && !q ? `<div class="citas"><h3>🩺 Próximas citas y revisiones</h3>${prox.slice(0, 4).map(({ d, f, h }) => {
    const dias = Math.round((new Date(f + 'T12:00') - new Date(hoy + 'T12:00')) / 864e5);
    const cuando = dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`;
    return `<div class="cita" data-id="${esc(d.id)}"><span><b>${esc(d.titulo)}</b><br><span class="nota">${fechaBonita(f)}${h ? ' · ' + esc(h) : ''}${d.cita?.lugar ? ' · ' + esc(d.cita.lugar) : ''}</span></span><span class="nota">${cuando}</span></div>`;
  }).join('')}</div>` : '';
  let lista = docs.filter(d => filtro === 'todo' || d.carpeta === filtro);
  if (q) lista = lista.filter(d => sinTildes([d.titulo, d.nota, d.cita?.lugar, d.texto, d.datos?.especialidad, d.datos?.medico, d.datos?.centro].join(' ')).includes(sinTildes(q)));
  // Filtros por mes, especialidad y médico (las opciones salen de lo que hay en la carpeta elegida)
  const fechaDe = d => d.datos?.fecha || d.fecha || '', mesDe = d => fechaDe(d).slice(0, 7), espDe = d => d.datos?.especialidad || '', medDe = d => d.datos?.medico || '';
  const opciones = (f, nombre) => [...new Set(lista.map(f).filter(Boolean))].sort(nombre ? (x, y) => x.localeCompare(y, 'es') : (x, y) => y.localeCompare(x));
  const meses = opciones(mesDe), esps = opciones(espDe, 1), meds = opciones(medDe, 1);
  if (vista.mes && !meses.includes(vista.mes)) vista.mes = ''; if (vista.esp && !esps.includes(vista.esp)) vista.esp = ''; if (vista.med && !meds.includes(vista.med)) vista.med = '';
  lista = lista.filter(d => (!vista.mes || mesDe(d) === vista.mes) && (!vista.esp || espDe(d) === vista.esp) && (!vista.med || medDe(d) === vista.med));
  const nombreMes = m => { const s = new Date(m + '-15T12:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
  const sel = (id, todos, ops, val, txt = x => x) => `<select id="${id}" class="${val ? 'activo' : ''}"><option value="">${todos}</option>${ops.map(o => `<option value="${esc(o)}" ${o === val ? 'selected' : ''}>${esc(txt(o))}</option>`).join('')}</select>`;
  const hayFiltro = vista.mes || vista.esp || vista.med;
  $('#filtros').innerHTML = docs.length ? `<div class="filtros">
      ${sel('fMes', 'Todos los meses', meses, vista.mes, nombreMes)}${sel('fEsp', 'Todas las especialidades', esps, vista.esp)}${sel('fMed', 'Todos los médicos', meds, vista.med)}
      <label class="agrupar">Ordenar por <select id="fAgrupar">${[['mes', 'fecha (por meses)'], ['medico', 'médico'], ['esp', 'especialidad'], ['nombre', 'nombre']].map(([v, t]) => `<option value="${v}" ${vista.agrupar === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${hayFiltro ? '<button class="enlace" id="fQuitar">Quitar filtros</button>' : ''}</div>` : '';
  // Agrupar
  const clave = { mes: d => mesDe(d) ? nombreMes(mesDe(d)) : 'Sin fecha', medico: d => medDe(d) || 'Sin médico', esp: d => espDe(d) ? espDe(d)[0].toUpperCase() + espDe(d).slice(1) : 'Sin especialidad', nombre: () => '' }[vista.agrupar] || (() => '');
  lista = [...lista].sort((x, y) => vista.agrupar === 'nombre' ? x.titulo.localeCompare(y.titulo, 'es')
    : vista.agrupar === 'mes' ? fechaDe(y).localeCompare(fechaDe(x))
    : ((clave(x).startsWith('Sin ') ? 1 : 0) - (clave(y).startsWith('Sin ') ? 1 : 0)) || clave(x).localeCompare(clave(y), 'es') || fechaDe(y).localeCompare(fechaDe(x)));
  let grupo = null;
  const cabecera = d => { const g = clave(d); if (g === grupo) return ''; grupo = g; return g ? `<div class="seccion">${esc(g)} <span class="cuenta">${lista.filter(x => clave(x) === g).length}</span></div>` : ''; };
  $('#lista').innerHTML = (lista.length && vista.agrupar === 'nombre' ? `<div class="seccion">${filtro === 'todo' ? 'Todos' : esc(nombreCarpeta(filtro))}</div>` : '') + (lista.length ? lista.map(d => cabecera(d) + `
    <button class="doc" data-id="${esc(d.id)}">
      <img src="${imgSegura(d.miniatura)}" alt="">
      <span><span class="t">${esc(d.titulo)}</span><br>
      <span class="m"><span class="tag tag${d.carpeta}">${esc(nombreCarpeta(d.carpeta))}</span>${fechaBonita(d.datos?.fecha || d.fecha)} · ${d.esPdf ? 'PDF' : d.nPag + ' pág.'}${Drive.conectado ? (d.subido ? ' · ☁️' : ' · ⏳') : ''}</span>
      ${d.datos?.especialidad || d.datos?.medico ? `<br><span class="m">${[d.datos.especialidad, d.datos.medico].filter(Boolean).map(esc).join(' · ')}</span>` : ''}</span>
    </button>`).join('')
    : `<div class="vacio">${docs.length ? 'Nada por aquí con ese filtro.' : 'Aún no hay documentos.<br>Pulsa <b>＋ Añadir documento</b> para el primero.'}</div>`);
}
document.addEventListener('change', e => {
  const id = e.target.id, v = e.target.value;
  if (id === 'fMes') vista.mes = v; else if (id === 'fEsp') vista.esp = v; else if (id === 'fMed') vista.med = v;
  else if (id === 'fAgrupar') { vista.agrupar = v; localStorage.setItem('vista.agrupar', v); } else return;
  pintar();
});
document.addEventListener('click', e => { if (e.target.id === 'fQuitar') { vista.mes = vista.esp = vista.med = ''; pintar(); } });
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { filtro = filtro === b.dataset.c ? 'todo' : b.dataset.c; pintar(); } });
$('#lista').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) abrirDoc(b.dataset.id); });
$('#proximas').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) abrirDoc(b.dataset.id); });

/* ---------- Preguntar ---------- */
const esPregunta = q => /[¿?]|^(cu[aá]ndo|cu[aá]l|qu[eé]|d[oó]nde|tengo|me toca)\b|[uú]ltim|pr[oó]xim/i.test(q);
$('#pregunta').addEventListener('input', () => { const q = $('#pregunta').value.trim(); $('#buscar').value = esPregunta(q) ? '' : q; if (!q) $('#respuesta').innerHTML = ''; pintar(); });
$('#formPregunta').addEventListener('submit', e => {
  e.preventDefault(); $('#pregunta').blur();
  const q = $('#pregunta').value.trim(); if (!q || !esPregunta(q)) { $('#respuesta').innerHTML = ''; return; }
  const r = responder(q, docs);
  $('#respuesta').innerHTML = `<div class="respuesta"><b>${esc(r.texto)}</b>${r.docs.slice(0, 5).map(d => `<div class="cita" data-id="${esc(d.id)}"><span>${esc(d.titulo)}</span><span class="nota">${fechaBonita(d.datos?.fecha || d.fecha)}</span></div>`).join('')}</div>`;
});
$('#respuesta').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) abrirDoc(b.dataset.id); });

/* ---------- Añadir: cámara, fotos o archivo ---------- */
const menu = $('#menuAdd');
let destinoFotos = null, colaFotos = [], origenFoto = 'camara';
$('#bEscanear').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };
document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && e.target.id !== 'bEscanear') menu.hidden = true; });
$('#aCamara').onclick = () => { menu.hidden = true; destinoFotos = 'nuevo'; abrirCamara(); };
$('#aFotos').onclick = () => { menu.hidden = true; destinoFotos = 'nuevo'; $('#fGaleria').click(); };
$('#aArchivo').onclick = () => { menu.hidden = true; $('#fArchivo').click(); };
$('#nMasCamara').onclick = () => { destinoFotos = 'mas'; abrirCamara(); };
$('#nMasGaleria').onclick = () => { destinoFotos = 'mas'; $('#fGaleria').click(); };
$('#fCamara').onchange = e => recibirFotos(e.target);
$('#fGaleria').onchange = e => recibirFotos(e.target);
$('#fArchivo').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.type.startsWith('image/')) { nuevaSesion(); origenFoto = 'galeria'; colaFotos = [f]; siguienteFoto(); return; }
  if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { alert('Solo PDF o fotos.'); return; }
  nuevaSesion(); sesion.pdf = f; $('#nTitulo').value = f.name.replace(/\.pdf$/i, '');
  mostrar('pNuevo'); pintarSesion();
};

/* ---------- Cámara en vivo con disparo automático ----------
   Busca el papel unas 3 veces por segundo. Cuando lo ve en el mismo sitio durante ~1 segundo, hace la foto sola.
   Si el navegador no deja usar la cámara en vivo, abre la cámara normal del iPhone. */
const cam = { stream: null, timer: 0, previas: [], auto: localStorage.getItem('cam.auto') !== 'no', ocupado: false };
async function abrirCamara() {
  if (!navigator.mediaDevices?.getUserMedia) return $('#fCamara').click();
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
  } catch (e) { cam.stream = null; return $('#fCamara').click(); }
  const v = $('#camVideo'); v.srcObject = cam.stream; await v.play().catch(() => {});
  cam.previas = []; cam.ocupado = false; $('#camAuto').textContent = 'Auto: ' + (cam.auto ? 'Sí' : 'No');
  $('#camEstado').textContent = cam.auto ? 'Buscando el papel…' : 'Pulsa el botón para hacer la foto';
  mostrar('pCamara'); clearInterval(cam.timer); cam.timer = setInterval(buscarEnVivo, 330);
}
function cerrarCamara() { clearInterval(cam.timer); cam.stream?.getTracks().forEach(t => t.stop()); cam.stream = null; $('#camVideo').srcObject = null; $('#camMarco polygon').setAttribute('points', ''); }
function fotograma(max) {
  const v = $('#camVideo'), w = v.videoWidth, h = v.videoHeight; if (!w) return null;
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c;
}
function buscarEnVivo() {
  if (cam.ocupado || $('#pCamara').classList.contains('on') === false) return;
  const c = fotograma(480); if (!c) return;
  const q = detectarPapel(c), v = $('#camVideo'), marco = $('#camMarco'), pol = marco.querySelector('polygon');
  if (!q) { pol.setAttribute('points', ''); marco.classList.remove('listo'); cam.previas = []; if (cam.auto) $('#camEstado').textContent = 'Buscando el papel…'; return; }
  // Coloca el contorno encima del vídeo (object-fit: contain)
  const W = v.clientWidth, H = v.clientHeight, k = Math.min(W / c.width, H / c.height), ox = (W - c.width * k) / 2, oy = (H - c.height * k) / 2;
  marco.setAttribute('viewBox', `0 0 ${W} ${H}`); pol.setAttribute('points', q.map(([x, y]) => `${ox + x * k},${oy + y * k}`).join(' '));
  if (!cam.auto) return;
  const n = q.map(([x, y]) => [x / c.width, y / c.height]); cam.previas.push(n); if (cam.previas.length > 4) cam.previas.shift();
  const quieto = cam.previas.length >= 4 && cam.previas.every(p => p.every(([x, y], i) => Math.hypot(x - n[i][0], y - n[i][1]) < 0.025));
  marco.classList.toggle('listo', quieto);
  $('#camEstado').textContent = quieto ? '📸 ¡Quieta! Haciendo la foto…' : 'Papel encontrado. Mantén el móvil quieto…';
  if (quieto) disparar();
}
async function disparar() {
  if (cam.ocupado) return; cam.ocupado = true;
  const c = fotograma(2600); if (!c) { cam.ocupado = false; return; }
  const z = $('.camZona'); z.classList.remove('camFlash'); void z.offsetWidth; z.classList.add('camFlash'); try { navigator.vibrate?.(30); } catch (e) {}
  cerrarCamara();
  if (destinoFotos === 'nuevo' || !sesion) nuevaSesion();
  colaFotos = []; origenFoto = 'camara'; abrirRecorte(c);
}
$('#camDisparo').onclick = () => disparar();
$('#camCerrar').onclick = () => { cerrarCamara(); if (sesion && sesion.paginas.length) { mostrar('pNuevo'); pintarSesion(); } else { sesion = null; mostrar(null); } };
$('#camAuto').onclick = () => { cam.auto = !cam.auto; localStorage.setItem('cam.auto', cam.auto ? 'si' : 'no'); cam.previas = []; $('#camAuto').textContent = 'Auto: ' + (cam.auto ? 'Sí' : 'No'); $('#camMarco').classList.remove('listo'); $('#camEstado').textContent = cam.auto ? 'Buscando el papel…' : 'Pulsa el botón para hacer la foto'; };
document.addEventListener('visibilitychange', () => { if (document.hidden && cam.stream) $('#camCerrar').click(); });
async function recibirFotos(input) {
  origenFoto = input.id === 'fCamara' ? 'camara' : 'galeria';
  const files = [...input.files]; input.value = '';
  if (!files.length) return;
  if (destinoFotos === 'nuevo' || !sesion) nuevaSesion();
  colaFotos = files; siguienteFoto();
}
async function siguienteFoto() {
  const f = colaFotos.shift();
  if (!f) { mostrar('pNuevo'); pintarSesion(); return; }
  cargando(true);
  try { await abrirRecorte(await cargarImagen(f)); }
  catch (err) { alert('No he podido abrir esa foto: ' + err.message); siguienteFoto(); }
  finally { cargando(false); }
}
function cargarImagen(file) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const MAX = 2600, k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('formato no compatible')); };
    img.src = url;
  });
}

/* ---------- Recorte con 4 esquinas ---------- */
let foto = null, esquinas = null;
const esquinasPorDefecto = (w, h) => { const m = 0.06; return [[w * m, h * m], [w * (1 - m), h * m], [w * (1 - m), h * (1 - m)], [w * m, h * (1 - m)]]; };
function abrirRecorte(canvas) {
  foto = canvas; const det = detectarPapel(canvas);
  if (det) { esquinas = det; $('#rEstado').innerHTML = '✅ <b>Papel encontrado.</b> Revisa que los círculos estén justo en las esquinas.'; }
  else if (origenFoto === 'galeria') { // captura de pantalla, PDF hecho foto o imagen ya recortada: se usa entera
    esquinas = [[0, 0], [canvas.width, 0], [canvas.width, canvas.height], [0, canvas.height]];
    $('#rEstado').innerHTML = '📄 <b>Uso la imagen entera.</b> Si sobra algo (la barra del móvil, por ejemplo), mueve los círculos.';
  } else { esquinas = esquinasPorDefecto(canvas.width, canvas.height); $('#rEstado').innerHTML = '⚠️ <b>No he encontrado bien el papel.</b> Arrastra los círculos a las esquinas (la lupa te ayuda).'; }
  mostrar('pRecorte'); dibujarRecorte();
}
function dibujarRecorte() {
  const cv = $('#cvFoto'); cv.width = foto.width; cv.height = foto.height; cv.getContext('2d').drawImage(foto, 0, 0);
  const caja = $('#recorte'), k = Math.min(caja.parentElement.clientWidth / foto.width, window.innerHeight * 0.62 / foto.height);
  caja.style.width = foto.width * k + 'px';
  $('#svgMarco').setAttribute('viewBox', `0 0 ${foto.width} ${foto.height}`);
  caja.querySelectorAll('.asa').forEach(a => a.remove());
  esquinas.forEach((p, i) => { const a = document.createElement('div'); a.className = 'asa'; a.dataset.i = i; caja.appendChild(a); });
  colocarAsas();
}
function colocarAsas() {
  $('#recorte').querySelectorAll('.asa').forEach(a => { const p = esquinas[a.dataset.i]; a.style.left = (p[0] / foto.width * 100) + '%'; a.style.top = (p[1] / foto.height * 100) + '%'; });
  $('#poly').setAttribute('points', esquinas.map(p => p.join(',')).join(' '));
  $('#poly').setAttribute('stroke-width', Math.max(2, foto.width / 300));
}
// Lupa: muestra ampliada la zona de la esquina que arrastras (el dedo la tapa).
function lupa([px, py]) {
  const l = $('#lupa'), c = l.querySelector('canvas'), x = c.getContext('2d'), R = Math.max(40, foto.width / 14);
  l.hidden = false; c.width = c.height = 240;
  x.fillStyle = '#333'; x.fillRect(0, 0, 240, 240);
  x.drawImage(foto, px - R, py - R, 2 * R, 2 * R, 0, 0, 240, 240);
  x.strokeStyle = '#2f6b4f'; x.lineWidth = 2; x.beginPath(); x.moveTo(120, 100); x.lineTo(120, 140); x.moveTo(100, 120); x.lineTo(140, 120); x.stroke();
  l.style.left = px < foto.width / 2 ? 'auto' : '12px'; l.style.right = px < foto.width / 2 ? '12px' : 'auto';
}
(function arrastre() {
  const caja = $('#recorte'); let activa = null;
  caja.addEventListener('pointerdown', e => {
    const r = caja.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * foto.width, y = (e.clientY - r.top) / r.height * foto.height;
    let mejor = -1, dmin = Infinity; esquinas.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < dmin) { dmin = d; mejor = i; } });
    if (dmin / foto.width * r.width < 60) { activa = mejor; caja.setPointerCapture(e.pointerId); e.preventDefault(); }
  });
  caja.addEventListener('pointermove', e => {
    if (activa === null) return; const r = caja.getBoundingClientRect();
    esquinas[activa] = [Math.max(0, Math.min(foto.width, (e.clientX - r.left) / r.width * foto.width)), Math.max(0, Math.min(foto.height, (e.clientY - r.top) / r.height * foto.height))];
    colocarAsas(); lupa(esquinas[activa]);
  });
  const fin = () => { activa = null; $('#lupa').hidden = true; }; caja.addEventListener('pointerup', fin); caja.addEventListener('pointercancel', fin);
})();
$('#rGirar').onclick = () => {
  const c = document.createElement('canvas'); c.width = foto.height; c.height = foto.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(foto, 0, 0);
  const h = foto.height; esquinas = esquinas.map(([px, py]) => [h - py, px]); esquinas = [esquinas[3], esquinas[0], esquinas[1], esquinas[2]];
  foto = c; dibujarRecorte();
};
$('#rTodo').onclick = () => { esquinas = [[0, 0], [foto.width, 0], [foto.width, foto.height], [0, foto.height]]; colocarAsas(); };
$('#rCancelar').onclick = () => { colaFotos = []; if (sesion && sesion.paginas.length) { mostrar('pNuevo'); pintarSesion(); } else { sesion = null; mostrar(null); } };
$('#rOk').onclick = () => { cargando(true); setTimeout(() => {
  let aviso = '';
  try { const base = enderezar(foto, esquinas); sesion.paginas.push({ base }); aviso = origenFoto === 'camara' ? revisarFoto(base) : ''; } finally { cargando(false); }
  if (aviso && confirm(aviso + '\n\n¿Quieres repetir la foto?')) { sesion.paginas.pop(); destinoFotos = 'mas'; abrirCamara(); return; }
  siguienteFoto(); }, 30); };
// Avisa de reflejos fuertes o foto movida antes de guardar.
function revisarFoto(c) {
  const k = Math.min(1, 400 / Math.max(c.width, c.height)), t = document.createElement('canvas'); t.width = c.width * k | 0; t.height = c.height * k | 0;
  const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, t.width, t.height);
  const d = x.getImageData(0, 0, t.width, t.height).data, n = d.length / 4; let quemados = 0, borde = 0;
  const L = new Float32Array(n); for (let i = 0; i < n; i++) { L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; if (d[i * 4] > 252 && d[i * 4 + 1] > 252 && d[i * 4 + 2] > 252) quemados++; }
  for (let y = 1; y < t.height - 1; y++) for (let xx = 1; xx < t.width - 1; xx++) { const i = y * t.width + xx; borde += Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - t.width] - L[i + t.width]); }
  const orden = Float32Array.from(L).sort(), mediana = orden[n >> 1];
  // Un papel fotografiado nunca es blanco puro: si el fondo ya es 255 es una imagen digital, no un reflejo.
  if (quemados / n > 0.04 && quemados / n < 0.5 && mediana < 240) return '💡 Hay un reflejo o brillo fuerte en la foto: puede que una parte no se lea. Prueba sin flash o inclinando un poco el móvil.';
  if (borde / n < 2.2) return '📷 La foto parece movida o desenfocada.';
  return '';
}

/* ---------- Nuevo / editar documento ---------- */
const cacheFiltro = new WeakMap();
function aplicarFiltro(base) {
  if (sesion.filtro === 'color') return base;
  let m = cacheFiltro.get(base); if (!m) cacheFiltro.set(base, m = {});
  return m[sesion.filtro] || (m[sesion.filtro] = sesion.filtro === 'bn' ? blancoYNegro(filtroDocumento(base)) : filtroDocumento(base));
}
function girar90(c) { const o = document.createElement('canvas'); o.width = c.height; o.height = c.width; const x = o.getContext('2d'); x.translate(o.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); return o; }
function nuevaSesion(plano) {
  sesion = plano ? { id: plano.id, creado: plano.creado, paginas: plano.paginas.map(p => ({ guardada: p })), pdf: plano.pdf, filtro: 'doc', datos: plano }
                 : { id: null, paginas: [], filtro: 'doc', datos: null };
  const d = sesion.datos || {};
  $('#nTitulo').value = d.titulo || ''; $('#nFecha').value = d.fecha || hoyISO(); $('#nNota').value = d.nota || '';
  sesion.carpeta = d.carpeta || (filtro !== 'todo' ? filtro : 'Salud');
  $('#cFecha').value = d.cita?.fecha || ''; $('#cHora').value = d.cita?.hora || ''; $('#cLugar').value = d.cita?.lugar || ''; $('#cAviso').value = d.cita?.aviso || 'both';
  const x = d.datos || {}; $('#xTipo').value = x.tipo || ''; $('#xEsp').value = x.especialidad || ''; $('#xMedico').value = x.medico || ''; $('#xCentro').value = x.centro || ''; $('#xProx').value = x.proxima || '';
  $('#nDatos').hidden = !plano;
  $('#pNuevo .barra b').textContent = plano ? 'Editar documento' : 'Nuevo documento';
}
function vistaPagina(p) {
  if (p.guardada) return p.guardada.url || (p.guardada.url = URL.createObjectURL(p.guardada.blob));
  const c = p.final || aplicarFiltro(p.base), t = document.createElement('canvas'), k = 240 / Math.max(c.width, c.height);
  t.width = c.width * k; t.height = c.height * k; t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); return t.toDataURL('image/jpeg', 0.7);
}
function pintarSesion() {
  const conPdf = !!sesion.pdf;
  $('#nMasCamara').parentElement.style.display = conPdf ? 'none' : '';
  $('#nPaginas').innerHTML = conPdf ? `<figure><img src="${ICONO_PDF}" alt="PDF"></figure><p class="nota">${esc(sesion.pdf.name || 'PDF')} · ${(sesion.pdf.size / 1048576).toFixed(1)} MB</p>`
    : sesion.paginas.map((p, i, t) => `<figure data-p="${i}"><img src="${vistaPagina(p)}" alt="Página ${i + 1}" draggable="false"><span class="num">${i + 1}</span><button class="x" data-i="${i}" aria-label="Quitar página">✕</button><button class="g" data-g="${i}" aria-label="Girar página">↻</button>${t.length > 1 ? `<span class="mover">${i > 0 ? `<button data-iz="${i}" aria-label="Mover antes">‹</button>` : '<i></i>'}${i < t.length - 1 ? `<button data-de="${i}" aria-label="Mover después">›</button>` : '<i></i>'}</span>` : ''}</figure>`).join('')
      + (sesion.paginas.length > 1 ? '<p class="nota" style="width:100%;margin:4px 0 0">Toca una página para verla en grande. Para ordenarlas, usa ‹ › o mantén pulsada y arrastra.</p>' : sesion.paginas.length ? '<p class="nota" style="width:100%;margin:4px 0 0">Toca la página para verla en grande.</p>' : '');
  $('#nFiltro').querySelectorAll('button').forEach(b => b.classList.toggle('p', b.dataset.f === sesion.filtro));
  $('#nAspecto').style.display = sesion.paginas.some(p => p.base) ? '' : 'none';
  $('#nCarpeta').innerHTML = CARPETAS.map(c => `<button data-c="${c.id}" class="${sesion.carpeta === c.id ? 'on' : ''}" style="color:var(--${c.id})">${c.ico} ${c.nombre}</button>`).join('');
  $('#nCita').hidden = sesion.carpeta !== 'Citas';
  $('#nGuardar').disabled = !sesion.paginas.length && !conPdf;
}
$('#nPaginas').addEventListener('click', async e => {
  if (arrastre.hecho) { arrastre.hecho = false; return; }
  const b = e.target.closest('.x'), g = e.target.closest('[data-g]'), iz = e.target.closest('[data-iz]'), de = e.target.closest('[data-de]'), img = e.target.closest('figure[data-p] img');
  const cambiar = (i, j) => { [sesion.paginas[i], sesion.paginas[j]] = [sesion.paginas[j], sesion.paginas[i]]; };
  if (b) sesion.paginas.splice(+b.dataset.i, 1);
  else if (g) { const p = sesion.paginas[+g.dataset.g]; if (p.base) p.base = girar90(p.base); else { const c = p.final || await aCanvas(p.guardada.blob); p.final = girar90(c); delete p.guardada; } }
  else if (iz) cambiar(+iz.dataset.iz - 1, +iz.dataset.iz);
  else if (de) cambiar(+de.dataset.de, +de.dataset.de + 1);
  else if (img) { const urls = sesion.paginas.map(p => p.guardada ? vistaPagina(p) : (p.final || aplicarFiltro(p.base)).toDataURL('image/jpeg', 0.92)); return visor(urls, +img.closest('figure').dataset.p); }
  else return;
  pintarSesion();
});
async function miniDeBlob(blob) { const c = await aCanvas(blob), t = document.createElement('canvas'), k = 240 / Math.max(c.width, c.height); t.width = c.width * k; t.height = c.height * k; t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); return t.toDataURL('image/jpeg', 0.7); }
async function aCanvas(blob) {
  if (typeof createImageBitmap === 'function') try {
    const bm = await createImageBitmap(blob), c = document.createElement('canvas');
    try { c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); return c; }
    finally { bm.close?.(); }
  } catch (e) { /* Safari puede rechazar ciertos formatos; usar su decodificador normal */ }
  const u = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('No se pudo abrir la página')); i.src = u; });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); return c;
  } finally { URL.revokeObjectURL(u); }
}
/* Arrastrar para ordenar: mantener pulsado 300 ms y mover. */
const arrastre = { hecho: false };
$('#nPaginas').addEventListener('pointerdown', e => {
  const fig = e.target.closest('figure[data-p]'); if (!fig || e.target.closest('button') || sesion.paginas.length < 2) return;
  const x0 = e.clientX, y0 = e.clientY; let activo = false, desde = +fig.dataset.p;
  const t = setTimeout(() => { activo = true; fig.classList.add('arrastrando'); try { navigator.vibrate?.(15); } catch (x) {} }, 300);
  const mover = ev => {
    if (!activo) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) fin(); return; }
    ev.preventDefault(); fig.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`;
    const otra = [...$('#nPaginas').querySelectorAll('figure[data-p]')].find(f => { if (f === fig) return false; const r = f.getBoundingClientRect(); return ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom; });
    document.querySelectorAll('#nPaginas figure.destino').forEach(f => f.classList.toggle('destino', f === otra)); if (otra) otra.classList.add('destino');
  };
  const fin = ev => {
    clearTimeout(t); removeEventListener('pointermove', mover); removeEventListener('pointerup', fin); removeEventListener('pointercancel', fin);
    if (!activo) return; arrastre.hecho = true; setTimeout(() => (arrastre.hecho = false), 400);
    const dest = $('#nPaginas figure.destino');
    if (dest) { const [p] = sesion.paginas.splice(desde, 1); sesion.paginas.splice(+dest.dataset.p, 0, p); }
    pintarSesion();
  };
  addEventListener('pointermove', mover, { passive: false }); addEventListener('pointerup', fin); addEventListener('pointercancel', fin);
});
$('#nPaginas').addEventListener('touchmove', e => { if ($('#nPaginas figure.arrastrando')) e.preventDefault(); }, { passive: false });
$('#nPaginas').addEventListener('contextmenu', e => e.preventDefault());

/* Visor a pantalla completa con zoom (pellizcar, doble toque o botones). */
function visor(urls, i) {
  let v = $('#visor');
  if (!v) { v = document.createElement('div'); v.id = 'visor'; document.body.appendChild(v); }
  let esc = 1, tx = 0, ty = 0; const pts = new Map(); let dist0 = 0, esc0 = 1, ult = 0, px = 0, py = 0;
  const pinta = () => {
    v.innerHTML = `<div class="vBarra"><span>${urls.length > 1 ? `Página ${i + 1} de ${urls.length}` : ''}</span><button data-a="cerrar" aria-label="Cerrar">✕</button></div>
      <div class="vZona"><img src="${urls[i]}" alt="Página ${i + 1}" draggable="false"></div>
      <div class="vPie">${urls.length > 1 ? `<button data-a="ant" ${i ? '' : 'disabled'}>‹</button>` : ''}<button data-a="menos">−</button><button data-a="mas">＋</button>${urls.length > 1 ? `<button data-a="sig" ${i < urls.length - 1 ? '' : 'disabled'}>›</button>` : ''}</div>`;
    esc = 1; tx = ty = 0; aplica();
  };
  const aplica = () => { esc = Math.min(6, Math.max(1, esc)); if (esc === 1) tx = ty = 0; const im = v.querySelector('img'); if (im) im.style.transform = `translate(${tx}px,${ty}px) scale(${esc})`; };
  v.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'cerrar') { v.hidden = true; return; } if (a === 'ant') { i--; pinta(); } if (a === 'sig') { i++; pinta(); }
    if (a === 'mas') { esc *= 1.6; aplica(); } if (a === 'menos') { esc /= 1.6; aplica(); } };
  v.onpointerdown = e => { if (!e.target.closest('.vZona')) return; v.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [p, q] = [...pts.values()]; dist0 = Math.hypot(p.x - q.x, p.y - q.y); esc0 = esc; }
    else { const ahora = Date.now(); if (ahora - ult < 300) { esc = esc > 1 ? 1 : 2.5; aplica(); } ult = ahora; px = e.clientX; py = e.clientY; } };
  v.onpointermove = e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [p, q] = [...pts.values()]; esc = esc0 * Math.hypot(p.x - q.x, p.y - q.y) / dist0; aplica(); }
    else if (esc > 1) { tx += e.clientX - px; ty += e.clientY - py; px = e.clientX; py = e.clientY; aplica(); } };
  v.onpointerup = v.onpointercancel = e => pts.delete(e.pointerId);
  v.hidden = false; pinta();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#visor') && !$('#visor').hidden) $('#visor').hidden = true; });
$('#nFiltro').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { sesion.filtro = b.dataset.f; pintarSesion(); } });
$('#nCarpeta').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { sesion.carpeta = b.dataset.c; pintarSesion(); } });
$('#nCancelar').onclick = () => { const id = sesion?.id; sesion = null; id ? abrirDoc(id) : mostrar(null); };
$('#nGuardar').onclick = async () => {
  const titulo = $('#nTitulo').value.trim() || `${nombreCarpeta(sesion.carpeta)} ${fechaBonita($('#nFecha').value || hoyISO())}`;
  let cita = null;
  if (sesion.carpeta === 'Citas') {
    const seLeera = sesion.paginas.some(p => p.base || p.final) || (sesion.pdf && !sesion.datos?.texto);
    if (!$('#cFecha').value && !seLeera) { alert('Pon el día de la cita para poder avisarte.'); $('#cFecha').focus(); return; }
    if ($('#cFecha').value) cita = { fecha: $('#cFecha').value, hora: $('#cHora').value || '09:00', sinHora: !$('#cHora').value, lugar: $('#cLugar').value.trim(), aviso: $('#cAviso').value };
  }
  cargando(true, 'Guardando cifrado…');
  try {
    const paginas = [];
    for (const p of sesion.paginas) {
      if (p.guardada) { paginas.push({ blob: p.guardada.blob, w: p.guardada.w, h: p.guardada.h }); continue; }
      if (p.final) { paginas.push({ blob: await aBlob(p.final), w: p.final.width, h: p.final.height }); continue; }
      const c = aplicarFiltro(p.base);
      paginas.push({ blob: await aBlob(c), w: c.width, h: c.height });
    }
    const ant = sesion.datos || {}, primera = sesion.paginas[0];
    const necesitaLeer = sesion.pdf ? !ant.texto : !sesion.datos || sesion.paginas.length !== ant.paginas?.length || sesion.paginas.some((p, i) => p.guardada !== ant.paginas?.[i]) || !ant.texto;
    const datos = sesion.datos ? { ...(ant.datos || {}), tipo: $('#xTipo').value.trim(), especialidad: $('#xEsp').value.trim(), medico: $('#xMedico').value.trim(), centro: $('#xCentro').value.trim(), proxima: $('#xProx').value } : null;
    if (datos) {
      datos.manuales = { ...(ant.datos?.manuales || {}) };
      for (const k of ['tipo', 'especialidad', 'medico', 'centro', 'proxima']) if (datos[k] !== (ant.datos?.[k] || '')) datos.manuales[k] = true;
    }
    if (datos && datos.proxima !== (ant.datos?.proxima || '')) datos.proximaHora = ''; // la hora era de la otra fecha
    const doc = { id: sesion.id || (Date.now().toString(36) + crypto.getRandomValues(new Uint32Array(1))[0].toString(36)), creado: sesion.creado || Date.now(),
      titulo, carpeta: sesion.carpeta, fecha: $('#nFecha').value || hoyISO(), nota: $('#nNota').value.trim(), cita, paginas, pdf: sesion.pdf || null,
      pdfNombre: sesion.pdf?.name, miniatura: sesion.pdf ? (ant.miniatura || ICONO_PDF) : primera.guardada ? (primera.guardada === ant.paginas?.[0] ? ant.miniatura : await miniDeBlob(primera.guardada.blob)) : vistaPagina(primera),
      tituloAuto: !$('#nTitulo').value.trim(), texto: ant.texto || '', datos: datos || ant.datos || null, driveId: ant.driveId, subido: false, modificado: Date.now(),
      citaPendiente: sesion.carpeta === 'Citas' && !cita, lectura: necesitaLeer ? { estado: 'pendiente' } : ant.lectura };
    await guardarDoc(doc);
    const citaCambiada = cita && JSON.stringify(cita) !== JSON.stringify(ant.cita);
    sesion = null; await recargar(); await abrirDoc(doc.id, citaCambiada);
    if (necesitaLeer) leerDocumento(doc.id); else sincronizar();
  } catch (err) { alert('No se ha podido guardar: ' + (err.message || err) + '\nPuede que el móvil esté sin espacio.'); }
  finally { cargando(false); }
};

/* ---------- Leer el texto y sacar datos (en el móvil) ---------- */
let leyendo = 0, colaLectura = Promise.resolve();
const leidos = {}; // id -> promesa (para las pruebas)
let paginaLectura = '';
function leerDocumento(id) {
  leyendo++; pintarLectura();
  // La fuente se obtiene al empezar el trabajo: páginas guardadas en orden, no solo las recién añadidas.
  const trabajo = colaLectura.then(() => leerDocumento2(id));
  leidos[id] = trabajo; colaLectura = trabajo.catch(() => {});
  return trabajo;
}
async function leerDocumento2(id) {
  const antes = docs.find(x => x.id === id);
  const clave = Cifrado.clave;
  const sigue = () => Cifrado.clave === clave && docs.find(x => x.id === id)?.modificado === antes?.modificado;
  const progreso = (i, n) => { paginaLectura = ' · página ' + i + ' de ' + n; pintarLectura(); };
  try {
    if (!antes || !clave) return;
    const P = await descifrarDoc(antes);
    let r;
    if (P.pdf) r = await leerPdf(P.pdf, progreso);
    else {
      const total = P.paginas.length, limite = Math.min(total, MAX_PAGINAS_LECTURA), partes = [], dudosas = [];
      for (let i = 0; i < limite; i++) {
        if (!sigue()) return;
        progreso(i + 1, total); let c;
        try {
          c = await aCanvas(P.paginas[i].blob);
          const lect = await Lector.leer(c);
          partes.push(lect.texto);
          if (!lect.texto || lect.confianza < 75) dudosas.push(i + 1);
        } catch (e) { dudosas.push(i + 1); partes.push(''); }
        finally { if (c) c.width = c.height = 0; }
      }
      r = { texto: partes.join('\n\n'), total, leidas: limite, dudosas };
    }
    if (!sigue()) return; // documento editado o bloqueado mientras leíamos
    const d = docs.find(x => x.id === id);
    let texto = r.texto.replace(/[ \t]+/g, ' ').trim();
    const limitado = texto.length > MAX_TEXTO_LECTURA || r.leidas < r.total;
    texto = texto.slice(0, MAX_TEXTO_LECTURA);
    const parcial = limitado || r.dudosas.length > 0;
    const lectura = { estado: !texto ? 'error' : parcial ? 'parcial' : 'completa', total: r.total, leidas: r.leidas, dudosas: r.dudosas, limitado };
    // Una lectura parcial no destruye texto anterior ni cambios manuales.
    if (!texto || (parcial && d.texto)) {
      await actualizarMeta(d, { lectura, subido: false });
    } else {
      const nuevos = extraerDatos(texto);
      const datos = juntarDatos(d.datos, nuevos, true, d.texto);
      const cambios = { texto, datos, lectura, subido: false };
      if (r.miniatura) cambios.miniatura = r.miniatura;
      if (!parcial && d.citaPendiente && datos.proxima && datos.proximaHora) { cambios.cita = { fecha: datos.proxima, hora: datos.proximaHora, sinHora: false, lugar: datos.centro || '', aviso: 'both' }; cambios.citaPendiente = false; }
      if (!parcial && d.tituloAuto && (datos.tipo || datos.especialidad)) { const t = [datos.tipo || 'documento', datos.especialidad].filter(Boolean).join(' de '); cambios.titulo = t[0].toUpperCase() + t.slice(1); cambios.tituloAuto = false; }
      await actualizarMeta(d, cambios);
    }
    if (abierto && abierto.id === id && $('#pVer').classList.contains('on')) await abrirDoc(id); else pintar();
  } catch (e) {
    console.warn('lectura', e);
    if (sigue() && antes) { await actualizarMeta(docs.find(x => x.id === id), { lectura: { estado: 'error' }, subido: false }).catch(() => {}); if (abierto?.id === id && $('#pVer').classList.contains('on')) await abrirDoc(id).catch(() => {}); }
  } finally { leyendo--; paginaLectura = ''; pintarLectura(); if (Cifrado.clave === clave) sincronizar(); }
}
// Cuando mejora la lectura de fechas, repasa los documentos ya leídos (solo con su texto, sin volver a escanear).
const LECTOR_V = 4;
// Une lo que ya había con lo recién leído. Lo que ya estaba (quizá corregido a mano) manda, salvo que se pida leer de nuevo.
function juntarDatos(antes, nuevos, mandaLoNuevo, textoAnterior) {
  const a = antes || {}, d = { ...a, leidoV: LECTOR_V };
  const automaticos = textoAnterior ? extraerDatos(textoAnterior) : {};
  const protegidos = { ...(a.manuales || {}) };
  if (textoAnterior) for (const k of ['tipo', 'especialidad', 'medico', 'centro', 'proxima']) {
    if (a[k] && a[k] !== automaticos[k]) protegidos[k] = true;
  }
  d.manuales = protegidos;
  if (!protegidos.centro && /^cl[ií]nica (fecha|hora|d[ií]a|cita|paciente|n[ºo°])/i.test(d.centro || '')) d.centro = '';
  for (const k of ['tipo', 'especialidad', 'medico', 'centro', 'proxima', 'proximaTexto']) {
    if (protegidos[k]) continue;
    if (mandaLoNuevo) d[k] = nuevos[k] || '';
    else if (nuevos[k] && !d[k]) d[k] = nuevos[k];
  }
  if (nuevos.fecha) d.fecha = nuevos.fecha;
  if (!protegidos.proxima && d.proxima === nuevos.proxima) d.proximaHora = nuevos.proximaHora || '';
  else if (!protegidos.proxima && mandaLoNuevo) d.proximaHora = '';
  return d;
}
async function releerViejos() {
  let n = 0;
  for (const d of docs) {
    if (!d.texto || d.datos?.leidoV >= LECTOR_V) continue;
    await actualizarMeta(d, { datos: juntarDatos(d.datos, extraerDatos(d.texto)), subido: false }); n++;
  }
  if (n) pintar();
}
function pintarLectura() { $('#avisoLectura').innerHTML = leyendo ? '<div class="aviso">🔎 Leyendo el documento en tu móvil' + esc(paginaLectura) + '…</div>' : ''; }
async function leerPdf(file, progreso) {
  if (file.size > 80 * 1024 * 1024) throw new Error('PDF demasiado grande para leerlo en el móvil');
  const pdfjs = await import('./pdf/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf/pdf.worker.min.mjs', location.href).href;
  const tarea = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await tarea.promise;
    return await leerPaginasPdf(pdf, {
      progreso, reconocer: c => Lector.leer(c),
      tieneImagen: async pag => {
        const ops = await pag.getOperatorList();
        return ops.fnArray.some((op, i) => {
          const a = ops.argsArray[i] || [];
          if (op === pdfjs.OPS.paintImageXObject) return (+a[1] || 0) * (+a[2] || 0) >= 300000;
          if (op === pdfjs.OPS.paintInlineImageXObject) return (a[0]?.width || 0) * (a[0]?.height || 0) >= 300000;
          return false;
        });
      },
      renderizar: async (pag, primera) => {
        const base = pag.getViewport({ scale: 1 }), escala = Math.min(3, 2400 / Math.max(base.width, base.height), Math.sqrt(4200000 / (base.width * base.height)));
        const vp = pag.getViewport({ scale: escala }), c = document.createElement('canvas');
        c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        try {
          await pag.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
          let miniatura = null;
          if (primera) { const t = document.createElement('canvas'), k = Math.min(1, 240 / Math.max(c.width, c.height)); t.width = Math.max(1, Math.round(c.width * k)); t.height = Math.max(1, Math.round(c.height * k)); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); miniatura = t.toDataURL('image/jpeg', 0.7); }
          return { canvas: c, miniatura };
        } catch (e) { c.width = c.height = 0; throw e; }
      }
    });
  } finally { await tarea.destroy().catch(() => {}); }
}

/* ---------- Ver documento ---------- */
async function abrirDoc(id, avisarCita) {
  const d = docs.find(x => x.id === id); if (!d) { mostrar(null); return; }
  cargando(true);
  try { abierto = await descifrarDoc(d); } finally { cargando(false); }
  const P = abierto, x = P.datos || {};
  $('#vTitulo').textContent = P.titulo;
  $('#vInfo').innerHTML = `<span class="tag tag${P.carpeta}">${esc(nombreCarpeta(P.carpeta))}</span>${fechaBonita(P.fecha)} · ${P.pdf ? 'PDF' : P.paginas.length + ' pág.'}${P.nota ? '<br>' + esc(P.nota) : ''}`;
  const filas = [['Tipo', x.tipo], ['Especialidad', x.especialidad], ['Médico', x.medico], ['Centro', x.centro], ['Fecha que pone', fechaBonita(x.fecha)], ['Próxima cita o revisión', x.proxima ? fechaBonita(x.proxima) + (x.proximaHora ? ' · ' + x.proximaHora : '') : x.proximaTexto]].filter(f => f[1]);
  const l = P.lectura;
  const avisoLectura = l?.estado === 'parcial' ? '<p class="nota">⚠️ Lectura parcial: ' + (l.dudosas?.length ? 'revisa páginas ' + l.dudosas.join(', ') + '. ' : '') + (l.limitado ? 'Documento supera el límite de lectura. ' : '') + 'Comprueba los datos con el original. Si ya había texto, se ha conservado.</p>' : l?.estado === 'error' ? '<p class="nota">⚠️ No se ha podido completar la lectura. El documento original sigue guardado. Inténtalo de nuevo.</p>' : l?.estado === 'pendiente' ? '<p class="nota">Lectura pendiente. Puedes volver a intentarlo si se interrumpió.</p>' : '';
  $('#vDatos').innerHTML = P.datos ? `<div class="caja"><b>🔎 Datos leídos</b>${filas.length ? filas.map(([k, v]) => `<div class="cita"><span class="nota">${k}</span><span>${esc(v)}</span></div>`).join('') : '<p class="nota">No he encontrado fechas ni datos claros. Puedes ponerlos en «Editar».</p>'}
    ${x.proxima && x.proximaHora && !P.cita && (!l || l.estado === 'completa') ? `<div class="fila"><button class="btn" id="vIcsProx">📅 Recordarme la revisión</button></div>` : ''}${avisoLectura}<p class="nota">Si algo está mal, corrígelo en «Editar» o <button class="enlace" id="vReleer">vuelve a leerlo</button>.</p></div>`
    : (leyendo && l?.estado === 'pendiente') ? '' : `<div class="caja"><b>🔎 Sin leer</b>${avisoLectura || '<p class="nota">No llegué a leer este documento.</p>'}<button class="btn" id="vReleer">Leerlo ahora</button></div>`;
  if ($('#vReleer')) $('#vReleer').onclick = async () => { if (leyendo) return; window.scrollTo(0, 0); $('#vDatos').innerHTML = '<div class="aviso">🔎 Leyendo… puede tardar un poco.</div>'; await leerDocumento(id); if (abierto?.id === id && $('#pVer').classList.contains('on')) abrirDoc(id); };
  if ($('#vIcsProx')) $('#vIcsProx').onclick = () => compartirIcs({ ...P, cita: { fecha: x.proxima, hora: x.proximaHora || '09:00', lugar: x.centro || '', aviso: 'both' }, titulo: 'Revisión ' + (x.especialidad || P.titulo) });
  $('#vCitaCaja').innerHTML = P.cita ? `<div class="caja"><b>🩺 Cita: ${fechaBonita(P.cita.fecha)} ${P.cita.sinHora ? '' : 'a las ' + esc(P.cita.hora)}</b>${P.cita.lugar ? '<br>' + esc(P.cita.lugar) : ''}${P.cita.sinHora ? '<p class="nota">⚠️ No sé la hora: ponla en «Editar» antes de añadirla al calendario (si no, irá a las 09:00).</p>' : ''}
    <p class="nota">${avisarCita ? '<b>Paso que falta:</b> añade el aviso a tu calendario para que el móvil te lo recuerde.' : 'Añádela al calendario para que el móvil te avise.'}</p>
    <div class="fila"><button class="btn p" id="vIcs">📅 Calendario del iPhone</button><a class="btn" id="vGcal" target="_blank" rel="noopener noreferrer">Google Calendar</a></div></div>`
    : P.citaPendiente && P.datos ? '<div class="aviso">🩺 Confirma el día y la hora de la cita en «Editar» antes de añadirla al calendario.</div>' : '';
  if (P.cita) { $('#vIcs').onclick = () => compartirIcs(P); $('#vGcal').href = enlaceGoogle(P); }
  $('#vPaginas').innerHTML = '';
  if (P.pdf) { const u = URL.createObjectURL(P.pdf); $('#vPaginas').innerHTML = `<p><a class="btn" href="${u}" target="_blank" rel="noopener">Abrir el PDF a pantalla completa</a></p><iframe class="pdfvista" src="${u}" title="PDF"></iframe>`; }
  const urls = P.paginas.map(p => URL.createObjectURL(p.blob));
  urls.forEach((u, i) => { const img = new Image(); img.src = u; img.alt = 'Página ' + (i + 1); img.onclick = () => visor(urls, i); $('#vPaginas').appendChild(img); });
  $('#vTexto').innerHTML = P.texto ? `<details><summary>Ver el texto leído</summary><pre>${esc(P.texto)}</pre></details>` : '';
  mostrar('pVer');
}
$('#vVolver').onclick = () => { abierto = null; $('#vPaginas').innerHTML = ''; pintar(); mostrar(null); };
$('#vEditar').onclick = () => { nuevaSesion(abierto); mostrar('pNuevo'); pintarSesion(); };
$('#vBorrar').onclick = async () => {
  if (!confirm(`¿Mandar «${abierto.titulo}» a la papelera? Podrás recuperarlo durante 30 días.`)) return;
  const d = docs.find(x => x.id === abierto.id); await actualizarMeta(d, { borrado: Date.now(), subido: false });
  abierto = null; await recargar(); mostrar(null); sincronizar();
};
$('#vPdf').onclick = async () => {
  cargando(true);
  try {
    const pdf = abierto.pdf || await crearPdf(abierto.paginas);
    await compartirArchivo(new File([pdf], abierto.titulo.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) + '.pdf', { type: 'application/pdf' }));
  } finally { cargando(false); }
};
// El iPhone solo deja abrir «Compartir» justo después de un toque. Como preparar el archivo lleva unos segundos,
// primero se prepara y luego se pide un segundo toque en «Guardar o compartir».
function compartirArchivo(file) {
  cargando(false);
  return new Promise(ok => { // true si se ha guardado o compartido
    let hecho = true;
    $('#listoNombre').textContent = file.name + ' · ' + (file.size / 1048576).toFixed(1) + ' MB';
    $('#pListo').hidden = false;
    $('#listoSi').onclick = async () => {
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); }
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      } catch (e) { hecho = false; if (e.name !== 'AbortError') alert('No se ha podido compartir: ' + e.message); }
      $('#pListo').hidden = true; ok(hecho);
    };
    $('#listoNo').onclick = () => { $('#pListo').hidden = true; ok(false); };
  });
}

/* ---------- Ajustes: copia, clave, PIN ---------- */
$('#ajVolver').onclick = () => mostrar(null);
$('#bExport').onclick = () => hacerCopia();
async function hacerCopia() {
  if (!docs.length) { alert('Aún no hay nada que copiar.'); return; }
  cargando(true);
  try {
    const partes = []; for (const d of docs) partes.push(partes.length ? ',' : '', await paquete(d.id));
    const antes = Date.now();
    const hecho = await compartirArchivo(new File(['{"app":"papeles","v":2,"cifrado":true,"docs":[', ...partes, ']}'], `papeles-copia-cifrada-${hoyISO()}.json`, { type: 'application/json' }));
    if (hecho) { localStorage.setItem('copia.ultima', antes); pintar(); }
  } catch (e) { alert('No he podido hacer la copia: ' + e.message); }
  finally { cargando(false); }
}
// Sin Drive conectado, recuerda hacer la copia si hay papeles nuevos y han pasado dos semanas (o tres días si nunca se ha hecho).
function avisoCopia() {
  const ult = +localStorage.getItem('copia.ultima') || 0, luego = +localStorage.getItem('copia.luego') || 0, cambio = d => d.modificado || d.creado || 0;
  $('#copiaUltima').textContent = ult ? 'Última copia: ' + fechaBonita(new Date(ult).toLocaleDateString('sv-SE')) : 'Todavía no has hecho ninguna.';
  if (Drive.conectado || !docs.length || Date.now() < luego) return '';
  const sinCopia = docs.filter(d => cambio(d) > ult); if (!sinCopia.length) return '';
  if (Date.now() - (ult || Math.min(...sinCopia.map(cambio))) < (ult ? 14 : 3) * 864e5) return '';
  return `<div class="aviso">💾 <b>${sinCopia.length === 1 ? 'Hay 1 papel' : `Hay ${sinCopia.length} papeles`} sin copia.</b> Si pierdes el móvil, se pierden. La copia va cifrada.<div class="fila" style="margin-bottom:0"><button class="btn p" id="copiaYa">Hacer copia</button><button class="btn" id="copiaLuego">En una semana</button></div></div>`;
}
$('#bImport').onclick = () => $('#fImport').click();
$('#fImport').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  cargando(true);
  try {
    let j; try { j = JSON.parse(await f.text()); } catch (e) { throw new Error('ese archivo no es una copia de Papeles (elige el que empieza por «papeles-copia-cifrada»).'); }
    if (j.app !== 'papeles' || !Array.isArray(j.docs)) throw new Error('ese archivo no es una copia de Papeles.');
    let n = 0, malos = 0; for (const d of j.docs) { try { await desempaquetar(d); n++; } catch (e) { malos++; } }
    await recargar(); mostrar(null);
    alert(n ? `Recuperados ${n} documentos.` + (malos ? ` ${malos} no se han podido abrir.` : '') : 'No he podido abrir ningún documento: la copia se hizo con otra clave de recuperación (de otra instalación de Papeles).');
  } catch (err) { alert('No he podido abrir la copia: ' + err.message); }
  finally { cargando(false); }
};
$('#bVerClave').onclick = async () => {
  const pin = prompt('Escribe tu PIN para ver la clave de recuperación'); if (!pin) return;
  try { mostrarClave(await Cifrado.verRecuperacion(pin), false); } catch (e) { alert('PIN incorrecto.'); }
};
$('#bCambiarPin').onclick = async () => {
  const viejo = prompt('PIN actual'); if (!viejo) return;
  const nuevo = prompt('PIN nuevo (mínimo 6)'); if (!nuevo) return;
  const m = pinValido(nuevo, prompt('Repite el PIN nuevo') || ''); if (m) return alert(m);
  try { cargando(true); await Cifrado.cambiarPin(viejo, nuevo); alert('PIN cambiado.'); } catch (e) { alert('El PIN actual no es correcto.'); } finally { cargando(false); }
};

/* ---------- Google Drive (copias cifradas) ---------- */
let sincronizando = false, errorDrive = '', errorAgenda = '';
const citasPorPasar = () => Agenda.activa ? [...docs, ...papelera].filter(d => (d.agenda || '') !== Agenda.clave(d, hoyISO())) : [];
async function sincronizarAgenda() {
  if (!Agenda.activa) return;
  errorAgenda = '';
  try {
    const cola = JSON.parse(localStorage.getItem('agenda.borrar') || '[]');
    while (cola.length) { await Agenda.quitar(cola[0]); cola.shift(); localStorage.setItem('agenda.borrar', JSON.stringify(cola)); }
    for (const d of citasPorPasar()) {
      const clave = Agenda.clave(d, hoyISO());
      if (clave) await Agenda.poner(d.id, clave); else await Agenda.quitar(await Agenda.idEvento(d.id));
      await actualizarMeta(d, { agenda: clave });
    }
  } catch (e) {
    errorAgenda = e.message;
    if (e.sinCalendario) for (const d of [...docs, ...papelera].filter(x => x.agenda)) await actualizarMeta(d, { agenda: '' });
  }
}
async function sincronizar() {
  if (!Cifrado.clave || !Drive.configurado || !Drive.conectado || sincronizando || !Drive.tokenValido) return pintarDrive();
  sincronizando = true; errorDrive = ''; pintarDrive();
  try {
    await sincronizarAgenda();
    const cola = JSON.parse(localStorage.getItem('drive.borrar') || '[]');
    while (cola.length) { try { await Drive.aPapelera(cola[0]); } catch (e) { if (e.token) throw e; } cola.shift(); localStorage.setItem('drive.borrar', JSON.stringify(cola)); }
    for (const d of [...docs, ...papelera].filter(x => !x.subido)) { const driveId = await Drive.subir(d, await paquete(d.id)); await actualizarMeta(d, { driveId, subido: true }); }
  } catch (e) { errorDrive = e.message; }
  finally { sincronizando = false; pintar(); }
}
function pintarDrive() {
  const caja = $('#driveCaja'), aviso = $('#avisoDrive');
  const pendientes = docs.filter(d => !d.subido || citasPorPasar().includes(d)).length + JSON.parse(localStorage.getItem('drive.borrar') || '[]').length;
  aviso.innerHTML = avisoCopia();
  if (!Drive.configurado) { caja.innerHTML = `<b>☁️ Copia en Google Drive</b><p class="nota">Aún sin activar. Mientras tanto, usa la copia en un archivo de más abajo.</p>`; return; }
  if (!Drive.conectado) { caja.innerHTML = `<b>☁️ Copia en Google Drive</b><p class="nota">Guarda una copia <b>cifrada</b> de cada documento en tu Drive (carpeta «Papeles (cifrado)»). Google no puede leerla. La app solo ve lo que crea ella.</p><p class="nota">📅 También pasa tus citas a un calendario «Papeles» de tu Google Calendar, para verlas en Segundo Cerebro. Eso no va cifrado, y por eso solo pone «Cita médica», el día y la hora.</p>${errorDrive ? `<p class="nota">⚠️ ${esc(errorDrive)}</p>` : ''}<button class="btn p" id="dConectar">Conectar Google Drive</button>`; return; }
  const estado = sincronizando ? 'Subiendo…' : errorDrive ? '⚠️ ' + esc(errorDrive) : pendientes ? `${pendientes} cambio(s) por subir` : 'Todo copiado ✅';
  caja.innerHTML = `<b>☁️ Google Drive</b><p class="nota">${estado}</p><div class="fila" style="margin-bottom:0">${pendientes && !sincronizando ? '<button class="btn p" id="dSubir">Subir ahora</button>' : ''}<button class="btn" id="dTraer">Traer de Drive</button><button class="btn r" id="dQuitar">Desconectar</button></div>
    <p class="nota" style="margin-top:12px">📅 ${errorAgenda ? '⚠️ ' + esc(errorAgenda) + '. ' : ''}${Agenda.activa ? 'Tus citas pasan a Google Calendar solo como «Cita médica», con el día y la hora.' : 'Las citas no se están pasando a Google Calendar.'}</p>${Agenda.activa ? '' : '<button class="btn" id="dAgenda">Pasar mis citas</button>'}`;
  if (pendientes && !Drive.tokenValido && !sincronizando) aviso.innerHTML = `<div class="aviso">☁️ Hay ${pendientes} cambio(s) sin copiar en Drive. <button class="btn" id="dSubir2">Subir ahora</button></div>`;
}
async function conToken(fn, primera) {
  try { if (!Drive.tokenValido) { cargando(true, 'Abriendo Google…'); setTimeout(() => cargando(false), 8000); await Drive.pedirToken(primera, fn === traerDeDrive ? 'traer' : 'subir'); } await fn(); }
  catch (e) { errorDrive = e.message; pintarDrive(); }
}
document.addEventListener('click', e => {
  const id = e.target.id;
  if (id === 'dConectar') conToken(sincronizar, true);
  if (id === 'dAgenda') { Drive.token = null; conToken(sincronizar, true); }
  if (id === 'dSubir' || id === 'dSubir2') conToken(sincronizar);
  if (id === 'dQuitar' && confirm('¿Desconectar Google Drive? Las copias cifradas que ya están en Drive y las citas del calendario se quedan allí.')) { Drive.desconectar(); (async () => { for (const d of [...docs, ...papelera]) await actualizarMeta(d, { subido: false, agenda: '' }); pintar(); })(); }
  if (id === 'copiaYa') hacerCopia();
  if (id === 'copiaLuego') { localStorage.setItem('copia.luego', Date.now() + 7 * 864e5); pintar(); }
  if (id === 'dTraer') conToken(traerDeDrive);
});
async function traerDeDrive() {
  cargando(true);
  try {
    const tengo = new Set([...docs, ...papelera].map(d => d.id)), archivos = await Drive.listar(); let n = 0, malos = 0;
    for (const f of archivos) { if (tengo.has(f.appProperties?.doc)) continue; try { await desempaquetar(await Drive.descargar(f.id)); n++; } catch (e) { malos++; } }
    await recargar();
    for (const d of docs) { const f = archivos.find(a => a.appProperties?.doc === d.id); if (f && d.driveId !== f.id) await actualizarMeta(d, { driveId: f.id, subido: true }); }
    pintar();
    cargando(false); alert((n ? `He traído ${n} documento(s) de Drive.` : 'No hay nada nuevo en Drive.') + (malos ? `\n${malos} no se han podido abrir (otra clave de recuperación).` : ''));
  } finally { cargando(false); }
}

/* ---------- Navegación ---------- */
function mostrar(id) { document.querySelectorAll('.pantalla').forEach(p => p.classList.toggle('on', p.id === id)); window.scrollTo(0, 0); }

inicio();
