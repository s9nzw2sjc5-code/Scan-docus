'use strict';
/* Herramientas de imagen: detectar el papel, enderezar, filtro de documento, PDF y avisos de calendario. */
/* Detección del papel. Prueba dos pistas y se queda con la que forma el rectángulo más limpio:
   1) la zona más clara (papel blanco sobre mesa oscura);
   2) lo que se distingue del color de los bordes de la foto (papel sobre mesa clara o con dibujo).
   Las esquinas salen de la envolvente convexa, así funciona aunque el papel esté girado. Si duda, devuelve null. */
function detectarPapel(src) {
  const W = 200, k = W / src.width, H = Math.round(src.height * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, n = W * H, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  const candidatos = [];
  // Pista 1: Otsu sobre la luminosidad
  const hist = new Array(256).fill(0); for (let i = 0; i < n; i++) hist[L[i] | 0]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, mejor = 0, umbral = 128;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hist[t]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > mejor) { mejor = v; umbral = t; } }
  candidatos.push(mascaraA(i => L[i] > umbral));
  // Pista 2: distancia al color del fondo (media de una franja en el borde de la foto)
  let r = 0, g = 0, bl = 0, m = 0; const f = Math.max(3, W * 0.03 | 0);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) if (xx < f || y < f || y >= H - f || xx >= W - f) { const i = (y * W + xx) * 4; r += d[i]; g += d[i + 1]; bl += d[i + 2]; m++; }
  r /= m; g /= m; bl /= m;
  const dist = new Float32Array(n); const dh = new Array(442).fill(0);
  for (let i = 0; i < n; i++) { const v = Math.hypot(d[i * 4] - r, d[i * 4 + 1] - g, d[i * 4 + 2] - bl); dist[i] = v; dh[v | 0]++; }
  // umbral de Otsu sobre la distancia
  let s2 = 0; for (let i = 0; i < 442; i++) s2 += i * dh[i];
  let sb2 = 0, wb2 = 0, mej2 = 0, u2 = 30;
  for (let t = 0; t < 442; t++) { wb2 += dh[t]; if (!wb2) continue; const wf = n - wb2; if (!wf) break; sb2 += t * dh[t]; const v = wb2 * wf * (sb2 / wb2 - (s2 - sb2) / wf) ** 2; if (v > mej2) { mej2 = v; u2 = t; } }
  candidatos.push(mascaraA(i => dist[i] > Math.max(18, u2)));

  function mascaraA(fn) { const mk = new Uint8Array(n); for (let i = 0; i < n; i++) mk[i] = fn(i) ? 1 : 0; return mk; }
  // Bordes (Sobel sobre la imagen suavizada)
  const S = suavizar(suavizar(L, W, H), W, H), M = new Float32Array(n);
  for (let y = 1; y < H - 1; y++) for (let xx = 1; xx < W - 1; xx++) { const i = y * W + xx;
    const gx = S[i - W + 1] + 2 * S[i + 1] + S[i + W + 1] - S[i - W - 1] - 2 * S[i - 1] - S[i + W - 1];
    const gy = S[i + W - 1] + 2 * S[i + W] + S[i + W + 1] - S[i - W - 1] - 2 * S[i - W] - S[i - W + 1]; M[i] = Math.hypot(gx, gy); }
  const orden = Float32Array.from(M).sort(), T = Math.max(25, orden[Math.floor(n * 0.9)]);
  const quads = [];
  for (const mk of candidatos) {
    const comp = mayorComponente(mk, W, H); if (!comp || comp.length < n * 0.12 || comp.length > n * 0.985) continue;
    const q = cuadrilatero(comp, W); if (q) quads.push(q);
  }
  quads.push(...cuadrilaterosHough(M, W, H, T));
  // Se queda con el cuadrilátero cuyo contorno coincide mejor con bordes reales; a igualdad, el más grande.
  let elegido = null;
  for (const q of quads) {
    if (!convexo(q)) continue;
    const a = areaPol(q) / n; if (a < 0.15 || a > 1.02) continue;
    const apoyo = apoyoBorde(q, M, W, H, T); if (apoyo < 0.45) continue;
    const nota = apoyo + 0.25 * a;
    if (!elegido || nota > elegido.nota) elegido = { q, nota };
  }
  return elegido ? elegido.q.map(([px, py]) => [Math.min(src.width, Math.max(0, (px + 0.5) / k)), Math.min(src.height, Math.max(0, (py + 0.5) / k))]) : null;
}
function suavizar(A, W, H) { const o = new Float32Array(A.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && xx >= 0 && yy < H && xx < W) { s += A[yy * W + xx]; k++; } } o[y * W + x] = s / k; }
  return o; }
