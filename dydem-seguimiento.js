// Views of the selected rubro. Dates are civil days in Mexico City.
let compactActivityList=false,compactOrder='end',compactDescending=false;
let timelineFiltered=false,agendaWeekOffset=0,configuredLinks=null,dependencyIndex=new Map();
function scheduleIssue(t){
 const start=activityFocus.validDate(t.start),end=activityFocus.validDate(t.end);
 if(!start&&!end)return 'Faltan inicio y fin';
 if(!start)return 'Falta inicio';
 if(!end)return 'Falta fin';
 return t.end<t.start?'Revisar fechas':'';
}
function shortDate(iso){return activityFocus.validDate(iso)?iso.split('-').reverse().join('/'):'Sin fecha'}
function activityRef(t){return (t.annex||'#'+t.id)+' · '+t.title}
function buildDependencyIndex(){
 const result=new Map();
 function add(id,predecessor){
  if(!predecessor)return;
  const key=Number(id);
  if(!result.has(key))result.set(key,new Set());
  result.get(key).add(Number(predecessor));
 }
 for(const t of allActivityIndex.values()){add(t.id,t.after);if(t.before)add(t.before,t.id)}
 for(const [id,config] of Object.entries(configuredLinks||{}))result.set(Number(id),new Set(config.ids.map(Number)));
 dependencyIndex=result;
}
function readinessText(t){
 if(activityFocus.progress(t)>0||activityFocus.workDone(t)||activityFocus.finished(t)||activityFocus.deadline(t).actual)return '';
 if(configuredLinks===null)return 'Dependencias pendientes de verificar';
 const ids=dependencyIndex.get(Number(t.id))||new Set();
 const waiting=[];let missing=configuredLinks[t.id]?.unavailable||false;
 for(const id of ids){
  const predecessor=task(id);
  if(!predecessor)missing=true;
  else{
   const rule=t.fieldPlan?.rules?.[id]||defaultPlanRule;
   if(rule.type==='FF'||rule.type==='SF')continue;
   const done=activityFocus.finished(predecessor)||activityFocus.workDone(predecessor)||!!activityFocus.deadline(predecessor).actual;
   const started=done||activityFocus.progress(predecessor)>0;
   if(rule.lag<0){waiting.push(activityRef(predecessor)+' · traslape previsto');continue}
   if(rule.type==='SS'?!started:!done)waiting.push(activityRef(predecessor));
   else if(rule.lag>0)waiting.push(activityRef(predecessor)+' · verificar desfase de '+rule.lag+' días');
  }
 }
 if(waiting.length)return 'Espera a '+waiting.join(' / ')+(missing?' · Hay otro vínculo por verificar':'');
 if(missing)return 'Hay una predecesora por verificar';
 return ids.size?'Predecesoras terminadas':'Sin dependencias registradas';
}
function calendarItems(){
 if(!timelineFiltered)return tasks;
 const today=activityFocus.todayISO();
 return tasks.filter(t=>activityFocus.matchesSearch(t,$('search').value)&&activityMatchesFilter(t,today));
}
function unscheduledList(items){
 if(!items.length)return '';
 return '<section class="planning-backlog" aria-label="Por programar"><h3>Por programar <small>('+items.length+')</small></h3><ul>'+items.map(t=>
  '<li data-unscheduled="'+t.id+'"><div><b>'+esc(activityRef(t))+'</b><small>'+esc(scheduleIssue(t))+(activityFocus.validDate(t.workCompletedDate)?' · Fin real '+shortDate(t.workCompletedDate):'')+'</small></div>'+
  (isAdmin()?'<button type="button" class="btn secondary" data-plan-dates="'+t.id+'">Completar fechas</button>':'<button type="button" class="btn secondary" data-jump="'+t.id+'">Ver actividad</button>')+'</li>').join('')+'</ul></section>';
}
function renderCalendarScope(){
 const items=calendarItems();
 $('calendar-scope').textContent=(timelineFiltered?'Resultados de la lista · '+activityFocus.filters[activityListFilter]+($('search').value.trim()?' · «'+$('search').value.trim()+'»':''):'Todo el rubro')+' · '+items.length+' de '+tasks.length+' actividades';
 $('calendar-reset').hidden=!timelineFiltered;
 $('calendar-backlog').innerHTML=unscheduledList(items.filter(scheduleIssue));
}
function sortedCompactItems(items){
 const next=t=>activityNextAction(t).text;
 const key=t=>compactOrder==='start'?activityFocus.deadline(referenceTask(t)).currentStart:compactOrder==='end'?activityFocus.deadline(referenceTask(t)).current:compactOrder==='progress'?activityFocus.progress(t):compactOrder==='next'?next(t):compactOrder==='annex'?t.annex:t.title;
 const collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
 return items.map(t=>({t,value:key(t)})).sort((a,b)=>{
  if(a.value===''&&b.value!=='')return 1;
  if(b.value===''&&a.value!=='')return -1;
  const compare=typeof a.value==='number'?a.value-b.value:collator.compare(a.value||'',b.value||'');
  return (compactDescending?-compare:compare)||a.t.id-b.t.id;
 }).map(entry=>entry.t);
}
function compactListHTML(items){
 const withYear=activityFocus.mixedYears(items);
 if(!items.length)return '<p class="empty">Sin actividades con estos filtros.</p>';
 return '<div class="planning-table-scroll"><table class="planning-table"><caption class="visually-hidden">Actividades del rubro</caption><thead><tr><th>Anexo</th><th>Actividad</th><th>Avance</th><th>Próxima acción</th><th>Fin previsto</th><th>Editar</th></tr></thead><tbody>'+sortedCompactItems(items).map(t=>{
  const readiness=readinessText(t);
  return '<tr><td title="'+esc(activityFocus.annexHint(t))+'">'+esc(activityFocus.shortAnnex(t,withYear))+'</td><td><button class="planning-link" data-open-unified="'+t.id+'">'+esc(t.title)+'</button></td><td>'+activityFocus.progress(t)+'%</td><td>'+esc(activityNextAction(t).text)+(readiness?'<small>'+esc(readiness)+'</small>':'')+'</td><td>'+esc(shortDate(activityFocus.deadline(referenceTask(t)).current))+'</td><td class="quick-edits"><button type="button" class="planning-link" data-open-unified="'+t.id+'" data-quick-tab="dates">Fechas</button> <button type="button" class="planning-link" data-open-unified="'+t.id+'" data-quick-tab="progress">Avance</button></td></tr>';
 }).join('')+'</tbody></table></div>';
}
const scheduleMonth=new Intl.DateTimeFormat('es-MX',{month:'short',timeZone:'UTC'});
function weekMonthLabel(day){
 const first=new Date(day*86400000),last=new Date((day+6)*86400000);
 const a=scheduleMonth.format(first),b=scheduleMonth.format(last);
 if(first.getUTCFullYear()!==last.getUTCFullYear())return a+' '+first.getUTCFullYear()+' – '+b+' '+last.getUTCFullYear();
 return (a===b?a:a+'–'+b)+' '+last.getUTCFullYear();
}
function weekStartDay(today,offset){
 const day=resizeDay(today);
 return day-(new Date(day*86400000).getUTCDay()+6)%7+offset*7;
}
function weeklyItems(t,first,last,today){
 const due=activityFocus.deadline(referenceTask(t),today),start=due.currentStart,end=due.current;
 const inWeek=date=>!!date&&first<=date&&date<=last;
 const finished=activityFocus.workDone(t)||activityFocus.finished(t)||!!due.actual;
 const currentWeek=first<=today&&today<=last;
 const workEnd=due.actual||(finished?'':end);
 // An open activity with recorded progress continues through today, even if its commitment expired.
 const ongoing=!due.waiting&&start&&start<first&&((workEnd&&workEnd>=first)||(!finished&&activityFocus.progress(t)>0&&currentWeek));
 const alreadyClosed=due.actual?due.actual<first:finished&&first>=today;
 return {start:inWeek(start)&&!alreadyClosed,ongoing:!!ongoing&&!alreadyClosed,end:inWeek(end)&&!alreadyClosed};
}
function renderWeeklyAgenda(){
 const today=activityFocus.todayISO(),monday=weekStartDay(today,agendaWeekOffset);
 const start=resizeISO(monday),end=resizeISO(monday+6),wk=weekInfo(new Date(start+'T12:00:00'));
 $('agenda-range').textContent='Semana '+wk.week+' · '+shortDate(start)+' – '+shortDate(end);
 const sections=[['start','Empiezan'],['ongoing','Siguen en ejecución'],['end','Vencen']];
 const entries=tasks.filter(t=>!scheduleIssue(t)).map(t=>({t,flags:weeklyItems(t,start,end,today),due:activityFocus.deadline(referenceTask(t),today)}));
 $('agenda-content').innerHTML=sections.map(([key,label])=>{
  const rows=entries.filter(e=>e.flags[key]).sort((a,b)=>String(key==='end'?a.due.current:a.due.currentStart).localeCompare(String(key==='end'?b.due.current:b.due.currentStart))||a.t.id-b.t.id);
  return '<section><h3>'+label+' <small>('+rows.length+')</small></h3>'+(rows.length?'<ul>'+rows.map(({t,due})=>{
   const progress=activityFocus.progress(t),active=progress>0&&!activityFocus.workDone(t);
   const note=key==='start'?'Inicio previsto '+shortDate(due.currentStart):key==='end'?'Fin vigente '+shortDate(due.current)+(due.revised?' · Propuesta '+(due.proposals.length+1):''):activityFocus.finished(t)||activityFocus.workDone(t)?'Obra terminada':active?'Avance registrado '+progress+'%':'Continuidad prevista · Sin avance registrado';
   return '<li><button class="planning-link" data-open-unified="'+t.id+'">'+esc(activityRef(t))+'</button><small>'+esc(note)+'</small></li>';
  }).join('')+'</ul>':'<p class="muted">Sin actividades en esta semana.</p>')+'</section>';
 }).join('');renderFieldAgenda();
}
let pendingScheduleEdit=null;
function openMissingDates(id){
 const record=resizeRecord(Number(id),false);
 if(!isAdmin()||!record||!scheduleIssue(record.data))return;
 const t=record.data,due=activityFocus.deadline(t);
 pendingScheduleEdit=record;
 $('plan-name').textContent=activityRef(t);$('plan-start').min=fsMinimum(t);$('plan-start').value=t.start||'';$('plan-end').value=t.end||'';
 $('plan-end').disabled=!!(due.original&&(due.overdue||due.revised));
 $('plan-error').textContent=$('plan-end').disabled?'Se conserva el fin original. Ajusta la fecha de inicio.':'';
 $('plan-dialog').showModal();
}
function initPlanningUI(){
 $('calendar-filter').onclick=()=>{timelineFiltered=true;switchRubroView('timeline',false);render();$('tab-timeline').focus();};
 $('calendar-reset').onclick=()=>{timelineFiltered=false;render()};
 $('list-mode').onclick=()=>{compactActivityList=!compactActivityList;pinnedActivityId=null;storeSet('dydem-lista:'+currentAccount.id,compactActivityList?'compact':'cards');render()};
 $('list-sort').onchange=e=>{compactOrder=e.target.value;render()};
 $('list-direction').onclick=()=>{compactDescending=!compactDescending;render()};
 $('agenda-prev').onclick=()=>{agendaWeekOffset--;renderWeeklyAgenda()};
 $('agenda-next').onclick=()=>{agendaWeekOffset++;renderWeeklyAgenda()};
 $('agenda-now').onclick=()=>{agendaWeekOffset=0;renderWeeklyAgenda()};
 $('calendar-backlog').addEventListener('click',e=>{const b=e.target.closest('[data-plan-dates]');if(b)openMissingDates(b.dataset.planDates)});
 $('plan-cancel').onclick=()=>$('plan-dialog').close();
 $('plan-dialog').addEventListener('close',()=>{pendingScheduleEdit=null});
 $('plan-form').onsubmit=async e=>{
  e.preventDefault();const record=pendingScheduleEdit;
  if(!record||!isAdmin()||saveBusy)return;
  const start=$('plan-start').value,end=$('plan-end').value;
  if(scheduleIssue({start,end})){$('plan-error').textContent='El fin debe ser igual o posterior al inicio.';return}
  if(revisions.get(record.id)!==record.revision){$('plan-error').textContent='La actividad cambió. Cierra y vuelve a abrir sus fechas.';return}
  $('plan-submit').disabled=true;
  try{
   if(await persistScheduleFields(record,{start,end},'Fechas de programación guardadas','proposal'))$('plan-dialog').close();
   else $('plan-error').textContent='No se confirmaron las fechas. Revisa la actividad antes de reintentar.';
  }finally{$('plan-submit').disabled=false}
 };
}

