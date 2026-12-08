const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const app=require('node:path').resolve(__dirname,'..')+'/',dir=app;
const actualFocus=require(app+'dydem-activity-focus.js'),today=actualFocus.todayISO();
const after=d=>new Date(Date.parse(today+'T00:00:00Z')+d*86400000).toISOString().slice(0,10);
const els={},events=[],actions=[];
function el(id){
 return els[id]??={id,validity:{valid:true},showModal(){this.open=true},close(){this.open=false},handlers:{},
 addEventListener(type,fn){this.handlers[type]=fn},replaceChildren(){},reportValidity(){return true}};
}
const t=(id,from,to,extra={})=>({id,start:after(from),end:after(to),title:'Actividad '+id,annex:'A'+id,...extra});
const initial=[t(1,5,6),t(2,5,5,{after:1,fieldPlan:{milestone:true}}),t(3,30,32),t(4,-10,-5,{revisedEnd:after(-1)})];
const rows=initial.map(data=>({id:data.id,data,revision:2})),byId=new Map(initial.map(t=>[t.id,t]));
let admin=true;
const c=vm.createContext({
  document:{getElementById:el,addEventListener(){}},window:{addEventListener(){}},$:el,activityFocus:actualFocus,
  esc:String,isAdmin:()=>admin,canEditStep:()=>admin,criticalMode:true,criticalActivities:rows,criticalConfiguration:new Map(),
  configuredLinks:{},allActivityIndex:byId,lastSynced:new Map(initial.map(t=>[t.id,JSON.stringify(t)])),revisions:new Map(initial.map(t=>[t.id,2])),
  currentAccount:{id:'a'},cgDateDay:v=>actualFocus.validDate(v)?Date.parse(v+'T00:00:00Z')/86400000:null,
  cgISO:d=>new Date(d*86400000).toISOString().slice(0,10),cgDigits:n=>n+' día'+(n===1?'':'s'),saveBusy:false,
  loadCriticalPath:async()=>{},reloadActivities:async()=>{},persistScheduleFields:async(...args)=>{actions.push(args);return true}
});
for(const [file,root] of [['dydem-date-resize.js',dir],['dydem-seguimiento.js',dir],['dydem-obraplan.js',app]])vm.runInContext(fs.readFileSync(root+file,'utf8'),c);
vm.runInContext('var computeCriticalCPM=computeObraSchedule; var displayedCriticalPlan=computeCriticalCPM(criticalActivities,criticalConfiguration); configuredLinks={};',c);c.initImpactUI();
const read=k=>vm.runInContext(k,c);
function checkFlexibleDates(){
 const items=[t(21,1,4),t(22,9,11),t(23,16,17),t(24,2,5),t(25,18,21),
  t(26,-15,-11,{revisedEnd:after(15),proposalStarts:[after(12)]}),
  t(27,8,10,{progress:25}),t(28,16,17,{after:27}),
  t(29,2,4,{fieldPlan:{rules:{21:{type:'SS',lag:1}}}}),
  t(30,3,5,{fieldPlan:{rules:{21:{type:'FF',lag:0}}}}),
  t(31,2,3,{fieldPlan:{rules:{21:{type:'SF',lag:2}}}})];
 const source=items.map(data=>({id:data.id,data})),cfg=new Map([
  [22,{predecessors:[21]}],[23,{predecessors:[22,24]}],[25,{predecessors:[22,23]}],
  [26,{predecessors:[21]}],[27,{predecessors:[21]}],[29,{predecessors:[21]}],
  [30,{predecessors:[21]}],[31,{predecessors:[21]}]]);
 const baseline=c.computeObraSchedule(source,cfg);
 const preview=fields=>c.flexibleDatePreview(source,baseline,21,fields);
 const later=preview({end:after(7)}),result=id=>later.rows.find(r=>r.id===id).data;
 assert.equal(result(22).start,after(12));assert.equal(result(22).end,after(14));
 assert.equal(result(23).start,after(19));assert.equal(result(25).end,after(24));
 assert.equal(result(26).start,after(-15));assert.equal(result(26).end,after(-11));
 assert.equal(result(26).revisedEnd,after(18));assert.equal(result(26).proposalStarts[0],after(15));
 assert.equal(result(26).additionalEnds,undefined);assert.equal(result(27).start,after(8));
 assert.equal(result(28).start,after(16));assert.equal(result(29).start,after(2));
 assert.equal(result(30).start,after(6));assert.equal(result(31).start,after(2));
 const shiftedStart=preview({start:after(3)});
 assert.deepEqual(Array.from(shiftedStart.moves,x=>x.id),[29,31]);
 assert.equal(shiftedStart.moves[0].nextStart,after(4));
 const earlier=preview({end:after(3)});assert.equal(earlier.moves.find(r=>r.id===25).nextEnd,after(20));
 const nonDriving=c.flexibleDatePreview(source,baseline,24,{end:after(6)});
 assert.equal(nonDriving.moves.length,0);assert.equal(items[1].start,after(9));
}
function checkWaitingHandles(){
 const source=[t(41,-15,-8),t(42,-7,-4,{after:41}),t(43,-20,-12,{after:42,revisedEnd:after(-1),proposalStarts:[after(-3)]})].map(data=>({id:data.id,data,revision:1}));
 const config=new Map(),plan=c.computeCriticalCPM(source,config),schedule={rows:source,config,known:true};
 c.handlePlan=plan;vm.runInContext('displayedCriticalPlan=handlePlan',c);
 actualFocus.setReferences(plan.references,today);
 for(const record of source.slice(1)){
  const n=plan.byId.get(record.id),due=n.due;
  assert(due.waiting&&n.reference.projected&&!due.canAppend);
  assert(c.dateResizeAllowed(record.data,due));
  for(const host of ['critical-gantt','timeline']){
   const interval=c.diagramDateInterval(host,record.data,due);
   assert.equal(interval.start,c.cgISO(n.reference.from));assert.equal(interval.end,c.cgISO(n.reference.to));
   assert.equal(interval.kind,host==='critical-gantt'?'cpm':'projection');
   const markup=c.dateResizeRange(record.data,due,'24px','72px','forecast-grips',interval);
   assert.match(markup,/data-date-edge="start"/);assert.match(markup,/data-date-edge="end"/);
   assert(markup.includes('data-plan-start="'+interval.start+'" data-plan-end="'+interval.end+'"'));
   for(const edge of ['start','end']){
    const date=c.cgISO(c.cgDateDay(interval[edge])+1),d={record,due,interval,edge,host:el(host),schedule,baseline:plan};
    const fields=c.diagramEditFields(d,date);
    assert(!c.previewDateImpact(d,fields).editError);
    const patched={...record.data,...fields},saved=actualFocus.deadline(patched,today,null);
    assert.equal(saved.proposals.length,due.proposals.length);
    assert.equal(saved.currentStart,edge==='start'?date:interval.start);
    assert.equal(saved.current,edge==='end'?date:interval.end);
    if(due.revised)assert.deepEqual([patched.start,patched.end],[record.data.start,record.data.end]);
    const view=c.flexibleDatePreview(source,plan,record.id,fields);
    const refs=c.dependencyReferences(view.rows,config,today);
    assert.equal(c.cgISO(refs.get(record.id).from),saved.currentStart);
    assert.equal(c.cgISO(refs.get(record.id).to),saved.current);
    assert.equal(fields.flexReferences.at(-1).end,due.current);
    const tomorrow=c.dependencyReferences(view.rows,config,after(1));
    assert.equal(tomorrow.get(record.id).from,refs.get(record.id).from+1);
   }
  }
 }
 actualFocus.setReferences(new Map(),'');
 vm.runInContext('displayedCriticalPlan=computeCriticalCPM(criticalActivities,criticalConfiguration)',c);
}

