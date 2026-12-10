'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const root = path.resolve(__dirname,'..');
const onlyForecast = process.argv.includes('--forecast-only');
const today = '2026-12-03'; // Thursday, fixed for these examples.
const realFocus = require(path.join(root, 'dydem-activity-focus.js'));
const focus = { ...realFocus, todayISO: () => today, firstProposalDate: () => realFocus.firstProposalDate(today),
  validatePeriod: (p,previous) => realFocus.validatePeriod(p,previous,today) };
const iso = day => new Date(day * 86400000).toISOString().slice(0, 10);
const day = value => Date.parse(value + 'T00:00:00Z') / 86400000;
const date = num => '2026-12-' + String(num).padStart(2, '0');

const calendar = { week: [1,2,3,4,5], closed: [date(7)] };
const sevenDays = { week: [0,1,2,3,4,5,6], closed: [] };
const context = vm.createContext({
  activityFocus: focus,
  cgDateDay: value => focus.validDate(value) ? day(value) : null,
  cgISO: iso, canEditStep: () => true
});
function evaluate(file) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}
evaluate(path.join(root, 'dydem-obraplan.js'));
if (!onlyForecast && typeof context.bottleneckDiagnosis !== 'function') {
  const additional = path.join(root,'dydem-cuellos.js');
  if (fs.existsSync(additional)) evaluate(additional);
}
if (!onlyForecast) {
  assert.equal(typeof context.bottleneckDiagnosis, 'function', 'Falta el código de bottleneckDiagnosis.');
  vm.runInContext('var computeCriticalCPM=computeObraSchedule',context);
  const resizeSource=fs.readFileSync(path.join(root,'dydem-date-resize.js'),'utf8');
  for(const name of ['dateResizeAllowed','resizeFields']){
    const start=resizeSource.indexOf('function '+name+'(');
    const end=resizeSource.indexOf('\n}',start)+2;
    assert(start>=0&&end>start);
    vm.runInContext(resizeSource.slice(start,end),context);
  }
}

function activity(id, start, end, plan = {}, status = {}) {
  const d = value => Number.isInteger(value) ? date(value) : value;
  return { id, data: { id, title: 'Actividad ' + id, annex: 'A' + id, start: d(start), end: d(end), fieldPlan: plan, ...status } };
}
function configs(deps, exclude = []) {
  return new Map(Object.entries(deps).map(([id, predecessors]) => [
    Number(id), { included: !exclude.includes(Number(id)), predecessors }
  ]));
}
function serialize(value) {
  return JSON.stringify(value, (_, item) =>
    Object.prototype.toString.call(item) === '[object Map]' ? Array.from(item) : item);
}
function schedule(rows, conf = new Map(), cal = sevenDays) {
  context.qaCalendar = cal;
  vm.runInContext('obraCalendar=qaCalendar',context);
  const before = serialize([rows, conf, cal]);
  const result = context.computeObraSchedule(rows,conf);
  assert.equal(serialize([rows,conf,cal]),before,'La simulación modificó las actividades o su configuración');
  return result;
}
function diagnosis(result,id,check) {
  if (onlyForecast) return;
  const before=serialize(result);
  const d=context.bottleneckDiagnosis(result,id);
  assert.equal(serialize(result),before,'El diagnóstico modificó el resultado que usa el Gantt');
  for (const key of ['drivers','other','chain','missing']) assert.ok(Array.isArray(d[key]),key);
  for (const key of ['own','complete']) assert.equal(typeof d[key],'boolean',key);
  assert.equal(serialize(context.bottleneckDiagnosis(result,id)),serialize(d),'Diagnóstico no repetible');
  check(d);
}
function ids(list) { return Array.from(list, n=>n.id).sort((a,b)=>a-b); }
function edgeInfo(list,id,release,gap) {
  const edge=list.find(n=>n.id===id);
  assert.ok(edge,'Falta la relación con actividad '+id);
  assert.equal(iso(edge.release),date(release),'Día de liberación');
  if(gap!==undefined)assert.equal(edge.gap,gap,'Diferencia con la fecha determinante');
}
function forecast(result,id,start,end) {
  const n=result.byId.get(id);
  const d=v=>typeof v==='number'?date(v):v;
  assert.equal(iso(n.forecastStart),d(start),'Inicio pronosticado de '+id);
  assert.equal(iso(n.forecastEnd),d(end),'Fin pronosticado de '+id);
  return n;
}

