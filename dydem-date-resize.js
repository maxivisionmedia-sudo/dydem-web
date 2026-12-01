// Chart grips edit the dates against the calendar of the proposal, even when
// dependency calculations put the CPM bar on different days.
let activeDateResize=null;
const resizeDayMs=86400000;
const resizeDay=iso=>Date.parse(iso+'T00:00:00Z')/resizeDayMs;
const resizeISO=day=>new Date(day*resizeDayMs).toISOString().slice(0,10);
function dateResizeAllowed(t,due){
 return canEditStep(0)&&activityFocus.validDate(t.start)&&due.original>=t.start&&
  !activityFocus.finished(t)&&!activityFocus.workDone(t)&&!due.actual;
}
function dateResizeRange(t,due,left,width,lane=''){
 const grips=['start','end'].map(edge=>{
  const label=(edge==='start'?'Ajustar inicio':'Ajustar fin')+' · '+(t.annex||t.title);
  return `<button type="button" class="date-grip grip-${edge}" data-date-edge="${edge}" aria-label="${esc(label)}" title="${esc(label)} · Arrastra o usa ← →"></button>`;
 }).join('');
 return `<div class="date-resize-range ${lane}" data-resize-id="${t.id}" data-plan-start="${t.start}" data-plan-end="${due.current}" style="left:${left};width:${width}">${lane==='proposal-lane'?'<span class="date-plan-name">Propuesta '+(due.proposals.length+1)+'</span>':''}${grips}</div>`;
}
function resizeRecord(id,gantt){
 if(gantt)return criticalActivities.find(r=>r.id===id);
 const cached=lastSynced.get(id);
 return cached?{id,data:JSON.parse(cached),revision:revisions.get(id)}:null;
}
// The original end also bounds the start, since it remains part of the history.
function resizeTarget(t,due,edge,delta){
 const start=resizeDay(t.start),end=resizeDay(due.current);
 if(edge==='start')return Math.min(start+delta,resizeDay(due.original));
 if(!delta)return end;
 const minimum=due.canAppend||due.revised?resizeDay(activityFocus.firstProposalDate()):start;
 if(delta<0&&end<minimum)return end;
 return Math.max(end+delta,minimum);
}
function resizeFields(t,due,edge,date){
 if(edge==='start')return {start:date};
 if(!due.canAppend&&!due.revised)return {end:date};
 if(!due.revised||(!due.canAppend&&due.proposals.length===1))return {revisedEnd:date};
 const extra=t.additionalEnds||[];
 return {additionalEnds:[...(due.canAppend?extra:extra.slice(0,-1)),date]};
}
function beginDateResize(button,event){
 if(activeDateResize)return null;
 if(saveBusy){syncState('Guardando el cambio anterior…',false,true);return null}
 const range=button.parentElement,host=range.closest('#critical-gantt,#timeline');
 const record=resizeRecord(Number(range.dataset.resizeId),host.id==='critical-gantt');
 if(!record||!Number.isInteger(record.revision))return null;
 const due=activityFocus.deadline(record.data);
 if(!dateResizeAllowed(record.data,due))return null;
 if(range.dataset.planStart!==record.data.start||range.dataset.planEnd!==due.current){
  syncState('Actualiza o guarda las fechas antes de ajustar esta barra.');return null;
 }
 const edge=button.dataset.dateEdge,base=resizeDay(edge==='start'?record.data.start:due.current);
 const box=range.getBoundingClientRect(),unit=box.width/(resizeDay(due.current)-resizeDay(record.data.start)+1);
 if(!(unit>0))return null;
 const tip=document.createElement('output');
 tip.className='date-resize-tip';tip.setAttribute('role','status');document.body.appendChild(tip);
 const drag={range,button,host,record,due,edge,base,target:base,unit,width:box.width,
  left:box.left-range.parentElement.getBoundingClientRect().left,css:range.style.cssText,
  tip,pointer:event?.pointerId,x:event?.clientX??box.left,originX:event?.clientX??box.left,
  scroll:host.scrollLeft,overflow:0,raf:0,lastFrame:0,moved:false};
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
 const date=resizeISO(d.target).split('-').reverse().join('/');
 let label=start?'Inicio':'Fin';
 if(!start&&d.due.canAppend)label=d.target===d.base?'Fin vencido':'Nueva propuesta '+(d.due.proposals.length+2);
 else if(!start&&d.due.revised)label='Fin · propuesta '+(d.due.proposals.length+1);
 let text=label+' · '+date;
 if(d.host.id==='critical-gantt'&&d.target!==d.base){
  if(!d.baseline)d.baseline=computeCriticalCPM(criticalActivities,criticalConfiguration);
  if(d.lastImpactTarget!==d.target){
   d.lastImpactTarget=d.target;
   d.impact=scheduleImpact(criticalActivities,criticalConfiguration,d.record.id,resizeFields(d.record.data,d.due,d.edge,resizeISO(d.target)),d.baseline);
  }
  text=label+' · '+shortDate(resizeISO(d.base))+' → '+date+' · '+d.impact.description;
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
 d.range.style.cssText=d.css;d.range.classList.remove('is-resizing');d.tip.remove();
 if(commit&&d.target!==d.base&&d.range.isConnected){
  const date=resizeISO(d.target),fields=resizeFields(d.record.data,d.due,d.edge,date);
  const label=d.edge==='start'?'Inicio ajustado':d.due.canAppend?'Propuesta '+(d.due.proposals.length+2)+' registrada':'Fin ajustado';
  if(d.host.id==='critical-gantt')showImpactDialog(d,fields,label);
  else void persistScheduleFields(d.record,fields,label+' · '+date,d.host.id);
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
  d.x=event.clientX;moveDateResize(d);finishDateResize(true);
 });
 for(const type of ['pointercancel','lostpointercapture'])host.addEventListener(type,event=>{
  if(activeDateResize?.pointer===event.pointerId)finishDateResize(false);
 });
 host.addEventListener('click',event=>{
  if(event.target.closest('.date-grip'))event.stopImmediatePropagation();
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