function checkFreeDates(){
 const gantt=el('critical-gantt');
 const original=t(61,-20,-18,{revisedEnd:after(-10),proposalStarts:[after(-12)]});
 const child=t(62,-8,-6,{after:61}),grandchild=t(63,-5,-4,{after:62});
 const milestone=t(64,0,0,{fieldPlan:{milestone:true}}),undated={id:65,title:'Sin fechas'};
 const sample=[original,child,grandchild,milestone,undated].map(data=>({id:data.id,data,revision:1}));
 const registered=JSON.stringify(sample.map(row=>row.data));
 c.criticalActivities=sample;c.ganttFreeDates=true;
 function reload(){
  vm.runInContext('displayedCriticalPlan=computeCriticalCPM(criticalActivities,criticalConfiguration)',c);
  actualFocus.setReferences(c.displayedCriticalPlan.references,today);
 }
 function setBase(id,start,end,edge='end'){
  c.openDatePicker(gantt,id,edge);
  assert.equal(el('diagram-picker').open,true);assert.equal(el('diagram-picker-date').min,'');
  el('diagram-picker-date').value=start;el('diagram-free-end').value=end;
  el('diagram-picker-date').handlers.input();el('diagram-free-end').handlers.input();
  const sent=actions.length;
  el('diagram-picker-form').onsubmit({preventDefault(){}});
  if(end<start&&id!==64){assert.equal(actions.length,sent);return}
  assert.equal(actions.length,sent+1);
  const [record,fields,,host]=actions.at(-1);
  assert.equal(host,gantt.id);assert.deepEqual(Object.keys(fields),['ganttDateBase']);
  assert.equal(record.id,id);
  Object.assign(sample.find(row=>row.id===id).data,JSON.parse(JSON.stringify(fields)));
  reload();
 }
 reload();setBase(61,after(5),after(7));
 // Unedited descendants keep their previous gap and duration throughout the chain.
 assert.equal(c.cgISO(c.displayedCriticalPlan.byId.get(62).earlyStart),after(9));
 assert.equal(c.cgISO(c.displayedCriticalPlan.byId.get(63).earlyStart),after(12));
 setBase(62,after(-6),after(-8));
 assert.match(el('diagram-picker-summary').textContent,/posterior al inicio/);
 el('diagram-picker').close();el('diagram-picker').handlers.close();
 setBase(62,after(-8),after(-6));
 const interval=(id,host=gantt.id)=>c.diagramDateInterval(host,sample.find(r=>r.id===id).data,c.displayedCriticalPlan.byId.get(id).due);
 assert.equal(interval(62).start,after(-8));assert.equal(interval(62).kind,'manual');
 assert.notEqual(interval(62,'timeline').kind,'manual');
 assert(c.dateResizeAllowed(milestone,actualFocus.deadline(milestone),gantt.id));
 setBase(64,after(-14),'');assert.equal(milestone.ganttDateBase.end,after(-14));
 setBase(65,after(14),after(14));assert.equal(interval(65).start,after(14));
 // Dragging a single edge uses the very same write as the date-pair dialog.
 const d={host:gantt,record:sample[1],due:c.displayedCriticalPlan.byId.get(62).due,edge:'end',interval:interval(62)};
 d.target=c.resizeTarget({...d,base:c.cgDateDay(after(-6))},1);
 c.submitDateEdit(d);assert.equal(actions.at(-1)[1].ganttDateBase.start,after(-8));
 assert.equal(actions.at(-1)[1].ganttDateBase.end,after(-5));
 c.ganttFreeDates=false;reload();
 assert.equal(interval(62).kind,'cpm');assert.equal(interval(62).start,after(8));
 assert.equal(interval(62).end,after(10));
 assert(c.displayedCriticalPlan.byId.get(63).earlyStart>=c.cgDateDay(after(11)));
 assert(c.displayedCriticalPlan.byId.get(62).forecastStart>=c.cgDateDay(after(8)));
 assert.equal(JSON.stringify(sample.map(({data:{ganttDateBase,...other}})=>other)),registered);
 c.ganttFreeDates=true;reload();assert.equal(interval(62).start,after(-8));
 original.additionalEnds=[after(25)];original.proposalStarts.push(after(20));reload();
 assert.equal(c.displayedCriticalPlan.byId.get(61).manual,null);assert.equal(interval(61).start,after(20));
 admin=false;assert.equal(c.dateResizeAllowed(milestone,actualFocus.deadline(milestone),gantt.id),false);
 admin=true;c.ganttFreeDates=false;c.criticalActivities=rows;reload();
}