const examples=[
  ['FS',1,17,18],
  ['SS',1,14,15],
  ['FF',1,15,16],
  ['SF',1,11,14],
  ['FS',-2,16,17],
  ['SF',-1,9,10]
];
for(const [type,lag,start,end] of examples){
  test(type+' con desfase '+lag+' y calendarios distintos',()=>{
    const rows=[activity(1,11,15,{natural:true}),activity(2,3,4,{rules:{1:{type,lag}}})];
    const r=schedule(rows,configs({2:[1]}),calendar);
    forecast(r,2,start,end);
    diagnosis(r,2,d=>{
      assert.deepEqual(ids(d.drivers),[1]);edgeInfo(d.drivers,1,start,0);
      assert.equal(d.own,false);assert.equal(d.complete,true);
    });
  });
}

test('Un fin natural en domingo libera la sucesora el martes tras el cierre del lunes',()=>{
  const r=schedule([activity(1,5,6,{natural:true}),activity(2,3,3)],configs({2:[1]}),calendar);
  forecast(r,1,5,6);forecast(r,2,8,8);
  diagnosis(r,2,d=>{edgeInfo(d.drivers,1,8,0);assert.equal(d.own,false)});
});

test('Convergencia con dos ramas determinantes y una predecesora que llega antes',()=>{
  const r=schedule([activity(1,3,10),activity(2,3,10),activity(3,3,8),activity(4,3,3)],configs({4:[3,2,1]}));
  forecast(r,4,11,11);
  diagnosis(r,4,d=>{
    assert.deepEqual(ids(d.drivers),[1,2]);assert.deepEqual(ids(d.other),[3]);
    edgeInfo(d.drivers,1,11,0);edgeInfo(d.drivers,2,11,0);edgeInfo(d.other,3,9,2);
    assert.equal(d.own,false);assert(!d.chain.includes(3));
  });
});

test('La fecha propia prevalece al arrancar después de ambas liberaciones',()=>{
  const r=schedule([activity(1,3,6),activity(2,3,8),activity(3,15,15)],configs({3:[1,2]}));
  forecast(r,3,15,15);
  diagnosis(r,3,d=>{
    assert(d.own);assert.deepEqual(ids(d.drivers),[]);assert.deepEqual(ids(d.other),[1,2]);
    edgeInfo(d.other,1,7,8);edgeInfo(d.other,2,9,6);
  });
});

test('El fin real de una actividad terminada sustituye al fin propuesto',()=>{
  const r=schedule([activity(1,'2026-11-25',12,{}, {progress:100,workCompletedDate:date(1)}),activity(2,3,3,{rules:{1:{type:'FS',lag:3}}})],configs({2:[1]}));
  forecast(r,1,'2026-11-25',1);forecast(r,2,5,5);
  diagnosis(r,2,d=>{edgeInfo(d.drivers,1,5,0);assert.equal(d.own,false)});
  diagnosis(r,1,d=>assert.deepEqual(ids(d.drivers),[]));
});

test('Una sucesora ya iniciada conserva su inicio real y usa la fecha de reanudación y trabajo restante',()=>{
  const r=schedule([activity(1,4,11),activity(2,'2026-11-22',8,{remaining:2,rules:{1:{type:'FF',lag:1}}},{progress:75})],configs({2:[1]}));
  const n=forecast(r,2,'2026-11-22',12);
  if(!onlyForecast){
    assert.equal(iso(n.forecastFloor),today);assert.equal(iso(n.forecastResume),date(11));assert.equal(n.remaining,2);
  }
  diagnosis(r,2,d=>{edgeInfo(d.drivers,1,11,0);assert.equal(d.own,false)});
});

test('Un hito de duración cero mantiene su dependencia de la cadena anterior',()=>{
  const r=schedule([activity(1,3,5),activity(2,3,4),activity(3,'','',{milestone:true,target:date(3)})],configs({2:[1],3:[2]}));
  forecast(r,1,3,5);forecast(r,2,6,7);forecast(r,3,8,8);
  diagnosis(r,3,d=>{
    edgeInfo(d.drivers,2,8,0);assert(d.chain.includes(1));assert(d.chain.includes(2));
    assert.equal(new Set(d.chain).size,d.chain.length);
  });
});

test('Un vínculo faltante, uno excluido y otro sin fechas dejan el diagnóstico parcial',()=>{
  const r=schedule([activity(1,3,8),activity(2,3,3),activity(3,3,9),activity(4,'','')],configs({2:[1,3,4,99],3:[]},[3]));
  forecast(r,2,9,9);
  diagnosis(r,2,d=>{
    assert.deepEqual(ids(d.drivers),[1]);assert.equal(d.complete,false);
    assert.deepEqual(Array.from(d.missing).sort((a,b)=>a-b),[3,4,99]);
  });
});

