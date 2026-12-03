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
vm.runInContext('var computeCriticalCPM=computeObraSchedule; configuredLinks={};',c);c.initImpactUI();
const read=k=>vm.runInContext(k,c);
async function check(){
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
 // Drag previews the same forecast as the point-and-click calendar.
 Object.assign(c,{innerWidth:900,requestAnimationFrame:()=>1,cancelAnimationFrame(){},refreshQueued:false});
 c.document.body={appendChild(){}};
 c.document.createElement=()=>({style:{},className:'',setAttribute(){},remove(){this.removed=true},offsetWidth:120,offsetHeight:30});
 for(const hostName of ['timeline','critical-gantt']){
  const host=el(hostName);host.scrollLeft=0;
  const bounds=()=>({left:60,top:80,width:60});
  let ghost,capture=null;
  const range={dataset:{resizeId:1,planStart:initial[0].start,planEnd:initial[0].end},closest:()=>host,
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
 admin=false;c.renderDateSelection('timeline',initial[0]);assert(!el('timeline-date-controls').innerHTML.includes('data-date-calendar'));
 console.log('Verified admin and viewer selections, dates for both diagrams, calendar and midpoint, milestone forecast, and explicit third proposal confirmation.');
}
check().catch(e=>{console.error(e);process.exit(1)});