async function check(){
 checkFlexibleDates();checkWaitingHandles();
 const results=c.scheduleImpact(rows,new Map(),1,{end:after(8)});
 assert.match(results.description,/1 sucesora cambia de pronóstico/);assert.match(results.description,/hito «Actividad 2» se retrasa 2 días/);assert.match(results.names[0],/Hito.*A2/);
 for(const host of ['timeline','critical-gantt']){
  c.renderDateSelection(host,{...initial[0]});assert.match(el(host+'-date-controls').innerHTML,/Inicio/);
  if(host==='timeline')assert.match(el(host+'-date-controls').innerHTML,/data-open-unified/);
  c.openDatePicker(el(host),3,'end');assert(el('diagram-picker').open);
  el('diagram-picker-date').value=after(31);c.updateDatePicker();assert.equal(el('diagram-picker-submit').disabled,false);
  el('diagram-picker-form').onsubmit({preventDefault(){}}); // affects overall finish so confirmed
  if(el('impact-dialog').open)await el('impact-accept').onclick();
  assert.equal(actions.at(-1)[1].end,after(31));assert.equal(actions.at(-1)[3],host);
  c.openDatePicker(el(host),4,'end');assert.equal(el('diagram-picker-date').min,today);
  el('diagram-picker-date').value=today;c.updateDatePicker();const count=actions.length;
  el('diagram-picker-form').onsubmit({preventDefault(){}});assert(el('impact-dialog').open);assert.equal(actions.length,count);
  assert.match(el('impact-accept').textContent,/Registrar propuesta 3 para/);await el('impact-accept').onclick();assert.deepEqual(Array.from(actions.at(-1)[1].additionalEnds),[today]);assert.equal(actions.at(-1)[1].proposalStarts.at(-1),today);
  c.openDatePicker(el(host),1,'end');el('diagram-picker-date').value=after(8);c.updateDatePicker();el('diagram-picker-form').onsubmit({preventDefault(){}});assert(el('impact-dialog').open);
  assert.match(el('impact-list').innerHTML,/Hito.*Actividad 2/);el('impact-cancel').onclick();
 }
 // A rejected write keeps the draft open and displays the server's specific reason.
 const persist=c.persistScheduleFields;
 const reason='La actividad A2 puede iniciar a partir del '+after(9)+' por su predecesora A1.';
 const main=fs.readFileSync(app+'dydem.js','utf8');
 const saveSource=main.slice(main.indexOf('async function persistScheduleFields('),main.indexOf('function timelineData('));
 const queries=[];
 Object.assign(c,{cloud:{rpc:async(name,input)=>{queries.push([name,input]);return {error:{message:reason,code:'23514'}}}},
  syncState(){},setEditFeedback(){},render(){},renderCriticalGantt(){},isDirty:()=>false,savePending:false,refreshQueued:false,
  messageError:error=>error.message});
 vm.runInContext(saveSource,c);
 c.openDatePicker(el('critical-gantt'),4,'end');el('diagram-picker-date').value=today;c.updateDatePicker();
 el('diagram-picker-form').onsubmit({preventDefault(){}});
 const draft=el('impact-dates').textContent;
 await el('impact-accept').onclick();
 assert.equal(el('impact-note').textContent,reason);assert.equal(queries.length,1);assert.equal(queries[0][0],'update_activity');
 assert(el('impact-dialog').open);assert.equal(el('impact-dates').textContent,draft);assert.equal(el('impact-accept').disabled,false);
 c.persistScheduleFields=persist;el('impact-cancel').onclick();
 // Drag previews the same forecast as the point-and-click calendar.
 Object.assign(c,{innerWidth:900,requestAnimationFrame:()=>1,cancelAnimationFrame(){},refreshQueued:false});
 c.document.body={appendChild(){}};
 c.document.createElement=()=>({style:{},className:'',setAttribute(){},remove(){this.removed=true},offsetWidth:120,offsetHeight:30});
 for(const hostName of ['timeline','critical-gantt']){
  const host=el(hostName);host.scrollLeft=0;
  const bounds=()=>({left:60,top:80,width:60});
  let ghost,capture=null;
  const range={dataset:{editKind:hostName==='critical-gantt'?'cpm':'plan',resizeId:1,planStart:initial[0].start,planEnd:initial[0].end},closest:()=>host,
   isConnected:true,className:'date-resize-range',classList:{add(){},remove(){}},style:{cssText:'left:30px;width:60px'},
   getBoundingClientRect:bounds,parentElement:{getBoundingClientRect:()=>({left:30})},before(ele){ghost=ele}};
  const button={dataset:{dateEdge:'end'},parentElement:range,getBoundingClientRect:bounds,
   setPointerCapture(id){capture=id},hasPointerCapture:id=>capture===id,releasePointerCapture(){capture=null}};
  const d=c.beginDateResize(button,{pointerId:7,clientX:85});assert(d);assert.equal(ghost.hidden,true);
  c.showResize(d,2);assert.equal(ghost.hidden,false);assert(d.tip.textContent.includes('(+2 días)'));
  assert.match(d.tip.textContent,/hito «Actividad 2»/);assert.equal(d.range.style.width,'120px');
  const before=actions.length;c.finishDateResize(false);assert.equal(actions.length,before);assert.equal(ghost.removed,true);
 }
 const due=c.activityFocus.deadline(initial[0]);assert(c.dateResizeAllowed(initial[0],due));assert(!c.dateResizeAllowed(initial[1],c.activityFocus.deadline(initial[1])));
 const ongoing=t(5,-9,-3,{revisedEnd:after(8)});assert.deepEqual(Object.keys(c.resizeFields(ongoing,c.activityFocus.deadline(ongoing),'end',after(5))),['revisedEnd']);
 // Editing a dependency-shifted CPM bar uses both displayed dates and its working duration.
 const gantt=el('critical-gantt'),child=t(5,1,4,{after:1,fieldPlan:{plannedDays:3,crew:'HVAC'}});
 const history=t(6,-30,-20,{revisedEnd:after(-8),additionalEnds:[after(8)],proposalStarts:[after(-10),after(3)]});
 const legacy=t(7,-20,-10,{revisedEnd:after(7)});
 const expired=t(8,-6,-4,{after:1});
 rows.push(...[child,history,legacy,expired].map(data=>({id:data.id,data,revision:2})));
 vm.runInContext('displayedCriticalPlan=computeCriticalCPM(criticalActivities,criticalConfiguration)',c);
 function edit(t,edge,value){
  const due=actualFocus.deadline(t),record=rows.find(r=>r.id===t.id);
  const interval=c.diagramDateInterval(gantt.id,t,due);
  const state={host:gantt,record,due,interval,edge};
  return {interval,fields:c.diagramEditFields(state,value),bounds:c.dateEditBounds(state),state};
 }
 const extended=edit(child,'end',after(11));
 assert.equal(extended.interval.start,after(7));assert.equal(extended.interval.end,after(9));
 assert.equal(extended.fields.start,after(7));assert.equal(extended.fields.fieldPlan.plannedDays,5);
 assert.equal(extended.fields.fieldPlan.crew,'HVAC');
 assert(!c.previewDateImpact(extended.state,extended.fields).editError);
 const earlier=edit(child,'start',after(2));assert(c.previewDateImpact(earlier.state,earlier.fields).editError);
 const shorter=edit(child,'start',after(8));assert.equal(shorter.fields.end,after(9));assert.equal(shorter.fields.fieldPlan.plannedDays,2);
 const last=edit(history,'end',after(9));assert.equal(last.interval.start,after(3));assert.equal(last.interval.label,'Propuesta 3');
 assert.deepEqual(Object.keys(last.fields),['additionalEnds']);assert.deepEqual(Array.from(last.fields.additionalEnds),[after(9)]);
 const point=edit(legacy,'end',after(4));assert.equal(point.interval.start,after(7));assert.equal(point.bounds.min,today);
 assert.deepEqual(Object.keys(point.fields),['revisedEnd']);
 const next=edit(expired,'start',after(8));assert.deepEqual(Array.from(next.fields.proposalStarts),[after(8)]);
 assert.equal(next.fields.revisedEnd,after(9));assert(!('start' in next.fields));assert(!('end' in next.fields));
 checkFreeDates();
 admin=false;c.renderDateSelection('timeline',initial[0]);assert(!el('timeline-date-controls').innerHTML.includes('data-date-calendar'));
 console.log('Verified admin and viewer selections, dates for both diagrams, calendar and midpoint, milestone forecast, and explicit third proposal confirmation.');
}
check().catch(e=>{console.error(e);process.exit(1)});
