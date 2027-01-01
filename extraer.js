'use strict';
/* Lectura del texto (OCR) DENTRO del móvil y extracción de datos útiles. Nada sale del dispositivo. */
const Lector = {
  worker: null, preparando: null, cola: Promise.resolve(),
  async preparar() {
    if (this.worker) return this.worker;
    if (!this.preparando) this.preparando = (async () => {
      if (!window.Tesseract) await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'ocr/tesseract.min.js'; s.onload = ok; s.onerror = () => { s.remove(); mal(new Error('No se pudo cargar el lector')); }; document.head.appendChild(s); });
      const base = new URL('ocr/', location.href).href;
      this.worker = await Tesseract.createWorker('spa', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, workerBlobURL: false });
      return this.worker;
    })().finally(() => { this.preparando = null; });
    return this.preparando;
  },
  // Un único trabajador: evita solapar dos reconocimientos al importar varios papeles.
  leer(imagen) {
    const trabajo = this.cola.then(async () => {
      const w = await this.preparar();
      try {
        const reconocer = async c => {
          const r = await w.recognize(c);
          return { texto: (r.data.text || '').trim(), confianza: Number(r.data.confidence) || 0 };
        };
        let mejor = await reconocer(imagen);
        // Solo repetir si la lectura es dudosa. No modificar la foto original.
        if (mejor.confianza < 75 || !mejor.texto) {
          const probar = async c => { const r = await reconocer(c); if (r.texto && (!mejor.texto || r.confianza > mejor.confianza + 3)) mejor = r; };
          if (typeof filtroDocumento === 'function') { const c = filtroDocumento(imagen); try { await probar(c); } finally { c.width = c.height = 0; } }
          if (mejor.confianza < 75 || !mejor.texto) for (const ang of [90, 270, 180]) {
            const c = document.createElement('canvas'), cuarto = ang !== 180;
            c.width = cuarto ? imagen.height : imagen.width; c.height = cuarto ? imagen.width : imagen.height;
            const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(ang * Math.PI / 180); x.drawImage(imagen, -imagen.width / 2, -imagen.height / 2);
            try { await probar(c); } finally { c.width = c.height = 0; }
            if (mejor.confianza >= 85 && mejor.texto) break;
          }
        }
        return mejor;
      } catch (e) {
        this.worker = null; await w.terminate().catch(() => {}); throw e;
      }
    });
    this.cola = trabajo.catch(() => {});
    return trabajo;
  },
};

const MAX_PAGINAS_LECTURA = 60, MAX_TEXTO_LECTURA = 250000;
// Lee cada página por separado, sin sumar una capa digital y su OCR dos veces.
function textoDigitalDe(items) {
  let texto = '';
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    texto += it.str + (it.hasEOL ? '\n' : ' ');
  }
  return texto.trim();
}
function textoDigitalUtil(texto) {
  // Una fecha, un número de página o una marca de agua solos no bastan.
  return (texto.match(/[\p{L}\p{N}]/gu) || []).length >= 35 && (texto.match(/\p{L}{3,}/gu) || []).length >= 5;
}
async function leerPaginasPdf(pdf, { renderizar, reconocer, tieneImagen = async () => false, progreso = () => {} }) {
  const partes = [], dudosas = []; let miniatura = null;
  const total = pdf.numPages, limite = Math.min(total, MAX_PAGINAS_LECTURA);
  for (let i = 1; i <= limite; i++) {
    progreso(i, total);
    let pagina, lienzo;
    try {
      pagina = await pdf.getPage(i);
      let digital = '';
      try { digital = textoDigitalDe((await pagina.getTextContent()).items); } catch (e) { /* capa dañada: intentar OCR */ }
      let texto = digital;
      const requiereOCR = !textoDigitalUtil(digital) || await tieneImagen(pagina).catch(() => true);
      if (i === 1 || requiereOCR) {
        try { const r = await renderizar(pagina, i === 1);
          lienzo = r.canvas; if (r.miniatura) miniatura = r.miniatura;
        } catch (e) { if (requiereOCR) dudosas.push(i); }
      }
      if (requiereOCR && lienzo) {
        let r; try { r = await reconocer(lienzo); } catch (e) { r = { texto: '', confianza: 0 }; }
        if (r.texto && r.confianza >= 60 && (!digital || r.texto.length > digital.length * 1.15)) texto = r.texto; // sustituye, no duplica
        else if (!digital && r.texto) texto = r.texto;
        if (!r.texto || r.confianza < 75) dudosas.push(i);
      }
      if (!texto) { if (!dudosas.includes(i)) dudosas.push(i); }
      partes.push(texto);
    } catch (e) { dudosas.push(i); partes.push(''); }
    finally { if (lienzo) lienzo.width = lienzo.height = 0; pagina?.cleanup?.(); }
  }
  return { texto: partes.join('\n\n'), miniatura, total, leidas: limite, dudosas };
}

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12 };
const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ESPECIALIDADES = ['traumatología', 'cardiología', 'dermatología', 'ginecología', 'obstetricia', 'oftalmología', 'otorrinolaringología', 'otorrino', 'neurología', 'aparato digestivo', 'digestivo',
  'endocrinología', 'urología', 'neumología', 'reumatología', 'psiquiatría', 'psicología', 'pediatría', 'oncología', 'hematología', 'nefrología', 'alergología', 'rehabilitación', 'fisioterapia',
  'medicina del trabajo', 'vigilancia de la salud', 'medicina general', 'medicina familiar', 'atención primaria', 'urgencias', 'radiología', 'odontología', 'dentista', 'cirugía', 'análisis clínicos', 'mamografía', 'ecografía', 'resonancia'];
