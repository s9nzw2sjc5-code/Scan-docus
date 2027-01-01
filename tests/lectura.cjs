// Datos ficticios, sin documentos privados. Pruebas de extracción y control de cada página.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context={window:{},console};vm.createContext(context);
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'..','extraer.js'),'utf8')+';this.X=extraerDatos;this.P=leerPaginasPdf;this.L=Lector;this.S=textoDigitalUtil',context);
const h='2027-01-01';
for(const [texto,fecha,hora] of [
 ['Citación\nFecha de nacimiento:\n04/02/2027\nFecha de cita:\n05/02/2027\nHora: 10:30','2027-02-05','10:30'],
 ['Cita: 25 ene. 28 a las 9:15','2028-01-25','09:15'],
 ['Cita: 12 /  01 / 2027 Hora: 08:50','2027-01-12','08:50'],
 ['Póliza de seguro\nVencimiento\n05/02/2027 12:30',undefined,undefined],
 ['INFORME\nSin cita previa\nPróxima dispensación\n07/01/2027\nHora 09:00',undefined,undefined],
 ['Cita 5 de febrero de 2027\nHora de llegada: 08:10\nHora de consulta: 08:45','2027-02-05','08:45'],
 ['Fecha de solicitud:\n01/02/2027\nPróxima cita: 15/02/2027 a las 09:00','2027-02-15','09:00'],
]) { const d=context.X(texto,h); assert.equal(d.proxima,fecha,texto); assert.equal(d.proximaHora,hora,texto); }
(async()=>{
 const digital='Documento de prueba con texto electrónico completamente legible sin ningún dato personal.';
 const datos=[digital,'Página 2',digital,'Aviso de prueba con mucha información digital pero también con una imagen grande.',digital,digital,''];
 const render=[],ocr=[],limpias=[];
 const pdf={numPages:datos.length,getPage:async i=>({i,getTextContent:async()=>({items:[{str:datos[i-1],hasEOL:true}]}),cleanup:()=>limpias.push(i)})};
 const r=await context.P(pdf,{
  renderizar:async(p,mini)=>{render.push(p.i);return {canvas:{i:p.i,width:200,height:200},miniatura:mini?'miniatura':null}},
  reconocer:async c=>{ocr.push(c.i);return c.i===2?{texto:'Resultado escaneado, cita 18/02/2027 a las 17:20. Documento ficticio.',confianza:95}:c.i===4?{texto:datos[3]+' Texto escaneado adicional importante, con varias palabras y contenido nuevo que no existía en el encabezado.',confianza:91}:{texto:'',confianza:0}},
  tieneImagen:async p=>p.i===4
 });
 assert.deepEqual(render,[1,2,4,7]); assert.deepEqual(ocr,[2,4,7]); assert.deepEqual(limpias,[1,2,3,4,5,6,7]);
 assert.equal(r.leidas,7);assert.equal(r.total,7);assert.ok(r.texto.includes('18/02/2027'));assert.ok(r.texto.includes('Texto escaneado adicional'));assert.ok(!r.texto.includes('Página 2'));assert.equal(r.miniatura,'miniatura');assert.equal(JSON.stringify(r.dudosas),'[7]');
 const largo=await context.P({numPages:61,getPage:async i=>({getTextContent:async()=>({items:[{str:digital+' '+i}]}),cleanup(){}})}, {renderizar:async()=>({canvas:{}}),reconocer:async()=>({texto:'',confianza:0})});
 assert.equal(largo.leidas,60);assert.equal(largo.total,61);assert.ok(largo.texto.includes(' 60'));assert.ok(!largo.texto.includes(' 61'));
 const broken=await context.P({numPages:2,getPage:async i=>{if(i===1)throw Error('fixture');return {getTextContent:async()=>({items:[{str:digital}]})}}},{renderizar:async()=>({canvas:{}}),reconocer:async()=>({texto:'',confianza:0})});assert.equal(JSON.stringify(broken.dudosas),'[1]');assert.ok(broken.texto.includes(digital));
 // La cola no permite llamar simultáneamente al mismo trabajador.
 const calls=[];let active=0,peak=0;context.L.worker={recognize:async c=>{peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,5));calls.push(c.i);active--;return {data:{text:'Texto ficticio',confidence:95}}}};
 await Promise.all([context.L.leer({i:1}),context.L.leer({i:2})]);assert.equal(peak,1);assert.deepEqual(calls,[1,2]);
 console.log('Pruebas de lectura: fechas, PDF digital/mixto/escaneado, 7+ páginas, límite, fallo parcial y serialización: OK');
})().catch(e=>{console.error(e);process.exit(1)});
