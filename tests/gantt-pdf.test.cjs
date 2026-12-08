const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function renderer(){
 const controls=new Map();
 const $=id=>{
  if(!controls.has(id))controls.set(id,{checked:false,value:'',addEventListener(){}});
  return controls.get(id);
 };
 const ctx=vm.createContext({$,esc:String,workCategories:['A','B','C'],window:{addEventListener(){}},
  document:{getElementById:$,addEventListener(){},createElement:()=>({getContext:()=>({measureText:s=>({width:s.length*6})})})},
  proposalHistoryClick(){},activityFocus:{...require('../dydem-activity-focus.js'),todayISO:()=>'2026-12-08'},
  printWindow(title,html){ctx.html=html}});
 vm.runInContext(read('dydem-obraplan.js'),ctx);vm.runInContext(read('dydem-critical.js'),ctx);
 const main=read('dydem.js');vm.runInContext(main.slice(main.indexOf('function weekInfo('),main.indexOf('function workCategoryOptions(')),ctx);
 return ctx;
}
function record(id,start='2026-12-01',end='2026-12-02'){
 return {id,data:{annex:'2026-48-'+String(id).padStart(3,'0'),title:'Actividad '+id,workCategory:'A',start,end,progress:0}};
}
test('Los enlaces se anclan al periodo del inicio o del fin según cada regla',()=>{
 const ctx=renderer(),node=id=>({id,t:{annex:'Anexo '+id},predecessors:[],effectiveDependencies:[],earlyStart:1,earlyEnd:40});
 const parent=node(1),children=['FS','SS','FF','SF'].map((type,i)=>({...node(i+2),predecessors:[1],effectiveDependencies:[1],rules:{1:{type}}}));
 const nodes=[parent,...children],pages=[{first:0,last:27,nodes},{first:28,last:55,nodes}];
 const plans=ctx.cgPrintRelations(pages,nodes);
 children.forEach((child,i)=>{
  const type=child.rules[1].type,from=type[0]==='F'?1:0,to=type[1]==='F'?1:0;
  assert.equal(plans[to].rows[i+1].incoming[0].point.sheet,from);
  assert.equal(plans[from].rows[0].outgoing.find(r=>r.id===child.id).point.sheet,to);
 });
 assert.equal(plans[0].rows[0].next.sheet,1);
});
test('El detalle conserva todas las dependencias y destinos únicos en las fichas de continuación',()=>{
 const ctx=renderer(),rows=Array.from({length:35},(_,i)=>record(i+1));
 const config=new Map(rows.slice(1).map(r=>[r.id,{predecessors:[1]}]));
 const result=ctx.computeCriticalCPM(rows,config);
 ctx.$('critical-print-format').value='0';ctx.$('critical-print-links').checked=true;
 const plan=ctx.cgPrintPlan(result,result.all);ctx.printCriticalGanttPdf(plan);
 assert.match(ctx.html,/Más vínculos/);assert.match(ctx.html,/Volver a la ficha/);
 const ids=Array.from(ctx.html.matchAll(/id="(gantt-h[^"]+)"/g),m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const [,link] of ctx.html.matchAll(/href="#([^"]+)"/g))assert(ids.includes(link));
 for(const {id} of rows.slice(1)){
  assert.equal(ctx.html.split('data-outgoing="1-'+id+'"').length,2);
  assert.equal(ctx.html.split('data-incoming="1-'+id+'"').length,2);
 }
});
test('La junta limita el alcance y todas las panorámicas conservan las actividades sin fecha',()=>{
 const ctx=renderer(),rows=[record(1),record(2),record(3),record(4,'','')];
 const result=ctx.computeCriticalCPM(rows,new Map());
 result.all.forEach(n=>{n.critical=false;n.bottleneck=false;n.milestone=false});
 result.all[0].critical=true;result.all[1].bottleneck=true;result.all[2].milestone=true;
 ctx.$('critical-print-format').value='meeting';
 const meeting=ctx.cgPrintPlan(result,result.all);
 assert.equal(meeting.sheets.length,2);assert.equal(meeting.items.length,3);
 for(const format of [0,2,3,4]){
  ctx.$('critical-print-format').value=String(format);
  const plan=ctx.cgPrintPlan(result,result.all);
  if(format)ctx.printCriticalOverview(plan);else ctx.printCriticalGanttPdf(plan);
  assert.match(ctx.html,/data-undated="4"/);assert.doesNotMatch(ctx.html,/NaN|undefined/);
  if(format)assert.equal(plan.sheets.length,format);
 }
});
test('Se conserva el fin de propuestas antiguas que carecen de inicio registrado',()=>{
 const ctx=renderer();
 const n={originalStart:20788,original:20789,t:{end:'2026-12-01'},due:{revised:'2026-12-12'},periods:[{number:2,date:'2026-12-12',start:''}]};
 assert.match(ctx.cgPaperDates(n).join(' | '),/Propuesta 2 vigente · Fin 12 dic 2026/);
});