// Mirror the committed dependency cascade for the confirmation dialog, including activities outside the CPM.
function flexibleDatePreview(rows,baseline,id,fields){
 const previous=baseline.byId,root=previous.get(id),overrides=new Map(),moves=[];
 if(!root)return {rows,moves};
 const today=activityFocus.todayISO(),patched={...root.t,...fields};
 overrides.set(id,patched);
 const finish=t=>{
  const due=activityFocus.deadline(t,today);
  return cgDateDay(due.actual||(t.fieldPlan?.milestone?(due.currentStart||t.fieldPlan.target||due.current):due.current));
 };
 const begin=t=>{const due=activityFocus.deadline(t,today);return cgDateDay(due.currentStart||(t.fieldPlan?.milestone?(t.fieldPlan.target||due.current):''))};
 if(finish(root.t)!==finish(patched)||begin(root.t)!==begin(patched)){
  const parents=new Map(),children=new Map();
  for(const n of baseline.all){
   const ids=n.predecessors.filter(p=>previous.has(p));
   parents.set(n.id,ids);
   for(const p of ids){if(!children.has(p))children.set(p,[]);children.get(p).push(n.id)}
  }
  const todo=[id],seen=new Set(todo);
  for(let i=0;i<todo.length;i++)for(const child of children.get(todo[i])||[]){
   if(!seen.has(child)){seen.add(child);todo.push(child)}
  }
  const pending=new Set(todo.slice(1));
  while(pending.size){
   const ready=[...pending].filter(child=>parents.get(child).every(p=>!pending.has(p)));
   if(!ready.length)break;
   for(const child of ready){
    pending.delete(child);
    const n=previous.get(child),t=n.t;
    if(n.due.proposals.at(-1)?.free||activityFocus.progress(t)>0||activityFocus.workDone(t)||activityFocus.finished(t)||t.workCompletedDate)continue;
    const duration=n.milestone?1:Math.max(1,workCount(n.start,n.end,n.natural));
    const release=changes=>{
     const days=parents.get(child).map(p=>{
      const parent=changes?.get(p)||previous.get(p).t,start=begin(parent),end=finish(parent);
      const type=n.rules[p]?.type||'FS';
      return (type[0]==='F'?end:start)===null?null:planEdgeStart(n,p,start,end,duration);
     });
     return days.some(x=>x===null)?null:Math.max(...days);
    };
    const old=release(),next=release(overrides);
    if(next===null||old===next||n.start===null||n.end===null||old===null&&n.start>=next)continue;
    const basis=savedDiagramRelease(t,n.due)??old;
    const gap=basis===null?0:workCount(basis,n.start-1,n.natural);
    let start=moveWork(next,gap,n.natural);
    if(n.due.revised)start=Math.max(start,moveWork(n.original,1,n.natural),alignWork(cgDateDay(today),1,n.natural));
    const end=moveWork(start,duration-1,n.natural);
    if(start===n.start&&end===n.end)continue;
    const a=cgISO(start),b=cgISO(end),periods=n.due.proposals.slice();
    let dates={start:a,end:b};
    if(periods.length){periods[periods.length-1]={start:a,date:b};dates=activityFocus.historyFields(periods)}
    overrides.set(child,{...t,...dates});
    moves.push({id:child,name:activityRef({...t,id:child}),start:cgISO(n.start),end:cgISO(n.end),nextStart:a,nextEnd:b});
   }
  }
 }
 return {rows:rows.map(r=>overrides.has(r.id)?{...r,data:overrides.get(r.id)}:r),moves:moves.sort((a,b)=>a.id-b.id)};
}

