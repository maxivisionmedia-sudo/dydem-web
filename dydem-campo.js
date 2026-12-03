const obraUI={tab:'calendar',activity:null,revision:null,recordVersion:null,blocker:null,category:'',epoch:0,busy:false};
const planFmt=day=>Number.isFinite(day)?shortDate(cgISO(day)):'Sin fecha';
const planCurrency=new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
const crewKey=v=>String(v||'').trim().normalize('NFKC').toLocaleLowerCase('es-MX');
const planRecord=(kind,key)=>planRecords(kind).find(r=>r.key===key);
const obraButton=(cmd,label,extra='')=>'<button type="button" class="btn secondary" data-obra="'+cmd+'" '+extra+'>'+esc(label)+'</button>';
const planEntryField=(label,input)=>'<label>'+esc(label)+input+'</label>';
const planOpt=(value,label,selected=false)=>'<option value="'+esc(value)+'" '+(selected?'selected':'')+'>'+esc(label)+'</option>';
function checkPlanEditor(){
 if(!isSignedIn()||!obraReady||obraRecordOwner!==currentAccount.id)throw Error('Actualiza los datos de obra antes de continuar.');
 if(saveBusy||isDirty()||activeDateResize)throw Error('Espera a que se guarden los cambios de la actividad.');
}
async function putPlanRecord(kind,key,payload,version){
 checkPlanEditor();const account=currentAccount;
 const {data,error}=await cloud.rpc('dydem_put_plan_record',{p_kind:kind,p_key:key,p_payload:payload,p_version:version});
 if(error)throw error;
 if(currentAccount!==account)throw Error('La sesión cambió.');
 await loadObraRecords();render();if(criticalMode)renderCriticalGantt();return data;
}
async function setFieldPlan(id,patch,expectedRevision){
 checkPlanEditor();if(!isAdmin())throw Error('Se requiere acceso de administrador.');
 const account=currentAccount;
 const row=await cloud.from('activities').select('id,data,revision').eq('id',Number(id)).is('deleted_at',null).single();
 if(row.error)throw row.error;
 if(row.data.revision!==expectedRevision||currentAccount!==account)throw Error('Esta actividad cambió. Cierra la ficha y vuelve a abrirla.');
 const saved=await cloud.rpc('update_activity',{p_id:Number(id),p_expected_revision:expectedRevision,p_data:{...row.data.data,fieldPlan:{...(row.data.data.fieldPlan||{}),...patch}}});
 if(saved.error)throw saved.error;
 if(currentAccount!==account)throw Error('La sesión cambió.');
 await reloadActivities();if(criticalMode)await loadCriticalPath();
 return saved.data;
}
function allPlanNodes(){
 const config=new Map(Object.entries(configuredLinks||{}).map(([id,row])=>[Number(id),{included:row.included!==false,predecessors:row.ids}]));
 if(criticalMode&&criticalActivities.length)return computeCriticalCPM(criticalActivities,criticalConfiguration);
 return computeCriticalCPM([...allActivityIndex.values()],config);
}
async function planBoardOpenActivity(id){
 const t=task(id);if(!t)throw Error('Actividad no disponible.');
 if($('obra-dialog').open)$('obra-dialog').close();
 if(criticalMode&&hasUnsavedCriticalDraft()&&!confirm('¿Descartar la edición de dependencias y abrir la ficha?'))return;
 if((t.workCategory||'')!==activeCategory)await selectCategory(t.workCategory||'');
 else if(criticalMode)closeCriticalPath();
 if(!criticalMode&&(t.workCategory||'')===activeCategory){jumpToActivity(id);const el=$('activity-'+id);if(el){el.tabIndex=-1;el.focus({preventScroll:true})}}
}
function crewPeriod(result,monday){
 const rows=[];
 for(const n of result.all){
  const crew=n.t.fieldPlan?.crew?.trim();
  if(!crew||n.milestone||activityFocus.workDone(n.t)||activityFocus.finished(n.t)||n.due.actual)continue;
  const start=Math.max(cgDateDay(activityFocus.todayISO()),n.forecastStart??n.start??Infinity),end=n.forecastEnd??n.end;if(end===null||!Number.isFinite(start))continue;
  if(start<=monday+6&&end>=monday)rows.push({n,crew,start,end});
 }
 return [...new Set(rows.map(r=>crewKey(r.crew)))].sort().map(k=>{
  const group=rows.filter(r=>crewKey(r.crew)===k);
  const days=Array.from({length:7},(_,i)=>{const d=monday+i;return group.filter(r=>r.start<=d&&r.end>=d&&(r.n.natural||planIsWorkDay(d)))});
  return {name:group[0].crew,days};
 });
}
function renderFieldAgenda(){
 const box=$('obra-agenda');if(!box)return;
 const only=$('obra-only-blocked').checked,today=activityFocus.todayISO();
 const rows=tasks.flatMap(t=>openIssues(t).map(issue=>({t,issue}))).sort((a,b)=>a.issue.due.localeCompare(b.issue.due));
 $('agenda-content').hidden=only;
 box.innerHTML='<h3>Bloqueos abiertos del rubro <small>('+rows.length+')</small></h3>'+
  (rows.length?'<ul>'+rows.map(({t,issue})=>'<li>'+obraButton('issues',t.annex+' · '+issue.title,'data-id="'+t.id+'"')+' <small>'+esc(responsibleName(issue.owner))+' · '+shortDate(issue.due)+(issue.due<today?' · Vencido':'')+'</small></li>').join('')+'</ul>':'<p class="muted">Sin bloqueos abiertos.</p>');
}
function planNote(message,error=false){const note=$('obra-status');note.textContent=message;note.classList.toggle('error',error)}
async function showObra(tab='calendar',id=null){
 if(!isSignedIn()||obraUI.busy)return;
 const account=currentAccount,dialog=$('obra-dialog'),epoch=++obraUI.epoch;
 const first=!dialog.open;
 if(first){dialog.showModal();$('obra-body').innerHTML='<p>Cargando…</p>'}
 try{
  if(!obraReady||obraRecordOwner!==account.id)await loadObraRecords();
  if(currentAccount!==account||epoch!==obraUI.epoch||!dialog.open)return;
  obraUI.tab=tab;obraUI.activity=id===null?null:Number(id);obraUI.blocker=null;obraUI.category=activeCategory;
  if(id!==null){
   const q=await cloud.from('activities').select('id,data,revision').eq('id',Number(id)).is('deleted_at',null).single();
   if(q.error)throw q.error;
   if(currentAccount!==account||epoch!==obraUI.epoch||!dialog.open)return;
   obraUI.row=q.data;obraUI.revision=q.data.revision;
  }
  paintObra();
 }catch(e){if(currentAccount===account&&epoch===obraUI.epoch)planNote(messageError(e),true)}
}
function paintObra(){
 const {tab,activity:id}=obraUI,t=id!==null?obraUI.row?.data:null;
 const panels=t?[['field','Programación'],['issues','Bloqueos'],['map','Plano']]:[['calendar','Calendario'],...(isAdmin()?[['baseline','Líneas base']]:[]),['crew','Cuadrillas'],['map','Planos'],...(isAdmin()?[['budget','Costos']]:[])];
 $('obra-title').textContent=t?activityRef(t):'Control de obra';
 $('obra-nav').innerHTML=panels.map(([k,label])=>'<button type="button" data-obra-tab="'+k+'" aria-pressed="'+(tab===k)+'">'+label+'</button>').join('');
 planNote('');let html='';
 if(tab==='calendar'){
  const cal=obraCalendar;obraUI.recordVersion=planRecord('calendar','obra')?.version||null;
  html='<h3>Calendario laboral de la obra</h3><p>El cálculo respeta estos días para todas las actividades configuradas en jornadas. Las esperas en días naturales transcurren también durante los cierres.</p><form data-obra-form="calendar"><fieldset '+(!isAdmin()?'disabled':'')+'><legend>Días de trabajo</legend><div class="obra-week">'+['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'].map((label,i)=>'<label><input name="week" type="checkbox" value="'+i+'" '+(cal.week.includes(i)?'checked':'')+'>'+label+'</label>').join('')+'</div>'+
   planEntryField('Cierres de planta · una fecha AAAA-MM-DD por línea','<textarea name="closed" rows="4" placeholder="2026-12-25">'+esc(cal.closed.join('\n'))+'</textarea>')+'</fieldset>'+obraSubmit('Guardar calendario')+'</form>';
 }else if(tab==='baseline'){
  const list=planRecords('baseline').sort((a,b)=>b.changed_at.localeCompare(a.changed_at));
  html='<h3>Programa aprobado</h3><p>Guarda las fechas calculadas de todos los rubros en un corte fechado. Después podrás compararlo con el Gantt y su PDF.</p>'+
   (list.length?'<label>Línea base de comparación<select id="obra-base-choice">'+list.map(r=>planOpt(r.key,r.payload.name+' · '+new Date(r.changed_at).toLocaleDateString('es-MX',{timeZone:'America/Mexico_City'}),r.key===chosenBaseline)).join('')+'</select></label>':'<p class="obra-empty">Aún no hay una línea base aprobada.</p>')+
   '<form data-obra-form="baseline">'+planEntryField('Nombre de la nueva línea base','<input name="name" required maxlength="160" placeholder="Programa aprobado de diciembre">')+obraSubmit('Aprobar y guardar línea base')+'</form>';
 }else if(tab==='crew'){
  const monday=weekStartDay(activityFocus.todayISO(),obraUI.weekOffset||0),groups=crewPeriod(allPlanNodes(),monday);
  html='<h3>Carga semanal por cuadrilla</h3><p>Todos los rubros · '+planFmt(monday)+' – '+planFmt(monday+6)+'</p><div class="obra-actions">'+obraButton('prevCrew','Semana anterior')+obraButton('nowCrew','Esta semana')+obraButton('nextCrew','Semana siguiente')+'</div>'+
   (groups.length?'<div class="obra-scroll"><table><thead><tr><th>Cuadrilla</th>'+['Lu','Ma','Mi','Ju','Vi','Sá','Do'].map((v,i)=>'<th>'+v+' '+Number(cgISO(monday+i).slice(-2))+'</th>').join('')+'</tr></thead><tbody>'+groups.map(g=>'<tr><th>'+esc(g.name)+'</th>'+g.days.map(day=>'<td class="'+(day.length>1?'obra-conflict':'')+'">'+(day.length>1?'<strong>Traslape</strong>':'')+day.map(r=>obraButton('goto',r.n.t.annex||r.n.id,'data-id="'+r.n.id+'" title="'+esc(activityRef(r.n.t))+'"')).join(' ')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="obra-empty">Sin cuadrillas con trabajo previsto en esta semana. Puedes asignarlas en la ficha de una actividad.</p>');
 }else if(tab==='budget'){
  const categories=workCategories,key=obraUI.category||categories[0];obraUI.category=key;
  const row=planRecord('budget',key),b=row?.payload||{};obraUI.recordVersion=row?.version||null;
  const values=[['approved','Presupuesto aprobado'],['committed','Comprometido en pedidos o contratos'],['final','Costo final estimado']];
  html='<h3>Presupuesto por rubro · MXN</h3>'+(key?'<label>Rubro<select id="obra-cost-category">'+categories.map(c=>planOpt(c,c,c===key)).join('')+'</select></label><form data-obra-form="budget"><div class="obra-grid">'+values.map(([k,l])=>planEntryField(l,'<input type="number" required min="0" max="999999999999.99" step=".01" name="'+k+'" value="'+esc(b[k]??'')+'">')).join('')+'</div>'+obraSubmit('Guardar importes')+'</form>'+
   (row?'<p><strong>'+((b.final>b.approved)?'Sobrecosto previsto':'Saldo previsto')+'</strong> · '+planCurrency.format(Math.abs(b.approved-b.final))+'</p>':''):'<p>Crea un rubro para registrar sus importes.</p>');
  const totals=planRecords('budget').filter(r=>categories.includes(r.key));if(totals.length)html+='<h4>Total de '+totals.length+' rubros con presupuesto</h4><dl class="obra-metrics">'+values.map(([k,l])=>'<div><dt>'+l+'</dt><dd>'+planCurrency.format(totals.reduce((v,r)=>v+Number(r.payload[k]||0),0))+'</dd></div>').join('')+'</dl>';
 }else if(tab==='field'&&t){
  const result=allPlanNodes(),n=result.byId.get(Number(id)),f=t.fieldPlan||{},due=activityFocus.deadline(t);
  const date=n&&Number.isFinite(n.forecastEnd)?cgISO(n.forecastEnd):'';
  const downstream=n?projectedSuccessors(result,n.id):[];
  const impact=downstream.length?'<details class="obra-successors"><summary>Sucesoras con cambio previsto ('+downstream.length+')</summary><ul>'+downstream.map(child=>'<li>'+obraButton('goto',activityRef(child.t),'data-id="'+child.id+'"')+' · Fin programado '+planFmt(child.earlyEnd)+' · Pronóstico '+planFmt(child.forecastEnd)+'</li>').join('')+'</ul></details>':'';
  html='<dl class="obra-metrics">'+[['Fin vigente',due.current?shortDate(due.current):'Sin fecha'],['Fin programado',planFmt(n?.earlyEnd)],['Pronóstico al día de hoy',planFmt(n?.forecastEnd)],['Línea base',planFmt(n?.baseline?.end)]].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>'+
   impact+(n?.crewConflicts.length?'<p class="obra-warning">Traslape de cuadrilla con '+n.crewConflicts.map(id=>esc(activityRef(task(id)||{id,title:''}))).join(' · ')+'</p>':'')+
   (n?.target!==null&&Number.isFinite(n?.target)&&date?'<p>Respecto al objetivo · '+esc(cgDateDifference(n.forecastEnd,n.target))+'</p>':'')+
   '<form data-obra-form="field"><fieldset '+(!isAdmin()?'disabled':'')+'><legend>Programación de la actividad</legend><div class="obra-grid">'+
   planEntryField('Cuadrilla ejecutora','<input name="crew" list="obra-crews" maxlength="100" value="'+esc(f.crew||'')+'"><datalist id="obra-crews">'+[...new Set([...allActivityIndex.values()].map(a=>a.fieldPlan?.crew).filter(Boolean))].map(c=>planOpt(c,c)).join('')+'</datalist>')+
   planEntryField('Cómputo de duración','<select name="natural">'+planOpt('no','Jornadas de obra',!f.natural)+planOpt('yes','Días naturales',f.natural)+'</select>')+
   planEntryField('Duración planeada (opcional)','<input name="plannedDays" type="number" min="1" max="3650" placeholder="Según fechas propuestas" value="'+esc(f.plannedDays??'')+'">')+
   planEntryField('Duración restante estimada','<input name="remaining" type="number" min="1" max="3650" placeholder="Según avance registrado" value="'+esc(f.remaining??'')+'">')+
   planEntryField('Fecha objetivo','<input name="target" type="date" value="'+esc(f.target||'')+'">')+
   '<label class="obra-check"><input type="checkbox" name="milestone" '+(f.milestone?'checked':'')+'>Hito de entrega (duración cero)</label></div></fieldset>'+
   '<p class="muted">La estimación restante se cuenta desde hoy. Si la dejas vacía, se estima con el porcentaje de avance.</p>'+obraSubmit('Guardar programación')+'</form>'+
   (isAdmin()&&due.canAppend&&date>=fsMinimum(t,activityFocus.firstProposalDate())?planEntryField('Inicio de la nueva propuesta','<input id="obra-adopt-start" type="date" required min="'+fsMinimum(t,activityFocus.firstProposalDate())+'" max="'+date+'" value="'+[fsMinimum(t,activityFocus.firstProposalDate()),cgISO(n.forecastResume??n.forecastStart)].sort().at(-1)+'">')+obraButton('adopt','Registrar propuesta '+(due.proposals.length+2)+' con fin el '+shortDate(date)):'');
 }else if(tab==='issues'&&t){html=issuePanel(t)}
 $('obra-body').innerHTML=html;
}
function obraSubmit(label){return isAdmin()?'<button class="btn" type="submit">'+esc(label)+'</button>':''}
function issuePanel(t){
 const list=t.fieldPlan?.blockers||[],status={open:'Abierto',working:'En atención',closed:'Resuelto'};
 const may=i=>isAdmin()||canPostComment()&&(!i||[i.owner,i.createdBy].includes(currentAccount.id));
 const item=list.find(x=>x.id===obraUI.blocker);
 let html='<h3>Bloqueos de la actividad</h3>'+(list.length?'<ul class="obra-issues">'+list.map(b=>'<li><div><strong>'+esc(b.title)+'</strong><small>'+esc(status[b.status]||b.status)+' · '+esc(responsibleName(b.owner))+' · '+shortDate(b.due)+'</small></div>'+(may(b)?obraButton('editIssue','Editar','data-key="'+esc(b.id)+'"'):'')+'</li>').join('')+'</ul>':'<p class="obra-empty">Sin bloqueos registrados.</p>');
 if(!may(item))return html;
 const people=availableResponsibles.slice();if(item&&!people.some(p=>p.id===item.owner))people.push({id:item.owner,display_name:responsibleName(item.owner)});
 return html+'<form data-obra-form="issue"><fieldset><legend>'+(item?'Editar bloqueo':'Registrar bloqueo')+'</legend>'+planEntryField('Qué impide avanzar','<input name="title" required maxlength="600" value="'+esc(item?.title||'')+'">')+'<div class="obra-grid">'+
 planEntryField('Responsable de resolverlo','<select required name="owner"><option value="">Elegir responsable</option>'+people.map(p=>planOpt(p.id,p.display_name,p.id===item?.owner)).join('')+'</select>')+
 planEntryField('Fecha de solución','<input required name="due" type="date" value="'+esc(item?.due||'')+'">')+
 planEntryField('Estado','<select name="status">'+Object.entries(status).map(([k,l])=>planOpt(k,l,k===(item?.status||'open'))).join('')+'</select>')+'</div></fieldset><div class="obra-actions"><button class="btn" type="submit">Guardar bloqueo</button>'+
 (item?obraButton('newIssue','Cancelar edición')+(isAdmin()?obraButton('removeIssue','Eliminar bloqueo'):''):'')+'</div></form>';
}
async function freezeObra(name){
 if(!isAdmin())throw Error('Solo el administrador puede aprobar la línea base.');
 // Load raw revisions and links together. The server checks them again under a single lock.
 const account=currentAccount;
 const [rows,config]=await Promise.all([criticalPages(()=>cloud.from('activities').select('id,data,revision').is('deleted_at',null).order('id')),
  criticalPages(()=>cloud.from('dydem_critical_config').select('activity_id,included,predecessors').order('activity_id'))]);
 if(account!==currentAccount)throw Error('La sesión cambió.');
 const map=new Map(config.map(r=>[Number(r.activity_id),r])),nodes=computeCriticalCPM(rows,map);
 if(!nodes.scheduled.length||nodes.cyclic)throw Error('Para aprobar, programa al menos una actividad y resuelve las dependencias circulares.');
 const revisions=Object.fromEntries(rows.map(r=>[r.id,r.revision])),links=Object.fromEntries(config.filter(c=>Object.hasOwn(revisions,c.activity_id)).map(c=>[c.activity_id,[c.included,c.predecessors]]));
 const snapshot=Object.fromEntries(nodes.all.map(n=>[n.id,{start:n.earlyStart??n.start,end:n.earlyEnd??n.end,title:n.t.title,annex:n.t.annex,rubro:n.t.workCategory||'',included:n.included}]));
 const key=crypto.randomUUID();
 const {error}=await cloud.rpc('dydem_freeze_plan',{p_key:key,p_name:name,p_rows:snapshot,p_revisions:revisions,p_links:links,p_calendar:planRecord('calendar','obra')?.version||null});
 if(error)throw error;if(account!==currentAccount)return;
 await loadObraRecords();chosenBaseline=key;displayBaseline=true;render();if(criticalMode)renderCriticalGantt();
}
async function writeObraIssue(item,remove=false){
 const {error}=await cloud.rpc('dydem_write_blocker',{p_id:obraUI.activity,p_revision:obraUI.revision,p_item:item,p_remove:remove});
 if(error)throw error;
}
async function obraAction(job,message){
 if(obraUI.busy)return;
 const account=currentAccount,{epoch,activity:id}=obraUI,dialog=$('obra-dialog');
 try{
  checkPlanEditor();obraUI.busy=true;dialog.setAttribute('aria-busy','true');planNote('Guardando…');
  await job();
  if(currentAccount!==account||epoch!==obraUI.epoch||!dialog.open)return;
  if(id!==null){
   await reloadActivities();
   const q=await cloud.from('activities').select('id,data,revision').eq('id',id).is('deleted_at',null).single();
   if(q.error)throw q.error;if(currentAccount!==account||epoch!==obraUI.epoch||!dialog.open)return;
   obraUI.row=q.data;obraUI.revision=q.data.revision;obraUI.blocker=null;
  }
  paintObra();planNote(message);
 }catch(e){if(currentAccount===account&&epoch===obraUI.epoch)planNote(messageError(e),true)}
 finally{obraUI.busy=false;dialog.removeAttribute('aria-busy')}
}
function initObraUI(){
 const dialog=$('obra-dialog');
 dialog.addEventListener('cancel',e=>{if(obraUI.busy)e.preventDefault()});
 $('obra-close').onclick=()=>{if(!obraUI.busy)dialog.close()};
 dialog.addEventListener('close',()=>{if(dialog.open)return;obraUI.epoch++;obraUI.row=null;obraUI.activity=null;$('obra-body').replaceChildren();$('obra-nav').replaceChildren();planNote('')});
 document.addEventListener('click',event=>{
  const btn=event.target.closest('[data-obra],[data-obra-tab]');if(!btn||!isSignedIn()||obraUI.busy)return;
  const tab=btn.dataset.obraTab,cmd=btn.dataset.obra,id=Number(btn.dataset.id);
  if(tab==='map'||cmd==='map'){
   const target=id||obraUI.activity;if(dialog.open)dialog.close();
   openSiteDrawing(target).catch(e=>alert(messageError(e)));return;
  }
  if(tab){void showObra(tab,obraUI.activity);return}
  if(['calendar','baseline','crew','budget','field','issues'].includes(cmd)){void showObra(cmd,id||null);return}
  if(cmd==='goto'){planBoardOpenActivity(id).catch(e=>alert(messageError(e)));return}
  if(cmd==='editIssue'||cmd==='newIssue'){obraUI.blocker=cmd==='editIssue'?btn.dataset.key:null;paintObra();return}
  if(cmd==='removeIssue'&&confirm('¿Eliminar este bloqueo?'))void obraAction(()=>writeObraIssue({id:obraUI.blocker},true),'Bloqueo eliminado.');
  if(['nextCrew','prevCrew','nowCrew'].includes(cmd)){obraUI.weekOffset=cmd==='nowCrew'?0:(obraUI.weekOffset||0)+(cmd==='nextCrew'?1:-1);paintObra()}
  if(cmd==='adopt')void obraAction(async()=>{
   const row=obraUI.row,n=allPlanNodes().byId.get(Number(row.id)),due=activityFocus.deadline(row.data);
   if(!due.canAppend||!Number.isFinite(n?.forecastEnd)||cgISO(n.forecastEnd)<activityFocus.firstProposalDate())throw Error('El pronóstico o el plazo vigente cambió.');
   const date=cgISO(n.forecastEnd);
   const period={start:$('obra-adopt-start').value,date},error=activityFocus.validatePeriod(period)||fsStartError(row.data,period.start);if(error)throw Error(error);
   if(!await persistScheduleFields(row,activityFocus.historyFields([...due.proposals,period]),'Nueva propuesta guardada','proposal-date'))throw Error('No se confirmó la nueva propuesta.');
  },'Pronóstico registrado como propuesta.');
 });
 dialog.addEventListener('change',e=>{
  if(obraUI.busy)return;
  if(e.target.id==='obra-base-choice'){chosenBaseline=e.target.value;render();if(criticalMode)renderCriticalGantt()}
  if(e.target.id==='obra-cost-category'){obraUI.category=e.target.value;paintObra()}
 });
 $('obra-only-blocked').onchange=renderFieldAgenda;
 $('obra-show-baseline').onchange=e=>{displayBaseline=e.target.checked;if(criticalMode)renderCriticalGantt();render()};
 dialog.addEventListener('submit',event=>{
  const form=event.target.closest('[data-obra-form]');if(!form)return;event.preventDefault();
  const fields=new FormData(form),value=k=>String(fields.get(k)||'').trim(),mode=form.dataset.obraForm;
  if(mode==='baseline'&&!confirm('¿Aprobar el programa actual y guardar una línea base fechada de todos los rubros?'))return;
  void obraAction(async()=>{
   if(mode==='calendar'){
    const week=fields.getAll('week').map(Number),closed=[...new Set(value('closed').split(/[\s,;]+/).filter(Boolean))].sort();
    if(!week.length||closed.some(d=>!activityFocus.validDate(d)))throw Error('Selecciona al menos un día laboral y revisa el formato de los cierres.');
    await putPlanRecord('calendar','obra',{week,closed},obraUI.recordVersion);
   }else if(mode==='baseline'){await freezeObra(value('name'));$('obra-show-baseline').checked=true}
   else if(mode==='budget'){
    await putPlanRecord('budget',obraUI.category,Object.fromEntries(['approved','committed','final'].map(k=>[k,Number(value(k))])),obraUI.recordVersion);
   }else if(mode==='field'){
    const amount=k=>value(k)===''?null:Number(value(k)),milestone=fields.has('milestone');
    if(milestone&&!value('target')&&!activityFocus.validDate(obraUI.row.data.start))throw Error('Indica una fecha objetivo o un inicio programado para el hito.');
    await setFieldPlan(obraUI.activity,{crew:value('crew'),natural:value('natural')==='yes',remaining:amount('remaining'),plannedDays:amount('plannedDays'),milestone,target:value('target')},obraUI.revision);
   }else if(mode==='issue'){
    await writeObraIssue({id:obraUI.blocker||crypto.randomUUID(),title:value('title'),due:value('due'),owner:value('owner'),status:value('status')});
   }
  },{calendar:'Calendario actualizado.',baseline:'Línea base aprobada.',budget:'Presupuesto guardado.',field:'Programación guardada.',issue:'Bloqueo guardado.'}[mode]);
 });
}
function renderPlanRules(){
 const target=$('obra-rules');if(!target||!dependencyDraft)return;
 target.innerHTML=[...dependencyDraft.ids].map(id=>{
  const r=dependencyDraft.rules[id]||defaultPlanRule,t=criticalActivities.find(a=>a.id===id)?.data;
  return '<div class="obra-rule"><b>'+esc(t?activityRef(t):id)+'</b><label>Relación <select data-obra-type="'+id+'">'+Object.entries({FS:'Fin a inicio',SS:'Inicio a inicio',FF:'Fin a fin',SF:'Inicio a fin'}).map(([k,l])=>planOpt(k,l,r.type===k)).join('')+'</select></label><label>Desfase <input aria-label="Desfase en días" type="number" min="'+(r.type==='FS'?'0':'-999')+'" max="999" step="1" required data-obra-lag="'+id+'" value="'+esc(r.lag)+'"></label></div>';
 }).join('');
}
function canonicalPlanRules(ids,rules){
 const rows={};for(const id of [...ids].sort((a,b)=>a-b)){const r=rules?.[id];if(r&&(r.type!=='FS'||r.lag))rows[id]={type:r.type,lag:r.lag}}
 return rows;
}
function planRuleEdit(event){
 const id=Number(event.target.dataset.obraType||event.target.dataset.obraLag);if(!id||!dependencyDraft)return;
 const r=dependencyDraft.rules[id]||{...defaultPlanRule};
 if(event.target.dataset.obraType){
  r.type=event.target.value;
  const lag=$('obra-rules').querySelector('[data-obra-lag="'+id+'"]');lag.min=r.type==='FS'?0:-999;
  if(r.type==='FS'&&r.lag<0){r.lag=0;lag.value=0}
 }
 else r.lag=event.target.value===''?NaN:Number(event.target.value);
 dependencyDraft.rules[id]=r;
}
function projectedSuccessors(result,id){
 const seen=new Set([id]),queue=[id],out=[];
 for(let i=0;i<queue.length;i++){
  for(const childId of result.byId.get(queue[i])?.successors||[]){
   if(seen.has(childId))continue;
   seen.add(childId);queue.push(childId);
   const child=result.byId.get(childId);
   if(Number.isFinite(child?.forecastEnd)&&(child.forecastStart!==child.earlyStart||child.forecastEnd!==child.earlyEnd))out.push(child);
  }
 }
 return out;
}
function planTimelineLayers(n,pos,width){
 if(!n)return '';
 const bands=[['forecast',n.forecastStart,n.forecastEnd,'Pronóstico'],...(planShowBaseline()?[['base',n.baseline?.start,n.baseline?.end,'Línea base']]:[])];
 return bands.filter(([,a,b])=>Number.isFinite(a)&&Number.isFinite(b)).map(([cls,a,b,label])=>'<span aria-label="'+label+' '+planFmt(a)+' a '+planFmt(b)+'" class="obra-tl-layer '+cls+'" style="left:'+pos(a)+'%;width:'+width(Math.max(1,b-a+1))+'%"></span>').join('');
}
