// The field visit edits progress, remaining duration and an optional new blocker in one transaction.
function fieldUpdateForecast(row, progress, remaining) {
 const inGantt=criticalMode&&criticalActivities.length;
 const config=inGantt?criticalConfiguration:new Map(Object.entries(configuredLinks||{}).map(([id,entry])=>[
  Number(id),{included:entry.included!==false,predecessors:entry.ids}
 ]));
 const data={...row.data,progress,steps:[...(row.data.steps||[])],fieldPlan:{...row.data.fieldPlan,remaining}};
 data.steps[3]=progress===100;
 const rows=(inGantt?criticalActivities:[...allActivityIndex.values()]).filter(item=>Number(item.id)!==Number(row.id));
 rows.push({id:Number(row.id),data});
 return computeCriticalCPM(rows,config).byId.get(Number(row.id))?.forecastEnd;
}
function mountFieldUpdate(host,initialRow,onSaved=()=>{}) {
 let row=initialRow,issueId=crypto.randomUUID(),attempted=null,busy=false;
 const account=currentAccount,mayPlan=isAdmin(),mayReport=canPostComment();
 const taskData=row.data,closed=activityFocus.finished(taskData),mayWrite=!closed&&(mayPlan||mayReport);
 const submitLabel=mayPlan?'Guardar actualización':'Registrar bloqueo';
 const unit=taskData.fieldPlan?.natural?'Días naturales restantes':'Jornadas restantes';
 const progress=activityFocus.progress(taskData);
 const options=availableResponsibles.map(p=>planOpt(p.id,p.display_name)).join('');
 host.innerHTML='<form class="field-update"><fieldset data-controls><legend>Actualizar avance</legend><div class="obra-grid">'+
  planEntryField('Avance de obra (%)','<input type="number" name="progress" min="0" max="100" step="1" required value="'+esc(progress)+'" '+(!mayPlan||closed?'disabled':'')+'>')+
  planEntryField(unit,'<input type="number" name="remaining" min="1" max="3650" step="1" placeholder="Estimar según avance" value="'+esc(taskData.fieldPlan?.remaining??'')+'">')+
  '</div><p><strong>Pronóstico de terminación</strong> <output name="forecast" aria-live="polite"></output></p>'+
  (mayReport&&!closed?'<label class="obra-check"><input type="checkbox" name="report">Registrar un bloqueo</label><fieldset data-blocker hidden disabled><legend>Nuevo bloqueo</legend>'+
   planEntryField('Qué impide avanzar','<input required name="title" maxlength="600">')+'<div class="obra-grid">'+
   planEntryField('Responsable de resolverlo','<select required name="owner"><option value="">Elegir responsable</option>'+options+'</select>')+
   planEntryField('Fecha de solución','<input type="date" required name="due">')+'</div></fieldset>':'')+
  '</fieldset><div class="obra-actions">'+(mayWrite?'<button type="submit" class="btn">'+submitLabel+'</button>':'')+
  '<span role="status" aria-live="polite" data-message></span><button type="button" class="btn secondary" data-reload hidden>Recargar ficha</button>'+
  '<button type="button" class="btn secondary" data-inline-undo hidden>Deshacer</button></div></form>';
 const form=host.querySelector('form'),input=name=>form.elements.namedItem(name);
 const controls=form.querySelector('[data-controls]'),blocker=form.querySelector('[data-blocker]');
 const message=form.querySelector('[data-message]'),submit=form.querySelector('[type=submit]'),undo=form.querySelector('[data-inline-undo]'),reload=form.querySelector('[data-reload]');
 const current=()=>currentAccount===account&&host.isConnected&&host.contains(form);
 const amount=()=>input('remaining').value===''||Number(input('progress').value)===100?null:Number(input('remaining').value);
 const report=()=>!!input('report')?.checked;
 function preview(){
  const pct=Number(input('progress').value);
  input('remaining').disabled=!mayPlan||closed||!!taskData.fieldPlan?.milestone||pct===100;
  if(blocker){blocker.hidden=!report();blocker.disabled=!report()}
  if(submit)submit.disabled=busy||!mayPlan&&!report();
  if(!input('progress').checkValidity()||!input('remaining').checkValidity()){input('forecast').value='Revisa los valores.';return}
  const day=fieldUpdateForecast(row,pct,amount());
  input('forecast').value=Number.isFinite(day)?planFmt(day):'Sin fecha calculable';
 }
 function notify(text){message.textContent=text}
 async function fetchRow(){
  const {data,error}=await cloud.from('activities').select('id,data,revision').eq('id',Number(row.id)).is('deleted_at',null).single();
  if(error)throw error;
  return data;
 }
 function matchesAttempt(latest,params){
  if(latest.revision<=params.p_revision)return false;
  const data=latest.data,p=params.p_progress,b=params.p_blocker;
  if(p!==null&&(activityFocus.progress(data)!==p||(data.fieldPlan?.remaining??null)!==params.p_remaining))return false;
  return !b||(data.fieldPlan?.blockers||[]).some(x=>x.id===b.id&&x.title===b.title&&x.owner===b.owner&&x.due===b.due);
 }
 async function accept(saved,success){
  row=saved;attempted=null;issueId=crypto.randomUUID();
  if(!current())return;
  if(input('report')){input('report').checked=false;input('title').value='';input('owner').value='';input('due').value=''}
  input('progress').value=activityFocus.progress(saved.data);input('remaining').value=saved.data.fieldPlan?.remaining??'';
  if(submit)submit.textContent=submitLabel;
  notify(success);reload.hidden=true;undo.hidden=false;undo.disabled=!planningUndo.available;preview();
  await onSaved(saved);
 }
 let forecastTimer;
 form.addEventListener('input',e=>{
  if(busy)return;undo.hidden=true;
  if(e.target.name==='report'){if(blocker){blocker.hidden=!report();blocker.disabled=!report()}if(submit)submit.disabled=!mayPlan&&!report();return}
  if(!['progress','remaining'].includes(e.target.name))return;
  clearTimeout(forecastTimer);forecastTimer=setTimeout(()=>{if(current()&&!busy)preview()},160);
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(!mayWrite||busy||!current()||!form.reportValidity())return;
  const advance=!!event.submitter?.dataset.saveNext;let savedForNext=false;
  const pct=mayPlan?Number(input('progress').value):null,rest=mayPlan?amount():null;
  const item=report()?{id:issueId,title:input('title').value.trim(),owner:input('owner').value,due:input('due').value,status:'open'}:null;
  if(!item&&(!mayPlan||pct===activityFocus.progress(row.data)&&rest===(row.data.fieldPlan?.remaining??null))){notify('Sin cambios para guardar.');if(advance){sheet.dirty=false;await nextQuickActivity()}return}
  if(item&&!item.title){input('title').focus();notify('Escribe qué impide avanzar.');return}
  const params={p_id:Number(row.id),p_revision:row.revision,p_progress:pct,p_remaining:rest,p_blocker:item};
  busy=true;form.setAttribute('aria-busy','true');controls.disabled=true;submit.disabled=true;undo.hidden=true;reload.hidden=true;notify('Guardando…');
  try{
   checkPlanEditor();
   if(attempted){
    const latest=await fetchRow();if(!current())return;
    if(matchesAttempt(latest,attempted)){
     if(JSON.stringify(attempted)===JSON.stringify(params)){await accept(latest,'Guardado.');return}
     row=latest;params.p_revision=latest.revision;
     if(attempted.p_blocker&&params.p_blocker){
      if(JSON.stringify(attempted.p_blocker)!==JSON.stringify(params.p_blocker))throw Error('El bloqueo anterior ya está registrado. Recarga la ficha y edítalo en Bloqueos.');
      params.p_blocker=null;
     }
    }else if(latest.revision!==row.revision){throw Error('La actividad cambió. Recarga la ficha para revisar la versión actual.')}
   }
   attempted=structuredClone(params);
   const {data,error}=await cloud.rpc('dydem_save_field_update',params);
   if(error)throw error;
   scheduleCloudRefresh();
   if(current()){await accept(data,'Guardado.');savedForNext=true}
  }catch(e){
   if(current()){
    const changed=e.code==='40001'||/cambi[oó]|versi[oó]n|conflicto/i.test(messageError(e));
    notify(messageError(e));reload.hidden=!changed&&!/Recarga la ficha/.test(messageError(e));submit.textContent=changed?submitLabel:'Reintentar';
   }
  }finally{
   busy=false;controls.disabled=false;form.removeAttribute('aria-busy');
   if(current()){preview();if(advance&&savedForNext)await nextQuickActivity()}
  }
 });
 reload.addEventListener('click',async()=>{
  try{const latest=await fetchRow();if(current()){await onSaved(latest);if(current())mountFieldUpdate(host,latest,onSaved)}}
  catch(e){if(current())notify(messageError(e))}
 });
 undo.addEventListener('click',async()=>{
  if(busy||!planningUndo.available)return;
  busy=true;controls.disabled=true;undo.disabled=true;
  try{
   await planningUndo.apply();
   const latest=await fetchRow();if(!current())return;
   await accept(latest,$('undo-result').textContent||'Estado actualizado.');undo.hidden=true;
  }catch(e){if(current())notify(messageError(e))}
  finally{busy=false;controls.disabled=false;if(current())preview()}
 });
 preview();
}
