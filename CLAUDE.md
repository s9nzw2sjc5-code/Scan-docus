# Repositorio Scan-docus (app «Papeles») — reglas para Claude

- Es público: **nunca** subas documentos, fotos, textos de informes, PIN, claves de recuperación ni datos personales.
- Los datos viven cifrados en el móvil de la usuaria; no añadas analítica, rastreadores ni scripts de terceros (la CSP de `index.html` y `_headers` los bloquea a propósito).
- `GOOGLE_CLIENT_ID` en `drive.js` no es secreto, pero no lo cambies sin que ella lo pida.
- Si cambias archivos de la app, sube la versión de caché en `sw.js` (`papeles-vN`) para que el móvil se actualice.
- Prueba en local antes de subir (Playwright + Chromium en `/opt/pw-browsers/chromium`).
  `node tests/fechas.cjs` y `node tests/app.cjs` deben quedar en verde. Solo datos inventados en las pruebas.
- La web se publica desde la rama `claude/project-thread-cza3zk` (GitHub Pages).