function scheduleImpact(rows,configuration,id,fields,baseline=computeCriticalCPM(rows,configuration),cpm=null){
 const preview=flexibleDatePreview(rows,baseline,id,fields),flexible=preview.moves;
 const next=computeCriticalCPM(preview.rows,configuration);
 const source=baseline.byId.get(id),updated=next.byId.get(id);
 if(cpm){
  const start=cpm.kind==='projection'?updated?.reference.from:updated?.earlyStart;
  const end=cpm.kind==='projection'?updated?.reference.to:updated?.earlyEnd;
  if(start!==cgDateDay(cpm.start)||end!==cgDateDay(cpm.end))
   return {names:[],editError:'El intervalo elegido no coincide con el calendario de la actividad. Revisa los días laborables y las dependencias.'};
 }
 if(fields.fieldPlan?.plannedDays>3650)return {names:[],editError:'La duración planeada máxima es de 3650 jornadas.'};
 if(!source?.included||!updated?.included)return {description:'Actividad excluida del cálculo de ruta.',names:[],flexible};
 if(baseline.cyclic||next.cyclic||source.earlyStart==null||updated.earlyStart==null||baseline.finish===null||next.finish===null)
  return {description:'Impacto indeterminado. Revisa fechas o dependencias circulares.',names:[],uncertain:true,flexible};
 const forecastStart=n=>n.forecastStart??n.earlyStart,forecastEnd=n=>n.forecastEnd??n.earlyEnd;
 const moved=next.ordered.filter(n=>{
  const old=baseline.byId.get(n.id);
  return n.id!==id&&old&&(forecastStart(old)!==forecastStart(n)||forecastEnd(old)!==forecastEnd(n));
 });
 const forecastFinish=result=>Math.max(...result.ordered.map(forecastEnd).filter(Number.isFinite));
 const end=forecastFinish(next),delta=end-forecastFinish(baseline);
 const effect=delta===0?'El fin pronosticado de la ruta se mantiene':delta>0?'El fin pronosticado de la ruta se retrasa '+cgDigits(delta):'El fin pronosticado de la ruta se adelanta '+cgDigits(-delta);
 const count=moved.length===1?'1 sucesora cambia de pronóstico':moved.length+' sucesoras cambian de pronóstico';
 const milestones=moved.filter(n=>n.milestone);
 let milestoneEffect='';
 if(milestones.length===1){
  const n=milestones[0],difference=forecastEnd(n)-forecastEnd(baseline.byId.get(n.id));
  if(difference)milestoneEffect=' El hito «'+n.t.title+'» se '+(difference>0?'retrasa ':'adelanta ')+cgDigits(Math.abs(difference))+'.';
 }else if(milestones.length)milestoneEffect=' Cambian '+milestones.length+' hitos.';
 const details=moved.map(n=>{
  const old=baseline.byId.get(n.id),changedEnd=forecastEnd(n)!==forecastEnd(old);
  const from=changedEnd?forecastEnd(old):forecastStart(old),to=changedEnd?forecastEnd(n):forecastStart(n);
  return (n.milestone?'Hito · ':'')+activityRef(n.t)+' · '+(changedEnd?'Fin':'Inicio')+' '+resizeShiftLabel(from,to);
 });
 return {description:count+'. '+effect+' ('+shortDate(cgISO(end))+').'+milestoneEffect+(next.provisional?' Cálculo provisional.':''),names:details,finishChanged:delta!==0,flexible};

}
let pendingImpact=null;
function refreshImpactDialog(p){
 $('impact-name').textContent=activityRef(p.record.data);
 $('impact-dates').textContent=p.free?p.label+' · '+activityFocus.periodText({start:p.fields.proposalStarts.at(-1),date:p.fields.additionalEnds?.at(-1)||p.fields.revisedEnd}):p.proposal?p.label+' · '+shortDate(p.fields.proposalStarts.at(-1))+' – '+shortDate(p.proposalEnd):p.label+' · '+shortDate(p.before)+' → '+shortDate(p.after);
 const moved=p.impact.flexible||[];
 $('impact-flex').hidden=!moved.length;
 $('impact-flex-count').textContent=moved.length+(moved.length===1?' sucesora ajustará sus fechas vigentes':' sucesoras ajustarán sus fechas vigentes');
 $('impact-flex-list').innerHTML=moved.map(n=>'<li>'+esc(n.name)+' · '+shortDate(n.start)+' – '+shortDate(n.end)+' → '+shortDate(n.nextStart)+' – '+shortDate(n.nextEnd)+'</li>').join('');
 $('impact-effect').textContent=p.impact.description;
 $('impact-list').innerHTML=p.impact.names.map(name=>'<li>'+esc(name)+'</li>').join('');
 $('impact-affected').hidden=p.impact.names.length===0;
}
function showImpactDialog(d,fields,label,impact){
 pendingImpact={free:!!d.free,host:d.host,edge:d.edge,proposal:d.due.canAppend,proposalEnd:d.due.canAppend?(fields.additionalEnds?.at(-1)||fields.revisedEnd):'',interval:d.interval,due:d.due,record:d.record,fields,label,before:resizeISO(d.base),after:resizeISO(d.target),impact,account:currentAccount};
 const input=$('impact-start');$('impact-start-field').hidden=!pendingImpact.proposal;
 if(pendingImpact.proposal){input.min=d.free?'':fsMinimum(d.record.data,activityFocus.firstProposalDate());input.max=pendingImpact.proposalEnd;input.value=fields.proposalStarts.at(-1)}
 refreshImpactDialog(pendingImpact);$('impact-affected').open=false;$('impact-accept').textContent=pendingImpact.proposal?label+' para el '+shortDate(pendingImpact.proposalEnd):'Guardar ajuste';$('impact-note').textContent='';$('impact-accept').disabled=false;$('impact-dialog').showModal();
}
function initImpactUI(){
 const dialog=$('impact-dialog'),accept=$('impact-accept');
 $('impact-start').oninput=()=>{
  const p=pendingImpact,input=$('impact-start');if(!p?.proposal)return;
  const period={start:input.value,date:p.proposalEnd,...(p.free?{free:true}:{})},error=activityFocus.validatePeriod(period,null,p.free?'':undefined)||(!p.free&&fsStartError(p.record.data,period.start));
  accept.disabled=!!error;$('impact-note').textContent=error;if(error)return;
  p.fields=activityFocus.historyFields([...activityFocus.deadline(p.record.data).proposals,period]);
  p.impact=previewDateImpact({host:p.host,record:p.record},p.fields);refreshImpactDialog(p);
 };
 $('impact-cancel').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(!dialog.open)pendingImpact=null});
 accept.onclick=async()=>{
  const p=pendingImpact;if(!p||saveBusy||!isAdmin())return;
  const gantt=p.host.id==='critical-gantt';
  accept.disabled=true;$('impact-note').textContent='Verificando programación…';
  try{
   if(gantt)await loadCriticalPath();else await reloadActivities();
   if(pendingImpact!==p||p.account!==currentAccount||!isAdmin()||(gantt&&!criticalMode)||!dialog.open)return;
   const record=resizeRecord(p.record.id,gantt);
   const due=record&&activityFocus.deadline(record.data);
   if(!record||record.revision!==p.record.revision||!dateResizeAllowed(record.data,due)||due.canAppend!==p.proposal||
      p.interval&&!sameEditInterval(p.interval,diagramDateInterval(p.host.id,{...record.data,id:record.id},due))||
      p.free&&!editingFreeProposal(p.host.id,due)||!p.free&&p.proposal&&(p.proposalEnd<activityFocus.firstProposalDate()||p.fields.proposalStarts.at(-1)<activityFocus.firstProposalDate())){
    $('impact-note').textContent='La actividad cambió. Cancela y vuelve a ajustar la barra.';return;
   }
   const start=p.fields.start||p.fields.proposalStarts?.at(-1)||due.currentStart;
   const error=p.free?activityFocus.validatePeriod({start,date:p.fields.additionalEnds?.at(-1)||p.fields.revisedEnd},null,''):fsStartError(record.data,start);if(error){$('impact-note').textContent=error;return}
   const fresh=previewDateImpact({...p,record},p.fields);
   if(fresh.editError){$('impact-note').textContent=fresh.editError;return}
   if(JSON.stringify(fresh)!==JSON.stringify(p.impact)){
    p.impact=fresh;refreshImpactDialog(p);$('impact-note').textContent='El cronograma cambió. Revisa el nuevo cálculo y confirma.';accept.disabled=false;return;
   }
   let reason='';
   const saved=await persistScheduleFields(record,p.fields,p.proposal?'Propuesta registrada · '+shortDate(p.proposalEnd):'Fecha guardada · '+shortDate(p.after),p.host.id,message=>{reason=message});
   if(pendingImpact!==p||!dialog.open)return;
   if(saved)dialog.close();else{$('impact-note').textContent=reason||'No se recibió confirmación del servidor. Actualiza la actividad para comprobar sus fechas.';accept.disabled=false}
  }catch(err){if(pendingImpact===p){$('impact-note').textContent='No se pudo verificar el cronograma. '+messageError(err);accept.disabled=false}}
 };
}