const TIPOS = [['citación', /citaci[oó]n|cita previa|cambio de cita|ha sido citad|su cita|datos de la cita|orden de cl[ií]nica|volante de cita|fecha de (la )?cita/], ['analitica', /anal[ií]tica|hemograma|bioqu[ií]mica|an[aá]lisis cl[ií]nico/], ['informe', /informe/], ['receta', /receta|prescripci[oó]n|posolog[ií]a/],
  ['justificante', /justificante|certifica/], ['prueba de imagen', /radiograf[ií]a|resonancia|ecograf[ií]a|tac\b|mamograf[ií]a/],
  ['factura', /factura|importe total|iva\b/], ['nómina', /n[oó]mina|salario base|devengos/], ['contrato', /contrato/], ['seguro', /p[oó]liza|aseguradora|seguro/]];

// Corrige letras que el lector confunde con números dentro de algo con forma de fecha u hora (O→0, l/I/|→1, S→5, B→8).
function arreglarDigitos(t) {
  const fix = s => s.replace(/[Oo]/g, '0').replace(/[lI|!]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
  t = t.replace(/(?<![A-Za-z])[\dOolI|!SB]{1,2}\s?[\/\-.,]\s?[\dOolI|!SB]{1,2}\s?[\/\-.,]\s?[\dOolI|!SB]{2,4}(?![A-Za-z])/g, m => (m.match(/\d/g) || []).length >= 3 ? fix(m) : m);
  return t.replace(/(?<![A-Za-z])[\dOolI|]{1,2}\s?[:h]\s?[\dOo]{2}(?![A-Za-z\d])/g, m => /\d/.test(m) ? fix(m) : m);
}
const NOMBRES_MES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic';
function fechasEn(texto, hoy) {
  const out = [], t = sinTildes(arreglarDigitos(String(texto || ''))); let m;
  hoy = hoy || new Date().toISOString().slice(0, 10);
  const anio = a => (+a < 100 ? 2000 + +a : +a);
  // 12/01/2027 · 12-1-27 · 12.01.2027 · 12 / 01 / 2027 · 12,01,2027
  const re1 = /(?<!\d)(\d{1,2})[ \t]*([\/\-.,])[ \t]*(\d{1,2})[ \t]*\2[ \t]*(\d{4}|\d{2})(?!\d)/g;
  while ((m = re1.exec(t))) out.push({ iso: iso(anio(m[4]), +m[3], +m[1]), pos: m.index, len: m[0].length });
  // 12 01 2027 (casillas separadas): solo si justo antes pone fecha, día o cita
  const re3 = /(?:fecha|dia|cita)[^\n\d]{0,15}(\d{1,2}) (\d{1,2}) (20\d{2})(?!\d)/g;
  while ((m = re3.exec(t))) { const p = m.index + m[0].search(/\d/); out.push({ iso: iso(+m[3], +m[2], +m[1]), pos: p, len: m.index + m[0].length - p }); }
  // 2027-01-12
  const re0 = /(?<!\d)(20\d{2}|19\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?!\d)/g;
  while ((m = re0.exec(t))) out.push({ iso: iso(+m[1], +m[2], +m[3]), pos: m.index, len: m[0].length });
  // 12 de enero de 2027 · 12-ENE-2027 · 12 ene. 27 · 12/ene/2027
  const re2 = new RegExp(`(?<!\\d)(\\d{1,2})[ \\t]*(?:de[ \\t]+|[\\/\\-.][ \\t]*)?(${NOMBRES_MES})\\b\\.?(?:(?:[ \\t]*[,\\/\\-.][ \\t]*|[ \\t]+(?:de[l]?[ \\t]+)?)(\\d{4}|\\d{2})(?![\\d:h.]))?`, 'g');
  while ((m = re2.exec(t))) {
    if (!MESES[m[2]] || (m[2].length <= 4 && !/^\d{1,2}\s*(de\s+|[\/\-.]\s*)?[a-z]{3,4}\b/.test(m[0]))) continue;
    const y = m[3] || m[4]; let a = y ? anio(y) : null;
    if (!a) { // sin año: el próximo que toque (para citas) o el actual
      a = +hoy.slice(0, 4); const f = iso(a, MESES[m[2]], +m[1]); if (f && f < hoy && (hoy.slice(5, 7) >= '10' && MESES[m[2]] <= 3)) a++;
    }
    out.push({ iso: iso(a, MESES[m[2]], +m[1]), pos: m.index, len: m[0].length });
  }
  // quita duplicados en la misma posición
  const vistos = new Set();
  return out.filter(f => f.iso && !vistos.has(f.pos) && vistos.add(f.pos)).sort((a, b) => a.pos - b.pos);
}
function horasEn(t) {
  const out = [], re = /(?<![\d:])([01]?\d|2[0-3])\s?[:h.]\s?([0-5]\d)(?![\d.\/\-])\s*(h|horas?|hrs?)?/g; let m;
  while ((m = re.exec(t))) { if (m[0].includes('.') && !m[3] && !/hora|a las/.test(t.slice(Math.max(0, m.index - 20), m.index))) continue; out.push({ h: m[1].padStart(2, '0') + ':' + m[2], pos: m.index }); }
  return out;
}
function iso(a, m, d) { if (a < 1950 || a > 2100 || m < 1 || m > 12 || d < 1 || d > new Date(a, m, 0).getDate()) return null; return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }

/* Médico: primero quien firma el informe, luego el responsable, luego «Dr./Dra. …», y por último el peticionario. */
function limpiarNombre(s, titulo) {
  s = String(s || '').split(/\s{2,}|\t|\||\b(?:Remitente|NHC|N\.?H\.?C|Fecha|F\.|N[ºo°]|Colegiad|Col\.|CIAS|Servicio|Centro|Hospital|Edad|DNI|NIF|Tel)/i)[0];
  s = s.replace(/^(?:el|la)\s+/i, '').replace(/^(dr|dra|doctor|doctora)\.?\s+/i, m => { titulo = /a\.?\s*$/i.test(m.trim()) ? 'Dra.' : 'Dr.'; return ''; });
  s = s.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ,.\-' ]/g, ' ').replace(/\s+/g, ' ').replace(/[ ,.\-]+$/, '').trim();
  if (s.includes(',')) { const [ap, no] = s.split(',').map(x => x.trim()); if (ap && no) s = no + ' ' + ap; else s = s.replace(',', ''); }
  if (s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s\-'])([a-záéíóúüñ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|Los|Y)\b/g, w => w.toLowerCase());
  const palabras = s.split(' ').filter(w => w.length > 1);
  if (palabras.length < 2 || palabras.length > 6 || s.length > 50) return '';
  return (titulo ? titulo + ' ' : '') + s;
}
function medicoEn(texto) {
  const T = String(texto || ''), sig = '[ \\t:.]*(?:\\n[ \\t]*)?';
  const patrones = [
    new RegExp('(?:fdo\\.?|firmado(?:\\s+por)?|firma\\s+(?:del\\s+)?(?:m[eé]dico|facultativo|doctor[a]?))' + sig + '([^\\n]{4,70})', 'i'),
    new RegExp('(?:pat[oó]log[oa]|facultativo(?:\\s+responsable)?|m[eé]dic[oa]\\s+(?:responsable|informante|que\\s+informa|especialista)|radi[oó]log[oa]|informado\\s+por|validado\\s+por)' + sig + '([^\\n]{4,70})', 'i'),
    /\b(Dra?|DRA?|Doctora?)\.?[ \t]+([A-ZÁÉÍÓÚÑ][A-Za-záéíóúñÁÉÍÓÚÑ]+(?:[ \t]+(?:de[ \t]+|del[ \t]+|la[ \t]+)?[A-ZÁÉÍÓÚÑ][A-Za-záéíóúñÁÉÍÓÚÑ]+){0,3})/,
    new RegExp('m[eé]dic[oa]\\s*(?:peticionario|solicitante|remitente|de\\s+cabecera|de\\s+familia)?' + sig + '([^\\n]{4,70})', 'i'),
  ];
  const hallados = [];
  for (const [i, re] of patrones.entries()) {
    const m = re.exec(T); if (!m) continue;
    const n = i === 2 ? limpiarNombre(m[2], /a$/i.test(m[1]) ? 'Dra.' : 'Dr.') : limpiarNombre(m[1]);
    if (n) hallados.push(n);
  }
  let n = hallados[0] || '';
  // «Firmado: L. Martín» → si en el texto sale «Dra. Laura Martín», usa el nombre completo
  if (/(^|\s)[A-ZÁÉÍÓÚÑ]\.(\s|$)/.test(n.replace(/^Dra?\.\s/, ''))) {
    const ape = n.split(' ').pop(), completo = hallados.find(h => h !== n && h.split(' ').pop() === ape && !/(^|\s)[A-ZÁÉÍÓÚÑ]\.(\s|$)/.test(h.replace(/^Dra?\.\s/, '')));
    if (completo) n = completo;
  }
  return n;
}
// «Orden de clínica» no es un centro, y el nombre acaba donde empieza otro dato de la misma línea.
function centroEn(texto) {
  const re = /(?<!orden\s+de\s+|orden\s+)\b(hospital|centro de salud|cl[ií]nica|policl[ií]nica|consultorio|mutua)[ \t]+([^\n,.\d:]{3,60})/gi; let m;
  while ((m = re.exec(String(texto || '')))) {
    const n = m[2].split(/\b(?:fecha|hora|d[ií]a|cita|paciente|servicio|consulta|planta|tel[eé]?f?|direcci[oó]n|n[ºo°]|dra?|m[eé]dico|especialidad|informe)(?![a-záéíóúñ])/i)[0].replace(/\s+/g, ' ').trim();
    if (n.length >= 3) return m[1] + ' ' + n;
  }
  return '';
}
function extraerDatos(texto, hoyFijo) {
  const t = sinTildes(arreglarDigitos(String(texto || ''))), datos = {};
  const hoy = hoyFijo || new Date().toLocaleDateString('sv-SE'), fechas = fechasEn(texto, hoy);
  // Fechas que NO son la cita: emisión, impresión, nacimiento, solicitud…
  const noCita = /(emision|emitid|impres|imprim|nacimiento|f\.?\s?nac|solicitud|solicitad|peticion|registro|expedicion|firmad|generad|fecha del informe|fecha de alta|fecha de ingreso|caducidad|caduca|valid[ao]|validez|dispensacion|vencimiento)[^\d\n]{0,25}(?:\n[ \t]*)?$/;
  const utiles = fechas.filter(f => !noCita.test(t.slice(Math.max(0, f.pos - 45), f.pos)));
  // Próxima revisión / cita: fecha cerca de esas palabras
  const contextoCita = t.replace(/\bsin cita previa\b/g, '               ');
  const claves = /\b(proxima revision|proxima cita|fecha (?:de (?:la )?)?cita|fecha programada|fecha prevista|dia de (?:la )?cita|dia y hora|nueva cita|revision|control|cita|citad[oa]|acudir|presentarse|volver a consulta|seguimiento|programad[oa]|f\.\s?cita)/g; let m;
  while ((m = claves.exec(contextoCita))) { const f = utiles.find(f => f.iso >= hoy && f.pos >= m.index && f.pos - m.index < 120); if (f) { datos.proxima = f.iso; datos._pos = f.pos; break; } }
  // Órdenes y citaciones sin palabra clave clara: la primera fecha futura
  if (!datos.proxima && /citacion|cita previa|orden de clinica|volante de cita|programacion|consulta externa|ha sido citad/.test(contextoCita)) {
    const f = utiles.filter(f => f.iso > hoy).sort((a, b) => a.iso.localeCompare(b.iso))[0]; if (f) { datos.proxima = f.iso; datos._pos = f.pos; }
  }
  // Sin ninguna palabra clave: una fecha futura con la hora justo al lado también es una cita
  let sinFechas = t; for (const f of fechas) sinFechas = sinFechas.slice(0, f.pos) + ' '.repeat(f.len) + sinFechas.slice(f.pos + f.len); // «12.01.27» no es la 01:27
  const horas = horasEn(sinFechas).filter(h => !/(llegada|impres|imprim|emitid|emision|registro|presentarse)[^\n]{0,25}$/.test(sinFechas.slice(Math.max(0, h.pos - 45), h.pos)));
  if (!datos.proxima && !/factura|nomina|poliza|contrato|dispensacion|receta|vencimiento/.test(t)) { const f = utiles.find(f => f.iso > hoy && horas.some(h => h.pos > f.pos && h.pos - f.pos - f.len < 20)); if (f) { datos.proxima = f.iso; datos._pos = f.pos; } }
  if (datos.proxima) { // hora: la más cercana a la fecha de la cita, o la que va tras «hora»
    const lejos = h => h.pos >= datos._pos ? h.pos - datos._pos : (datos._pos - h.pos) + 40, cerca = horas.filter(h => Math.abs(h.pos - datos._pos) < 140).sort((a, b) => lejos(a) - lejos(b))[0];
    const conPalabra = /(?:hora[^0-9\n]{0,25}|a las\s*)([01]?\d|2[0-3])\s?[:.h]\s?([0-5]\d)/.exec(sinFechas);
    if (cerca) datos.proximaHora = cerca.h; else if (conPalabra) datos.proximaHora = conPalabra[1].padStart(2, '0') + ':' + conPalabra[2];
  }
  delete datos._pos;
  if (!datos.proxima) { const r = /revision\s+en\s+(\d{1,2}|un|una|dos|tres|seis)\s+(mes|meses|semana|semanas|ano|anos)/.exec(t); if (r) datos.proximaTexto = r[0]; }
  const pasadas = fechas.filter(f => f.iso <= hoy && f.iso !== datos.proxima && !/(nacimiento|f\.?\s?nac)[^\n\d]{0,25}(?:\n[ \t]*)?$/.test(t.slice(Math.max(0, f.pos - 45), f.pos)));
  if (pasadas.length) datos.fecha = pasadas.map(f => f.iso).sort().pop();
  datos.especialidad = ESPECIALIDADES.find(e => t.includes(sinTildes(e))) || '';
  datos.tipo = (TIPOS.find(([, re]) => re.test(contextoCita)) || [''])[0];
  datos.medico = medicoEn(texto) || '';
  datos.centro = centroEn(texto);
  return datos;
}

/* Preguntas en lenguaje sencillo, respondidas con lo que hay en el móvil. */
const VACIAS = new Set('cuando fue mi mis la el los las de del al ultima ultimo ultimas proxima proximo me toca tengo que cual donde esta hay en un una por para con y o a revision revisiones cita citas fecha fechas documento documentos informe informes ver hice fui era es'.split(' '));
function responder(pregunta, docs) {
  const q = sinTildes(pregunta).replace(/[¿?¡!.,]/g, ' ');
  const futuro = /(proxim|toca|siguiente|pendiente|tengo cita|cuando tengo)/.test(q);
  const terminos = q.split(/\s+/).filter(w => w.length >= 3 && !VACIAS.has(w)).map(w => w.replace(/(ias|ia|os|as|es|s)$/, ''));
  const pajar = d => sinTildes([d.titulo, d.nota, d.carpeta, d.datos?.especialidad, d.datos?.tipo, d.datos?.medico, d.datos?.centro, d.cita?.lugar, d.texto].join(' '));
  let cand = docs.filter(d => !terminos.length || terminos.some(w => pajar(d).includes(w)));
  if (!cand.length) return { texto: 'No encuentro ningún documento que hable de eso.', docs: [] };
  const hoy = new Date().toLocaleDateString('sv-SE');
  if (futuro) {
    const prox = cand.map(d => ({ d, f: d.cita?.fecha || d.datos?.proxima, h: d.cita ? d.cita.hora : d.datos?.proximaHora })).filter(x => x.f && x.f >= hoy).sort((a, b) => a.f.localeCompare(b.f));
    if (prox.length) return { texto: `Lo próximo es el ${fechaBonita(prox[0].f)}${prox[0].h ? ' a las ' + prox[0].h : ''}: «${prox[0].d.titulo}».`, docs: prox.map(x => x.d) };
    return { texto: 'No veo ninguna fecha futura en esos documentos.', docs: cand };
  }
  const fecha = d => d.datos?.fecha || d.fecha || '';
  cand = cand.sort((a, b) => fecha(b).localeCompare(fecha(a)));
  const u = cand[0];
  return { texto: `Lo último es del ${fechaBonita(fecha(u))}: «${u.titulo}»${u.datos?.especialidad ? ' (' + u.datos.especialidad + ')' : ''}.${cand.length > 1 ? ` Hay ${cand.length} documentos relacionados.` : ''}`, docs: cand };
}