function convexo(q) { let sg = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4]; const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(cr) < 1e-6) return false; const s2 = Math.sign(cr); if (sg && s2 !== sg) return false; sg = s2; } return true; }
// Fracción del contorno que cae sobre un borde marcado de la foto.
function apoyoBorde(q, M, W, H, T) {
  let hits = 0, tot = 0;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), pasos = Math.max(10, len | 0);
    for (let s = 0; s < pasos; s++) { const t = (s + 0.5) / pasos, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; tot++;
      let m = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = Math.round(x) + dx, yy = Math.round(y) + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && M[yy * W + xx] > m) m = M[yy * W + xx]; }
      if (m >= T) hits++; } }
  return hits / tot;
}
// Rectas de la foto (transformada de Hough) combinadas de 4 en 4 en dos parejas casi paralelas.
function cuadrilaterosHough(M, W, H, T) {
  const NT = 180, diag = Math.ceil(Math.hypot(W, H)), NR = 2 * diag + 1, acc = new Float32Array(NT * NR);
  const cs = [], sn = []; for (let t = 0; t < NT; t++) { cs.push(Math.cos(t * Math.PI / NT)); sn.push(Math.sin(t * Math.PI / NT)); }
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const m = M[y * W + x]; if (m < T) continue;
    for (let t = 0; t < NT; t++) acc[t * NR + Math.round(x * cs[t] + y * sn[t]) + diag] += 1; }
  const picos = [];
  for (let k = 0; k < 18; k++) {
    let best = 0, bi = -1; for (let i = 0; i < acc.length; i++) if (acc[i] > best) { best = acc[i]; bi = i; }
    if (bi < 0 || best < Math.min(W, H) * 0.25) break;
    const t = (bi / NR) | 0, r = (bi % NR) - diag; picos.push({ t, r });
    for (let dt = -10; dt <= 10; dt++) for (let dr = -8; dr <= 8; dr++) { let tt = t + dt, rr = r + dr; if (tt < 0) { tt += NT; rr = -rr; } if (tt >= NT) { tt -= NT; rr = -rr; } const j = tt * NR + rr + diag; if (j >= 0 && j < acc.length) acc[j] = 0; }
  }
  const ang = (a, b) => { const d = Math.abs(a.t - b.t) % NT; return Math.min(d, NT - d); };
  const corte = (a, b) => { const det = cs[a.t] * sn[b.t] - sn[a.t] * cs[b.t]; if (Math.abs(det) < 1e-6) return null; return [(a.r * sn[b.t] - sn[a.t] * b.r) / det, (cs[a.t] * b.r - a.r * cs[b.t]) / det]; };
  const out = [], P = picos.length;
  for (let a = 0; a < P; a++) for (let b = a + 1; b < P; b++) { if (ang(picos[a], picos[b]) > 25) continue;
    for (let c = 0; c < P; c++) for (let d = c + 1; d < P; d++) { if (c === a || c === b || d === a || d === b) continue; if (ang(picos[c], picos[d]) > 25) continue;
      if (Math.min(ang(picos[a], picos[c]), ang(picos[b], picos[d])) < 55) continue;
      const q = [corte(picos[a], picos[c]), corte(picos[c], picos[b]), corte(picos[b], picos[d]), corte(picos[d], picos[a])];
      if (q.some(p => !p || p[0] < -W * 0.05 || p[1] < -H * 0.05 || p[0] > W * 1.05 || p[1] > H * 1.05)) continue;
      out.push(ordenar(q)); } }
  return out;
}
function ordenar(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  q = q.slice().sort((u, v) => Math.atan2(u[1] - cy, u[0] - cx) - Math.atan2(v[1] - cy, v[0] - cx));
  let i0 = 0; q.forEach((p, i) => { if (p[0] + p[1] < q[i0][0] + q[i0][1]) i0 = i; });
  return [0, 1, 2, 3].map(i => q[(i0 + i) % 4]);
}
function mayorComponente(mk, W, H) {
  const vis = new Uint8Array(W * H); let best = null;
  for (let s = 0; s < W * H; s++) {
    if (vis[s] || !mk[s]) continue;
    const pila = [s], comp = []; vis[s] = 1;
    while (pila.length) { const p = pila.pop(); comp.push(p); const px = p % W, py = (p / W) | 0;
      if (px > 0 && !vis[p - 1] && mk[p - 1]) { vis[p - 1] = 1; pila.push(p - 1); }
      if (px < W - 1 && !vis[p + 1] && mk[p + 1]) { vis[p + 1] = 1; pila.push(p + 1); }
      if (py > 0 && !vis[p - W] && mk[p - W]) { vis[p - W] = 1; pila.push(p - W); }
      if (py < H - 1 && !vis[p + W] && mk[p + W]) { vis[p + W] = 1; pila.push(p + W); } }
    if (!best || comp.length > best.length) best = comp;
  }
  // rellena agujeros (texto oscuro dentro del papel): cuenta el área por filas entre el primer y último píxel
  return best;
}
function areaPol(q) { return Math.abs(q.reduce((s, p, i) => { const nx = q[(i + 1) % q.length]; return s + p[0] * nx[1] - nx[0] * p[1]; }, 0)) / 2; }
function cuadrilatero(comp, W) {
  // puntos de borde por filas (extremos izquierdo y derecho), su envolvente convexa y los 4 vértices de mayor área
  const filas = new Map();
  for (const p of comp) { const x = p % W, y = (p / W) | 0, f = filas.get(y); if (!f) filas.set(y, [x, x]); else { if (x < f[0]) f[0] = x; if (x > f[1]) f[1] = x; } }
  const pts = []; for (const [y, [a, b]] of filas) { pts.push([a, y]); pts.push([b + 1, y]); }
  const h = envolvente(pts); if (h.length < 4) return null;
  // vértices: el par más alejado (diagonal) y el punto más lejano a cada lado
  let A = 0, B = 0, dmax = -1;
  for (let i = 0; i < h.length; i++) for (let j = i + 1; j < h.length; j++) { const dd = (h[i][0] - h[j][0]) ** 2 + (h[i][1] - h[j][1]) ** 2; if (dd > dmax) { dmax = dd; A = i; B = j; } }
  const pa = h[A], pb = h[B], lado = p => (pb[0] - pa[0]) * (p[1] - pa[1]) - (pb[1] - pa[1]) * (p[0] - pa[0]);
  let C = null, D = null, cmax = 0, dmin = 0;
  for (const p of h) { const v = lado(p); if (v > cmax) { cmax = v; C = p; } if (v < dmin) { dmin = v; D = p; } }
  if (!C || !D) return null;
  // ordena: arriba-izquierda, arriba-derecha, abajo-derecha, abajo-izquierda
  const q = [pa, C, pb, D], cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  q.sort((u, v) => Math.atan2(u[1] - cy, u[0] - cx) - Math.atan2(v[1] - cy, v[0] - cx)); // en sentido horario (y hacia abajo)
  let i0 = 0; q.forEach((p, i) => { if (p[0] + p[1] < q[i0][0] + q[i0][1]) i0 = i; });
  return [0, 1, 2, 3].map(i => q[(i0 + i) % 4]);
}
function envolvente(P) {
  P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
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

/* Filtro «documento»: quita sombras dividiendo cada canal por el fondo del papel (así el papel queda blanco
   y se conservan la tinta azul, sellos y logotipos), y oscurece un poco el texto. */
function fondoPapel(ch, W, H, B) {
  const bw = Math.ceil(W / B), bh = Math.ceil(H / B); let f = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const vals = [];
    for (let y = by * B; y < Math.min(H, by * B + B); y += 2) for (let xx = bx * B; xx < Math.min(W, bx * B + B); xx += 2) vals.push(ch[y * W + xx]);
    vals.sort((a, b) => a - b); f[by * bw + bx] = vals[Math.floor(vals.length * 0.9)] || 255;
  }
  const f2 = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { let s = 0, k = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = by + dy, xx = bx + dx; if (yy >= 0 && xx >= 0 && yy < bh && xx < bw) { s += f[yy * bw + xx]; k++; } }
    f2[by * bw + bx] = s / k; }
  return { f: f2, bw, bh };
}
function filtroDocumento(src) {
  const W = src.width, H = src.height, n = W * H;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0);
  const id = x.getImageData(0, 0, W, H), d = id.data;
  const B = Math.max(16, Math.round(Math.max(W, H) / 90));
  for (let ch = 0; ch < 3; ch++) {
    const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = d[i * 4 + ch];
    const { f, bw, bh } = fondoPapel(v, W, H, B);
    for (let y = 0; y < H; y++) {
      const fy = Math.min(bh - 1.001, Math.max(0, (y + 0.5) / B - 0.5)), y0 = fy | 0, ty = fy - y0, y1 = Math.min(bh - 1, y0 + 1);
      for (let xx = 0; xx < W; xx++) {
        const fx = Math.min(bw - 1.001, Math.max(0, (xx + 0.5) / B - 0.5)), x0 = fx | 0, tx = fx - x0, x1 = Math.min(bw - 1, x0 + 1);
        const bg = (f[y0 * bw + x0] * (1 - tx) + f[y0 * bw + x1] * tx) * (1 - ty) + (f[y1 * bw + x0] * (1 - tx) + f[y1 * bw + x1] * tx) * ty;
        let t = v[y * W + xx] / Math.max(25, bg) / 0.93; t = t > 1 ? 1 : t; // papel algo gris -> blanco
        d[(y * W + xx) * 4 + ch] = 255 * Math.pow(t, 1.5);
      }
    }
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
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) < 175 ? 0 : 255; d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(id, 0, 0); return c;
}
