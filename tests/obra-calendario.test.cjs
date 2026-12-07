const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=__dirname+'/../';
const focus={...require(root+'dydem-activity-focus.js'),todayISO:()=> '2026-12-02'};
const day=v=>Math.round(Date.parse(v+'T00:00:00Z')/86400000),iso=d=>new Date(d*86400000).toISOString().slice(0,10);
const c=vm.createContext({activityFocus:focus,cgDateDay:v=>focus.validDate(v)?day(v):null,cgISO:iso});vm.runInContext(fs.readFileSync(root+'dydem-obraplan.js','utf8'),c);
const setCal=cal=>{c.cal=cal;vm.runInContext('obraCalendar=cal',c)};
function t(id,start,end,fields={},more={}){return {id,data:{id,title:'Actividad '+id,start,end,...more,fieldPlan:fields}}}
function build(rows,deps={}){return c.computeObraSchedule(rows,new Map(Object.entries(deps).map(([id,ids])=>[+id,{included:true,predecessors:ids}])))}
function checkDays(n,a,b){assert.equal(iso(n.earlyStart),a);assert.equal(iso(n.earlyEnd),b)}
setCal({week:[1,2,3,4,5,6],closed:[]});
let res=build([t(1,'2026-12-05','2026-12-06',{plannedDays:2}),t(2,'2026-12-05','2026-12-05')],{2:[1]});
checkDays(res.byId.get(1),'2026-12-05','2026-12-07');checkDays(res.byId.get(2),'2026-12-08','2026-12-08');assert.equal(res.byId.get(1).critical,true);
setCal({week:[1,2,3,4,5,6],closed:['2026-12-07']});res=build([t(1,'2026-12-05','2026-12-06',{plannedDays:2}),t(2,'2026-12-05','2026-12-06',{natural:true})]);
checkDays(res.byId.get(1),'2026-12-05','2026-12-08');checkDays(res.byId.get(2),'2026-12-05','2026-12-06');
for(const week of [[1,3,6],[0],[0,1,2,3,4,5,6]]){
 setCal({week,closed:['2026-12-04','2026-12-07','2026-12-16']});
 for(let base=day('2026-12-02');base<day('2026-12-10');base++)for(let steps=-13;steps<=13;steps++){
  let expected=base;for(let n=0;n<Math.abs(steps);n++){do expected+=Math.sign(steps);while(!c.planIsWorkDay(expected))}
  assert.equal(c.moveWork(base,steps),expected);
 }
}
setCal({week:[0,1,2,3,4,5,6],closed:[]});
for(const [type,days] of [['FS',['2026-12-08','2026-12-09']],['SS',['2026-12-05','2026-12-06']],['FF',['2026-12-06','2026-12-07']],['SF',['2026-12-04','2026-12-05']]]){
 res=build([t(1,'2026-12-03','2026-12-05'),t(2,'2026-12-01','2026-12-02',{rules:{1:{type,lag:2}}})],{2:[1]});checkDays(res.byId.get(2),...days);
}
res=build([t(1,'2026-11-20','2026-11-27',{remaining:3,crew:'HVAC'},{progress:60}),t(2,'2026-12-02','2026-12-02',{crew:'hvac'}),t(3,'','',{milestone:true,target:'2026-12-03'})],{3:[1]});
assert.equal(iso(res.byId.get(1).forecastEnd),'2026-12-04');assert.equal(res.byId.get(3).duration,0);assert.equal(iso(res.byId.get(3).forecastEnd),'2026-12-08');assert.deepEqual(Array.from(res.byId.get(1).crewConflicts),[2]);
const old=build([t(1,'2026-12-01','2026-12-02'),t(2,'2026-12-01','2026-12-02')],{1:[2],2:[1]});assert(old.cyclic);assert.equal(old.finish,null);
console.log('Calendarios, cierres, CPM, desfases y traslapes, hitos, trabajo restante, fechas proyectadas y cuadrillas verificados.');

