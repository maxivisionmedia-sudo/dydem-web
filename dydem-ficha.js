// One activity sheet stays above the originating list or diagram, including across rubros.
const activitySheet=$('activity-sheet');
let sheet=null,sheetEpoch=0;
const sheetDate=date=>activityFocus.validDate(date)?shortDate(date):'Sin fecha';
const sheetButton=(action,label,extra='')=>'<button type="button" class="btn secondary" data-sheet-action="'+action+'" '+extra+'>'+esc(label)+'</button>';
const sheetTask=()=>migrate({...sheet.row.data,id:sheet.id});
function sheetMessage(message='',retry=null,undo=false){
 const box=$('sheet-status');box.replaceChildren();box.append(message);
 if(retry){const b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent='Reintentar';b.onclick=retry;box.append(' ',b)}
 if(undo)box.insertAdjacentHTML('beforeend',' <button type="button" class="btn secondary" data-inline-undo data-sheet-undo '+(planningUndo.available?'':'disabled')+'>Deshacer</button>');
}
function sheetBusy(){return sheet?.busy||!!activitySheet.querySelector('form[aria-busy="true"]')||attachmentUploadBusy}
function canLeaveSheet(){
 if(sheetBusy())return false;
 return !sheet?.dirty||confirm('¿Descartar los cambios pendientes en esta ficha?');
}
function rememberSheetView(opener){
 const host=criticalMode?$('critical-gantt'):rubroView==='timeline'?$('timeline'):$('board');
 const pos=[host,...host.querySelectorAll('.critical-chart,.column')].map(el=>({el,top:el.scrollTop,left:el.scrollLeft}));
 return {x:window.scrollX,y:window.scrollY,pos,opener,view:criticalMode?'gantt':rubroView,category:activeCategory};
}
function dismissActivitySheet(restore=true){
 if(!sheet&&!activitySheet.open)return;
 const from=sheet?.from,id=sheet?.id;
 ++sheetEpoch;sheet=null;$('sheet-body').inert=false;activitySheet.removeAttribute('aria-busy');
 if($('attachment-preview').parentElement===activitySheet)closeAttachmentPreview();
 if($('modal').parentElement===activitySheet){active=null;$('modal').hidden=true;document.body.append($('modal'))}
 if(activitySheet.open)activitySheet.close();
 $('sheet-body').replaceChildren();sheetMessage();
 if(!restore||!from||!isSignedIn())return;
 requestAnimationFrame(()=>{
  if(sheet||from.category!==activeCategory||from.view!==(criticalMode?'gantt':rubroView))return;
  for(const {el,top,left} of from.pos)if(el.isConnected){el.scrollTop=top;el.scrollLeft=left}
  const scope=criticalMode?$('critical-path-panel'):rubroView==='timeline'?$('panel-timeline'):$('panel-activities');
  const focus=from.opener?.isConnected?from.opener:scope.querySelector('[data-open-activity="'+id+'"],[data-open-unified="'+id+'"],[data-date-select="'+id+'"]');
  focus?.focus({preventScroll:true});window.scrollTo({top:from.y,left:from.x,behavior:'instant'});
 });
}
async function readSheetRow(id){
 const {data,error}=await cloud.from('activities').select('id,data,revision').eq('id',Number(id)).is('deleted_at',null).single();
 if(error||!data)throw Error(error?messageError(error):'La actividad ya no está disponible.');
 return data;
}
function pendingSheetTask(id){
 const local=tasks.find(t=>Number(t.id)===id);
 return !!local&&JSON.stringify(local)!==lastSynced.get(id);
}
async function openActivitySheet(value,tab='summary',opener=document.activeElement,fresh=false){
 const id=Number(value);if(!Number.isSafeInteger(id)||!isSignedIn()||sheet&&!canLeaveSheet())return;
 const from=sheet?.from||rememberSheetView(opener);
 if(!sheet&&opener?.dataset?.quickTab){from.queue=sortedCompactItems(tasks.filter(t=>activityMatchesFilter(t,activityFocus.todayISO()))).map(t=>t.id)}
 const epoch=++sheetEpoch,account=currentAccount;
 if(tab==='card'&&!(from.view==='gantt'&&isAdmin()))tab='summary';
 if(tab==='original'&&!isAdmin())tab='dates';
 sheet={id,tab:tab==='next'?'summary':tab,row:null,account,from,dirty:false,busy:false,stage:null};
 activitySheet.classList.toggle('sheet-editor',from.view==='gantt');
 $('sheet-title').textContent='Ficha de actividad';$('sheet-ref').textContent='';$('sheet-tabs').replaceChildren();
 $('sheet-body').textContent='Cargando actividad…';$('sheet-body').inert=false;
 $('sheet-list').hidden=true;$('sheet-card-actions').hidden=true;sheetMessage();
 if(!activitySheet.open)activitySheet.showModal();
 try{
  if(pendingSheetTask(id)){
   sheetMessage('Guardando los cambios pendientes de esta actividad…');
   if(!await save()||pendingSheetTask(id))throw Error('No se pudieron guardar los cambios pendientes de esta actividad.');
   fresh=true;
  }
  if(epoch!==sheetEpoch||account!==currentAccount)return;
  const cached=!fresh&&(from.view==='gantt'?criticalActivities.find(r=>r.id===id&&Number.isInteger(r.revision)):rowCacheOwner===account.id&&cachedRows.get(id));
  const row=cached||await readSheetRow(id);
  if(epoch!==sheetEpoch||account!==currentAccount)return;
  sheet.row={id,data:row.data,revision:row.revision};$('sheet-list').hidden=false;sheetMessage();
  if(sheet.tab==='card')sheet.stage=activityNextAction(sheetTask()).stage;
  paintActivitySheet();
  if(tab==='next')await runSheetStage(activityNextAction(sheetTask()).stage);
  else if(cached)void refreshActivitySheet();
 }catch(e){if(epoch===sheetEpoch){$('sheet-body').textContent='';sheetMessage(messageError(e),()=>openActivitySheet(id,tab,opener,true))}}
}
async function refreshActivitySheet(){
 if(!sheet?.row||sheet.dirty||sheetBusy())return;
 const state=sheet,epoch=sheetEpoch;
 try{const row=await readSheetRow(state.id);
  if(sheet!==state||epoch!==sheetEpoch||sheet.dirty||sheetBusy())return;
  if(row.revision>state.row.revision){acceptSheetRow(row);paintActivitySheet()}
 }catch(e){if(sheet===state&&!sheet.dirty&&!sheetBusy())sheetMessage(messageError(e),refreshActivitySheet)}
}
function sheetHeading(){
 const t=sheetTask();$('sheet-title').textContent=t.title;
 $('sheet-ref').textContent=(t.workCategory||'Sin rubro asignado')+' · '+activityFocus.shortAnnex(t);$('sheet-ref').title=activityFocus.annexHint(t);
}
function acceptSheetRow(row){
 if(!sheet||Number(row.id)!==sheet.id)return;
 ++loadSequence;refreshQueued=true;rememberRow(row);sheet.row=row;sheet.dirty=false;
 const t=migrate({...row.data,id:sheet.id});allActivityIndex.set(sheet.id,t);
 const index=tasks.findIndex(a=>a.id===sheet.id);
 if(index>=0&&!pendingSheetTask(sheet.id)){tasks[index]=t;lastSynced.set(t.id,JSON.stringify(t));revisions.set(t.id,row.revision)}
 const cr=criticalActivities.find(a=>a.id===sheet.id);if(cr){cr.data=row.data;cr.revision=row.revision;if(criticalMode)renderCriticalGantt()}
 sheetHeading();scheduleCloudRefresh();
}
function originalProposalLimit(due){
 if(!due.revised)return null;
 const today=activityFocus.todayISO();
 let boundary=today,number=null;
 for(const p of due.proposals){
  if(p.free)continue;
  const date=p.start||p.date;
  if(date<boundary){boundary=date;number=p.number}
 }
 const max=resizeISO(resizeDay(boundary)-1);
 const reason=number?' por la propuesta '+number:' porque ya hay propuestas por retraso';
 return {max,hint:'El fin original puede ser hasta el '+shortDate(max)+reason+'.'};
}
function originalProposalHTML(t){
 const due=activityFocus.deadline(t),limit=originalProposalLimit(due);
 const dependency=due.proposals.at(-1)?.start?null:fsStartLimit(t);
 const minimum=dependency?.min||'';
 const hint=[limit?.hint,dependency&&fsStartHint(dependency)].filter(Boolean).join(' ');
 const max=limit?'max="'+limit.max+'"':'';
 return `<form data-sheet-form="original">
  <h3>Editar propuesta original</h3>
  ${hint?'<p class="muted">'+esc(hint)+'</p>':''}
  <div class="sheet-pair">
   <label>Inicio original<input type="date" name="start" value="${due.originalStart}" min="${minimum}" ${max} required></label>
   <label>Fin original<input type="date" name="end" value="${due.original}" ${max} required></label>
  </div>
  <div class="row"><button class="btn" type="submit">Guardar propuesta original</button>
   ${sheetButton('dates','Cancelar')}</div>
 </form>`;
}
function sheetDatesHTML(t){
 const due=activityFocus.deadline(t),admin=isAdmin(),n=allPlanNodes().byId.get(t.id);
 const free=freeDateEditing('critical-gantt');
 const newProposal=admin&&due.canAppend,limit=fsStartLimit(t),earliest=free?'':fsMinimum(t,activityFocus.firstProposalDate());
 const original=due.original,history=due.proposals.map(p=>'<li><span>Propuesta '+p.number+' · '+activityFocus.periodText(p)+'</span>'+(admin?sheetButton('history-edit','Editar','data-number="'+p.number+'"')+sheetButton('history-remove','Quitar','data-number="'+p.number+'"'):'')+'</li>').join('');
 const references=Array.isArray(t.flexReferences)?t.flexReferences:[];
 const firstLabel=references.some(p=>p.number===1)?'Ajustada por dependencia':'Original';
 const flexHistory=references.map(p=>'<li>Propuesta '+Number(p.number)+' antes del ajuste por dependencia · '+sheetDate(p.start)+' – '+sheetDate(p.end)+'</li>').join('');
 const datesLocked=due.waiting&&activityFocus.deadline(t,activityFocus.todayISO(),null).canAppend;
 const canCorrect=admin&&!datesLocked&&!newProposal&&!activityFocus.finished(t);
 const showOriginalEditor=admin&&(!canCorrect||!!due.revised);
 const dateInput=(name,label,value,attr='')=>'<label>'+label+'<input type="date" name="'+name+'" value="'+esc(value||'')+'" '+attr+' required></label>';
 const forecast=n?.forecastEnd,mayAdopt=newProposal&&Number.isFinite(forecast)&&cgISO(forecast)>=earliest;
 return (due.waiting?'<p>En espera de predecesora. '+esc(dependencyReferenceNote(t))+'</p>':'')+(!free&&(limit.min||limit.missing)?'<p class="muted">'+esc(fsStartHint(limit))+'</p>':'')+'<form data-sheet-form="dates"><div class="sheet-pair">'+dateInput('start',due.revised?'Inicio vigente':'Inicio original',due.currentStart,canCorrect?'min="'+(due.revised&&free?'':limit.min)+'"':'disabled')+dateInput('end',due.revised?'Fin vigente':'Fin original',due.current,canCorrect?(due.revised?'min="'+earliest+'"':''):'disabled')+'</div>'+
  (canCorrect?'<button class="btn" type="submit">'+(due.revised?'Guardar fechas':'Guardar propuesta original')+'</button>':'')+'</form>'+
  (showOriginalEditor?'<div class="sheet-original">'+sheetButton('original','Editar propuesta original')+'<span>'+sheetDate(t.start)+' – '+sheetDate(original)+'</span></div>':'')+
  (newProposal?'<form data-sheet-form="append"><h3>Añadir propuesta '+(due.proposals.length+2)+'</h3>'+proposalDateInputs(free?activityFocus.todayISO():earliest,'',null,limit.min,free)+'<button class="btn" type="submit">Registrar propuesta '+(due.proposals.length+2)+'</button></form>':'')+
  '<details class="sheet-detail"><summary>Historial de fechas</summary><ul><li>Propuesta 1 · '+firstLabel+' · '+sheetDate(t.start)+' – '+sheetDate(original)+'</li>'+history+flexHistory+'</ul>'+
  (admin&&due.proposals.length>1?sheetButton('history-clear','Quitar todas las propuestas por retraso'):'')+'</details>'+
  '<details class="sheet-detail"><summary>Comparar fechas</summary><dl><dt>Fin vigente</dt><dd>'+sheetDate(due.current)+'</dd><dt>Línea base aprobada</dt><dd>'+planFmt(n?.baseline?.end)+'</dd><dt>Pronóstico actual</dt><dd>'+planFmt(forecast)+'</dd></dl>'+
  (mayAdopt?sheetButton('use-forecast','Usar este pronóstico en la nueva propuesta','data-date="'+cgISO(forecast)+'"'):'')+'</details>';
}
function sheetSummaryHTML(t){
 const due=activityFocus.deadline(t),next=activityNextAction(t),stage=next.stage;
 const action=sheetStageAction(t,stage);
 return (due.waiting?'<p>En espera de predecesora. '+esc(dependencyReferenceNote(t))+'</p>':'')+'<dl class="sheet-metrics">'+[['Inicio vigente',sheetDate(due.currentStart)],['Fin vigente',sheetDate(due.current)],['Avance de obra',activityFocus.progress(t)+' %']].map(([key,v])=>'<div><dt>'+key+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>'+
  (!activityFocus.finished(t)?'<section class="sheet-next"><div><h3>Próxima acción</h3><p>'+esc(next.text)+'</p></div>'+sheetButton('next',action.label,'data-stage="'+stage+'"')+'</section>':'<p>Actividad finalizada.</p>')+
  (openIssues(t).length?sheetButton('issues','Bloqueos abiertos ('+openIssues(t).length+')'):'')+
  '<details class="sheet-detail" '+(sheet.stage!==null?'open':'')+'><summary>Las siete etapas · '+t.steps.filter(Boolean).length+' completadas</summary><ol class="sheet-stages">'+names.map((name,i)=>'<li><span>'+esc(name)+'</span><small>'+(t.steps[i]?'Completada':'Pendiente')+'</small>'+sheetButton('inspect','Ver','data-stage="'+i+'" aria-label="Ver '+esc(name)+'"')+'</li>').join('')+'</ol></details>'+
  '<div id="sheet-stage"></div>'+
  (isAdmin()?'<details class="sheet-detail"><summary>Nombre y rubro</summary><label>Nombre de la actividad<input data-sheet-simple="title" maxlength="500" value="'+esc(t.title)+'" required></label><label>Rubro<select data-sheet-simple="workCategory">'+workCategoryOptions(t.workCategory)+'</select></label><div data-sheet-simple-note role="status"></div></details>':'');
}
function paintSheetCard(t){
 const body=$('sheet-body'),scroll=body.scrollTop;
 body.innerHTML='<article id="sheet-card" class="task"><label>Nombre de la actividad<input data-field="title" required maxlength="500" value="'+esc(t.title)+'"></label>'+
  '<p class="muted">'+esc(status(t))+' · '+t.steps.filter(Boolean).length+' de 7 etapas completadas</p>'+
  '<div class="steps">'+activityStepsHTML(t,true)+'</div>'+commentsSection(t)+'</article>';
 const card=$('sheet-card');
 for(const el of card.querySelectorAll('[id]'))el.id='sheet-'+el.id;
 for(const label of card.querySelectorAll('label[for]'))label.htmlFor='sheet-'+label.htmlFor;
 for(const el of card.querySelectorAll('.field input:not([id])')){
  const label=el.closest('.field').querySelector('label');
  if(label){el.id='sheet-card-'+el.dataset.field;label.htmlFor=el.id}
 }
 card.querySelector('[data-field="progress"]')?.setAttribute('aria-label','Avance de obra en porcentaje');
 body.scrollTop=scroll;
}
function sheetCardError(message,el){
 sheetMessage(message);
 if(el){const stage=el.closest('details[data-stage-index]');if(stage)stage.open=true;el.focus()}
 return false;
}
async function saveSheetCard(finish=false){
 if(!sheet?.row||sheet.tab!=='card'||sheetBusy()||!isAdmin())return false;
 const card=$('sheet-card'),before=sheetTask(),t=sheetTask(),changed={};
 for(const el of card.querySelectorAll('[data-field][data-edited]')){
  const field=el.dataset.field;
  if(el.disabled||!canEditStep(stageForField(field)))continue;
  if(!el.validity.valid)return sheetCardError(el.validationMessage,el);
  const value=field==='title'?el.value.trim():el.value;
  if(field==='title'&&!value)return sheetCardError('Escribe el nombre de la actividad.',el);
  if(field==='completedDate'){t.completedDate=value;if(!value)t.steps[6]=false}
  else{const error=applyActivityField(t,field,value);if(error)return sheetCardError(error,el)}
  if(t[field]!==before[field])changed[field]=t[field];
 }
 if(('start' in changed||'end' in changed)&&t.start&&t.end&&t.start>t.end)
  return sheetCardError('El fin debe ser igual o posterior al inicio.',card.querySelector('[data-field="end"]'));
 if('after' in changed||'start' in changed){
  const error=fsStartError(t,t.start);if(error)return sheetCardError(error,card.querySelector('[data-field="after"]'));
 }
 for(const el of card.querySelectorAll('[data-step][data-edited]')){
  const i=Number(el.dataset.step);if(el.disabled||![0,3].includes(i)||!canEditStep(i))continue;
  const error=el.checked&&canCheck(t,i);if(error)return sheetCardError(error,el);
  t.steps[i]=el.checked;
 }
 if(finish){
  if(!canEditStep(6)||before.steps[6])return false;
  if(!t.completedDate){t.completedDate=activityFocus.todayISO();changed.completedDate=t.completedDate}
  const error=canCheck(t,6);if(error){
   const pending=names.filter((_,i)=>i<6&&!t.steps[i]);
   return sheetCardError(pending.length?'Falta completar: '+pending.join(', ')+'.':error);
  }
  t.steps[6]=true;
 }
 if(t.steps.some((v,i)=>v!==before.steps[i]))changed.steps=t.steps;
 if(!Object.keys(changed).length){sheet.dirty=false;paintActivitySheet();sheetMessage('La ficha está al día.');return true}
 return sheetWrite(row=>sheetPatch(row,changed),finish?'Actividad finalizada.':'Cambios guardados.',{retry:()=>saveSheetCard(finish)});
}
function nextQuickId(){const queue=sheet?.from.queue;if(!queue)return null;
 const i=queue.indexOf(sheet.id);return i<0?null:queue.slice(i+1).find(id=>task(id))??null}
function nextQuickActivity(){const id=nextQuickId();if(id)return openActivitySheet(id,sheet.tab,sheet.from.opener)}
function paintActivitySheet(){
 if(!sheet?.row)return;
 const t=sheetTask();sheetHeading();
 const editor=sheet.from.view==='gantt'&&isAdmin();
 const cardOpen=editor&&sheet.tab==='card';
 $('sheet-card-actions').hidden=!cardOpen;$('sheet-card-finish').hidden=!!t.steps[6];
 const tabs=[editor?['card','Datos de la actividad']:['summary','Actividad'],['dates','Fechas'],['progress','Avance y bloqueos']];
 const selected=sheet.tab==='original'?'dates':sheet.tab;
 $('sheet-tabs').innerHTML=tabs.map(([k,v])=>'<button type="button" data-sheet-tab="'+k+'" aria-pressed="'+(selected===k)+'">'+v+'</button>').join('');
 const body=$('sheet-body');
 if(cardOpen){paintSheetCard(t);loadVisibleComments()}
 else if(sheet.tab==='progress'){
  body.innerHTML='<section id="sheet-field-update"></section>';mountFieldUpdate($('sheet-field-update'),sheet.row,acceptSheetRow);
 }else if(sheet.tab==='original'&&isAdmin()){
  body.innerHTML=originalProposalHTML(t);
  body.scrollTop=0;body.querySelector('input').focus();
 }else if(selected==='dates')body.innerHTML=sheetDatesHTML(t);
 else{body.innerHTML=sheetSummaryHTML(t);if(sheet.stage!==null)showSheetStage(sheet.stage,false)}
 if(nextQuickId())for(const btn of body.querySelectorAll('form.field-update button[type=submit],form[data-sheet-form="dates"] button[type=submit],form[data-sheet-form="append"] button[type=submit]')){
  const next=document.createElement('button');next.type='submit';next.className='btn secondary';next.dataset.saveNext='true';next.textContent='Guardar y pasar a la siguiente';btn.after(next);
 }
}
function changeSheetTab(tab){
 if(!canLeaveSheet())return false;
 sheet.tab=tab;sheet.stage=tab==='card'?activityNextAction(sheetTask()).stage:null;sheet.dirty=false;sheetMessage();paintActivitySheet();return true;
}
async function sheetWrite(work,success,options={}){
 const state=sheet;if(!state?.row||sheetBusy())return;
 const account=currentAccount;state.busy=true;activitySheet.setAttribute('aria-busy','true');
 $('sheet-body').inert=true;sheetMessage('Guardando…');
 try{
  const row=await work(state.row);
  if(sheet!==state||currentAccount!==account)return;
  if(!row?.data||!Number.isInteger(row.revision))throw Error('El servidor no confirmó el cambio.');
  acceptSheetRow(row);
  if(options.returnTab)sheet.tab=options.returnTab;
  if(!options.keepForm)paintActivitySheet();
  sheetMessage(success,null,true);
  if(options.keepForm){const note=$('sheet-body').querySelector('[data-sheet-simple-note]');if(note)note.textContent='Guardado'}
  return true;
 }catch(e){
  if(sheet===state){
   const retry=options.retry||(()=>sheetWrite(work,success,options));sheetMessage(messageError(e),retry);
   const b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent='Recargar ficha';
   b.onclick=()=>openActivitySheet(state.id,state.tab,state.from.opener,true);$('sheet-status').append(' ',b);
  }
 }finally{if(sheet===state){state.busy=false;$('sheet-body').inert=false;activitySheet.removeAttribute('aria-busy')}}
}
async function sheetPatch(row,fields){
 const {data,error}=await cloud.rpc(isAdmin()?'update_activity':'update_activity_custom',{p_id:Number(row.id),p_expected_revision:row.revision,p_data:{...row.data,...fields}});
 if(error){
  // A dropped response can follow a committed write. Compare the requested fields on the server.
  try{
   const latest=await readSheetRow(row.id);
   if(latest.revision===row.revision+1&&Object.entries(fields).every(([k,v])=>JSON.stringify(latest.data[k])===JSON.stringify(v)))return latest;
  }catch{}
  throw error;
 }
 return {...data,id:Number(row.id)};
}
function showSheetStage(stage,focus=true){
 const t=sheetTask(),host=$('sheet-stage');if(!host)return;
 sheet.stage=stage;
 const actions=approvalStageKey(stage)?approvalStageSummary(t,stage,true):
  stage===0?sheetButton('dates','Ver fechas')+(isAdmin()&&!t.steps[0]&&requiredDates(t)?sheetButton('confirm','Confirmar propuesta'):''):
  stage===3?sheetButton('progress','Ver avance y bloqueos'):
  stage===5?'<p>'+t.attachments.length+' archivo(s) de evidencia</p>'+(canAddDocument()||canDeleteDocument()?sheetButton('evidence','Gestionar evidencia'):''):
  '<p>Fecha de finalización · '+sheetDate(t.completedDate)+'</p>'+(canEditStep(6)&&!t.steps[6]?sheetButton('finish','Registrar finalización'):'');
 host.innerHTML='<section class="sheet-stage-box" tabindex="-1"><h3>'+esc(activityStageLabel(stage))+'</h3>'+actions+'</section>';
 if(focus)host.firstElementChild.focus();
}
async function runSheetStage(stage,override){
 if(!sheet?.row)return;
 const t=sheetTask(),action=override||sheetStageAction(t,stage).action;
 if(action==='dates'||action==='progress'){changeSheetTab(action);return}
 if(action==='assign'&&isAdmin()){await editStep(t,stage);return}
 if(action==='evidence'&&canEditStep(5)){await editStep(t,5);return}
 if(action==='confirm'&&isAdmin()&&!t.steps[0]&&requiredDates(t)){
  if(!confirm('¿Confirmar la propuesta de '+t.title+'?'))return;
  const steps=[...t.steps];steps[0]=true;await sheetWrite(r=>sheetPatch(r,{steps}),'Propuesta confirmada.');return;
 }
 if(action==='finish'&&canEditStep(6)&&!t.steps[6]){
  const host=$('sheet-stage');host.innerHTML='<form data-sheet-form="finish"><label>Fecha de finalización<input type="date" name="actual" value="'+esc(t.completedDate||activityFocus.todayISO())+'" required></label><button type="submit" class="btn">Confirmar finalización</button></form>';host.querySelector('input').focus();return;
 }
 showSheetStage(stage);
 if(action==='vote')$('sheet-stage').querySelector('[data-vote-stage]')?.focus();
}
function editSheetHistory(number){
 const due=activityFocus.deadline(sheetTask()),p=due.proposals.find(p=>p.number===number);
 if(!isAdmin()||!p)return;
 const panel=$('sheet-body').querySelector('.sheet-detail');
 panel.open=true;panel.querySelector('form')?.remove();
 panel.insertAdjacentHTML('beforeend','<form data-sheet-form="history" data-number="'+number+'">' +proposalDateInputs(p.start,p.date,p,fsMinimum(sheetTask()),freeDateEditing('critical-gantt'))+'<button type="submit" class="btn">Guardar propuesta '+number+'</button></form>');panel.querySelector('input').focus();
}
function markSheetEdit(el){
 if(!sheet||!$('sheet-body').contains(el)||!el.matches('input,select,textarea'))return;
 if(sheet.tab!=='card'){sheet.dirty=true;return}
 if(el.matches('[data-comment-input]'))commentDrafts.set((el.dataset.commentThread||'notes')+':'+sheet.id,el.value);
 if(el.matches('[data-comment-refs]'))commentFileRefsDrafts.set('dudas:'+sheet.id,[...el.selectedOptions].map(o=>o.value));
 if(el.matches('[data-field],[data-step]')&&!el.disabled){el.dataset.edited='true';sheet.dirty=true}
}
$('sheet-card-save').onclick=()=>saveSheetCard();
$('sheet-card-finish').onclick=()=>saveSheetCard(true);
activitySheet.addEventListener('input',e=>markSheetEdit(e.target));
activitySheet.addEventListener('change',async e=>{
 if(!sheet?.row||sheetBusy())return;
 if(sheet.tab==='card')markSheetEdit(e.target);
 const field=e.target.dataset.sheetSimple;
 if(field&&isAdmin()&&['title','workCategory'].includes(field)){
  const value=e.target.value.trim();
  if(field==='title'&&!value){sheetMessage('Escribe un nombre para la actividad.');return}
  const note=$('sheet-body').querySelector('[data-sheet-simple-note]');if(note)note.textContent='Guardando…';
  await sheetWrite(r=>sheetPatch(r,{[field]:value}),'Guardado.',{keepForm:true});return;
 }
 const vote=e.target.closest('[data-vote-stage]');if(!vote)return;
 const stage=Number(vote.dataset.voteStage),t=sheetTask(),approved=vote.checked;
 if(!canApproveStage(t,stage))return;
 if(sheet.tab==='card'&&sheet.dirty&&!await saveSheetCard()){vote.checked=!approved;return}
 vote.disabled=true;
 await sheetWrite(async row=>{
  const {data,error}=await cloud.rpc('vote_activity_stage',{p_id:row.id,p_stage:stage,p_approved:approved});
  if(error)throw error;return {...data,id:row.id};
 },approved?'Aprobación registrada.':'Confirmación retirada.');
 if(vote.isConnected){vote.checked=!approved;vote.disabled=false}
});
activitySheet.addEventListener('submit',async e=>{
 const f=e.target.closest('[data-sheet-form]');if(!f)return;e.preventDefault();
 if(!sheet?.row||sheetBusy()||!f.reportValidity())return;
 const t=sheetTask(),due=activityFocus.deadline(t),mode=f.dataset.sheetForm;
 const values=new FormData(f);let fields,success;
 if(mode==='finish'&&canEditStep(6)){
  const date=String(values.get('actual')||'');
  const err=canCheck({...t,completedDate:date},6);if(err){sheetMessage(err);return}
  const steps=[...t.steps];steps[6]=true;fields={completedDate:date,steps};success='Finalización registrada.';
 }else if(isAdmin()){
  const free=freeDateEditing('critical-gantt');
  if(mode==='original'){
   const start=String(values.get('start')||''),end=String(values.get('end')||'');
   if(!activityFocus.validDate(start)||!activityFocus.validDate(end)||start>end){sheetMessage('El fin debe ser igual o posterior al inicio.');return}
   const limit=originalProposalLimit(due);
   if(limit&&end>limit.max){sheetMessage(limit.hint);return}
   if(!due.proposals.at(-1)?.start){
    const error=fsStartError(t,start);if(error){sheetMessage(error);return}
   }
   if(start===t.start&&end===t.end){sheetMessage('La propuesta original ya tiene esas fechas.');return}
   fields={start,end};success='Propuesta original actualizada.';
  }else if(mode==='dates'){
   const start=String(values.get('start')||''),end=f.elements.end.disabled?due.current:String(values.get('end')||'');
   if(due.canAppend){sheetMessage('El plazo venció. Registra una nueva propuesta.');return}
   if(due.revised){
    const periods=[...due.proposals],old=periods.at(-1);
    const period={start:start===due.currentStart?old.start:start,date:end,...(free?{free:true}:{})};
    const error=activityFocus.validatePeriod(period,old,free?'':undefined)||(!free&&fsStartError(t,period.start||t.start));if(error){sheetMessage(error);return}
    periods[periods.length-1]=period;fields=activityFocus.historyFields(periods,t);
   }else{
    if(!activityFocus.validDate(start)||!activityFocus.validDate(end)||start>end){sheetMessage('El fin debe ser igual o posterior al inicio.');return}
    const error=fsStartError(t,start);if(error){sheetMessage(error);return}
    fields={start,end};
   }
   success='Fechas guardadas.';
  }else{
   const periods=[...due.proposals],i=Number(f.dataset.number)-2;
   const period={start:String(values.get('proposalStart')||''),date:String(values.get('proposal')||''),...(free?{free:true}:{})};
   const error=activityFocus.validatePeriod(period,mode==='history'?periods[i]:null,free?'':undefined)||(!free&&fsStartError(t,period.start||t.start));if(error){sheetMessage(error);return}
   if(mode==='append'&&due.canAppend){periods.push(period);success='Propuesta '+(periods.length+1)+' registrada.'}
   else if(mode==='history'&&periods[i]){periods[i]=period;success='Propuesta '+f.dataset.number+' actualizada.'}
   else return;
   fields=activityFocus.historyFields(periods,t);
  }
 }else return;
 const state=sheet,advance=!!e.submitter?.dataset.saveNext;
 if(mode!=='finish'){
  const host=criticalMode?$('critical-gantt'):$('timeline'),impact=previewDateImpact({host,record:state.row},fields);
  if(impact.editError){sheetMessage(impact.editError);return}
  if((impact.names.length||impact.flexible?.length||impact.finishChanged||impact.uncertain)&&
    !confirm([impact.description,...impact.names.slice(0,4),'¿Guardar estas fechas?'].join('\n')))return;
 }
 const options=mode==='original'?{returnTab:'dates'}:{};
 if(await sheetWrite(r=>sheetPatch(r,fields),success,options)&&advance&&sheet===state)await nextQuickActivity();
});
activitySheet.addEventListener('click',async e=>{
 if(!sheet?.row||sheetBusy())return;
 const tab=e.target.closest('[data-sheet-tab]');if(tab){if(sheet.tab!==tab.dataset.sheetTab)changeSheetTab(tab.dataset.sheetTab);return}
 const nested=e.target.closest('#sheet-card [data-edit],#sheet-card [data-review-files]');
 if(nested){
  if(sheet.dirty&&!await saveSheetCard())return;
  if(nested.hasAttribute('data-review-files'))editReviewFiles(sheetTask());
  else await editStep(sheetTask(),Number(nested.dataset.edit));
  return;
 }
 const assign=e.target.closest('#sheet-stage [data-edit]');if(assign){if(isAdmin())await editStep(sheetTask(),Number(assign.dataset.edit));return}
 const b=e.target.closest('[data-sheet-action]');if(!b)return;
 const action=b.dataset.sheetAction,stage=Number(b.dataset.stage??sheet.stage),t=sheetTask();
 if(action==='next')return runSheetStage(stage);
 if(action==='inspect')return showSheetStage(stage);
 if(['progress','dates','confirm','evidence','finish'].includes(action))return runSheetStage(stage,action);
 if(action==='issues')return showObra('issues',t.id);
 if(!isAdmin())return;
 if(action==='original')return changeSheetTab('original');
 if(action==='use-forecast'){
  const el=$('sheet-body').querySelector('[data-sheet-form="append"] [name=proposal]');if(el){el.value=b.dataset.date;el.focus();sheet.dirty=true}return;
 }
 if(action==='history-edit')return editSheetHistory(Number(b.dataset.number));
 if(action==='history-remove'||action==='history-clear'){
  const dates=[...activityFocus.deadline(t).proposals],n=Number(b.dataset.number);
  if(!dates.length||(action==='history-remove'&&(n<2||n>dates.length+1)))return;
  if(!confirm(action==='history-clear'?'¿Quitar todas las propuestas por retraso y conservar el fin original?':'¿Quitar la propuesta '+n+'? Las propuestas posteriores se renumerarán.'))return;
  if(action==='history-remove')dates.splice(n-2,1);else dates.length=0;
  await sheetWrite(r=>sheetPatch(r,activityFocus.historyFields(dates,r.data)),'Historial actualizado.');
 }
});
document.addEventListener('click',async e=>{
 const open=e.target.closest('[data-open-unified]');if(open){await openActivitySheet(open.dataset.openUnified,open.dataset.quickTab||'summary',open);return}
 const undo=e.target.closest('[data-sheet-undo]');if(!undo||undo.disabled)return;
 if(sheet?.dirty){sheetMessage('Guarda los cambios de la ficha antes de deshacer.');return}
 await planningUndo.apply();await refreshActivitySheet();
 if(sheet)sheetMessage($('undo-result').textContent||'Estado actualizado.');
});
$('sheet-close').onclick=()=>{if(canLeaveSheet())dismissActivitySheet()};
activitySheet.addEventListener('cancel',e=>{e.preventDefault();if(!$('attachment-preview').hidden){closeAttachmentPreview();return}if(!$('modal').hidden&&$('modal').parentElement===activitySheet){close();return}if(canLeaveSheet())dismissActivitySheet()});
$('sheet-list').onclick=async()=>{
 if(!sheet?.row||!canLeaveSheet())return;
 const t=sheetTask(),id=t.id;
 if(criticalMode&&hasUnsavedCriticalDraft()&&!confirm('¿Descartar los cambios de dependencias para abrir la lista?'))return;
 if(criticalMode){
  dependencyDraft=null;const button=$('sheet-list');button.dataset.openActivity=String(id);dismissActivitySheet(false);await openActivityFromGantt(button);return;
 }
 dismissActivitySheet(false);
 if((t.workCategory||'')!==activeCategory)await selectCategory(t.workCategory||'');else if(criticalMode)closeCriticalPath();
 jumpToActivity(id);
};
$('obra-dialog').addEventListener('close',()=>{if(sheet&&!$('obra-dialog').open)void refreshActivitySheet()});
