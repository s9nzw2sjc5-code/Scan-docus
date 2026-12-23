// Lectura de fechas de citas. Todos los textos son INVENTADOS: no pongas aquí nada de documentos reales. Uso: node tests/fechas.cjs
const fs=require('fs'),vm=require('vm');const c={window:{},console};vm.createContext(c);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'..','extraer.js'),'utf8')+';this.X=extraerDatos',c);
const T=[
['Orden de clínica\nFecha Hora Consulta\n12/01/2027 08:50 Traumatología','2027-01-12','08:50'],
['ORDEN DE CLINICA\nFecha de emisión: 13/12/2026\nPaciente nacida 03/04/1998\nCita: martes, 12 de enero del 2027 a las 9.30 h','2027-01-12','09:30'],
['Fecha emisión 13/12/2026  Fecha cita 12/01/2027  Hora 10:15','2027-01-12','10:15'],
['Fecha solicitud: 01/12/2026\nFecha prevista\n12 ENE 2027 8:50','2027-01-12','08:50'],
['Citación\nDía: 12.01.27 Hora: 17:05 h','2027-01-12','17:05'],
['Orden clínica nº 12345\nDía 12 - 01 - 2027\nHora 09:00','2027-01-12','09:00'],
['Su cita\nLunes 12 enero 2027 16:40','2027-01-12','16:40'],
['Datos de la cita\nFecha y hora: 12/01/2027 - 08:50\nCentro: Hospital Virgen de las Nieves','2027-01-12','08:50'],
['Volante de cita\nFecha\nImpresión 13/12/2026 07:45\n12/01/2027\n11:20','2027-01-12','11:20'],
['Orden de clínica. Emitida el 13/12/2026 10:22. Próxima revisión: 12/01/2027 a las 12:00','2027-01-12','12:00'],
['CITA PREVIA\nFecha: 12 01 2027 Hora: 08:50','2027-01-12','08:50'],
['Informe\nFecha 02/12/2026\nRevisión en 3 meses',undefined,undefined],
['Cita MARTES 12-ENERO-2027 08:50','2027-01-12','08:50'],
['Informe de analítica\nFecha: 31/02/2027',undefined,undefined],
['Cita: 12/01/2027\nHora de llegada 08:35\nHora cita 08:50','2027-01-12','08:50'],
['Receta\nFecha 02/12/2026\nPróxima dispensación 12/01/2027\nPaciente: Ana',undefined,undefined],
['Orden de análisis\nFecha de caducidad 12/03/2027\nVálida hasta 12/03/2027\nCita: 12/01/2027 08:50','2027-01-12','08:50'],
['Consulta 3 Planta 2\n12/1/2027 8:50\nSe ruega acudir 10 minutos antes','2027-01-12','08:50'],
];let m=0;for(const [t,p,h] of T){const r=c.X(t,'2026-12-23');const ok=r.proxima===p&&r.proximaHora===h;if(!ok){m++;console.log('MAL',JSON.stringify(t),r.proxima,r.proximaHora)}}for(const [t,e] of [['ORDEN DE CLINICA\nFecha de emision: 1/12/2026\nHospital de Ejemplo','Hospital de Ejemplo'],['Orden de clínica Fecha 12/01/2027',''],['Clínica Inventada Fecha: 1/1/2027','Clínica Inventada'],['Centro de Salud Peligros. Consulta 3','Centro de Salud Peligros']]){const r=c.X(t,'2026-12-23').centro;if(r!==e){m++;console.log('MAL centro',t,'→',r)}}
console.log(T.length-m+'/'+T.length);process.exit(m?1:0)