test('Acortar sólo una rama empatada no adelanta el hito; acortar ambas sí',()=>{
  const source=[activity(1,3,3,{remaining:5}),activity(2,3,3,{remaining:5}),activity(3,3,3,{milestone:true})];
  const conf=configs({3:[1,2]});
  const snapshot=serialize([source,conf]);
  const simulate=(changes)=>schedule(source.map(row=>Object.hasOwn(changes,row.id)?
    {...row,data:{...row.data,fieldPlan:{...row.data.fieldPlan,remaining:changes[row.id]}}}:row),conf);
  const base=simulate({}),one=simulate({1:2}),both=simulate({1:2,2:2});
  forecast(base,3,8,8);forecast(one,3,8,8);forecast(both,3,5,5);
  diagnosis(base,3,d=>assert.deepEqual(ids(d.drivers),[1,2]));
  diagnosis(one,3,d=>assert.deepEqual(ids(d.drivers),[2]));
  diagnosis(both,3,d=>assert.deepEqual(ids(d.drivers),[1,2]));
  assert.equal(serialize([source,conf]),snapshot,'Se alteró el escenario original');
});

const actualCase = onlyForecast ? test.skip : test;

actualCase('Una rama en curso con inicio histórico no transmite restricciones ficticias a una relación SS',()=>{
  const rows=[
    activity(1,3,8),
    activity(2,'2026-11-29',6,{remaining:2},{progress:25}),
    activity(3,3,3,{rules:{2:{type:'SS',lag:8}}})
  ];
  const r=schedule(rows,configs({2:[1],3:[2]}));
  forecast(r,2,'2026-11-29',10);forecast(r,3,7,7);
  diagnosis(r,3,d=>{assert.deepEqual(ids(d.drivers),[2]);assert.deepEqual(Array.from(d.chain),[2])});
});

actualCase('En el empate con una fecha propia no se puede recuperar una jornada moviendo la predecesora',()=>{
  const r=schedule([activity(1,3,9),activity(2,10,10)],configs({2:[1]}));
  diagnosis(r,2,d=>{
    assert(d.own);assert.deepEqual(ids(d.drivers),[1]);
    const rec=context.bottleneckRecovery(d);
    assert.equal(rec.gain,0);assert.equal(rec.capacity,0);
  });
});

actualCase('La brecha entre el viernes y el lunes equivale a una jornada laborable',()=>{
  const r=schedule([activity(1,10,10),activity(2,11,11),activity(3,3,3)],configs({3:[1,2]}),calendar);
  forecast(r,3,14,14);
  diagnosis(r,3,d=>{
    edgeInfo(d.drivers,2,14,0);edgeInfo(d.other,1,11,1);
    const rec=context.bottleneckRecovery(d);
    assert.equal(rec.capacity,1);assert.equal(rec.gain,1);assert.deepEqual(Array.from(rec.next),[1]);
  });
});

actualCase('El simulador conserva las fuentes para jornadas, fecha propuesta y alta o baja de un vínculo',()=>{
  const rows=[activity(1,3,4),activity(2,4,5),activity(3,3,3,{milestone:true}),activity(4,'2026-11-01','2026-11-05',{}, {revisedEnd:date(2)})];
  const conf=configs({2:[1],3:[2]});
  const source={rows,config:conf,result:schedule(rows,conf)};
  const before=serialize(source);
  const simulate=(id,op)=>context.bottleneckScenario(source,id,op);
  const more=simulate(1,{kind:'remaining',value:5});
  assert.equal(more.change.fields.fieldPlan.remaining,5);forecast(more.result,3,10,10);
  const planned=simulate(1,{kind:'plannedDays',value:4});
  assert.equal(planned.change.fields.fieldPlan.plannedDays,4);forecast(planned.result,3,9,9);
  const unlinked=simulate(2,{kind:'relation',peer:1,remove:true});
  assert.deepEqual(Array.from(unlinked.change.links),[]);forecast(unlinked.result,3,6,6);
  const linked=simulate(2,{kind:'relation',peer:1,type:'FS',lag:2});
  forecast(linked.result,3,9,9);
  assert.throws(()=>simulate(1,{kind:'relation',peer:3,type:'FS',lag:0}),/ciclo/i);
  assert.throws(()=>simulate(4,{kind:'end',value:date(2)}),/a partir de hoy/i);
  const sameDay=simulate(4,{kind:'end',value:today}).change.fields;
  assert.equal(sameDay.additionalEnds.at(-1),today);
  assert.equal(sameDay.proposalStarts.at(-1),today);
  assert.throws(()=>simulate(3,{kind:'remaining',value:2}),/hito/i);
  const proposal=simulate(4,{kind:'end',value:date(9)});
  assert.deepEqual(Array.from(proposal.change.fields.additionalEnds),[date(9)]);
  assert.equal(serialize(source),before);
});

