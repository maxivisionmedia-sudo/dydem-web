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
assert.equal(iso(res.byId.get(1).forecastEnd),'2026-12-04');assert.equal(res.byId.get(3).duration,0);assert.equal(iso(res.byId.get(3).forecastEnd),'2026-12-05');assert.deepEqual(Array.from(res.byId.get(1).crewConflicts),[2]);
const old=build([t(1,'2026-12-01','2026-12-02'),t(2,'2026-12-01','2026-12-02')],{1:[2],2:[1]});assert(old.cyclic);assert.equal(old.finish,null);
console.log('Calendarios, cierres, CPM, desfases y traslapes, hitos, trabajo restante, fechas proyectadas y cuadrillas verificados.');
