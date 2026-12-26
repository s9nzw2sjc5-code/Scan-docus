# Papeles (Scan Docus)

Escáner de documentos para el iPhone: cámara o fotos → recorte con 4 esquinas → enderezado, sin sombras y nítido → carpetas (Trabajo, Salud, Casa, Citas médicas) → PDF para compartir, avisos de citas y lectura del texto para preguntar fechas.

**Privacidad:** este repositorio solo contiene el código. Los documentos se guardan cifrados (AES-256-GCM, clave protegida con PIN) en el propio móvil y, si se activa, como copia cifrada en Google Drive. El texto se lee en el móvil (Tesseract y pdf.js incluidos aquí); la app no hace peticiones a terceros salvo a Google cuando se conecta Drive. Al conectarlo, las citas pasan sin cifrar a un calendario «Papeles» de Google solo como «Cita médica», con el día y la hora.

Licencias de terceros: `ocr/LICENSE.md` (Tesseract.js, Apache 2.0) y `pdf/LICENSE` (pdf.js, Apache 2.0).
