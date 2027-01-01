# Papeles (Scan Docus)

Escáner de documentos para el iPhone: cámara o fotos → recorte con 4 esquinas → enderezado, sin sombras y nítido → carpetas (Trabajo, Salud, Casa, Citas médicas) → PDF para compartir, avisos de citas y lectura del texto para preguntar fechas.

**Privacidad:** este repositorio solo contiene el código. Los documentos se guardan cifrados (AES-256-GCM, clave protegida con PIN) en el propio móvil y, si se activa, como copia cifrada en Google Drive. El texto se lee en el móvil (Tesseract y pdf.js incluidos aquí); la app no hace peticiones a terceros salvo a Google cuando se conecta Drive. Al conectarlo, las citas pasan sin cifrar a un calendario «Papeles» de Google solo como «Cita médica», con el día y la hora.

Licencias de terceros: `ocr/LICENSE.md` (Tesseract.js, Apache 2.0) y `pdf/LICENSE` (pdf.js, Apache 2.0).

## Lectura de documentos (v14)
La lectura intenta cada página de un PDF (incluidos escaneos y páginas mixtas), no suma la capa digital al OCR duplicado y procesa de una en una. Si hay una lectura dudosa se muestra aviso; se puede volver a leer desde el documento. Los datos se mantienen cifrados y las correcciones manuales y citas ya guardadas se conservan. Límite de protección de memoria: 60 páginas, 250.000 caracteres y PDF de 80 MB para OCR (el archivo original se guarda); se indica lectura parcial o error. No se hacen peticiones OCR externas.
