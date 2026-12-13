'use strict';
/* Herramientas de imagen: detectar el papel, enderezar, filtro de documento, PDF y avisos de calendario. */
/* Detección sencilla del papel: busca la zona clara más grande (papel sobre mesa). Si duda, devuelve null. */
function detectarPapel(src) {
  const W = 160, k = W / src.width, H = Math.round(src.height * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < W * H; i++) { const v = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) | 0; L[i] = v; hist[v]++; }
  // umbral de Otsu
  let sum = 0, total = W * H; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, mejor = 0, umbral = 128;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > mejor) { mejor = v; umbral = t; } }
  // componente clara más grande que toca el centro
  const vis = new Uint8Array(W * H); let best = null;
  for (let s = 0; s < W * H; s++) {
    if (vis[s] || L[s] <= umbral) continue;
    const pila = [s], comp = []; vis[s] = 1;
    while (pila.length) { const p = pila.pop(); comp.push(p); const px = p % W, py = (p / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = px + dx, ny = py + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (!vis[n] && L[n] > umbral) { vis[n] = 1; pila.push(n); } } }
    if (!best || comp.length > best.length) best = comp;
  }
  if (!best || best.length < W * H * 0.15 || best.length > W * H * 0.97) return null;
  // esquinas: extremos de x+y y x-y
  let tl, tr, br, bl, a = Infinity, b = -Infinity, c2 = -Infinity, e = Infinity;
  for (const p of best) { const px = p % W, py = (p / W) | 0, s1 = px + py, s2 = px - py;
    if (s1 < a) { a = s1; tl = [px, py]; } if (s1 > b) { b = s1; br = [px, py]; }
    if (s2 > c2) { c2 = s2; tr = [px, py]; } if (s2 < e) { e = s2; bl = [px, py]; } }
  const q = [tl, tr, br, bl].map(([px, py]) => [px / k, py / k]);
  const area = Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  if (area < src.width * src.height * 0.12) return null;
  return q;
}

/* Corrige la perspectiva: lleva el cuadrilátero a un rectángulo. */
function enderezar(src, q) {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, 2000 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
  const H = homografia([[0, 0], [w, 0], [w, h], [0, h]], q);
  const sctx = src.getContext('2d', { willReadFrequently: true });
  const sd = sctx.getImageData(0, 0, src.width, src.height).data, SW = src.width, SH = src.height;
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const octx = out.getContext('2d'); const od = octx.createImageData(w, h); const o = od.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z = H[6] * x + H[7] * y + 1, sx = (H[0] * x + H[1] * y + H[2]) / z, sy = (H[3] * x + H[4] * y + H[5]) / z;
    const x0 = Math.max(0, Math.min(SW - 2, sx | 0)), y0 = Math.max(0, Math.min(SH - 2, sy | 0)), fx = Math.min(1, Math.max(0, sx - x0)), fy = Math.min(1, Math.max(0, sy - y0));
    const i00 = (y0 * SW + x0) * 4, i10 = i00 + 4, i01 = i00 + SW * 4, i11 = i01 + 4, oi = (y * w + x) * 4;
    for (let ch = 0; ch < 3; ch++) o[oi + ch] = (sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx) * (1 - fy) + (sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx) * fy;
    o[oi + 3] = 255;
  }
  octx.putImageData(od, 0, 0);
  return out;
}
function homografia(de, a) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) { const [x, y] = de[i], [u, v] = a[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v); }
  for (let c = 0; c < 8; c++) { // Gauss
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
  }
  return B.map((b, i) => b / A[i][i]);
}

