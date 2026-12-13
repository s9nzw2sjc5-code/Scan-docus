'use strict';
/* Lectura del texto (OCR) DENTRO del móvil y extracción de datos útiles. Nada sale del dispositivo. */
const Lector = {
  worker: null,
  async preparar() {
    if (this.worker) return this.worker;
    if (!window.Tesseract) await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'ocr/tesseract.min.js'; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar el lector')); document.head.appendChild(s); });
    const base = new URL('ocr/', location.href).href;
    this.worker = await Tesseract.createWorker('spa', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, workerBlobURL: false });
    return this.worker;
  },
  async leer(canvasOBlob) { const w = await this.preparar(); const r = await w.recognize(canvasOBlob); return r.data.text || ''; },
};

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12 };
const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ESPECIALIDADES = ['traumatología', 'cardiología', 'dermatología', 'ginecología', 'obstetricia', 'oftalmología', 'otorrinolaringología', 'otorrino', 'neurología', 'aparato digestivo', 'digestivo',
  'endocrinología', 'urología', 'neumología', 'reumatología', 'psiquiatría', 'psicología', 'pediatría', 'oncología', 'hematología', 'nefrología', 'alergología', 'rehabilitación', 'fisioterapia',
  'medicina del trabajo', 'vigilancia de la salud', 'medicina general', 'medicina familiar', 'atención primaria', 'urgencias', 'radiología', 'odontología', 'dentista', 'cirugía', 'análisis clínicos', 'mamografía', 'ecografía', 'resonancia'];
const TIPOS = [['citación', /citaci[oó]n|cita previa|cambio de cita|ha sido citad|su cita|datos de la cita/], ['analitica', /anal[ií]tica|hemograma|bioqu[ií]mica|an[aá]lisis cl[ií]nico/], ['informe', /informe/], ['receta', /receta|prescripci[oó]n|posolog[ií]a/],
  ['justificante', /justificante|certifica/], ['prueba de imagen', /radiograf[ií]a|resonancia|ecograf[ií]a|tac\b|mamograf[ií]a/],
  ['factura', /factura|importe total|iva\b/], ['nómina', /n[oó]mina|salario base|devengos/], ['contrato', /contrato/], ['seguro', /p[oó]liza|aseguradora|seguro/]];

function fechasEn(texto) {
  const out = [], t = sinTildes(texto);
  const re1 = /\b(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})\b/g; let m;
  while ((m = re1.exec(t))) { let [_, d, mo, a] = m; a = +a < 100 ? 2000 + +a : +a; out.push({ iso: iso(a, +mo, +d), pos: m.index }); }
  const re2 = /\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)\.?\s+(?:de\s+|del\s+)?(\d{4})\b/g;
  while ((m = re2.exec(t))) out.push({ iso: iso(+m[3], MESES[m[2]], +m[1]), pos: m.index });
  return out.filter(f => f.iso).sort((a, b) => a.pos - b.pos);
}
function iso(a, m, d) { if (a < 1950 || a > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null; return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }

function extraerDatos(texto) {
  const t = sinTildes(texto), datos = {};
  const fechas = fechasEn(texto), hoy = new Date().toISOString().slice(0, 10);
  // Próxima revisión / cita: fecha cerca de esas palabras
  const claves = /(proxima revision|proxima cita|revision|control|nueva cita|cita|citad[oa]|volver a consulta|seguimiento)/g; let m;
  while ((m = claves.exec(t))) { const f = fechas.find(f => f.pos > m.index && f.pos - m.index < 90); if (f && f.iso >= hoy) { datos.proxima = f.iso; break; } }
  if (datos.proxima) { // hora de la cita: «Hora de la cita 08:50», «a las 10:00»
    const h = /(?:hora[^0-9\n]{0,25}|a las\s*)(\d{1,2})[:.h](\d{2})/.exec(t) || /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(t);
    if (h && +h[1] < 24 && +h[2] < 60) datos.proximaHora = String(h[1]).padStart(2, '0') + ':' + h[2];
  }
  if (!datos.proxima) { const r = /revision\s+en\s+(\d{1,2}|un|una|dos|tres|seis)\s+(mes|meses|semana|semanas|ano|anos)/.exec(t); if (r) datos.proximaTexto = r[0]; }
  const pasadas = fechas.filter(f => f.iso <= hoy && f.iso !== datos.proxima);
  if (pasadas.length) datos.fecha = pasadas.map(f => f.iso).sort().pop();
  datos.especialidad = ESPECIALIDADES.find(e => t.includes(sinTildes(e))) || '';
  datos.tipo = (TIPOS.find(([, re]) => re.test(t)) || [''])[0];
  const dr = /\b([Dd][Rr][Aa]?)\.?[ \t]+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:[ \t]+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,2})/.exec(texto); if (dr) datos.medico = (dr[1].toLowerCase() === 'dra' ? 'Dra. ' : 'Dr. ') + dr[2].replace(/\s+/g, ' ').trim();
  const centro = /\b(hospital|centro de salud|cl[ií]nica|policl[ií]nica|consultorio|mutua)\s+([^\n,.\d]{3,60})/i.exec(texto); if (centro) datos.centro = (centro[1] + ' ' + centro[2]).replace(/\s+/g, ' ').trim();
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
  const hoy = new Date().toISOString().slice(0, 10);
  if (futuro) {
    const prox = cand.map(d => ({ d, f: d.cita?.fecha || d.datos?.proxima })).filter(x => x.f && x.f >= hoy).sort((a, b) => a.f.localeCompare(b.f));
    if (prox.length) return { texto: `Lo próximo es el ${fechaBonita(prox[0].f)}${prox[0].d.cita?.hora ? ' a las ' + prox[0].d.cita.hora : ''}: «${prox[0].d.titulo}».`, docs: prox.map(x => x.d) };
    return { texto: 'No veo ninguna fecha futura en esos documentos.', docs: cand };
  }
  const fecha = d => d.datos?.fecha || d.fecha || '';
  cand = cand.sort((a, b) => fecha(b).localeCompare(fecha(a)));
  const u = cand[0];
  return { texto: `Lo último es del ${fechaBonita(fecha(u))}: «${u.titulo}»${u.datos?.especialidad ? ' (' + u.datos.especialidad + ')' : ''}.${cand.length > 1 ? ` Hay ${cand.length} documentos relacionados.` : ''}`, docs: cand };
}