actualCase('Un ciclo de dependencias no produce una cadena determinante inventada',()=>{
  const r=schedule([activity(1,3,3),activity(2,3,3)],configs({1:[2],2:[1]}));
  assert(r.cyclic);
  diagnosis(r,2,d=>{assert.equal(d.complete,false);assert.deepEqual(ids(d.drivers),[]);assert.equal(context.bottleneckRecovery(d),null)});
});

actualCase('Se puede diagnosticar y simular la corrección de una referencia histórica eliminada',()=>{
 const rows=[activity(1,10,12,{}, {after:'987'})],config=new Map();
 const result=schedule(rows,config);
 const d=context.bottleneckDiagnosis(result,1);
 assert.equal(d.complete,false);
 assert.deepEqual(Array.from(d.missing),[987]);
 const trial=context.bottleneckScenario({rows,config,result},1,{kind:'relation',peer:987,remove:true});
 assert.equal(context.bottleneckDiagnosis(trial.result,1).complete,true);
 assert.equal(context.bottleneckDiagnosis(result,1).complete,false);
});

actualCase('Una actividad excluida intermedia no permite crear un ciclo',()=>{
 const rows=[activity(1,3,4),activity(2,5,6),activity(3,8,9)],config=configs({2:[1],3:[2]},[2]);
 const source={rows,config,result:schedule(rows,config)};
 assert.throws(()=>context.bottleneckScenario(source,1,{kind:'relation',peer:3,type:'FS',lag:0}),/ciclo/i);
});

test('El resaltado distingue un cuello compartido de una cadena sana o una actividad retrasada aislada',()=>{
 const rows=[activity(1,4,6),activity(2,4,7,{remaining:1}),activity(3,4,7,{remaining:1}),activity(4,'2026-11-01','2026-11-20')];
 const branch=configs({2:[1],3:[1]});
 const r=schedule(rows,branch);
 assert.deepEqual(Array.from(r.byId.get(1).bottleneck.deliveries,e=>e.id),[2,3]);
 assert.equal(r.bottleneckCount,1);
 assert.equal(schedule(rows,configs({2:[1]})).bottleneckCount,0);
 assert.equal(schedule(rows,configs({2:[1],3:[1]},[3])).bottleneckCount,0);
});

test('El objetivo y la propuesta vigente se respetan al identificar una entrega comprometida',()=>{
 const rows=[activity(1,4,6),activity(2,4,5,{remaining:1}),activity(3,4,10)];
 const conf=configs({2:[1]});
 let r=schedule(rows,conf);assert.equal(r.bottleneckCount,1);
 const edge=r.byId.get(1).bottleneck.deliveries[0];assert(edge.pastCommitment);assert.equal(iso(edge.commitment),date(5));
 rows[1].data.revisedEnd=date(9);
 assert.equal(schedule(rows,conf).bottleneckCount,0);
 rows[1].data.fieldPlan.target=date(6);
 assert.equal(schedule(rows,conf).bottleneckCount,1);
 rows[1].data.start=date(8); // The child's own start now governs its remaining work.
 assert.equal(schedule(rows,conf).bottleneckCount,0);
});

test('El empate identifica ambas predecesoras aunque pertenezcan a rubros diferentes',()=>{
 const rows=[activity(1,4,6),activity(2,4,6,{}, {workCategory:'HVAC'}),activity(3,4,10,{remaining:1}),activity(4,4,5)];
 const r=schedule(rows,configs({3:[1,2,4]}));
 assert.equal(r.bottleneckCount,2);
 assert(r.byId.get(1).bottleneck.deliveries[0].shared);
 assert(r.byId.get(2).bottleneck.deliveries[0].shared);
 assert.equal(r.byId.get(4).bottleneck,null);
});

test('El bloqueo o vencimiento solo resalta trabajos que aún condicionan otra actividad',()=>{
 const conf=configs({2:[1]});
 const rows=[activity(1,3,4,{blockers:[{status:'open'}]}),activity(2,3,10,{remaining:1})];
 assert(schedule(rows,conf).byId.get(1).bottleneck.blocked);
 rows[0].data.fieldPlan.blockers[0].status='closed';
 assert.equal(schedule(rows,conf).bottleneckCount,0);
 rows[0]=activity(1,'2026-11-25','2026-12-01',{remaining:2});
 assert(schedule(rows,conf).byId.get(1).bottleneck.overdue);
 rows[0].data.progress=100;rows[0].data.workCompletedDate=date(3);
 assert.equal(schedule(rows,conf).bottleneckCount,0);
});

