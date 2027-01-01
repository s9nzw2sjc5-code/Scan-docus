// Lee PDF real mixto con el motor OCR español incluido, sin cuentas reales ni tráfico externo.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const pw=require('playwright'),browserType=pw[process.env.PAPELES_BROWSER || 'chromium'];
const root=path.join(__dirname,'..');
const tipos={html:'text/html',js:'text/javascript',mjs:'text/javascript',png:'image/png',gz:'application/octet-stream',webmanifest:'application/manifest+json'};
const srv=http.createServer((q,r)=>{
 let p=decodeURIComponent(q.url.split('?')[0]).replace(/^\/Scan-docus\//,'')||'index.html';
 try{const b=fs.readFileSync(path.join(root,p));r.writeHead(200,{'content-type':tipos[p.split('.').pop()]||'application/octet-stream'});r.end(b);}catch(e){r.writeHead(404);r.end();}
});
// PDF real: seis páginas con texto vectorial y una séptima imagen escaneada ficticia.
function mixto(jpeg,w,h){
 const partes=[],offsets=[];let pos=0;
 const add=v=>{const b=Buffer.isBuffer(v)?v:Buffer.from(v,'latin1');partes.push(b);pos+=b.length};
 const obj=(n,fn)=>{offsets[n]=pos;add(n+' 0 obj\n');fn();add('\nendobj\n')};
 add('%PDF-1.4\n');
 let kids=[];for(let i=0;i<7;i++)kids.push((4+2*i)+' 0 R');
 obj(1,()=>add('<< /Type /Catalog /Pages 2 0 R >>'));obj(2,()=>add('<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count 7 >>'));obj(3,()=>add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'));
 for(let i=0;i<7;i++){
  const n=4+2*i,isScan=i===6;
  obj(n,()=>add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources '+(isScan?'<< /XObject << /Im 18 0 R >> >>':'<< /Font << /F1 3 0 R >> >>')+' /Contents '+(n+1)+' 0 R >>'));
  const cont=isScan?'q 595 0 0 842 0 0 cm /Im Do Q':'BT /F1 18 Tf 40 780 Td (Documento digital ficticio para probar lectura. Pagina '+(i+1)+'.) Tj ET';
  obj(n+1,()=>{add('<< /Length '+Buffer.byteLength(cont,'latin1')+' >>\nstream\n');add(cont);add('\nendstream')});
 }
 obj(18,()=>{add('<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');add(jpeg);add('\nendstream')});
 const xref=pos;add('xref\n0 19\n0000000000 65535 f \n');
 for(let i=1;i<=18;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
 add('trailer\n<< /Size 19 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');return Buffer.concat(partes);
}
(async()=>{
 await new Promise(r=>srv.listen(0,r));const nav=await browserType.launch();try{
  const c=await nav.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
  const external=[];c.on('request',r=>{if(/^https?:\/\//.test(r.url())&&!r.url().startsWith('http://localhost:'))external.push(r.url())});
  await c.route('https://**/*',r=>r.abort());
  const p=await c.newPage();p.on('dialog',d=>d.accept());p.on('pageerror',e=>console.log('pageerror',e.message));
  await p.goto('http://localhost:'+srv.address().port+'/Scan-docus/');
  await p.fill('#pin1','482915');await p.fill('#pin2','482915');await p.click('#pinCrear');await p.waitForSelector('#claveTexto');await p.check('#claveOk');await p.click('#claveHecho');await p.waitForSelector('#lista .vacio');
  const im=await p.evaluate(()=>{
   const c=document.createElement('canvas');c.width=1200;c.height=1700;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='44px Arial';
   ['DOCUMENTO FICTICIO','ANEXO DE PRUEBA','Fecha cita: 15/02/2027','Hora: 10:45','Especialidad: Traumatología','Hospital de Ejemplo','No es un documento real.'].forEach((t,i)=>g.fillText(t,80,150+i*90));
   return {b:c.toDataURL('image/jpeg',.94).split(',')[1],w:c.width,h:c.height};
  });
  const pdf=mixto(Buffer.from(im.b,'base64'),im.w,im.h);
  await p.setInputFiles('#fArchivo',{name:'ejemplo-mixto.pdf',mimeType:'application/pdf',buffer:pdf});await p.waitForSelector('#pNuevo.on');await p.click('#nGuardar');await p.waitForSelector('#pVer.on');
  await p.waitForFunction(()=>!leyendo && docs[0]?.lectura?.estado && docs[0].lectura.estado!=='pendiente',null,{timeout:240000});
  const d=await p.evaluate(()=>({texto:docs[0].texto,datos:docs[0].datos,lectura:docs[0].lectura,n:docs[0].nPag}));
  assert.equal(d.lectura.leidas,7,JSON.stringify(d));assert.ok(/ANEXO DE PRUEBA/i.test(d.texto),JSON.stringify(d));assert.ok(d.texto.includes('15/02/2027'));assert.equal(d.datos.proxima,'2027-02-15');assert.equal(d.datos.proximaHora,'10:45');
  assert.equal((d.texto.match(/Pagina 1\./g)||[]).length,1);assert.deepEqual(external,[]);
  console.log('PDF real mixto de 7 páginas: séptima escaneada leída y fecha/hora recuperadas; sin peticiones externas.');
  // Una imagen girada se prueba con el motor español real.
  const roto=await p.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=900;c.height=1200;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='42px Arial';
    ['CITACION DE PRUEBA','Fecha cita: 20/02/2027','Hora: 09:30','Documento ficticio'].forEach((t,i)=>g.fillText(t,45,130+i*90));
    return await Lector.leer(girar90(c));
  });
  assert.match(roto.texto,/20\/02\/2027/);assert.match(roto.texto,/09:30/);console.log('Imagen girada: fecha y hora recuperadas por OCR local.');
 }finally{await nav.close();srv.close();}
})().catch(e=>{console.error(e);process.exit(1)});
