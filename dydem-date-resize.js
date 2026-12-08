let activeDateResize=null,timelineDateSelection=null,datePickerEdit=null;
const resizeDayMs=86400000;
const resizeDay=iso=>Date.parse(iso+'T00:00:00Z')/resizeDayMs;
const resizeISO=day=>new Date(day*resizeDayMs).toISOString().slice(0,10);
function freeDateEditing(host){
 return host==='critical-gantt'&&typeof ganttFreeDates!=='undefined'&&ganttFreeDates&&isAdmin();
}
function dateResizeAllowed(t,due,host=''){
 if(host&&freeDateEditing(host))return true;
 return !t.fieldPlan?.milestone&&canEditStep(0)&&activityFocus.validDate(t.start)&&due.original>=t.start&&
  !activityFocus.finished(t)&&!activityFocus.workDone(t)&&!due.actual;
}
// Resolve both dates from the same interval the user sees in this diagram.
function diagramDateInterval(host,t,due){
 const gantt=host==='critical-gantt',node=gantt?displayedCriticalPlan?.byId.get(Number(t.id)):null;
 if(freeDateEditing(host)){
  const base=savedGanttDates(t,due);
  const start=Number.isFinite(node?.start)?cgISO(node.start):base?.start||due.currentStart||due.current||activityFocus.todayISO();
  const end=Number.isFinite(node?.end)?cgISO(node.end):base?.end||due.current||start;
  return {kind:'manual',label:'Base del Gantt',start,end,flexible:false};
 }
 const ref=node?.reference??activityFocus.referenceFor(t);
 const latest=due.proposals.at(-1);
 const expiredWaiting=due.waiting&&due.current<activityFocus.todayISO();
 const flexible=!!ref&&(ref.variable||ref.projected||expiredWaiting)&&Number.isFinite(ref.release);
 const basis=flexible?{flexible:true,release:ref.release}:{flexible:false};
 const shiftedCPM=latest&&due.waiting&&Number.isFinite(node?.earlyStart)&&
  (node.earlyStart>cgDateDay(latest.start||latest.date)||node.earlyEnd>cgDateDay(latest.date));
 const projected=ref?.projected||expiredWaiting||shiftedCPM;
 if(latest&&!projected&&!node?.manual)return {kind:'revision',endOnly:!latest.start,start:latest.start||latest.date,end:latest.date,label:'Propuesta '+latest.number,...basis};
 if(gantt&&Number.isFinite(node?.earlyStart)&&Number.isFinite(node.earlyEnd))
  return {kind:'cpm',start:cgISO(node.earlyStart),end:cgISO(node.earlyEnd),label:'CPM',...basis};
 if(ref?.projected)return {kind:'projection',start:cgISO(ref.from),end:cgISO(ref.to),label:'Fechas previstas',...basis};
 return {kind:'plan',start:due.currentStart,end:due.current,label:'',...basis};
}
function sameEditInterval(a,b){return a.kind===b.kind&&a.start===b.start&&a.end===b.end&&a.endOnly===b.endOnly&&!!a.flexible===!!b.flexible&&a.release===b.release}
function renderDateSelection(host,t){
 const box=document.getElementById(host+'-date-controls');
 if(!box)return;
 box.hidden=!t;
 if(!t){box.replaceChildren();return}
 const due=activityFocus.deadline(t),editable=dateResizeAllowed(t,due,host);
 const interval=diagramDateInterval(host,t,due);
 const buttons=editable?['start','end'].filter(edge=>edge!=='start'||!due.canAppend||host==='critical-gantt').map(edge=>{
  const date=edge==='start'&&interval.endOnly?'Definir inicio':(edge==='start'?'Inicio':interval.kind==='manual'?'Fin':'Fin vigente')+' · '+shortDate(interval[edge]);
  return '<button type="button" class="btn secondary selected-date" data-date-calendar="'+edge+'" data-date-owner="'+Number(t.id)+'" data-date-host="'+host+'">' +esc(date)+'</button>';
 }).join(''):'';
 box.innerHTML='<strong>'+esc(activityRef(t))+(editable&&interval.label?' · '+esc(interval.label):'')+'</strong>'+(interval.kind!=='manual'&&activityFocus.referenceFor(t)?.projected?'<span>'+esc(dependencyReferenceNote(t))+'</span>':'')+buttons+(host==='timeline'?'<button type="button" class="btn secondary" data-open-unified="'+Number(t.id)+'">Ficha</button>':'');
}
function resizeScheduleSource(host){
 if(host.id==='critical-gantt')return {rows:criticalActivities,config:criticalConfiguration,known:true};
 const config=new Map(Object.entries(configuredLinks||{}).map(([id,c])=>[Number(id),{included:c.included!==false,predecessors:c.ids}]));
 return {rows:[...allActivityIndex.values()].map(t=>({id:Number(t.id),data:t})),config,known:configuredLinks!==null};
}
function previewDateImpact(d,fields){
 if(!d.schedule)d.schedule=resizeScheduleSource(d.host);
 if(!d.schedule.known)return {description:'Dependencias pendientes de verificar.',names:[],uncertain:true};
 if(!d.baseline)d.baseline=computeCriticalCPM(d.schedule.rows,d.schedule.config);
 const expected=['cpm','projection'].includes(d.interval?.kind)&&!d.due.canAppend?{kind:d.interval.kind,
  start:fields.proposalStarts?.at(-1)??fields.start,end:fields.additionalEnds?.at(-1)??fields.revisedEnd??fields.end}:null;
 return scheduleImpact(d.schedule.rows,d.schedule.config,d.record.id,fields,d.baseline,expected);
}
function dateEditLabel(d){
 if(d.interval?.kind==='manual')return 'Ajustar '+(d.edge==='start'?'inicio':'fin')+' de la base';
 if(d.due.canAppend)return 'Registrar propuesta '+(d.due.proposals.length+2);
 if(d.interval?.label)return 'Ajustar '+(d.edge==='start'?'inicio':'fin')+' · '+d.interval.label;
 if(d.edge==='start')return 'Ajustar inicio';
 return d.due.revised?'Ajustar fin de propuesta '+(d.due.proposals.length+1):'Ajustar fin';
}
function resizeShiftLabel(before,after){
 const days=after-before,quantity=Math.abs(days);
 return shortDate(resizeISO(before))+' → '+shortDate(resizeISO(after))+' ('+(days>0?'+':'')+days+' '+(quantity===1?'día':'días')+')';
}
function dateEditBounds(d){
 const {record,due,interval,edge}=d,t=record.data;
 if(interval.kind==='manual')return {min:!t.fieldPlan?.milestone&&edge==='end'?interval.start:'',max:!t.fieldPlan?.milestone&&edge==='start'?interval.end:''};
 const floor=fsMinimum(t,due.revised||due.canAppend?activityFocus.firstProposalDate():'');
 if(edge==='start')return {min:floor,max:due.canAppend?'':interval.end};
 if(interval.endOnly||due.canAppend&&d.host.id!=='critical-gantt')return {min:floor,max:''};
 return {min:[floor,interval.start].sort().at(-1),max:''};
}
function diagramEditFields(d,date){
 const {record,due,edge,interval}=d,t=record.data;
 const start=edge==='start'?date:interval.start,end=edge==='end'?date:interval.end;
 let fields;
 if(due.canAppend&&d.host.id==='critical-gantt'){
  const a=edge==='start'?date:[fsMinimum(t,activityFocus.firstProposalDate()),start].sort().at(-1);
  fields=activityFocus.historyFields([...due.proposals,{start:a,date:edge==='end'?date:[a,end].sort().at(-1)}]);
 }else if((interval.kind==='cpm'||interval.kind==='projection')&&!due.canAppend){
  if(due.revised){
   const periods=due.proposals.slice();periods[periods.length-1]={start,date:end};
   fields=activityFocus.historyFields(periods);
  }else{
   fields={start,end};
   if(Number.isInteger(t.fieldPlan?.plannedDays)){
    const days=Math.max(1,workCount(resizeDay(start),resizeDay(end),!!t.fieldPlan.natural));
    if(days!==t.fieldPlan.plannedDays)fields.fieldPlan={...t.fieldPlan,plannedDays:days};
   }
  }
 }else fields=resizeFields(t,due,edge,date);
 if(interval.flexible&&!due.canAppend){
  const source=d.schedule??=resizeScheduleSource(d.host),patched={...t,...fields};
  const rows=source.rows.map(r=>Number(r.id)===Number(record.id)?{id:record.id,data:patched}:r);
  const ref=dependencyReferences(rows,source.config,activityFocus.todayISO()).get(Number(record.id));
  const next=activityFocus.deadline(patched);
  if(Number.isFinite(ref?.release)){
   fields.diagramBasis={number:next.proposals.length+1,start:next.currentStart,end:next.current,release:cgISO(ref.release)};
   const references=Array.isArray(t.flexReferences)?t.flexReferences:[],last=references.at(-1);
   const num=due.proposals.length+1;
   const continuing=last?.number===num&&last.lastStart===due.currentStart&&last.lastEnd===due.current;
   const original=continuing?last:{number:num,start:due.currentStart,end:due.current};
   fields.flexReferences=[...(continuing?references.slice(0,-1):references),{...original,lastStart:next.currentStart,lastEnd:next.current}];
  }
 }
 if(t.ganttDateBase)fields.ganttDateBase=null;
 return fields;
}
function manualDateError(start,end){
 if(!activityFocus.validDate(start)||!activityFocus.validDate(end))return 'Elige un inicio y un fin válidos.';
 return end<start?'El fin debe ser igual o posterior al inicio.':'';
}
function saveFreeGanttDates(d,start,end){
 if(!freeDateEditing(d.host.id))return;
 const error=manualDateError(start,end);
 if(error){syncState(error,true);return}
 const base={start,end,proposal:d.due.proposals.length+1,sourceStart:d.due.currentStart,sourceEnd:d.due.current};
 return persistScheduleFields(d.record,{ganttDateBase:base},'Base del Gantt guardada · '+shortDate(start)+' – '+shortDate(end),d.host.id);
}
function submitDateEdit(d){
 const date=resizeISO(d.target);
 if(d.interval.kind==='manual'){
  const milestone=d.record.data.fieldPlan?.milestone;
  return saveFreeGanttDates(d,milestone||d.edge==='start'?date:d.interval.start,milestone||d.edge==='end'?date:d.interval.end);
 }
 const fields=diagramEditFields(d,date);
 const start=fields.start||fields.proposalStarts?.at(-1)||d.due.currentStart;
 const error=fsStartError(d.record.data,start);if(error){syncState(error,true);return}
 const impact=previewDateImpact(d,fields);
 if(impact.editError){syncState(impact.editError,true);return}
 if(d.interval.flexible||d.due.canAppend||impact.flexible?.length||impact.names.length||impact.finishChanged||impact.uncertain){
  showImpactDialog(d,fields,dateEditLabel(d),impact);return;
 }
 void persistScheduleFields(d.record,fields,'Fecha guardada · '+shortDate(date),d.host.id);
}
function openDatePicker(host,id,edge){
 if(saveBusy||datePickerEdit||activeDateResize)return;
 const record=resizeRecord(id,host.id==='critical-gantt');
 if(!record||!Number.isInteger(record.revision))return;
 const due=activityFocus.deadline(record.data),start=edge==='start';
 if(!dateResizeAllowed(record.data,due,host.id)||start&&due.canAppend&&host.id!=='critical-gantt')return;
 const interval=diagramDateInterval(host.id,{...record.data,id},due);
 const d={host,record,edge,due,interval,base:resizeDay(interval[edge])};
 const input=$('diagram-picker-date'),endInput=$('diagram-free-end');
 const manual=interval.kind==='manual',showEnd=manual&&!record.data.fieldPlan?.milestone;
 $('diagram-free-end-field').hidden=!showEnd;endInput.disabled=!showEnd;endInput.required=showEnd;
 const bounds=manual?{min:'',max:''}:dateEditBounds(d);
 input.min=bounds.min;input.max=bounds.max;
 input.value=manual?interval.start:due.canAppend?[bounds.min,interval[edge]].sort().at(-1):interval[edge];
 endInput.value=showEnd?interval.end:'';
 datePickerEdit=d;
 $('diagram-picker-name').textContent=activityRef({...record.data,id});
 $('diagram-picker-title').textContent=manual?'Editar base del Gantt':dateEditLabel(d);
 $('diagram-picker-label').textContent=manual?(showEnd?'Inicio de la base':'Fecha del hito'):due.canAppend?(start?'Inicio':'Fin')+' de la nueva propuesta':(start?'Inicio':'Fin')+' · '+(interval.label||'Propuesta vigente');
 updateDatePicker();$('diagram-picker').showModal();
 if(manual)(!start&&showEnd?endInput:input).focus?.();
}
function updateDatePicker(){
 const d=datePickerEdit,input=$('diagram-picker-date');
 if(!d)return;
 if(d.interval.kind==='manual'){
  const start=input.value,end=d.record.data.fieldPlan?.milestone?start:$('diagram-free-end').value;
  const error=manualDateError(start,end),base=savedGanttDates(d.record.data,d.due);
  $('diagram-picker-submit').disabled=!!error||base?.start===start&&base?.end===end;
  $('diagram-picker-submit').textContent='Guardar base del Gantt';
  $('diagram-picker-summary').textContent=error||'Al apagar el ajuste libre se aplicarán las dependencias a estas fechas.';
  return;
 }
 const valid=input.validity.valid&&activityFocus.validDate(input.value);
 d.target=valid?resizeDay(input.value):d.base;
 const active=valid&&(d.target!==d.base||d.due.canAppend||d.edge==='start'&&d.interval.endOnly);
 const impact=active?previewDateImpact(d,diagramEditFields(d,input.value)):null;
 $('diagram-picker-submit').disabled=!active||!!impact?.editError;
 $('diagram-picker-submit').textContent=d.due.canAppend?'Revisar nueva propuesta':'Aplicar ajuste';
 $('diagram-picker-summary').textContent=active?resizeShiftLabel(d.base,d.target)+' · '+(impact.editError||impact.description):'';
}
function dateResizeRange(t,due,left,width,lane='',interval=null,allowLateStart=interval!==null){
 const grips=['start','end'].filter(edge=>edge!=='start'||!due.canAppend||allowLateStart).map(edge=>{
  const label=(edge==='start'?'Ajustar inicio':'Ajustar fin')+(interval?.label?' · '+interval.label:'')+' · '+(t.annex||t.title);
  return `<button type="button" class="date-grip grip-${edge}" data-date-edge="${edge}" aria-label="${esc(label)}" title="${esc(label)} · Arrastra o usa ← →"></button>`;
 }).join('');
 return `<div class="date-resize-range ${lane}" data-resize-id="${t.id}" data-plan-start="${interval?.start??due.currentStart}" data-plan-end="${interval?.end??due.current}" data-edit-kind="${interval?.kind||'plan'}" style="left:${left};width:${width}">${lane==='proposal-lane'?'<span class="date-plan-name">Propuesta '+(due.proposals.length+1)+'</span>':''}${grips}</div>`;
}
function resizeRecord(id,gantt){
 if(gantt){const row=criticalActivities.find(r=>r.id===id);return row?{...row,data:{...row.data,id}}:null}
 const cached=lastSynced.get(id);
 return cached?{id,data:JSON.parse(cached),revision:revisions.get(id)}:null;
}
// Grip positions and bounds follow the currently editable interval.
function resizeTarget(d,delta){
 if(!delta)return d.base;
 const bounds=dateEditBounds(d),min=bounds.min?resizeDay(bounds.min):-Infinity,max=bounds.max?resizeDay(bounds.max):Infinity;
 if(min>max||delta<0&&d.base<min)return d.base;
 return Math.max(min,Math.min(max,d.base+delta));
}
function resizeFields(t,due,edge,date){
 if(edge==='start'){
  if(!due.revised)return {start:date};
  const periods=due.proposals.map(p=>({...p}));periods.at(-1).start=date;
  return {proposalStarts:periods.map(p=>p.start||null)};
 }
 if(due.canAppend)return activityFocus.historyFields([...due.proposals,{start:fsMinimum(t,activityFocus.firstProposalDate()),date}]);
 if(!due.revised)return {end:date};
 if(due.proposals.length===1)return {revisedEnd:date};
 const extra=t.additionalEnds||[];
 return {additionalEnds:[...extra.slice(0,-1),date]};
}
function beginDateResize(button,event){
 if(activeDateResize)return null;
 if(saveBusy){syncState('Guardando el cambio anterior…',false,true);return null}
 const range=button.parentElement,host=range.closest('#critical-gantt,#timeline');
 const record=resizeRecord(Number(range.dataset.resizeId),host.id==='critical-gantt');
 if(!record||!Number.isInteger(record.revision))return null;
 const due=activityFocus.deadline(record.data);
 if(!dateResizeAllowed(record.data,due,host.id))return null;
 const interval=diagramDateInterval(host.id,{...record.data,id:record.id},due);
 if(range.dataset.planStart!==interval.start||range.dataset.planEnd!==interval.end||range.dataset.editKind!==interval.kind){
  syncState('Actualiza o guarda las fechas antes de ajustar esta barra.');return null;
 }
 const edge=button.dataset.dateEdge,base=resizeDay(interval[edge]);
 const box=range.getBoundingClientRect(),unit=box.width/(resizeDay(interval.end)-resizeDay(interval.start)+1);
 if(!(unit>0))return null;
 const tip=document.createElement('output');
 tip.className='date-resize-tip';tip.setAttribute('role','status');document.body.appendChild(tip);
 const drag={range,button,host,record,due,interval,edge,base,target:base,unit,width:box.width,
  left:box.left-range.parentElement.getBoundingClientRect().left,css:range.style.cssText,
  tip,pointer:event?.pointerId,x:event?.clientX??box.left,originX:event?.clientX??box.left,
  scroll:host.scrollLeft,overflow:0,raf:0,lastFrame:0,moved:false};
 const ghost=document.createElement('span');
 ghost.className=range.className+' date-original-shape';ghost.style.cssText=range.style.cssText;
 ghost.hidden=true;ghost.setAttribute('aria-hidden','true');range.before(ghost);drag.ghost=ghost;
 activeDateResize=drag;
 range.classList.add('is-resizing');
 if(event)button.setPointerCapture(event.pointerId);
 showResize(drag,0);
 return drag;
}
function showResize(d,delta){
 d.target=resizeTarget(d,delta);
 const start=d.edge==='start';
 d.ghost.hidden=d.target===d.base;
 const label=d.target===d.base?(start?'Inicio':'Fin vigente'):dateEditLabel(d);
 let text=label+' · '+shortDate(resizeISO(d.base));
 if(d.target!==d.base){
  if(d.lastImpactTarget!==d.target){
   d.lastImpactTarget=d.target;
   const manual=d.interval.kind==='manual';
   const fields=manual?null:diagramEditFields(d,resizeISO(d.target));
   d.impact=manual?null:previewDateImpact(d,fields);
   let first=start?d.target:resizeDay(d.interval.start),last=start?resizeDay(d.interval.end):d.target;
   if(manual&&d.record.data.fieldPlan?.milestone){first=last=d.target}
   else if(!manual&&d.host.id==='critical-gantt'&&d.due.canAppend){
    first=resizeDay(fields.proposalStarts.at(-1));last=resizeDay(fields.additionalEnds?.at(-1)||fields.revisedEnd);
   }else if(d.interval.endOnly&&!start){first=last}
   d.previewLeft=d.left+(first-resizeDay(d.interval.start))*d.unit;
   d.previewWidth=(last-first+1)*d.unit;
  }
  text=label+' · '+resizeShiftLabel(d.base,d.target)+(d.impact?' · '+(d.impact.editError||d.impact.description):'');
 }
 d.range.style.left=(d.target===d.base?d.left:d.previewLeft)+'px';
 d.range.style.width=(d.target===d.base?d.width:d.previewWidth)+'px';
 if(d.tip.textContent!==text)d.tip.textContent=text;
 const box=d.button.getBoundingClientRect(),x=d.pointer==null?box.left:d.x;
 d.tip.style.left=Math.max(4,Math.min(innerWidth-d.tip.offsetWidth-4,x-d.tip.offsetWidth/2))+'px';
 d.tip.style.top=Math.max(3,box.top-d.tip.offsetHeight-5)+'px';
}
function moveDateResize(d){
 const pixels=d.x-d.originX+d.host.scrollLeft-d.scroll+d.overflow;
 showResize(d,Math.sign(pixels)*Math.round(Math.abs(pixels)/d.unit));
}
function resizeScrollFrame(now){
 const d=activeDateResize;
 if(!d||d.pointer==null||!d.moved)return;
 if(!d.range.isConnected){finishDateResize(false);return}
 const box=d.host.getBoundingClientRect();
 const pinned=d.range.parentElement.previousElementSibling?.offsetWidth||0;
 const left=Math.max(0,box.left+pinned),right=Math.min(innerWidth,box.right);
 const speed=d.x<left+22?-Math.min(1,(left+22-d.x)/22):d.x>right-22?Math.min(1,(d.x-right+22)/22):0;
 const step=speed*Math.min(40,now-(d.lastFrame||now))*d.unit/135;
 d.lastFrame=now;
 if(step){
  const before=d.host.scrollLeft;
  d.host.scrollLeft+=step;
  // At the end of the existing calendar the tooltip continues counting days.
  const atLimit=step<0?before<=0:before+d.host.clientWidth>=d.host.scrollWidth-1;
  if(atLimit)d.overflow+=step;
  moveDateResize(d);
 }
 d.raf=requestAnimationFrame(resizeScrollFrame);
}
function finishDateResize(commit){
 const d=activeDateResize;
 if(!d)return;
 activeDateResize=null;cancelAnimationFrame(d.raf);
 if(d.pointer!=null&&d.button.hasPointerCapture(d.pointer))d.button.releasePointerCapture(d.pointer);
 d.range.style.cssText=d.css;d.range.classList.remove('is-resizing');d.tip.remove();d.ghost.remove();
 if(commit&&d.target!==d.base&&d.range.isConnected){
  submitDateEdit(d);
 }else if(refreshQueued&&!saveBusy)void reloadActivities().catch(()=>syncState('Sincronización pendiente',true));
}
for(const host of [document.getElementById('timeline'),document.getElementById('critical-gantt')]){
 host.addEventListener('pointerdown',event=>{
  const button=event.target.closest('.date-grip');
  if(!button||event.button!==0||!event.isPrimary)return;
  event.stopPropagation();event.preventDefault();
  button.focus({preventScroll:true});beginDateResize(button,event);
 });
 host.addEventListener('pointermove',event=>{
  const d=activeDateResize;
  if(!d||event.pointerId!==d.pointer)return;
  d.x=event.clientX;
  if(!d.moved&&Math.abs(d.x-d.originX)>=3){d.moved=true;d.raf=requestAnimationFrame(resizeScrollFrame)}
  if(d.moved)moveDateResize(d);
 });
 host.addEventListener('pointerup',event=>{
  const d=activeDateResize;
  if(!d||event.pointerId!==d.pointer)return;
  d.x=event.clientX;
  if(d.moved){moveDateResize(d);finishDateResize(true)}
  else{finishDateResize(false);openDatePicker(d.host,d.record.id,d.edge)}
 });
 for(const type of ['pointercancel','lostpointercapture'])host.addEventListener(type,event=>{
  if(activeDateResize?.pointer===event.pointerId)finishDateResize(false);
 });
 host.addEventListener('click',event=>{
  const grip=event.target.closest('.date-grip');
  if(grip){event.stopImmediatePropagation();if(event.detail===0&&!activeDateResize)openDatePicker(host,Number(grip.parentElement.dataset.resizeId),grip.dataset.dateEdge)}
 },true);
 host.addEventListener('keydown',event=>{
  const button=event.target.closest('.date-grip');
  if(!button)return;
  if(event.key==='Enter'&&activeDateResize){event.preventDefault();finishDateResize(true);return}
  if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
  event.preventDefault();
  const d=activeDateResize||beginDateResize(button);
  if(d?.button===button&&d.pointer==null)showResize(d,d.target-d.base+(event.key==='ArrowRight'?1:-1));
 });
 host.addEventListener('focusout',event=>{
  if(activeDateResize?.button===event.target&&activeDateResize.pointer==null)finishDateResize(false);
 });
}
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&activeDateResize){event.preventDefault();finishDateResize(false)}
});
document.addEventListener('lostpointercapture',event=>{
 if(activeDateResize?.pointer===event.pointerId)finishDateResize(false);
});
window.addEventListener('blur',()=>finishDateResize(false));

