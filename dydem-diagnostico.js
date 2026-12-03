let bottleneckSession=null;
const bnName=n=>n?activityRef(n.t):'Actividad fuera del Gantt';
const bnUnit=(n,k)=>k+' '+(n.natural?(k===1?'día natural':'días naturales'):(k===1?'jornada':'jornadas'));
function bnSource(){
 const rows=structuredClone(criticalActivities),config=structuredClone(criticalConfiguration);
 return {rows,config,result:computeCriticalCPM(rows,config),fingerprint:bottleneckFingerprint(rows,config)};
}
function bnOpen(id){
 if(!criticalMode||!isAdmin()||bottleneckSession?.busy)return;
 if(hasUnsavedCriticalDraft()){syncState('Guarda o descarta la edición de dependencias para diagnosticar el programa vigente.');return}
 const source=bnSource(),d=bottleneckDiagnosis(source.result,id);
 if(!d.target)return;
 bottleneckSession={id,account:currentAccount,source,diagnosis:d,busy:false,trial:null};
 $('bn-form').reset();$('bn-form').hidden=true;$('bn-preview').hidden=true;$('bn-status').textContent='';
 bnOverview();
 if(!$('bn-dialog').open)$('bn-dialog').showModal();
 else{$('bn-title').focus();$('bn-dialog').scrollTop=0}
}
function bnDrivers(d,result){
 if(!d.target?.included)return 'La entrega está excluida del cálculo.';
 if(!Number.isFinite(d.target.forecastEnd))return d.target.duration==null?'Faltan fechas válidas en la entrega.':'No se pudo calcular una fecha. Revisa si hay un ciclo en sus dependencias.';
 if(bottleneckClosed(d.target))return d.target.due.actual?'La obra de esta actividad ya tiene un fin real registrado.':'El trabajo de esta actividad está terminado.';
 const names=d.drivers.map(x=>bnName(result.byId.get(x.id)));
 if(names.length)return (names.length===1?'La fecha la determina ':'La fecha la determinan juntas ')+names.join(' · ')+(d.own?', junto con el inicio propio o el día de hoy.':'.');
 return d.target.start>cgDateDay(activityFocus.todayISO())?'El inicio propuesto y el calendario de la actividad fijan la primera jornada disponible.':'La primera jornada disponible a partir de hoy y la duración restante fijan el pronóstico.';
}
function bnOverview(){
 const s=bottleneckSession,d=s.diagnosis,n=d.target,r=s.source.result;
 $('bn-title').textContent=n.t.title||'Actividad';$('bn-ref').textContent=(n.t.workCategory||'Sin rubro asignado')+' · '+(n.t.annex||n.id);
 const extra=d.missing.length?'<p class="bn-warning">Diagnóstico parcial. Revisa las actividades excluidas, sin fechas o ausentes: '+d.missing.map(id=>esc(bnName(r.byId.get(id))+' (#'+id+')')).join(', ')+'.</p>':'';
 const recovery=bottleneckRecovery(d),forecast=Number.isFinite(n.forecastEnd)?planFmt(n.forecastEnd):'Sin calcular';
 let explanation='';
 if(recovery){
  if(recovery.own)explanation='Adelantar solo las relaciones recupera 0 jornadas. La primera jornada disponible de la propia actividad impone el mismo límite.';
  else{
   explanation=(d.drivers.length===1?'Si esta relación libera':'Si todas estas relaciones liberan')+' el trabajo una jornada antes, la entrega recupera '+bnUnit(n,recovery.gain)+'.';
   if(recovery.next.length)explanation+=' Tras recuperar '+bnUnit(n,recovery.capacity)+', también limita '+recovery.next.map(id=>bnName(r.byId.get(id))).join(' · ')+'.';
   else explanation+=' El margen hasta el límite propio de la actividad es de '+bnUnit(n,recovery.capacity)+'.';
  }
 }
 const fact=(label,value)=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>';
 let html=bnImpact(n,r)+'<dl class="bn-metrics">'+fact('Fin pronosticado',forecast)+(Number.isFinite(n.target)?fact('Objetivo',planFmt(n.target)):'')+
  (Number.isFinite(n.forecastResume)?fact('Primera jornada pendiente',planFmt(n.forecastResume)):'')+'</dl>'+extra+
  '<p class="bn-cause">'+esc(bnDrivers(d,r))+'</p>'+(explanation?'<p>'+esc(explanation)+'</p>':'');
 if(d.drivers.length+d.other.length){
  html+='<details><summary>Comparar predecesoras ('+(d.drivers.length+d.other.length)+')</summary><ul>'+
   [...d.drivers,...d.other].map(x=>{
    const p=r.byId.get(x.id),rule=cgRule(n,x.id);
    return '<li><strong>'+esc(bnName(p))+'</strong> · '+planFmt(x.release)+' · '+(x.gap?bnUnit(n,x.gap)+' de margen':'Determina la fecha')+'<small>'+esc(cgRelationText(p,n,rule))+'</small></li>';
   }).join('')+'</ul></details>';
 }
 if(d.chain.length)html+='<details><summary>Actividades que determinan la entrega ('+d.chain.length+')</summary><ul>'+d.chain.map(id=>'<li>'+esc(bnName(r.byId.get(id)))+' · '+esc(r.byId.get(id).t.workCategory||'Sin rubro')+'</li>').join('')+'</ul></details>';
 const obstacles=[];
 for(const id of [n.id,...d.chain]){
  const item=r.byId.get(id);
  for(const b of openIssues(item.t))obstacles.push(bnName(item)+' · '+b.title+' · '+responsibleName(b.owner)+' · '+shortDate(b.due));
  if(item.crewConflicts.length)obstacles.push(bnName(item)+' · La cuadrilla '+item.t.fieldPlan.crew+' coincide con '+item.crewConflicts.map(k=>bnName(r.byId.get(k))).join(', '));
 }
 if(obstacles.length)html+='<details><summary>Bloqueos y coincidencias de cuadrilla ('+obstacles.length+')</summary><ul>'+obstacles.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul></details>';
 $('bn-overview').innerHTML=html;$('bn-simulate').hidden=!n.included||bottleneckClosed(n);
}
function bnImpact(node,result){
 const signal=node.bottleneck;
 if(!signal)return '';
 const reasons=[];
 if(signal.deliveries.length>1)reasons.push('Su fecha condiciona '+signal.deliveries.length+' actividades.');
 if(signal.overdue)reasons.push('Su propuesta de terminación vigente ya venció.');
 if(signal.blocked)reasons.push('Tiene bloqueos abiertos.');
 const items=signal.deliveries.map(edge=>{
  const child=result.byId.get(edge.id),notes=[];
  if(edge.shared)notes.push('Otra predecesora también determina la fecha.');
  if(edge.pastCommitment)notes.push('El fin pronosticado ('+planFmt(child.forecastEnd)+') rebasa '+(child.target!==null?'el objetivo':'la propuesta vigente')+' del '+planFmt(edge.commitment)+'.');
  if(child.forecastPartial)notes.push('Pronóstico parcial por dependencias sin datos.');
  return '<li><button type="button" class="bn-delivery-link" data-bottleneck="'+child.id+'">'+esc(bnName(child))+'</button><small>'+esc(notes.join(' '))+'</small></li>';
 }).join('');
 return '<section class="bn-impact"><h3>Por qué se resalta esta actividad</h3>'+
  (reasons.length?'<p>'+esc(reasons.join(' '))+'</p>':'')+'<p>Abre una actividad afectada para revisar su entrega.</p><ul>'+items+'</ul></section>';
}
function bnSubjects(){
 const s=bottleneckSession,d=s.diagnosis;
 return [...new Set([...d.drivers.map(x=>x.id),d.target.id,...d.chain,...d.ancestors])].map(id=>s.source.result.byId.get(id)).filter(n=>n?.included&&!bottleneckClosed(n));
}
function bnShowForm(){
 const subjects=bnSubjects();if(!subjects.length)return;
 $('bn-form').hidden=false;$('bn-simulate').hidden=true;
 $('bn-subject').innerHTML=subjects.map(n=>planOpt(n.id,bnName(n)+' · '+(n.t.workCategory||'Sin rubro'))).join('');
 bnModes();$('bn-subject').focus();
}
function bnSubject(){return bottleneckSession.source.result.byId.get(Number($('bn-subject').value))}
function bnModes(){
 const n=bnSubject(),modes=[];
 if(!n.milestone){
  modes.push(['remaining','Duración restante']);
  if(!n.due.revised)modes.push(['plannedDays','Duración programada']);
 }
 if(dateResizeAllowed(n.t,n.due)){
  if(!n.due.canAppend)modes.push(['start','Inicio vigente']);
  modes.push(['end',n.due.canAppend?'Nueva propuesta por retraso':'Fin vigente']);
 }
 modes.push(['relation','Dependencia']);
 $('bn-mode').innerHTML=modes.map(([v,l])=>planOpt(v,l)).join('');bnFields();
}
function bnFields(){
 const n=bnSubject(),kind=$('bn-mode').value;
 if(!n)return;
 if(kind==='relation'){
  const candidates=bottleneckSession.source.result.all.filter(p=>p.id!==n.id&&(n.predecessors.includes(p.id)||p.included&&p.duration!==null)).sort((a,b)=>Number(n.predecessors.includes(b.id))-Number(n.predecessors.includes(a.id))||bnName(a).localeCompare(bnName(b),'es'));
  const missing=n.predecessors.filter(id=>!bottleneckSession.source.result.byId.has(id));
  $('bn-fields').innerHTML='<label>Predecesora<select id="bn-peer" required><option value="">Elegir actividad</option>'+missing.map(id=>planOpt(id,'Vinculada · Referencia ausente #'+id)).join('')+candidates.map(p=>planOpt(p.id,(n.predecessors.includes(p.id)?'Vinculada · ':'Añadir · ')+bnName(p)+' · '+(p.t.workCategory||'Sin rubro'))).join('')+'</select></label>'+
   '<div class="bn-pair"><label>Relación<select id="bn-type">'+[['FS','Fin a inicio'],['SS','Inicio a inicio'],['FF','Fin a fin'],['SF','Inicio a fin']].map(([k,v])=>planOpt(k,v)).join('')+'</select></label><label>Desfase en jornadas de la sucesora<input id="bn-lag" type="number" min="0" max="999" step="1" value="0" required></label></div>'+
   '<label class="bn-check" hidden id="bn-remove-label"><input id="bn-remove" type="checkbox"> Probar sin esta dependencia</label>';return;
 }
 const isDate=kind==='start'||kind==='end',amount=kind==='remaining'?n.remaining:n.duration;
 const earliest=fsMinimum(n.t,activityFocus.firstProposalDate());
 const value=isDate?(kind==='start'?n.due.currentStart:n.due.canAppend?earliest:n.due.current):amount??'';
 const limits=isDate?(kind==='start'?'max="'+n.due.current+'"'+' min="'+(n.due.revised?earliest:fsMinimum(n.t))+'"':'min="'+(n.due.canAppend||n.due.revised?earliest:n.due.currentStart)+'"'):'min="1" max="3650" step="1"';
 const label=isDate?(kind==='start'?'Inicio propuesto':'Terminación propuesta'):(n.natural?'Días naturales':'Jornadas de trabajo');
 const newStart=kind==='end'&&n.due.canAppend?'<label>Nuevo inicio propuesto<input id="bn-new-start" type="date" required min="'+earliest+'" value="'+earliest+'"></label>':'';
 $('bn-fields').innerHTML=newStart+'<label>'+label+'<input id="bn-value" type="'+(isDate?'date':'number')+'" '+limits+' required value="'+esc(value)+'"></label>';
}
function bnPeer(){
 const n=bnSubject(),id=Number($('bn-peer').value),exists=n.predecessors.includes(id),rule=n.rules[id]||defaultPlanRule;
 const peer=bottleneckSession.source.result.byId.get(id),removeOnly=exists&&(!peer?.included||peer.duration==null);
 $('bn-remove-label').hidden=!exists;$('bn-remove').checked=$('bn-remove').disabled=removeOnly;
 $('bn-type').disabled=$('bn-lag').disabled=removeOnly;$('bn-type').value=rule.type;$('bn-lag').min=rule.type==='FS'?0:-999;$('bn-lag').value=rule.type==='FS'?Math.max(0,rule.lag):rule.lag;
}
function bnOperation(){
 const kind=$('bn-mode').value;
 if(kind==='relation')return {kind,peer:Number($('bn-peer').value),remove:$('bn-remove').checked,type:$('bn-type').value,lag:$('bn-lag').valueAsNumber};
 return {kind,...($('bn-new-start')?{start:$('bn-new-start').value}:{}),value:['start','end'].includes(kind)?$('bn-value').value:$('bn-value').valueAsNumber};
}
function bnInvalidate(){
 if(!bottleneckSession)return;
 bottleneckSession.trial=null;$('bn-preview').hidden=true;$('bn-status').textContent='';
}
function bnPreview(){
 bnInvalidate();const s=bottleneckSession;
 if(!s||s.busy||!$('bn-form').reportValidity())return;
 try{
  const ref=bnSubject(),trial=bottleneckScenario(s.source,ref.id,bnOperation()),later=bottleneckDiagnosis(trial.result,s.id),n=s.diagnosis.target,after=later.target;
  if(!Number.isFinite(after?.forecastEnd))throw Error('El escenario no produce un pronóstico para la entrega. Revisa las fechas y las relaciones.');
  const moved=trial.result.all.filter(a=>Number.isFinite(a.forecastEnd)&&s.source.result.byId.get(a.id)?.forecastEnd!==a.forecastEnd);
  const op=trial.change.operation,p=trial.result.byId.get(ref.id);
  let detail='';
  if(op.kind==='relation'){
   const peer=trial.result.byId.get(op.peer);
   detail=op.remove?'Quitar la relación con '+(peer?bnName(peer):'la referencia ausente #'+op.peer)+'.':cgRelationText(peer,p,{type:op.type,lag:op.lag});
  }
  else if(op.kind==='remaining'||op.kind==='plannedDays')detail=(op.kind==='remaining'?'Duración restante':'Duración programada')+' · '+bnUnit(ref,op.value);
  else detail=op.start?'Nueva propuesta · '+activityFocus.periodText({start:op.start,date:op.value}):(op.kind==='start'?'Inicio':'Fin propuesto')+' · '+shortDate(op.value);
  $('bn-comparison').innerHTML='<p><strong>'+esc(bnName(ref))+'</strong><br>'+esc(detail)+'</p><dl class="bn-metrics"><div><dt>Fin actual de la entrega</dt><dd>'+planFmt(n.forecastEnd)+'</dd></div><div><dt>Fin en el escenario</dt><dd>'+planFmt(after.forecastEnd)+'</dd></div></dl>'+
   '<p class="bn-cause">'+esc(bottleneckShift(n.forecastEnd,after.forecastEnd,n.natural))+'</p><p>'+esc(bnDrivers(later,trial.result))+'</p>'+
   (later.missing.length?'<p class="bn-warning">Pronóstico parcial por vínculos sin fecha o excluidos.</p>':'')+
   (moved.length?'<details><summary>Fines pronosticados que cambian ('+moved.length+')</summary><ul>'+moved.map(a=>'<li>'+esc(bnName(a))+' · '+planFmt(s.source.result.byId.get(a.id)?.forecastEnd)+' → '+planFmt(a.forecastEnd)+'</li>').join('')+'</ul></details>':'');
  const proposal=op.kind==='end'&&ref.due.canAppend;
  $('bn-save').textContent=proposal?'Registrar propuesta '+(ref.due.proposals.length+2):op.kind==='relation'&&op.remove?'Guardar eliminación de la dependencia':'Guardar cambio en el Gantt';
  $('bn-preview').hidden=false;s.trial=trial;$('bn-preview-title').focus({preventScroll:true});
 }catch(e){$('bn-status').textContent=messageError(e)}
}
async function bnSave(){
 const s=bottleneckSession,trial=s?.trial;
 if(!trial||s.busy||!isAdmin()||!criticalMode||s.account!==currentAccount)return;
 const dialog=$('bn-dialog'),live=()=>s===bottleneckSession&&dialog.open&&currentAccount===s.account&&isAdmin()&&criticalMode;
 s.busy=true;$('bn-form').inert=true;$('bn-save').disabled=true;$('bn-close').disabled=true;$('bn-status').textContent='Verificando el programa…';
 try{
  checkPlanEditor();
  if(hasUnsavedCriticalDraft())throw Error('Guarda la edición de dependencias antes de aplicar el escenario.');
  await loadCriticalPath();if(!live())return;
  const fresh=bnSource();
  if(fresh.fingerprint!==s.source.fingerprint){
   s.source=fresh;s.diagnosis=bottleneckDiagnosis(fresh.result,s.id);bnInvalidate();$('bn-form').hidden=true;
   if(!s.diagnosis.target){dialog.close();return}
   bnOverview();$('bn-status').textContent='El programa cambió desde la simulación. Actualizamos el diagnóstico. Revisa y simula de nuevo.';return;
  }
  const c=trial.change,row=fresh.rows.find(r=>Number(r.id)===c.id),op=c.operation;
  if(!row)throw Error('La actividad ya no está disponible.');
  bottleneckChange(fresh,c.id,op);
  if(c.links){
   const old=fresh.config.get(c.id);
   await cgSave(c.id,true,c.links,'Dependencia guardada.',{rules:c.ruleMap,revision:row.revision,prior:old?[old.included,old.predecessors]:null});
  }else if(op.kind==='remaining'||op.kind==='plannedDays'){
   await setFieldPlan(c.id,{[op.kind]:op.value},row.revision);
  }else{
   const saved=await persistScheduleFields(row,c.fields,'Fecha guardada desde el simulador','critical-gantt');
   if(!saved)throw Error('No se confirmó la fecha. Revisa el estado de guardado del Gantt.');
  }
  if(!live())return;
  s.source=bnSource();s.diagnosis=bottleneckDiagnosis(s.source.result,s.id);s.trial=null;$('bn-form').hidden=true;$('bn-preview').hidden=true;bnOverview();
  $('bn-status').textContent='Cambio guardado en el Gantt. El diagnóstico ya incluye el ajuste.';
 }catch(e){if(live())$('bn-status').textContent=messageError(e)}
 finally{if(s===bottleneckSession){s.busy=false;$('bn-form').inert=false;$('bn-save').disabled=false;$('bn-close').disabled=false}}
}
$('bn-simulate').onclick=bnShowForm;
$('bn-form').addEventListener('input',bnInvalidate);
$('bn-form').addEventListener('change',e=>{
 bnInvalidate();const id=e.target.id;
 if(id==='bn-subject')bnModes();
 if(id==='bn-mode')bnFields();
 if(id==='bn-peer')bnPeer();
 if(id==='bn-type')$('bn-lag').min=e.target.value==='FS'?0:-999;
 if(id==='bn-remove')$('bn-type').disabled=$('bn-lag').disabled=e.target.checked;
});
$('bn-form').onsubmit=e=>{e.preventDefault();bnPreview()};
$('bn-save').onclick=bnSave;$('bn-close').onclick=()=>$('bn-dialog').close();
$('bn-dialog').addEventListener('cancel',e=>{if(bottleneckSession?.busy)e.preventDefault()});
$('bn-dialog').addEventListener('close',()=>{if(!$('bn-dialog').open){bottleneckSession=null;$('bn-form').inert=false;$('bn-close').disabled=$('bn-save').disabled=false}});
document.addEventListener('click',e=>{const b=e.target.closest('[data-bottleneck]');if(b)bnOpen(Number(b.dataset.bottleneck))});
