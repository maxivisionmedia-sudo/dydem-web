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
 const ctx=vm.createContext({$,activityFocus:env.activityFocus,cgCategory:()=>'HVAC',cgRelationMode:'all'});
 vm.runInContext(source.slice(source.indexOf('let criticalDisplayDate='),source.indexOf('function cgChainControls(')),ctx);
 const ids=()=>Array.from(ctx.cgVisibleActivities(result),n=>n.id);
 $('critical-search').value='47_2';$('critical-only-included').checked=true;
 assert.deepEqual(ids(),[1,2,3,5,6,7,8]);
 vm.runInContext("isolatedChain={id:2,arrowMode:'in'}",ctx);
 assert.deepEqual(ids(),[1,2,3,4,5,6]);
 assert.deepEqual([...ctx.cgConnectedIds(result,8)],[8]);
 assert.equal(ctx.cgConnectedIds(result,99).size,0);
 ctx.cgEndIsolation();assert.deepEqual(ids(),[1,2,3,5,6,7,8]);assert.equal(ctx.cgRelationMode,'in');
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

test('Las continuaciones del PDF enlazan solo las hojas donde vuelve a aparecer la misma actividad',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function cgPrintContinuations('),source.indexOf('function cgPrintRelations(')),ctx);
 const sheets=[[1,2,3],[4],[1,2,1],[],[1]].map(ids=>({ids}));
 ctx.cgPrintContinuations(sheets,s=>s.ids);
 const mark=(page,id)=>sheets[page-1].continuations.get(id);
 assert.equal(ctx.cgCarryText(mark(1,1)),'Sigue en H3');
 assert.equal(ctx.cgCarryText(mark(3,1)),'De H1 · Sigue en H5');
 assert.equal(ctx.cgCarryText(mark(3,1),true),'De H1 · A H5');
 assert.equal(ctx.cgCarryText(mark(5,1)),'Viene de H3');
 assert.equal(ctx.cgCarryText(mark(3,2)),'Viene de H1');
 assert.equal(ctx.cgCarryHTML(mark(1,3)),'');
 assert.equal(ctx.cgCarryKey(sheets[1]),'');
 assert.equal(ctx.cgCarryKey(sheets[3]),'');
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

test('La pantalla y el PDF comienzan en la primera semana de alta y recortan los tramos anteriores',()=>{
 const els=new Map(),$=id=>{
  if(!els.has(id))els.set(id,{value:'',checked:false,dataset:{},classList:{contains:()=>false},addEventListener(){}});
  return els.get(id);
 };
 const rows=[
  {id:1,data:{annex:'43_1',weekStart:'2026-10-19',start:'2026-03-12',end:'2026-03-12'}},
  {id:2,data:{annex:'47_15',weekCode:'2026-S47',start:'2026-10-17',end:'2026-10-21'}},
  {id:3,data:{annex:'47_4',weekCode:'2026-S47',start:'2026-11-20',end:'2026-11-20'}}
 ];
 for(const {id,data} of rows)Object.assign(data,{title:'Trabajo '+id,workCategory:'Eléctrico',progress:100,fieldPlan:{natural:true},workCompletedDate:data.end});
 const ctx=vm.createContext({$,esc:String,activityFocus:require('../dydem-activity-focus.js'),
  criticalActivities:rows,criticalConfiguration:new Map(),criticalMode:true,criticalSelectedId:null,
  activeDateResize:null,isAdmin:()=>true,workCategories:['Eléctrico'],activityRef:t=>t.annex,
  proposalHistoryClick(){},window:{addEventListener(){}},cgRelationPaths(){},proposalMarkers:()=>'',
  ganttNodes:{order:()=>0,ports:()=>'<i data-port></i>',redraw(){}},
  diagramZoom:{layout(id,first,total){ctx.screenStart=first;return {unit:10,total,level:50}},header:()=>'',attrs:()=>'',columnHeader:()=>''},
  document:{getElementById:$,addEventListener(){},createElement:()=>({getContext:()=>({measureText:s=>({width:s.length*7})})})},
  printWindow(title,html){ctx.printed=html}
 });
 const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
 vm.runInContext(read('dydem-obraplan.js'),ctx);vm.runInContext(read('dydem-orden.js'),ctx);vm.runInContext(source,ctx);
 const core=read('dydem.js');
 vm.runInContext(core.slice(core.indexOf('function weekInfo('),core.indexOf('function workCategoryOptions(')),ctx);
 assert.equal(ctx.cgEntryMonday({weekCode:'2020-S53'}),day('2020-12-28'));
 assert.equal(ctx.cgEntryMonday({weekCode:'2026-S01'}),day('2025-12-29'));
 assert.equal(ctx.cgEntryMonday({weekCode:'2025-S53'}),null);
 const result=ctx.computeCriticalCPM(rows,ctx.criticalConfiguration);
 assert.equal(result.firstEntryMonday,day('2026-10-19'));
 assert.equal(result.byId.get(1).start,day('2026-03-12'));
 ctx.renderCriticalGantt(true);
 assert.equal(ctx.screenStart,day('2026-10-19'));
 const rail=id=>$('critical-gantt').innerHTML.split('data-critical-row="'+id+'"')[1].split('class="critical-activity-row')[0];
 assert.doesNotMatch(rail(1),/class="critical-bar |data-port/);
 assert.match(rail(2),/class="critical-bar [^"]*"[^>]*style="left:0px;width:30px"/);
 for(const format of [0,1,2,3,5,7,11])for(const links of [false,true]){
  $('critical-print-format').value=format?'custom':'detail';$('critical-print-pages').value=String(format);$('critical-print-links').checked=links;
  const plan=ctx.cgPrintPlan(result,result.all);
  assert.equal(plan.format,format);
  if(format)assert.equal(plan.sheets.length,format);
  assert.equal(plan.first,day('2026-10-19'));
  assert(plan.sheets.every(p=>p.first>=plan.first));
  if(format)ctx.printCriticalOverview(plan);else ctx.printCriticalGanttPdf(plan);
  assert.doesNotMatch(ctx.printed,/data-bar="1"|NaN/);
  assert.equal(plan.daily,true);
  const cells=ctx.printed.match(/data-calendar-day="|class="cp-date /g);
  assert.equal(cells.length,plan.sheets.reduce((sum,p)=>sum+p.last-p.first+1,0));
  if(format)assert.match(ctx.printed,new RegExp('data-bar="2" x="'+(links?675:748)+'"'));
 }
 const selected=[result.byId.get(2)];
 $('critical-print-pages').value='5';
 const split=ctx.cgPrintPlan(result,selected);
 assert.equal(split.sheets.length,5);assert.equal(split.sheets[0].first,split.first);
 assert.equal(split.sheets.at(-1).last,split.last);
 for(const [i,p] of split.sheets.entries()){
  assert.deepEqual(Array.from(p.nodes,n=>n.id),[2]);if(i)assert.equal(p.first,split.sheets[i-1].last+1);
 }
 for(const invalid of ['', '0','-1','2.5','999999999']){
  $('critical-print-pages').value=invalid;
  const invalidPlan=ctx.cgPrintPlan(result,selected);
  assert(invalidPlan.pageError);assert.equal(invalidPlan.sheetCount,0);assert.deepEqual(Array.from(invalidPlan.sheets),[]);
 }
 const filtered=ctx.cgPrintPlan(result,selected);
 assert.equal(filtered.first,result.firstEntryMonday);
 // Empty repeated rows in the full matrix must not produce a continuation.
 assert(split.sheets.every(s=>s.continuations.size===0));
 const long=ctx.computeCriticalCPM([{id:3,data:{...rows[0].data,start:'2026-10-19',
  end:'2026-12-30',workCompletedDate:'2026-12-30'}}],ctx.criticalConfiguration);
 for(const format of [0,3])for(const links of [false,true]){
  $('critical-print-format').value=format?'custom':'detail';
  $('critical-print-pages').value=String(format);
  $('critical-print-links').checked=links;
  const plan=ctx.cgPrintPlan(long,long.all);
  assert.equal(plan.sheets.length,3);
  if(format)ctx.printCriticalOverview(plan);else ctx.printCriticalGanttPdf(plan);
  assert.equal((ctx.printed.match(/class="print-carry"/g)||[]).length,3);
  assert.match(ctx.printed,/>Sigue en H2</);
  assert.match(ctx.printed,/>De H1 · Sigue en H3</);
  assert.match(ctx.printed,/>Viene de H2</);
 }
});

test('El orden global mezcla rubros y respeta el número de anexo, las fechas y el modo manual',async()=>{
 const controls=new Map();
 const $=id=>{
  if(!controls.has(id))controls.set(id,{value:'',options:[],setAttribute(){},addEventListener(){}});
  return controls.get(id);
 };
 const mode=$('gantt-order-mode');mode.options=['date','manual','group-annex','global-date','global-annex'].map(value=>({value}));
 const orderFile=fs.readFileSync(path.join(__dirname,'../dydem-orden.js'),'utf8');
 const ctx=vm.createContext({$,workCategories:['HVAC','Acabados'],storeGet:()=>'global-annex',currentAccount:{id:'qa'},isAdmin:()=>true,
  cloud:{from:()=>({select:async()=>({data:[{category:'HVAC',activity_ids:[3,2],version:'r1'}]})})},ganttFreeDates:false});
 vm.runInContext(source.slice(source.indexOf('const cgCategory='),source.indexOf('function cgWeekBands(')),ctx);
 vm.runInContext(orderFile,ctx);
 const order=vm.runInContext('ganttOrder',ctx);await order.load();
 const nodes=[[1,'Acabados','2026-47-010',1],[2,'HVAC','2026-47-002',5],[3,'HVAC','2027-02-001',2],[4,'Acabados','',null],
  [5,'Acabados','47_4',3]].map(([id,cat,annex,start])=>({id,start,t:{annex,workCategory:cat,weekCode:'2026-S47'}}));
 const ids=()=>Array.from(order.ordered(nodes),n=>n.id);
 assert.equal(mode.value,'global-annex');assert.deepEqual(ids(),[2,5,1,3,4]);
 mode.value='global-date';assert.deepEqual(ids(),[1,3,5,2,4]);
 mode.value='group-annex';assert.deepEqual(ids(),[2,3,5,1,4]);
 mode.value='manual';assert.deepEqual(ids(),[3,2,1,5,4]);
 assert.deepEqual(nodes.map(n=>n.id),[1,2,3,4,5]);
});

test('La escala diaria usa el ancho imprimible y conserva el día correcto al cambiar de año',()=>{
 const ctx=vm.createContext({activityFocus:env.activityFocus});
 vm.runInContext(source.slice(source.indexOf('const CG_DAY_MS='),source.indexOf('const cgWorkStates=')),ctx);
 vm.runInContext(source.slice(source.indexOf('const cgLinkedLayout='),source.indexOf('function cgPrintTip(')),ctx);
 vm.runInContext(source.slice(source.indexOf('const cgPrintWidthMm='),source.indexOf('function cgLinkedChart(')),ctx);
 const first=day('2026-12-28');
 const intervals=[{n:{id:1},spans:[[first,first+37]]}];
 const result=links=>ctx.cgCalendarFit(intervals,first,38,links,false);
 assert.equal(result(true).minSheets,2);
 assert.equal(result(false).minSheets,1);
 const cells=Array.from({length:7},(_,i)=>ctx.cgPrintDateCells(first+i));
 assert.deepEqual(cells.map(s=>s.replace(/<[^>]+>/g,'')),['28L','29M','30X','31J','01V','02S','03D']);
});

test('La impresión diaria reparte los tramos, respeta el orden y enlaza las hojas sin duplicar una fila',()=>{
 const ctx=vm.createContext({activityFocus:env.activityFocus,cgCategory:n=>n.category,cgRule:()=>({type:'FS',lag:0})});
 vm.runInContext(source.slice(source.indexOf('function cgPrintRelations('),source.indexOf('function cgPrintTip(')),ctx);
 vm.runInContext(source.slice(source.indexOf('const cgPrintWidthMm='),source.indexOf('function cgLinkedChart(')),ctx);
 const first=day('2026-11-01'),days=100;
 const interval=(id,start,end)=>({n:{id,start:first+start,end:first+end,category:'HVAC',predecessors:[],effectiveDependencies:[]},spans:[[first+start,first+end]]});
 const a=interval(1,0,32),b=interval(2,33,66),c=interval(3,26,99);
 b.n.predecessors=b.n.effectiveDependencies=[1];
 c.spans.push([first+32,first+65]);
 const missing={n:{id:4,start:null,end:null,predecessors:[],effectiveDependencies:[]},undated:true,spans:[]};
 const {blocks,minSheets}=ctx.cgCalendarFit([a,b,c,missing],first,days,true,true);
 assert.equal(minSheets,3);
 assert.deepEqual(Array.from(blocks,b=>Array.from(b.nodes,n=>n.id)),[[1,3,4],[2,3],[2,3]]);
 const pages=blocks.map((block,i)=>({...block,first:first+Math.floor(i*days/3),last:first+Math.floor((i+1)*days/3)-1}));
 const refs=new Map([[1,'S44-01'],[2,'S48-01']]);
 const links=ctx.cgPrintRelations(pages,[a.n,b.n,c.n,missing.n],refs);
 assert.equal(links[0].rows[0].outgoing[0].text,'S48-01/H2');
 assert.equal(links[1].rows[0].incoming[0].text,'S44-01/H1');
 assert(ctx.cgDistributeSheets(blocks,1));
 assert.deepEqual(Array.from(blocks,b=>b.pages),[2,1,1]);
});