document.getElementById('timeline').addEventListener('click',event=>{
 const pick=event.target.closest('[data-date-select]');
 if(!pick)return;
 timelineDateSelection=Number(pick.dataset.dateSelect);
 const host=document.getElementById('timeline'),top=host.scrollTop,left=host.scrollLeft;
 host.innerHTML=timelineHTML();host.scrollTop=top;host.scrollLeft=left;
 if(event.detail===0)host.querySelector('.tl-card-link[data-date-select="'+timelineDateSelection+'"]')?.focus({preventScroll:true});
});
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-date-calendar]');
 if(button)openDatePicker(document.getElementById(button.dataset.dateHost),Number(button.dataset.dateOwner),button.dataset.dateCalendar);
});
document.getElementById('diagram-free-end').addEventListener('input',updateDatePicker);
document.getElementById('diagram-picker-date').addEventListener('input',updateDatePicker);
document.getElementById('diagram-picker-cancel').onclick=()=>document.getElementById('diagram-picker').close();
document.getElementById('diagram-picker').addEventListener('close',()=>{if(!document.getElementById('diagram-picker').open)datePickerEdit=null});
document.getElementById('diagram-picker-form').onsubmit=event=>{
 event.preventDefault();
 const d=datePickerEdit,input=$('diagram-picker-date');
 if(!d||!input.reportValidity()||$('diagram-picker-submit').disabled||saveBusy)return;
 const now=resizeRecord(d.record.id,d.host.id==='critical-gantt');
 const due=now&&activityFocus.deadline(now.data);
 if(!now||now.revision!==d.record.revision||!dateResizeAllowed(now.data,due,d.host.id)||d.interval.kind!=='manual'&&due.canAppend!==d.due.canAppend||!sameEditInterval(d.interval,diagramDateInterval(d.host.id,{...now.data,id:now.id},due))){
  $('diagram-picker-summary').textContent='La actividad cambió. Cierra y vuelve a seleccionar la fecha.';return;
 }
 if(d.interval.kind==='manual'){
  const start=input.value,end=d.record.data.fieldPlan?.milestone?start:$('diagram-free-end').value;
  if(manualDateError(start,end)){updateDatePicker();return}
  $('diagram-picker').close();datePickerEdit=null;
  void saveFreeGanttDates(d,start,end);return;
 }
 $('diagram-picker').close();datePickerEdit=null;submitDateEdit(d);
};
