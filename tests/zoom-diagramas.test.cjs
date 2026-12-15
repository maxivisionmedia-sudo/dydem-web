const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../dydem-zoom.js'),'utf8');
const day=iso=>Date.parse(iso+'T00:00:00Z')/86400000;

function chart(width,level,id='timeline',first=day('2026-12-28'),pin=null){
 const storage=new Map(),input={setAttribute(){}},buttons=[{},{},{}],output={};
 const host={clientWidth:width,addEventListener(){}};
 if(pin!==null)storage.set('dydem-zoom-v1:prueba:'+id+':column',String(pin));
 const controls={dataset:{zoomControls:id},querySelectorAll:()=>buttons,querySelector:s=>s==='input'?input:output};
 const context=vm.createContext({
  currentAccount:{id:'prueba'},document:{querySelectorAll:()=>[controls],getElementById:()=>host},
  window:{innerWidth:width},storeGet:key=>storage.get(key)??null,storeSet:(key,v)=>storage.set(key,v),
  requestAnimationFrame:()=>1,planIsWorkDay:()=>true,
  weekInfo:()=>({week:53,year:2026}),weekMonthLabel:()=>'dic 2026 – ene 2027'
 });
 vm.runInContext(source+';this.zoom=diagramZoom',context);
 const layout=n=>context.zoom.layout(id,first,n);
 layout(7);input.valueAsNumber=level;input.oninput();
 return {layout,output,zoom:context.zoom};
}

test('Ver todo encaja años completos en móvil y escritorio, incluidos periodos cortos',()=>{
 for(const width of [280,760,1440]){
  const {layout,output}=chart(width,0);
  for(const days of [7,49,455,3654]){
   const s=layout(days);
   assert(s.total>=days);assert(Math.abs(s.pin+s.unit*s.total-width)<.001);
   assert.equal(output.textContent,'Todo el periodo');
  }
 }
});

test('Al acercar aumenta la escala horizontal y vertical y aparece el calendario diario',()=>{
 const levels=[0,25,50,75,100];
 const scales=levels.map(level=>chart(800,level).layout(455));
 for(let i=1;i<scales.length;i++){
  assert(scales[i].unit>scales[i-1].unit);assert(scales[i].row>scales[i-1].row);
 }
 const {zoom}=chart(800,100),header=zoom.header(scales[4],day('2026-12-31'));
 assert.match(header,/Semana 53/);assert.match(header,/jue 31 dic/);assert.match(header,/vie 01 ene/);
 const far=chart(320,0);
 assert.match(far.zoom.header(far.layout(455),day('2026-12-31')),/Trimestre/);
});

test('Los límites de mes, año y semana ocupan el mismo intervalo que las barras',()=>{
 for(const [width,level] of [[320,0],[900,0],[900,17],[900,65]]){
  const {zoom,layout}=chart(width,level),s=layout(455);
  for(const band of zoom.header(s,day('2026-12-31')).split('<div class="zoom-band-row">').slice(1)){
   const pixels=[...band.matchAll(/style="width:([\d.]+)px"/g)].reduce((sum,item)=>sum+Number(item[1]),0);
   assert(Math.abs(pixels-s.total*s.unit)<.001);
  }
 }
});

test('El Gantt conserva las semanas programadas al alejar, acercar o ajustar la columna',()=>{
 const first=day('2026-10-19'),last=day('2027-02-14'),days=last-first+1;
 for(const width of [375,1256,1920])for(const pin of [null,72,480])for(const level of [0,10,25,50,75,100]){
  const {layout,zoom}=chart(width,level,'critical-gantt',first,pin);
  const s=layout(days);
  assert.equal(s.first+s.total-1,last);
  const header=zoom.header(s,first);
  assert.doesNotMatch(header,/title="(?:mar|abr|may|jun|jul|ago|sep|oct|nov|dic) 2027"|title="2027-(?:0[3-9]|1[0-2])-/);
  if(level===0)assert(Math.abs(s.pin+s.unit*s.total-width)<.001);
  // A real later date stays visible, including after the December–January boundary.
  const later=day('2027-10-24');
  assert.equal(layout(later-first+1).total,later-first+1);
 }
});

test('Una semana en un monitor ancho admite más zoom sin inventar fechas',()=>{
 const levels=[0,10,25,50,75,100];
 const scales=levels.map(level=>chart(1920,level,'critical-gantt').layout(7));
 assert(scales.every(s=>s.total===7));
 for(let i=1;i<scales.length;i++)assert(scales[i].unit>scales[i-1].unit);
});

test('Los dos diagramas apilan la fecha y el día al alejar, incluso al cruzar el año',()=>{
 const first=day('2026-12-28');
 for(const id of ['critical-gantt','timeline']){
  const {zoom}=chart(870,50,id,first);
  for(const unit of [10,12,16.9,17,30,43.9]){
   const html=zoom.header({first,total:7,unit},first+2);
   const dates=[...html.matchAll(/datetime="([^"]+)"[^>]*><span>(\d+)<\/span><b>(.)<\/b>/g)];
   assert.deepEqual(dates.map(m=>m[2]+m[3]),['28L','29M','30X','31J','01V','02S','03D']);
   assert.equal(dates[4][1],'2027-01-01');
   assert.match(html,/aria-label="miércoles 30 dic 2026"/);
   assert.match(html,/zoom-stacked[^"]* today"/);
   for(const band of html.split('<div class="zoom-band-row">').slice(1)){
    const pixels=[...band.matchAll(/style="width:([\d.]+)px"/g)].reduce((sum,m)=>sum+Number(m[1]),0);
    assert(Math.abs(pixels-7*unit)<.001);
   }
  }
 }
});

test('Con muy poco espacio se conservan las iniciales antes de agrupar por semana',()=>{
 const {zoom}=chart(375,0,'critical-gantt');
 const first=day('2026-12-14');
 const header=unit=>zoom.header({first,total:7,unit},first);
 for(const unit of [7,8.5,9.99]){
  assert.equal([...header(unit).matchAll(/<b>(.)<\/b>/g)].map(m=>m[1]).join(''),'LMXJVSD');
  assert.doesNotMatch(header(unit),/<span>14<\/span>/);
 }
 assert.doesNotMatch(header(6),/zoom-stacked/);
 assert.match(header(45),/lun 14/);
});