test('Una dependencia sobre un inicio registrado o una entrega terminada no genera alerta',()=>{
 const rows=[activity(1,'2026-11-30',5,{remaining:3},{progress:50}),activity(2,3,4,{rules:{1:{type:'SS',lag:7}}}),activity(3,3,4,{rules:{1:{type:'SF',lag:8}}})];
 const conf=configs({2:[1],3:[1]});
 assert.equal(schedule(rows,conf).bottleneckCount,0);
 rows[1].data.fieldPlan.rules[1]={type:'FF',lag:3};
 assert.equal(schedule(rows,conf).bottleneckCount,1);
 rows[1].data.progress=100;rows[1].data.workCompletedDate=date(3);
 assert.equal(schedule(rows,conf).bottleneckCount,0);
});

test('Las alertas respetan los cierres del calendario y señalan un pronóstico incompleto',()=>{
 const rows=[activity(1,4,6,{natural:true}),activity(2,3,7,{remaining:1}),activity(3,'','')];
 const r=schedule(rows,configs({2:[1,3]}),calendar);
 assert.equal(iso(r.byId.get(2).forecastEnd),date(8));
 assert.equal(r.byId.get(2).forecastPartial,true);
 assert.equal(r.bottleneckCount,1);
 assert.equal(schedule(rows,configs({1:[2],2:[1]})).bottleneckCount,0);
});

test('La reprogramación usa su propio intervalo y conserva el origen y los inicios desconocidos',()=>{
 const t=activity(1,'2026-11-10','2026-11-14',{},{
  revisedEnd:'2026-11-24',additionalEnds:[date(12)],proposalStarts:[null,date(10)]});
 const r=schedule([t,activity(2,3,3)],configs({2:[1]}));
 const n=r.byId.get(1);
 assert.equal(iso(n.originalStart),'2026-11-10');
 assert.equal(iso(n.start),date(10));assert.equal(n.duration,3);
 forecast(r,1,10,12);forecast(r,2,13,13);
 assert.deepEqual(n.periods.map(p=>[p.number,p.start||null,p.date]),[
  [1,'2026-11-10','2026-11-14'],[2,null,'2026-11-24'],[3,date(10),date(12)]
 ]);
 const kept=focus.historyFields(n.due.proposals.slice(1));
 assert.deepEqual(kept.proposalStarts,[date(10)]);assert.equal(kept.revisedEnd,date(12));
 assert.equal(focus.deadline({...t.data,...focus.historyFields([])},today).currentStart,'2026-11-10');
});

test('Fin a inicio protege la propuesta vigente y respeta una fecha real y las revisiones anteriores',()=>{
 const rows=[activity(1,1,7,{}, {revisedEnd:date(12),proposalStarts:[date(8)]}),
  activity(2,3,15),activity(3,3,4,{}, {after:1}),activity(4,3,20)];
 const target=rows[2].data;
 const config=configs({3:[1,2,4]});
 target.fieldPlan.rules={4:{type:'FF',lag:0}};
 const source={rows,config};schedule(rows,config,sevenDays);
 const before=serialize(source);
 assert.equal(context.fsMinimum(target,'',source),date(16));
 assert.equal(serialize(source),before);
 rows[1].data.workCompletedDate=date(2);
 assert.equal(context.fsMinimum(target,'',source),date(13));
 config.clear();rows[3].data.before=3;
 assert.equal(context.fsMinimum(target,'',source),date(13));
 rows[0].data.end='';assert.equal(context.fsStartLimit(target,source).missing,'A1');
});

test('Una referencia retirada no bloquea el Gantt y la fecha faltante de una predecesora activa muestra su anexo',()=>{
 const child=activity(73,10,10).data,parent=activity(71,3,5).data;
 parent.annex='2026-47-037';
 const source={rows:[parent,child],config:configs({73:[58,71]})};
 const before=context.criticalMode;
 try{
  context.criticalMode=true;
  assert.equal(context.fsStartError(child,date(10),source),'');
  assert.equal(context.fsStartLimit(child,source).name,'S47-37');
  parent.end='';
  assert.match(context.fsStartError(child,date(10),source),/fin de la predecesora S47-37/);
  context.criticalMode=false;
  assert.match(context.fsStartError(child,date(10),source),/no disponible/);
 }finally{context.criticalMode=before}
});