// An expired commitment remains on its owner. Daily references stay outside the saved data.
setCal({week:[0,1,2,3,4,5,6],closed:[]});
const chain=[t(1,'2026-11-29','2026-12-01'),t(2,'2026-12-04','2026-12-06'),t(3,'2026-12-07','2026-12-08')];
const deps={2:[1],3:[2]}, original=JSON.stringify(chain);
function asOf(today,rows=chain,links=deps){focus.todayISO=()=>today;return build(rows,links)}
let daily=asOf('2026-12-06');
assert(daily.byId.get(1).due.canAppend);
for(const id of [2,3]){
 const n=daily.byId.get(id);assert(n.due.waiting);assert.equal(n.due.canAppend,false);assert.equal(n.delayStart,null);assert.equal(n.delayEnd,null);
}
checkDays(daily.byId.get(2),'2026-12-09','2026-12-11');checkDays(daily.byId.get(3),'2026-12-12','2026-12-13');
assert.equal(iso(daily.byId.get(2).forecastStart),'2026-12-09');
assert.equal(iso(daily.byId.get(3).forecastStart),'2026-12-12');
daily=asOf('2026-12-07');checkDays(daily.byId.get(2),'2026-12-10','2026-12-12');
const projected=c.referenceTask(chain[1].data,daily.byId.get(2).reference);
assert.equal(projected.start,'2026-12-10');assert.equal(projected.revisedEnd,undefined);assert.equal(JSON.stringify(chain),original);
const revised=structuredClone(chain);revised[0].data.revisedEnd='2026-12-12';revised[0].data.proposalStarts=['2026-12-09'];
// The existing save transaction has moved registered successors with the new proposal.
revised[1].data.start='2026-12-15';revised[1].data.end='2026-12-17';revised[2].data.start='2026-12-18';revised[2].data.end='2026-12-19';
daily=asOf('2026-12-08',revised);checkDays(daily.byId.get(2),'2026-12-15','2026-12-17');
assert.equal(daily.byId.get(2).reference.projected,false);assert(daily.byId.get(2).due.waiting);
daily=asOf('2026-12-14',revised);checkDays(daily.byId.get(2),'2026-12-17','2026-12-19');assert(daily.byId.get(1).due.canAppend);
const done=structuredClone(chain);done[0].data.progress=100;done[0].data.workCompletedDate='2026-12-05';
daily=asOf('2026-12-09',done);assert(!daily.byId.get(2).due.waiting);assert(daily.byId.get(2).due.canAppend);
const special=structuredClone(chain);special[1].data.fieldPlan.rules={1:{type:'SS',lag:0}};
daily=asOf('2026-12-09',special);assert(!daily.byId.get(2).due.waiting);assert(daily.byId.get(2).due.canAppend);
const further=t(4,'2026-12-01','2026-12-18');
daily=asOf('2026-12-09',[...chain,further],{2:[1,4],3:[2]});
assert.equal(iso(daily.byId.get(2).reference.from),'2026-12-19');assert.equal(iso(daily.byId.get(2).earlyStart),'2026-12-19');
setCal({week:[1,2,3,4,5],closed:['2026-12-07']});
const weekend=[t(1,'2026-12-01','2026-12-03'),t(2,'2026-12-04','2026-12-04')];
daily=asOf('2026-12-06',weekend,{2:[1]});checkDays(daily.byId.get(2),'2026-12-08','2026-12-08');
const withRevision=structuredClone(weekend);Object.assign(withRevision[1].data,{start:'2026-11-01',end:'2026-11-02',revisedEnd:'2026-12-04',proposalStarts:['2026-12-04']});
daily=asOf('2026-12-06',withRevision,{2:[1]});const view=c.referenceTask(withRevision[1].data,daily.byId.get(2).reference);
assert.equal(view.end,'2026-11-02');assert.equal(view.revisedEnd,'2026-12-08');assert.equal(view.proposalStarts.length,1);
console.log('Verificadas espera, referencia diaria, nueva propuesta, fin real, convergencia, desfase, calendario y conservación del historial.');

focus.setReferences(daily.references,'2026-12-06');
assert.equal(focus.matchesFilter(withRevision[1].data,'overdue',{today:'2026-12-06'}),false);
assert.equal(focus.matchesFilter(withRevision[0].data,'overdue',{today:'2026-12-06'}),true);
assert.equal(focus.deadline(withRevision[1].data,'2026-12-06').proposals.length,1);
focus.setReferences(new Map(),'');

const shell=vm.createContext({activityFocus:focus});
vm.runInContext(fs.readFileSync(root+'dydem-obraplan.js','utf8'),shell);
assert.equal(shell.refreshDependencyReferences([],new Map()).size,0);
