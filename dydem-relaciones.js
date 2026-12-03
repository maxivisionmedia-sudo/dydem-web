// Interactive dependencies share the CPM rules and the revision-checked Gantt save.
let cgRelationMode='related',cgRelationSession=null;
const cgRelationModes={related:'Ambos sentidos',in:'Qué debe ocurrir antes',out:'Qué depende de esta actividad',all:'Ver todas las flechas'};
function cgRelationText(parent,child,rule){
 const verb=rule.type[1]==='S'?'empezar':'terminar';
 const unit=child.natural?'día natural':'día laborable';
 const anchor=rule.type[0]==='F'?'termine':'empiece';
 const reference=rule.type==='FS'?'el '+unit+' siguiente a que termine':'cuando '+anchor;
 const sentence='«'+(child.t.title||child.t.annex)+'» puede '+verb+' '+reference+' «'+(parent.t.title||parent.t.annex)+'»';
 if(!rule.lag||rule.type==='FS'&&rule.lag<0)return sentence+'.';
 const n=Math.abs(rule.lag),duration=child.natural?n+(n===1?' día natural':' días naturales'):n+(n===1?' jornada':' jornadas');
 return sentence+', con '+duration+(rule.lag>0?' de espera adicional.':' de adelanto respecto de esa referencia.');
}
function cgRelationTag(parent,child){
 return 'data-rel-from="'+parent.id+'" data-rel-to="'+child.id+'"';
}
function cgRelationButtons(node,result){
 const sides=[
  ['Predecesoras',result.all.filter(n=>node.predecessors.includes(n.id)).map(n=>[n,node])],
  ['Sucesoras',result.all.filter(n=>n.predecessors.includes(node.id)).map(n=>[node,n])]
 ];
 return '<div class="rel-list">'+sides.map(([label,links])=>'<details><summary>'+label+' ('+links.length+')</summary>'+
  (links.length?links.map(([p,c])=>'<button type="button" class="rel-rule" '+cgRelationTag(p,c)+'>'+esc(cgRelationText(p,c,cgRule(c,p.id)))+'</button>').join(''):'<p class="muted">Sin dependencias.</p>')+'</details>').join('')+'</div>';
}
function cgRelationControls(node){
 let nav=$('cg-rel-tools');
 if(!nav){nav=document.createElement('div');nav.id='cg-rel-tools';nav.className='ux-diagram-tools rel-tools';nav.setAttribute('role','group');nav.setAttribute('aria-label','Flechas de dependencia');$('critical-gantt').before(nav)}
 if(!node&&cgRelationMode!=='all')cgRelationMode='related';
 nav.innerHTML=Object.entries(cgRelationModes).filter(([k])=>node||k==='all').map(([k,label])=>
  '<button type="button" class="btn secondary" data-rel-mode="'+k+'" aria-pressed="'+(k===cgRelationMode)+'">'+label+'</button>').join('')+
  (node?'<button type="button" class="btn secondary" data-rel-add="'+node.id+'">Añadir dependencia</button> <button type="button" class="btn secondary" data-bottleneck="'+node.id+'">Diagnosticar cuello de botella</button>':'');
}
function cgRelationPaths(chart,focus,result){
 const svg=chart.querySelector('.critical-links');if(!svg)return;
 const origin=chart.getBoundingClientRect(),bars=new Map();
 // Read each endpoint once, even on large diagrams with many links per activity.
 for(const bar of chart.querySelectorAll('.critical-bar')){
  const box=bar.getBoundingClientRect();
  bars.set(Number(bar.dataset.criticalPick),{left:box.left-origin.left,right:box.right-origin.left,
   top:box.top-origin.top,bottom:box.bottom-origin.top,midY:(box.top+box.bottom)/2-origin.top,
   milestone:bar.classList.contains('cg-milestone')});
 }
 const ports=new Map(),centers=new Map();
 for(const el of chart.querySelectorAll('.cg-port')){
  if(el.dataset.nodeSide)ports.set(el.dataset.nodeId+el.dataset.nodeSide,el);
 }
 function center(key){
  if(!centers.has(key)){
   const box=ports.get(key)?.getBoundingClientRect();
   if(box)centers.set(key,{x:box.left+box.width/2-origin.left,y:box.top+box.height/2-origin.top});
  }
  return centers.get(key);
 }
 const paths=[[],[]],mode=cgRelationMode;
 if(focus||mode==='all')for(const child of result.all){
  const b=bars.get(child.id);if(!b&&!ports.has(child.id+'in'))continue;
  for(const id of new Set(child.predecessors)){
   const parent=result.byId.get(id),a=bars.get(id);if(!parent||!a&&!ports.has(id+'out'))continue;
   const role=child.id===focus?.id?'in':id===focus?.id?'out':'other';
   const active=mode==='all'||role!=='other'&&(mode==='related'||mode===role);
   const color=role==='in'?'#155782':role==='out'?'#934711':'#647b89',rule=cgRule(child,id);
   let line,head,tipEnd;
   const output=rule.type==='FS'&&center(id+'out'),input=rule.type==='FS'&&center(child.id+'in');
   if(output&&input){
    const sx=output.x+5,tx=input.x-5,ty=input.y;
    const lane=ty>output.y?(a?.bottom??output.y+8)+5:(a?.top??output.y-8)-5;
    line='M '+sx+' '+output.y+' h 5 V '+lane+' H '+(tx-12)+' V '+ty+' H '+(tx-5);
    head='M '+(tx-6)+' '+(ty-4)+' L '+tx+' '+ty+' L '+(tx-6)+' '+(ty+4)+' Z';
    tipEnd=' L '+tx+' '+ty;
   }else{
    if(!a||!b)continue;
    const sx=a.milestone?(a.left+a.right)/2:rule.type[0]==='S'?a.left:a.right;
    const tx=b.milestone?(b.left+b.right)/2:rule.type[1]==='S'?b.left+2:b.right-2;
    const step=rule.type[0]==='S'?-5:5,down=b.midY>a.midY,tip=down?b.top:b.bottom,base=tip+(down?-6:6);
    const bend=(down?a.bottom:a.top)+(down?4:-4);
    line='M '+sx+' '+a.midY+' h '+step+' V '+bend+' H '+tx+' V '+base;
    head='M '+(tx-4)+' '+base+' L '+tx+' '+tip+' L '+(tx+4)+' '+base+' Z';
    tipEnd=' L '+tx+' '+tip;
   }
   const title=cgRelationText(parent,child,rule);
   paths[active?1:0].push('<g class="rel-edge'+(active?'':' rel-faint')+'" '+cgRelationTag(parent,child)+'><title>'+esc(title)+'</title>'+
    '<path class="rel-outline" d="'+line+'" stroke="white" stroke-width="4" fill="none"/><path d="'+line+'" fill="none" stroke="'+color+'" stroke-width="1.8"'+(role==='out'?' stroke-dasharray="5 3"':'')+
    '/><path d="'+head+'" fill="'+color+'"/>'+
    '<path class="rel-hit" d="'+line+tipEnd+'" stroke="transparent" stroke-width="12" fill="none"/></g>');
  }
 }
 svg.innerHTML=paths[0].join('')+paths[1].join('');
}
function cgRelationDialog(){
 let dlg=$('cg-rel-dialog');if(dlg)return dlg;
 dlg=document.createElement('dialog');dlg.id='cg-rel-dialog';dlg.className='obra-dialog rel-dialog';dlg.setAttribute('aria-labelledby','cg-rel-title');
 dlg.innerHTML='<header><h2 id="cg-rel-title">Dependencia</h2><button class="btn secondary" id="rel-close" type="button">Cerrar</button></header>'+
  '<form id="rel-form"><p id="rel-names"></p><div id="rel-choose"><label>Sentido<select id="rel-direction"><option value="in">Esta actividad depende de…</option><option value="out">Esta actividad permite que otra avance…</option></select></label>'+
  '<label>Buscar por rubro, anexo o actividad<input id="rel-search" type="search" autocomplete="off"></label><label>Actividad vinculada<select id="rel-peer" required></select></label></div>'+
  '<div class="obra-grid"><label>Relación<select id="rel-type"><option value="FS">Fin a inicio</option><option value="SS">Inicio a inicio</option><option value="FF">Fin a fin</option><option value="SF">Inicio a fin</option></select></label>'+
  '<label>Desfase<input id="rel-lag" type="number" min="-999" max="999" step="1" value="0" required></label></div>'+
  '<p class="rel-preview" id="rel-preview" aria-live="polite"></p><p id="rel-status" role="status"></p>'+
  '<div class="obra-actions"><button type="submit" class="btn" id="rel-save">Guardar dependencia</button><button type="button" class="btn secondary" id="rel-delete">Quitar dependencia</button></div></form>';
 document.body.append(dlg);
 $('rel-close').onclick=()=>{if(!cgRelationSession?.busy)dlg.close()};
 dlg.addEventListener('cancel',e=>{if(cgRelationSession?.busy)e.preventDefault()});
 dlg.addEventListener('close',()=>{if(!dlg.open)cgRelationSession=null});
 dlg.addEventListener('input',e=>{
  if(e.target.id==='rel-search'||e.target.id==='rel-direction')cgRelationOptions();
  cgRelationPreview();
 });
 $('rel-form').onsubmit=e=>{e.preventDefault();void cgCommitRelation(false)};
 $('rel-delete').onclick=()=>{if(confirm('¿Quitar esta dependencia?'))void cgCommitRelation(true)};
 return dlg;
}
function cgRelationOptions(){
 const s=cgRelationSession,select=$('rel-peer'),previous=Number(select.value);
 const incoming=$('rel-direction').value==='in',node=s.result.byId.get(s.subject);
 const norm=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
 const needle=norm($('rel-search').value.trim());
 const peers=s.result.all.filter(n=>n.id!==node.id&&!(incoming?node.predecessors.includes(n.id):n.predecessors.includes(node.id)))
  .map(n=>({id:n.id,label:cgCategory(n)+' · '+activityRef(n.t)})).filter(p=>norm(p.label).includes(needle))
  .sort((a,b)=>a.label.localeCompare(b.label,'es',{numeric:true}));
 select.innerHTML='<option value="">'+(peers.length?'Elige una actividad':'Sin coincidencias')+'</option>'+peers.map(p=>'<option value="'+p.id+'">'+esc(p.label)+'</option>').join('');
 select.value=peers.some(p=>p.id===previous)?String(previous):'';
}
function cgRelationEndpoints(){
 const s=cgRelationSession;
 if(s.edit)return [s.from,s.to];
 const peer=Number($('rel-peer').value);
 return $('rel-direction').value==='in'?[peer,s.subject]:[s.subject,peer];
}
function cgRelationInput(){return {type:$('rel-type').value,lag:$('rel-lag').valueAsNumber}}
function cgRelationPreview(){
 const s=cgRelationSession,[from,to]=cgRelationEndpoints(),p=s.result.byId.get(from),c=s.result.byId.get(to),rule=cgRelationInput();
 $('rel-lag').min=rule.type==='FS'?'0':'-999';
 const valid=Boolean(p&&c&&(rule.type!=='FS'||rule.lag>=0)&&Number.isInteger(rule.lag)&&Math.abs(rule.lag)<=999);
 let hint='Selecciona la actividad que quedará vinculada.';
 if(p&&c)hint=valid?cgRelationText(p,c,rule):rule.type==='FS'?'El desfase de fin a inicio debe ser cero o positivo.':'Escribe un desfase entero entre −999 y 999.';
 $('rel-preview').textContent=hint;$('rel-save').disabled=!valid||s.busy;$('rel-status').textContent='';
}
function cgOpenRelation(subject,from=0,to=0){
 if(!isAdmin()||!criticalMode)return;
 if(hasUnsavedCriticalDraft()){
  if(!confirm('¿Descartar los cambios de selección múltiple para editar esta dependencia?'))return;
  dependencyDraft=null;renderCriticalInspector();
 }
 const result=computeCriticalCPM(criticalActivities,criticalConfiguration),node=result.byId.get(subject);
 if(!node||from&&(!result.byId.get(to)?.predecessors.includes(from)||!result.byId.has(from)))return;
 const dlg=cgRelationDialog(),edit=Boolean(from);
 const revisions=new Map(criticalActivities.map(r=>[r.id,r.revision]));
 cgRelationSession={subject,from,to,edit,result,revisions,configs:new Map(criticalConfiguration),account:currentAccount,busy:false};
 $('cg-rel-title').textContent=edit?'Editar dependencia':'Añadir dependencia';
 $('rel-names').textContent=edit?activityRef(result.byId.get(from).t)+' · '+activityRef(result.byId.get(to).t):activityRef(node.t);
 $('rel-form').reset();$('rel-choose').hidden=edit;$('rel-peer').required=!edit;$('rel-delete').hidden=!edit;
 const r=edit?cgRule(result.byId.get(to),from):defaultPlanRule;
 $('rel-type').value=r.type;$('rel-lag').value=r.lag;
 if(!edit){$('rel-peer').innerHTML='';cgRelationOptions()}
 cgRelationPreview();dlg.showModal();$(edit?'rel-type':'rel-search').focus();
}
async function cgCommitRelation(remove){
 const s=cgRelationSession;if(!s||s.busy||s.account!==currentAccount||!isAdmin()||!criticalMode)return;
 const [from,to]=cgRelationEndpoints(),child=s.result.byId.get(to),rule=cgRelationInput();
 if(!child||!s.result.byId.has(from)||from===to||!remove&&!$('rel-form').reportValidity())return;
 const ids=new Set(child.predecessors),rules={...child.rules};
 if(remove){ids.delete(from);delete rules[from]}else{ids.add(from);rules[from]=rule}
 const conf=s.configs.get(to),draft={revision:s.revisions.get(to),prior:conf?[conf.included,conf.predecessors]:null,rules};
 s.busy=true;$('rel-save').disabled=true;$('rel-delete').disabled=true;$('rel-close').disabled=true;
 $('rel-status').textContent='Guardando dependencia…';
 try{
  await cgSave(to,child.included,[...ids],remove?'Dependencia eliminada.':'Dependencia guardada.',draft);
  if(cgRelationSession===s)$('cg-rel-dialog').close();
 }catch(error){
  if(cgRelationSession===s)$('rel-status').textContent=messageError(error);
 }finally{
  s.busy=false;$('rel-save').disabled=false;$('rel-delete').disabled=false;$('rel-close').disabled=false;
 }
}
document.addEventListener('click',e=>{
 if(!criticalMode||!isAdmin())return;
 const btn=e.target.closest('[data-rel-from],[data-rel-add],[data-rel-mode]');if(!btn)return;
 if(btn.hasAttribute('data-rel-mode')){
  const next=btn.dataset.relMode;
  cgRelationMode=next==='all'&&cgRelationMode==='all'?'related':next;
  const result=computeCriticalCPM(criticalActivities,criticalConfiguration),focus=result.byId.get(Number(criticalSelectedId));
  cgRelationControls(focus);
  const chart=$('critical-gantt').querySelector('.critical-chart');
  if(chart)cgRelationPaths(chart,focus,result);
  $('cg-rel-tools').querySelector('[data-rel-mode="'+next+'"]')?.focus({preventScroll:true});
 }else if(btn.hasAttribute('data-rel-add'))cgOpenRelation(Number(btn.dataset.relAdd));
 else cgOpenRelation(Number(btn.dataset.relTo),Number(btn.dataset.relFrom),Number(btn.dataset.relTo));
});
