// Chart grips edit the dates against the calendar of the proposal, even when
// dependency calculations put the CPM bar on different days.
let activeDateResize=null,timelineDateSelection=null,datePickerEdit=null;
const resizeDayMs=86400000;
const resizeDay=iso=>Date.parse(iso+'T00:00:00Z')/resizeDayMs;
const resizeISO=day=>new Date(day*resizeDayMs).toISOString().slice(0,10);
function dateResizeAllowed(t,due){
 return !t.fieldPlan?.milestone&&canEditStep(0)&&activityFocus.validDate(t.start)&&due.original>=t.start&&
  !activityFocus.finished(t)&&!activityFocus.workDone(t)&&!due.actual;
}
function renderDateSelection(host,t){
 const box=document.getElementById(host+'-date-controls');
 if(!box)return;
 box.hidden=!t;
 if(!t){box.replaceChildren();return}
 const due=activityFocus.deadline(t),editable=dateResizeAllowed(t,due);
 const buttons=editable?['start','end'].filter(edge=>edge!=='start'||!due.canAppend).map(edge=>{
  const date=shortDate(edge==='start'?due.currentStart:due.current);
  return '<button type="button" class="btn secondary selected-date" data-date-calendar="'+edge+'" data-date-owner="'+Number(t.id)+'" data-date-host="'+host+'">'+(edge==='start'?'Inicio':'Fin vigente')+' · '+esc(date)+'</button>';
 }).join(''):'';
 box.innerHTML='<strong>'+esc(activityRef(t))+'</strong>'+buttons+(host==='timeline'?'<button type="button" class="btn secondary" data-open-unified="'+Number(t.id)+'">Ficha</button>':'');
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
 return scheduleImpact(d.schedule.rows,d.schedule.config,d.record.id,fields,d.baseline);
}
function dateEditLabel(d){
 if(d.edge==='start')return 'Ajustar inicio';
 if(d.due.canAppend)return 'Registrar propuesta '+(d.due.proposals.length+2);
 return d.due.revised?'Ajustar fin de propuesta '+(d.due.proposals.length+1):'Ajustar fin';
}
function resizeShiftLabel(before,after){
 const days=after-before,quantity=Math.abs(days);
 return shortDate(resizeISO(before))+' → '+shortDate(resizeISO(after))+' ('+(days>0?'+':'')+days+' '+(quantity===1?'día':'días')+')';
}
function submitDateEdit(d){
 const date=resizeISO(d.target);
 const start=d.edge==='start'?date:d.due.canAppend?fsMinimum(d.record.data,activityFocus.firstProposalDate()):d.due.currentStart;
 const error=fsStartError(d.record.data,start);if(error){syncState(error,true);return}
 const fields=resizeFields(d.record.data,d.due,d.edge,date);
 const impact=previewDateImpact(d,fields),proposal=d.edge==='end'&&d.due.canAppend;
 if(proposal||impact.names.length||impact.finishChanged||impact.uncertain){
  showImpactDialog(d,fields,dateEditLabel(d),impact);return;
 }
 void persistScheduleFields(d.record,fields,'Fecha guardada · '+shortDate(date),d.host.id);
}
function openDatePicker(host,id,edge){
 if(saveBusy||datePickerEdit||activeDateResize)return;
 const record=resizeRecord(id,host.id==='critical-gantt');
 if(!record||!Number.isInteger(record.revision))return;
 const due=activityFocus.deadline(record.data);
 if(!dateResizeAllowed(record.data,due))return;
 const start=edge==='start',original=start?due.currentStart:due.current;
 if(start&&due.canAppend)return;
 const input=$('diagram-picker-date');
 const earliest=fsMinimum(record.data,activityFocus.firstProposalDate());
 input.min=start?(due.revised?earliest:fsMinimum(record.data)):due.canAppend?earliest:due.revised?[earliest,due.currentStart].sort().at(-1):due.currentStart;
 input.max=start?due.current:'';
 input.value=!start&&due.canAppend?earliest:original;
 datePickerEdit={host,record,edge,due,base:resizeDay(original),target:resizeDay(input.value)};
 $('diagram-picker-name').textContent=activityRef({...record.data,id});
 $('diagram-picker-title').textContent=dateEditLabel(datePickerEdit);
 $('diagram-picker-label').textContent=start?'Inicio propuesto':due.canAppend?'Nueva fecha posterior a hoy':'Fin vigente';
 updateDatePicker();$('diagram-picker').showModal();
}
function updateDatePicker(){
 const d=datePickerEdit,input=$('diagram-picker-date');
 if(!d)return;
 const valid=input.validity.valid&&activityFocus.validDate(input.value);
 d.target=valid?resizeDay(input.value):d.base;
 const active=valid&&d.target!==d.base;
 $('diagram-picker-submit').disabled=!active;
 $('diagram-picker-submit').textContent=d.edge==='end'&&d.due.canAppend?'Revisar nueva propuesta':'Aplicar ajuste';
 $('diagram-picker-summary').textContent=active?resizeShiftLabel(d.base,d.target)+' · '+previewDateImpact(d,resizeFields(d.record.data,d.due,d.edge,input.value)).description:'';
}
function dateResizeRange(t,due,left,width,lane=''){
 const grips=['start','end'].filter(edge=>edge!=='start'||!due.canAppend).map(edge=>{
  const label=(edge==='start'?'Ajustar inicio':'Ajustar fin')+' · '+(t.annex||t.title);
  return `<button type="button" class="date-grip grip-${edge}" data-date-edge="${edge}" aria-label="${esc(label)}" title="${esc(label)} · Arrastra o usa ← →"></button>`;
 }).join('');
 return `<div class="date-resize-range ${lane}" data-resize-id="${t.id}" data-plan-start="${due.currentStart}" data-plan-end="${due.current}" style="left:${left};width:${width}">${lane==='proposal-lane'?'<span class="date-plan-name">Propuesta '+(due.proposals.length+1)+'</span>':''}${grips}</div>`;
}
function resizeRecord(id,gantt){
 if(gantt)return criticalActivities.find(r=>r.id===id);
 const cached=lastSynced.get(id);
 return cached?{id,data:JSON.parse(cached),revision:revisions.get(id)}:null;
}
// Grip positions and bounds follow the currently editable interval.
function resizeTarget(t,due,edge,delta){
 const start=resizeDay(due.currentStart),end=resizeDay(due.current);
 if(!delta)return edge==='start'?start:end;
 if(edge==='start'){
  const min=fsMinimum(t,due.revised?activityFocus.firstProposalDate():'');
  return min&&resizeDay(min)>end?start:Math.min(end,Math.max(start+delta,min?resizeDay(min):-Infinity));
 }
 const minimum=due.canAppend?resizeDay(fsMinimum(t,activityFocus.firstProposalDate())):due.revised?Math.max(start,resizeDay(activityFocus.firstProposalDate())):start;
 if(delta<0&&end<minimum)return end;
 return Math.max(end+delta,minimum);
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
 if(!dateResizeAllowed(record.data,due))return null;
 if(range.dataset.planStart!==due.currentStart||range.dataset.planEnd!==due.current){
  syncState('Actualiza o guarda las fechas antes de ajustar esta barra.');return null;
 }
 const edge=button.dataset.dateEdge,base=resizeDay(edge==='start'?due.currentStart:due.current);
 const box=range.getBoundingClientRect(),unit=box.width/(resizeDay(due.current)-resizeDay(due.currentStart)+1);
 if(!(unit>0))return null;
 const tip=document.createElement('output');
 tip.className='date-resize-tip';tip.setAttribute('role','status');document.body.appendChild(tip);
 const drag={range,button,host,record,due,edge,base,target:base,unit,width:box.width,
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
 d.target=resizeTarget(d.record.data,d.due,d.edge,delta);
 const shift=(d.target-d.base)*d.unit,start=d.edge==='start';
 d.range.style.left=(d.left+(start?shift:0))+'px';
 d.range.style.width=(d.width+(start?-shift:shift))+'px';
 d.ghost.hidden=d.target===d.base;
 const label=d.target===d.base?(start?'Inicio':'Fin vigente'):dateEditLabel(d);
 let text=label+' · '+shortDate(resizeISO(d.base));
 if(d.target!==d.base){
  if(d.lastImpactTarget!==d.target){
   d.lastImpactTarget=d.target;
   d.impact=previewDateImpact(d,resizeFields(d.record.data,d.due,d.edge,resizeISO(d.target)));
  }
  text=label+' · '+resizeShiftLabel(d.base,d.target)+' · '+d.impact.description;
 }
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
document.getElementById('diagram-picker-date').addEventListener('input',updateDatePicker);
document.getElementById('diagram-picker-cancel').onclick=()=>document.getElementById('diagram-picker').close();
document.getElementById('diagram-picker').addEventListener('close',()=>{if(!document.getElementById('diagram-picker').open)datePickerEdit=null});
document.getElementById('diagram-picker-form').onsubmit=event=>{
 event.preventDefault();
 const d=datePickerEdit,input=$('diagram-picker-date');
 if(!d||!input.reportValidity()||d.base===d.target||saveBusy)return;
 const now=resizeRecord(d.record.id,d.host.id==='critical-gantt');
 if(!now||now.revision!==d.record.revision||!dateResizeAllowed(now.data,activityFocus.deadline(now.data))||activityFocus.deadline(now.data).canAppend!==d.due.canAppend){
  $('diagram-picker-summary').textContent='La actividad cambió. Cierra y vuelve a seleccionar la fecha.';return;
 }
 $('diagram-picker').close();datePickerEdit=null;submitDateEdit(d);
};
