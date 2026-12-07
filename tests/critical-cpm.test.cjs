// Examples behind the in-app explanation, evaluated against the real engine.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../dydem-critical.js'),'utf8');
const env={activityFocus:{...require('../dydem-activity-focus.js'),todayISO:()=> '2026-11-01'}};vm.createContext(env);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../dydem-obraplan.js'),'utf8'),env);
vm.runInContext(source.slice(0,source.indexOf('function cgRenderSummary(')),env);
const compute=env.computeCriticalCPM;
const row=(id,start,end,project_id='obra')=>({id,project_id,data:{start,end,progress:0,annex:'47_'+id}});
const day=date=>Date.parse(date+'T00:00:00Z')/86400000;

test('El PDF alinea las dos propuestas con el retraso incluso al cortar la fila entre hojas',()=>{
 const ctx=vm.createContext({activityFocus:env.activityFocus,cgDigits:String,esc:String});
 vm.runInContext(source.slice(source.indexOf('function cgLatestPeriod('),source.indexOf('const cgDeadlineLegend=')),ctx);
 const original={number:1,start:'2026-12-01',date:'2026-12-05',startDay:1,day:5};
 const revised={number:2,start:'2026-12-08',date:'2026-12-12',startDay:8,day:12};
 const n={id:1,originalStart:1,original:5,delayStart:6,delayEnd:9,due:{days:4,revised:revised.date},periods:[original,revised]};
 const tracks=ctx.cgRowTracks(n,25,40,14);
 function render(first,last){
  const svg=ctx.cgDeadlineSVG(n,first,last,d=>(d-first)*24,tracks);
  assert.doesNotMatch(svg,/data-proposal="1"/);
  const rects={};
  for(const [,kind,x,y,w,h] of svg.matchAll(/<rect data-(\w+)="1" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g))
   rects[kind]={x:+x,right:+x+(+w),y:+y,bottom:+y+(+h)};
  return rects;
 }
 const all=render(1,12);
 assert.equal(all.original.right,all.delay.x);
 assert.equal(all.current.x,all.delay.right);
 assert.equal(all.original.y,all.current.y);
 assert.equal(all.delay.y,all.current.y);
 assert.equal(all.delay.bottom,all.current.bottom);
 assert.equal(render(1,7).current,undefined);
 const page2=render(8,12);
 assert.equal(page2.original,undefined);
 assert.equal(page2.current.x,0);
 assert.equal(page2.delay,undefined);
 revised.startDay=null;revised.start='';
 assert.equal(render(8,12).current.x,4*24);
});

test('El CPM mantiene su grosor y solo ocupa otro nivel cuando coincide algún día',()=>{
 const ctx=vm.createContext({activityFocus:env.activityFocus});
 vm.runInContext(source.slice(source.indexOf('function cgLatestPeriod('),source.indexOf('function cgDeadlineSVG(')),ctx);
 const activity={originalStart:20,original:23,start:20,end:23,delayStart:24,delayEnd:33,earlyStart:38,earlyEnd:41,due:{}};
 const touching={...activity,earlyStart:34,earlyEnd:37};
 const overlap={...activity,earlyStart:33,earlyEnd:36};
 const revised={...activity,due:{revised:'2026-12-11'},periods:[
  {number:1,startDay:20,day:23},{number:2,startDay:38,day:41}]};
 const blank={...revised,earlyStart:34,earlyEnd:37};
 const shifted={...revised,earlyStart:40,earlyEnd:43};
 const regular={...activity,delayStart:null,delayEnd:null,earlyStart:20,earlyEnd:23};
 const rows=[regular,activity,touching,overlap,revised,blank,shifted];
 assert.deepEqual(rows.map(n=>ctx.cgSchedulePlacement(n)),['inline','inline','inline','stacked','shared','inline','stacked']);
 const thickness=ctx.cgPrintBarHeight(rows,40,18);
 for(const n of rows){
  const t=ctx.cgRowTracks(n,20,40,thickness);
  assert.equal(t.scheduleH,thickness);assert.equal(t.planH,thickness);
  if(n===overlap||n===shifted)assert(t.scheduleY+t.scheduleH/2<t.planY-t.planH/2);
  else assert.equal(t.scheduleY,t.planY);
 }
});

test('La vista de cadena recorre ramas y convergencias, incluso sin fechas o fuera del CPM',()=>{
 const rows=Array.from({length:8},(_,i)=>row(i+1,'2026-12-01','2026-12-02'));
 rows[4]=row(5,'','');
 const config=new Map([[2,{predecessors:[1]}],[3,{predecessors:[2,4]}],
  [4,{included:false,predecessors:[5,99]}],[5,{predecessors:[3]}],
  [6,{predecessors:[1]}],[7,{predecessors:[99]}]]);
 const result=compute(rows,config);
 const controls=new Map(),$=id=>{
  if(!controls.has(id))controls.set(id,{value:'',checked:false});
  return controls.get(id);
 };
 const ctx=vm.createContext({$,cgCategory:()=>'HVAC',cgRelationMode:'all'});
 vm.runInContext(source.slice(source.indexOf('let criticalDisplayDate='),source.indexOf('function cgChainControls(')),ctx);
 const ids=()=>Array.from(ctx.cgVisibleActivities(result),n=>n.id);
 $('critical-search').value='47_2';$('critical-only-included').checked=true;
 assert.deepEqual(ids(),[2]);
 vm.runInContext("isolatedChain={id:2,arrowMode:'in'}",ctx);
 assert.deepEqual(ids(),[1,2,3,4,5,6]);
 assert.deepEqual([...ctx.cgConnectedIds(result,8)],[8]);
 assert.equal(ctx.cgConnectedIds(result,99).size,0);
 ctx.cgEndIsolation();assert.deepEqual(ids(),[2]);assert.equal(ctx.cgRelationMode,'in');
});

