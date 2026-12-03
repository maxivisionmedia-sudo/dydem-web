const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../dydem-zoom.js'),'utf8');
const day=iso=>Date.parse(iso+'T00:00:00Z')/86400000;

function chart(width,level){
 const storage=new Map(),input={setAttribute(){}},buttons=[{},{},{}],output={};
 const controls={dataset:{zoomControls:'timeline'},querySelectorAll:()=>buttons,querySelector:s=>s==='input'?input:output};
 const context=vm.createContext({
  currentAccount:{id:'prueba'},document:{querySelectorAll:()=>[controls],getElementById:()=>({clientWidth:width})},
  window:{innerWidth:width},storeGet:key=>storage.get(key)??null,storeSet:(key,v)=>storage.set(key,v),
  requestAnimationFrame:()=>1,planIsWorkDay:()=>true,
  weekInfo:()=>({week:53,year:2026}),weekMonthLabel:()=>'dic 2026 – ene 2027'
 });
 vm.runInContext(source+';this.zoom=diagramZoom',context);
 const layout=n=>context.zoom.layout('timeline',day('2026-12-28'),n);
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