/* Filtro «documento»: quita sombras (divide por el fondo del papel), blanquea el fondo y oscurece el texto. */
function filtroDocumento(src) {
  const W = src.width, H = src.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0);
  const id = x.getImageData(0, 0, W, H), d = id.data, n = W * H, g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  // 1) fondo del papel: el valor más claro de cada bloque (el papel), suavizado
  const B = Math.max(16, Math.round(Math.max(W, H) / 90)), bw = Math.ceil(W / B), bh = Math.ceil(H / B);
  let fondo = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const vals = [];
    for (let y = by * B; y < Math.min(H, by * B + B); y += 2) for (let xx = bx * B; xx < Math.min(W, bx * B + B); xx += 2) vals.push(g[y * W + xx]);
    vals.sort((a, b) => a - b); fondo[by * bw + bx] = vals[Math.floor(vals.length * 0.9)] || 255;
  }
  for (let pasada = 0; pasada < 1; pasada++) { // suavizado 3x3
    const f2 = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { let s = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = by + dy, xx = bx + dx; if (yy >= 0 && xx >= 0 && yy < bh && xx < bw) { s += fondo[yy * bw + xx]; k++; } }
      f2[by * bw + bx] = s / k; }
    fondo = f2;
  }
  // 2) normalizar cada píxel por su fondo (interpolado) y aplicar contraste
  const norm = new Float32Array(n), hist = new Uint32Array(256);
  for (let y = 0; y < H; y++) {
    const fy = Math.min(bh - 1.001, Math.max(0, (y + 0.5) / B - 0.5)), y0 = fy | 0, ty = fy - y0, y1 = Math.min(bh - 1, y0 + 1);
    for (let xx = 0; xx < W; xx++) {
      const fx = Math.min(bw - 1.001, Math.max(0, (xx + 0.5) / B - 0.5)), x0 = fx | 0, tx = fx - x0, x1 = Math.min(bw - 1, x0 + 1);
      const bg = (fondo[y0 * bw + x0] * (1 - tx) + fondo[y0 * bw + x1] * tx) * (1 - ty) + (fondo[y1 * bw + x0] * (1 - tx) + fondo[y1 * bw + x1] * tx) * ty;
      const v = Math.min(255, g[y * W + xx] / Math.max(30, bg) * 255); norm[y * W + xx] = v; hist[v | 0]++;
    }
  }
  let acc = 0, lo = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * 0.01) { lo = i; break; } }
  lo = Math.min(lo, 150);
  const blanco = 235; // a partir de aquí, papel blanco puro
  for (let i = 0; i < n; i++) {
    let t = (norm[i] - lo) / (blanco - lo); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const v = 255 * Math.pow(t, 1.6);
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
  }
  x.putImageData(id, 0, 0); return c;
}

/* ---------- PDF (JPEG por página, tamaño A4 de ancho) ---------- */
async function crearPdf(paginas) {
  const enc = new TextEncoder(), partes = [], offsets = []; let pos = 0;
  const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); pos += b.length; };
  const obj = (n, cuerpo) => { offsets[n] = pos; add(`${n} 0 obj\n`); cuerpo(); add('\nendobj\n'); };
  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = paginas.length, kids = [];
  for (let i = 0; i < n; i++) kids.push(`${3 + i * 3} 0 R`);
  obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => add(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`));
  for (let i = 0; i < n; i++) {
    const p = paginas[i], jpg = new Uint8Array(await p.blob.arrayBuffer());
    const W = 595.28, H = +(W * p.h / p.w).toFixed(2), base = 3 + i * 3;
    const cont = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(base, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${base + 2} 0 R >> >> /Contents ${base + 1} 0 R >>`));
    obj(base + 1, () => { add(`<< /Length ${cont.length} >>\nstream\n${cont}\nendstream`); });
    obj(base + 2, () => { add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); add(jpg); add('\nendstream'); });
  }
  const total = 3 + n * 3, xref = pos;
  let t = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) t += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  add(t + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(partes, { type: 'application/pdf' });
}

/* ---------- Recordatorios de cita ---------- */
function citaFechas(d) {
  const ini = new Date(`${d.cita.fecha}T${d.cita.hora || '09:00'}:00`); // hora local del móvil
  return { ini, fin: new Date(ini.getTime() + 60 * 60000) };
}
const utc = dt => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
function textoIcs(d) {
  const { ini, fin } = citaFechas(d);
  const limpia = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const alarmas = (d.cita.aviso === 'both' ? ['1440', '120'] : [d.cita.aviso]).map(m =>
    `BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:${limpia('Cita: ' + d.titulo)}\r\nTRIGGER:-PT${m}M\r\nEND:VALARM\r\n`).join('');
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Papeles//ES\r\nBEGIN:VEVENT\r\nUID:${d.id}@papeles\r\nDTSTAMP:${utc(new Date())}\r\nDTSTART:${utc(ini)}\r\nDTEND:${utc(fin)}\r\nSUMMARY:${limpia('🩺 ' + d.titulo)}\r\n${d.cita.lugar ? 'LOCATION:' + limpia(d.cita.lugar) + '\r\n' : ''}${alarmas}END:VEVENT\r\nEND:VCALENDAR\r\n`;
}
function compartirIcs(d) {
  const blob = new Blob([textoIcs(d)], { type: 'text/calendar' });
  // En iPhone, abrir el .ics muestra «Añadir al calendario» con los avisos ya puestos.
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cita.ics';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function enlaceGoogle(d) {
  const { ini, fin } = citaFechas(d);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: '🩺 ' + d.titulo, dates: `${utc(ini)}/${utc(fin)}`, location: d.cita.lugar || '' });
  return 'https://calendar.google.com/calendar/render?' + p;
}


/* Blanco y negro puro (como fotocopia): menos peso y máximo contraste. */
function blancoYNegro(src) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  const id = x.getImageData(0, 0, c.width, c.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] < 170 ? 0 : 255; d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(id, 0, 0); return c;
}