test('parallel 5- and 3-day work followed by a 2-day joint test: slack 0, 2, 0',()=>{
 const rows=[row(1,'2026-11-01','2026-11-05'),row(2,'2026-11-01','2026-11-03'),row(3,'2026-11-01','2026-11-02')];
 const r=compute(rows,new Map([[3,{predecessors:[1,2]}]]));
 assert.equal(r.finish,day('2026-11-07'));
 assert.equal(r.byId.get(1).duration,5);assert.equal(r.byId.get(1).slack,0);assert.equal(r.byId.get(1).critical,true);
 assert.equal(r.byId.get(2).slack,2);assert.equal(r.byId.get(2).lateStart,day('2026-11-03'));assert.equal(r.byId.get(2).critical,false);
 assert.equal(r.byId.get(3).earlyStart,day('2026-11-06'));assert.equal(r.byId.get(3).slack,0);assert.equal(r.byId.get(3).critical,true);
 assert.equal(r.provisional,false);
});
test('inclusive duration and planned start act as a not-before constraint',()=>{
 const r=compute([row(1,'2026-11-01','2026-11-02'),row(2,'2026-11-10','2026-11-10')],new Map([[2,{predecessors:[1]}]]));
 assert.equal(r.byId.get(2).duration,1);
 assert.equal(r.byId.get(2).earlyStart,day('2026-11-10'));
 assert.equal(r.byId.get(1).slack,7);
});
test('slack is relative to the shared finish across included projects',()=>{
 const r=compute([row(1,'2026-11-01','2026-11-10','A'),row(2,'2026-11-01','2026-11-03','B')],new Map());
 assert.equal(r.byId.get(2).slack,7);
 assert.equal(r.finish,day('2026-11-10'));
 assert.equal(r.provisional,true);
});
test('excluded predecessors do not constrain the calculation and flag provisional data',()=>{
 const r=compute([row(1,'2026-11-01','2026-11-20'),row(2,'2026-11-01','2026-11-03')],new Map([[1,{included:false}],[2,{predecessors:[1]}]]));
 assert.equal(r.finish,day('2026-11-03'));assert.equal(r.byId.get(1).slack,null);
 assert.equal(r.byId.get(1).critical,false);assert.equal(r.missingLinks,1);assert.equal(r.provisional,true);
});
test('missing dates and cycles do not produce a positive float classification',()=>{
 const missing=compute([row(1,'','')],new Map());
 assert.equal(missing.byId.get(1).slack,null);assert.equal(missing.provisional,true);
 const cycle=compute([row(1,'2026-11-01','2026-11-02'),row(2,'2026-11-01','2026-11-02')],new Map([[1,{predecessors:[2]}],[2,{predecessors:[1]}]]));
 assert.equal(cycle.cyclic,true);assert.equal(cycle.criticalCount,0);assert.equal(cycle.byId.get(1).slack,null);
});
test('changing physical progress does not change the current CPM dates or float',()=>{
 const rows=[row(1,'2026-11-01','2026-11-05'),row(2,'2026-11-01','2026-11-03')];
 const a=compute(rows,new Map());rows[1].data.progress=100;
 const b=compute(rows,new Map());
 assert.equal(a.byId.get(2).slack,b.byId.get(2).slack);assert.equal(a.finish,b.finish);
});

test('El punto del Gantt distingue obra al 100% del cierre final y usa el avance físico',()=>{
 const states=t=>env.cgWorkState(t);
 const pending=states({evidenceProgress:100}),active=states({progress:'42',evidenceProgress:100});
 const built=states({progress:'100'}),finished=states({progress:100,steps:Array(7).fill(true)});
 assert.deepEqual([pending.label,active.label,built.label,finished.label],[
  'Por empezar','Obra en progreso','Obra completa · cierre documental pendiente','Actividad terminada'
 ]);
 assert.equal(new Set([pending,active,built,finished].map(s=>s.color)).size,4);
 assert.equal(states({steps:[true,true,true,true]}),built);
 assert.equal(states({progress:100,steps:[true,true,true,true,true,true,false]}),built);
 assert.equal(states({steps:[true,true,true,true,true,true,true]}),finished);
});

test('El PDF reserva sitio para los rubros de la hoja más llena y fija una escala para todas',()=>{
 const ctx=vm.createContext({cgCategory:n=>n.category,activityFocus:env.activityFocus});
 vm.runInContext(source.slice(source.indexOf('function cgLatestPeriod('),source.indexOf('function cgRowTracks(')),ctx);
 vm.runInContext(source.slice(source.indexOf('const cgPrintWidthMm='),source.indexOf('function cgLinkedChart(')),ctx);
 const rows=Array.from({length:70},(_,i)=>({id:i,category:i<35?'HVAC':'Rubro '+i,delayStart:null}));
 rows[0]={...rows[0],originalStart:1,start:1,original:10,end:10,earlyStart:5,earlyEnd:14,delayStart:11,delayEnd:12};
 const sheets=[{nodes:rows.slice(0,35)},{nodes:rows.slice(35)}];
 const overview=ctx.cgPrintDimensions(sheets,rows,false);
 assert.equal(overview.barMm,overview.rowMm*.30);
 assert(overview.rowMm<8 && (35+35/2)*overview.rowMm<=154.00001);
 assert.deepEqual(ctx.cgPrintDimensions(sheets.slice().reverse(),rows,false),overview);
 const detail=ctx.cgPrintDimensions(sheets,rows,true);
 assert.equal(detail.rowMm,8);assert.equal(detail.barMm,2.4);
});
