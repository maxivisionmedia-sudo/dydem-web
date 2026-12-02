/* Private drawing revisions. Each activity location belongs to one exact revision. */
async function renderSiteDrawingSheet(pdf,pageNumber){
 if(!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>pdf.numPages)throw Error('Elige una hoja entre 1 y '+pdf.numPages+'.');
 const page=await pdf.getPage(pageNumber),canvas=document.createElement('canvas');
 try{
  const base=page.getViewport({scale:1});
  if(!(base.width>0&&base.height>0))throw Error('El PDF no tiene un tamaño de hoja válido.');
  const scale=Math.min(4,4096/Math.max(base.width,base.height),Math.sqrt(12000000/(base.width*base.height)));
  const view=page.getViewport({scale});
  canvas.width=Math.max(1,Math.floor(view.width));canvas.height=Math.max(1,Math.floor(view.height));
  const ctx=canvas.getContext('2d',{alpha:false});
  await page.render({canvasContext:ctx,viewport:view,background:'#ffffff'}).promise;
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(data=>data?resolve(data):reject(Error('No se pudo generar la imagen de la hoja.')),'image/webp',0.95));
  if(!['image/png','image/webp'].includes(blob.type)||blob.size>25*1024*1024)throw Error('La imagen de la hoja supera el tamaño admitido. Usa una imagen de menor tamaño.');
  return blob;
 }finally{canvas.width=canvas.height=0;page.cleanup()}
}
let activeSiteDrawing=null;
function closeSiteDrawing(){
 if(activeSiteDrawing?.open)activeSiteDrawing.close();
}
async function openSiteDrawing(activityId=null){
 if(!currentAccount?.active)return;
 closeSiteDrawing();
 const account=currentAccount.id,dialog=document.createElement('dialog');
 activeSiteDrawing=dialog;
 dialog.className='site-drawing';dialog.setAttribute('aria-labelledby','drawing-title');
 dialog.innerHTML=`
 <header class="drawing-heading"><div><h2 id="drawing-title">Planos de obra</h2></div>
 <button type="button" class="btn secondary" data-act="close" autofocus>Cerrar</button></header>
 <div class="drawing-body">
 <div class="drawing-filters"><label>Plano<select data-el="plan"></select></label>
 <label>Revisión<select data-el="revision"></select></label>
 <label>Zoom<select data-el="zoom"><option value="100">Ajustar al ancho</option><option value="150">150 %</option><option value="200">200 %</option><option value="300">300 %</option></select></label></div>
 <div data-el="empty" class="drawing-empty" hidden></div>
 <div class="drawing-view" data-el="view" hidden><div data-el="stage" class="drawing-stage">
 <img data-el="image" alt="" draggable="false"><div class="drawing-pins" data-el="pins"></div>
 </div></div>
 <p data-el="imageStatus" role="status" class="drawing-status"></p>
 <div data-el="selection" class="drawing-selection"><label>Actividad<select data-el="activity"></select></label>
 <button type="button" class="btn secondary" data-act="card">Abrir ficha</button>
 <button type="button" class="btn secondary" data-act="locate" hidden>Colocar punto</button></div>
 <p data-el="details" class="muted"></p>
 <form class="drawing-edit" data-el="edit" hidden>
 <p>Toca el punto del plano o escribe su posición desde la esquina superior izquierda.</p>
 <label>Horizontal (%)<input name="x" type="number" min="0" max="100" step="0.01" required></label>
 <label>Vertical (%)<input name="y" type="number" min="0" max="100" step="0.01" required></label>
 <button type="submit" class="btn">Guardar punto</button><button type="button" class="btn secondary" data-act="stop">Cancelar</button>
 <button type="button" class="btn secondary" data-act="remove" hidden>Quitar punto</button></form>
 <div data-el="markers" class="drawing-key" hidden><h3>Actividades ubicadas</h3><div data-el="markerList"></div></div>
 <details class="drawing-upload" data-el="uploadBox" hidden><summary>Añadir una revisión de plano</summary>
 <form data-el="upload"><label>Nombre del plano<input name="name" maxlength="150" required list="drawing-names" autocomplete="off"></label><datalist id="drawing-names"></datalist>
 <label>Revisión<input name="revision" type="number" min="1" max="999999" step="1" value="1" required></label>
 <label>Imagen o PDF · hasta 25 MB<input name="file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" required></label>
 <div class="drawing-pdf" data-el="pdfOptions" hidden>
 <label>Hoja del PDF<input name="page" type="number" min="1" step="1" value="1" disabled></label>
 <span data-el="pdfCount" role="status"></span><p>Se guardará una imagen de la hoja elegida para ubicar los puntos de esta revisión.</p></div>
 <button type="submit" class="btn" data-act="publish">Guardar revisión</button></form></details>
 <div class="drawing-pending" data-el="pending" hidden><span data-el="pendingText"></span>
 <button class="btn secondary" type="button" data-act="retry">Reintentar registro</button>
 <button class="btn secondary" type="button" data-act="discard">Descartar carga pendiente</button></div>
 <p data-el="message" role="status" aria-live="polite" class="drawing-status"></p>
 </div>`;
 document.body.append(dialog);dialog.showModal();
 const el=name=>dialog.querySelector('[data-el="'+name+'"]');
 const action=name=>dialog.querySelector('[data-act="'+name+'"]');
 const text=(name,value)=>{el(name).textContent=value};
 const alive=()=>dialog.open&&activeSiteDrawing===dialog&&currentAccount?.id===account&&currentAccount.active;
 const safeAdmin=()=>alive()&&isAdmin();
 const fold=value=>String(value||'').trim().toLocaleLowerCase('es-MX');
 const compare=new Intl.Collator('es-MX',{numeric:true,sensitivity:'base'});
 const option=(label,value)=>new Option(String(label),String(value));
 const stage=el('stage'),image=el('image'),edit=el('edit'),upload=el('upload');
 const bucket=cloud.storage.from('dydem-drawings');
 const pendingKey='dydem-drawing-registration:'+WORKSPACE_ID+':'+account;
 let revisions=[],selectedId=Number(activityId)||0,selectedKey='',seq=0,loaded=false,editing=null,busy=false;
 const localActivity=new Map();
 let pdfLoad=null,pdfDocument=null,pdfEpoch=0;
 const isPDF=file=>file?.type==='application/pdf'||/\.pdf$/i.test(file?.name||'');
 function releasePDF(){
  ++pdfEpoch;
  if(pdfLoad)void pdfLoad.destroy().catch(()=>{});
  pdfLoad=null;pdfDocument=null;
 }
 async function inspectFile(){
  releasePDF();const token=pdfEpoch,file=upload.elements.file.files[0],pdf=isPDF(file);
  el('pdfOptions').hidden=!pdf;upload.elements.page.disabled=true;upload.elements.page.value='1';
  upload.elements.page.required=pdf;msg('');
  text('pdfCount',pdf?'Leyendo el número de hojas…':'');updateControls();
  if(!pdf||!safeAdmin())return;
  try{
   if(file.size>25*1024*1024)throw Error('El PDF supera el máximo de 25 MB.');
   const lib=await loadAttachmentLibrary('pdfjsLib','https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js');
   const data=await file.arrayBuffer();
   if(token!==pdfEpoch||!safeAdmin())return;
   lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
   pdfLoad=lib.getDocument({data,isEvalSupported:false,enableXfa:false});
   const doc=await pdfLoad.promise;
   if(token!==pdfEpoch||!safeAdmin())return;
   pdfDocument=doc;upload.elements.page.max=String(doc.numPages);
   text('pdfCount',doc.numPages+' '+(doc.numPages===1?'hoja disponible':'hojas disponibles'));
  }catch(error){
   if(alive()&&token===pdfEpoch)text('pdfCount','No se pudo leer este PDF. '+(error.message||String(error)));
  }finally{if(alive()&&token===pdfEpoch)updateControls()}
 }
 upload.elements.file.onchange=()=>void inspectFile();
 const activities=()=>Array.from(allActivityIndex.values(),record=>localActivity.get(Number(record.id))||record);
 const activity=()=>localActivity.get(selectedId)||allActivityIndex.get(selectedId);
 const ref=t=>(t.workCategory?t.workCategory+' · ':'')+activityRef(t);
 const existing=(t,key=selectedKey)=>(Array.isArray(t?.fieldPlan?.pins)?t.fieldPlan.pins:[]).find(p=>p.drawing===key&&Number.isFinite(p.x)&&Number.isFinite(p.y));
 const record=()=>revisions.find(r=>r.key===selectedKey);
 const rows=()=>activities().map(t=>({t,p:existing(t)})).filter(row=>row.p).sort((a,b)=>compare.compare(ref(a.t),ref(b.t)));
 const msg=(value,error=false)=>{text('message',value);el('message').classList.toggle('drawing-error',error)};
 const observer=new MutationObserver(()=>{if(currentAccount?.id!==account||!currentAccount?.active)dialog.close()});
 observer.observe(document.body,{attributes:true,attributeFilter:['class']});
 dialog.addEventListener('close',()=>{seq++;releasePDF();observer.disconnect();image.removeAttribute('src');dialog.remove();if(activeSiteDrawing===dialog)activeSiteDrawing=null},{once:true});
 function setBusy(flag){busy=flag;for(const ctl of dialog.querySelectorAll('button,select,input'))if(ctl.dataset.act!=='close')ctl.disabled=flag;updateControls()}
 function updateControls(){
  const t=activity(),admin=safeAdmin();
  el('selection').hidden=!revisions.length||!allActivityIndex.size;
  el('activity').disabled=busy||!!editing;
  el('plan').disabled=el('revision').disabled=busy||!!editing||!revisions.length;
  el('zoom').disabled=!loaded;
  action('card').disabled=busy||!t||!!editing;
  action('locate').hidden=!admin||!t||!!editing;
  action('locate').disabled=busy||!loaded;
  action('locate').textContent=existing(t)?'Editar punto':'Colocar punto';
  el('edit').hidden=!editing||!admin;
  action('remove').hidden=!editing?.original;
  el('uploadBox').hidden=!admin;
  upload.elements.page.disabled=!admin||busy||!pdfDocument;
  action('publish').disabled=!admin||busy||(isPDF(upload.elements.file.files[0])&&!pdfDocument);
  if(t){
   const evidence=Array.isArray(t.attachments)?t.attachments.length:0;
   const blockers=(Array.isArray(t.fieldPlan?.blockers)?t.fieldPlan.blockers:[]).filter(b=>b.status!=='closed').length;
   text('details',(t.annex||'#'+t.id)+' · '+t.title+' · '+evidence+' '+(evidence===1?'archivo de evidencia':'archivos de evidencia')+' · '+blockers+' '+(blockers===1?'bloqueo abierto':'bloqueos abiertos')+(existing(t)?' · Punto en esta revisión':' · Sin punto en esta revisión'));
  }else text('details','');
 }
 function selectActivity(id){
  if(editing||busy)return;
  selectedId=Number(id)||0;el('activity').value=String(selectedId);
  drawMarkers();updateControls();msg('');
 }
 function drawMarkers(){
  const layer=el('pins'),list=el('markerList'),entries=rows();
  const makePoint=(x,y)=>{const b=document.createElement('button');b.type='button';b.className='drawing-pin';b.style.left=(100*x)+'%';b.style.top=(100*y)+'%';return b};
  layer.replaceChildren();list.replaceChildren();
  entries.forEach(({t,p},i)=>{
   const label=(i+1)+' · '+ref(t),pin=makePoint(p.x,p.y),item=document.createElement('button');
   pin.textContent=String(i+1);pin.setAttribute('aria-label',label);pin.title=label;pin.disabled=busy||!!editing;
   pin.classList.toggle('is-selected',Number(t.id)===selectedId);pin.onclick=e=>{e.stopPropagation();selectActivity(t.id)};
   layer.append(pin);item.type='button';item.textContent=label;item.disabled=busy||!!editing;
   item.setAttribute('aria-pressed',String(Number(t.id)===selectedId));item.onclick=()=>selectActivity(t.id);list.append(item);
  });
  if(editing&&edit.elements.x.value!==''&&edit.elements.y.value!==''&&edit.checkValidity()){
   const b=makePoint(Number(edit.elements.x.value)/100,Number(edit.elements.y.value)/100);b.className+=' is-draft';b.tabIndex=-1;b.setAttribute('aria-hidden','true');b.disabled=true;b.textContent='+';layer.append(b);
  }
  el('markers').hidden=!entries.length;stage.classList.toggle('placing',!!editing);
 }
 function showActivities(){
  const items=activities().sort((a,b)=>compare.compare(ref(a),ref(b)));
  el('activity').replaceChildren(option('Elige una actividad','0'),...items.map(t=>option(ref(t),t.id)));
  if(!items.some(t=>Number(t.id)===selectedId))selectedId=0;
  el('activity').value=String(selectedId);
 }
 function setupSelectors(){
  const names=new Map();for(const row of revisions)names.set(fold(row.payload.name),row.payload.name);
  const sorted=[...names].sort((a,b)=>compare.compare(a[1],b[1]));
  el('plan').replaceChildren(...sorted.map(([key,name])=>option(name,key)));
  dialog.querySelector('datalist').replaceChildren(...sorted.map(([,name])=>option(name,name)));
  const chosen=record(),plan=chosen?fold(chosen.payload.name):sorted[0]?.[0];
  if(plan)el('plan').value=plan;
  const versions=revisions.filter(r=>fold(r.payload.name)===plan).sort((a,b)=>Number(b.payload.revision)-Number(a.payload.revision));
  if(!chosen)selectedKey=versions[0]?.key||'';
  el('revision').replaceChildren(...versions.map((r,i)=>option('Revisión '+r.payload.revision+(i===0?' · vigente':''),r.key)));
  el('revision').value=selectedKey;
  upload.elements.name.value=record()?.payload.name||'';
  upload.elements.revision.value=String((Number(versions[0]?.payload.revision)||0)+1);
 }
 async function showRevision(){
  const req=++seq,r=record();loaded=false;editing=null;image.onload=null;image.onerror=null;image.removeAttribute('src');
  stage.style.width='100%';el('zoom').value='100';el('view').hidden=true;el('empty').hidden=!!r;
  if(!r)text('empty',safeAdmin()?'Añade la primera revisión para ubicar actividades en el plano.':'Todavía no hay planos publicados.');
  text('imageStatus',r?'Cargando plano…':'');el('edit').reset();drawMarkers();updateControls();
  if(!r)return;
  try{
   const {data,error}=await bucket.createSignedUrl(r.payload.path,600);
   if(!alive()||req!==seq)return;
   if(error||!data?.signedUrl)throw error||Error('No llegó el archivo del plano.');
   image.alt=r.payload.name+' · Revisión '+r.payload.revision;
   image.onload=()=>{if(!alive()||req!==seq)return;loaded=true;el('view').hidden=false;text('imageStatus',r.payload.sourcePage?'Hoja '+r.payload.sourcePage+(r.payload.pageCount?' de '+r.payload.pageCount:'')+(r.payload.sourceName?' · '+r.payload.sourceName:''):'');updateControls()};
   image.onerror=()=>{if(!alive()||req!==seq)return;text('imageStatus','No se pudo abrir la imagen del plano. Vuelve a seleccionar la revisión para reintentar.')};
   image.src=data.signedUrl;
  }catch(error){if(alive()&&req===seq)text('imageStatus','No se pudo cargar la imagen. '+(error.message||String(error)))}
 }
 el('plan').onchange=()=>{const group=el('plan').value;selectedKey=revisions.filter(r=>fold(r.payload.name)===group).sort((a,b)=>+b.payload.revision-+a.payload.revision)[0]?.key||'';setupSelectors();msg('');void showRevision()};
 el('revision').onchange=()=>{selectedKey=el('revision').value;msg('');void showRevision()};
 el('activity').onchange=()=>selectActivity(el('activity').value);
 el('zoom').onchange=()=>{stage.style.width=el('zoom').value+'%'};
 action('close').onclick=()=>dialog.close();
 action('card').onclick=async()=>{if(!alive()||!selectedId)return;dialog.close();try{await planBoardOpenActivity(selectedId)}catch(error){if(currentAccount?.id===account)alert(error.message||String(error))}};
 async function readActivity(id){
  const {data,error}=await cloud.from('activities').select('id,data,revision').eq('id',id).is('deleted_at',null).maybeSingle();
  if(error)throw error;
  if(!data)throw Error('La actividad ya no está disponible.');
  return data;
 }
 action('locate').onclick=async()=>{
  if(!safeAdmin()||!selectedId||!loaded||busy)return;
  const id=selectedId,key=selectedKey;setBusy(true);msg('');
  try{
   const row=await readActivity(id);if(!safeAdmin()||key!==selectedKey||id!==selectedId)return;
   const t={...row.data,id},original=existing(t);localActivity.set(id,t);
   editing={id,key,original,revision:row.revision,allPins:Array.isArray(t.fieldPlan?.pins)?t.fieldPlan.pins:[]};
   edit.elements.x.value=original?(original.x*100).toFixed(2):'';edit.elements.y.value=original?(original.y*100).toFixed(2):'';
  }catch(error){if(alive())msg(error.message||String(error),true)}
  finally{if(alive()){setBusy(false);drawMarkers()}}
 };
 stage.onclick=event=>{
  if(!editing||busy||!loaded)return;
  const rect=image.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  const percent=(point,start,size)=>Math.min(100,Math.max(0,100*(point-start)/size)).toFixed(2);
  edit.elements.x.value=percent(event.clientX,rect.left,rect.width);
  edit.elements.y.value=percent(event.clientY,rect.top,rect.height);drawMarkers();
 };
 edit.addEventListener('input',drawMarkers);
 action('stop').onclick=()=>{editing=null;msg('');updateControls();drawMarkers()};
 async function savePoint(remove){
  if(!safeAdmin()||!editing||busy||(!remove&&!edit.reportValidity()))return;
  const {id,key,revision,allPins}=editing,pins=allPins.filter(p=>p.drawing!==key);
  if(!remove)pins.push({drawing:key,x:Number(edit.elements.x.value)/100,y:Number(edit.elements.y.value)/100});
  setBusy(true);msg('');
  try{
   const response=await setFieldPlan(id,{pins},revision);
   if(response===false)throw Error('El servidor no confirmó el cambio.');
   if(!alive())return;
   const t=activity();if(t)localActivity.set(id,{...t,fieldPlan:{...t.fieldPlan,pins}});
   editing=null;msg(remove?'Punto retirado de esta revisión.':'Punto guardado en esta revisión.');
  }catch(error){if(alive())msg((error.message||String(error))+' Cancela la edición y vuelve a abrir el punto para cargar la versión actual.',true)}
  finally{if(alive()){setBusy(false);drawMarkers()}}
 }
 edit.onsubmit=e=>{e.preventDefault();void savePoint(false)};
 action('remove').onclick=()=>{if(confirm('¿Quitar el punto de esta revisión del plano?'))void savePoint(true)};
 let pending=null;
 function retain(data){
  pending=data;try{if(data)sessionStorage.setItem(pendingKey,JSON.stringify(data));else sessionStorage.removeItem(pendingKey)}catch{}
 }
 function showPending(){
  el('pending').hidden=!pending||!safeAdmin();
  if(pending)text('pendingText','Registro pendiente de '+pending.payload.name+' · Revisión '+pending.payload.revision+'.');
 }
 async function registered(data){
  const {data:row,error}=await cloud.from('dydem_plan_records').select('key,payload').eq('kind','drawing').eq('key',data.key).maybeSingle();
  if(error)throw error;
  if(row&&row.payload.path!==data.payload.path)throw Error('La referencia del plano cambió.');
  return !!row;
 }
 async function register(data){
  const {key,payload}=data;
  if(!await registered(data)){
   if(!safeAdmin())return;
   const file=await bucket.createSignedUrl(payload.path,60);
   if(file.error||!file.data?.signedUrl)throw Error('Todavía no se puede confirmar la imagen en el servidor.');
   if(!safeAdmin())return;
   const response=await putPlanRecord('drawing',key,payload,null);
   if(response===false)throw Error('El servidor no confirmó el registro.');
  }
  if(currentAccount?.id!==account)return;
  retain(null);
  if(!alive())return;
  revisions=[...revisions.filter(r=>r.key!==key),{key,payload}];selectedKey=key;upload.reset();
  releasePDF();el('pdfOptions').hidden=true;upload.elements.page.required=false;el('uploadBox').open=false;showPending();setupSelectors();await showRevision();msg('Revisión publicada.');
 }
 async function performUpload(){
  if(!safeAdmin()||busy)return;
  const name=upload.elements.name.value.trim(),v=Number(upload.elements.revision.value),file=upload.elements.file.files[0];
  const formats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'},pdf=isPDF(file);
  if(!name||!file||(!formats[file.type]&&!pdf)||file.size>25*1024*1024||!Number.isInteger(v)||v<1||v>999999){msg('Revisa el nombre, la revisión y el formato o tamaño del archivo.',true);return}
  if(pdf&&!pdfDocument){msg('Espera a que se cargue el PDF o elige otro archivo.',true);return}
  if(pending){msg('Hay una imagen pendiente de registro.',true);return}
  if(revisions.some(r=>fold(r.payload.name)===fold(name)&&Number(r.payload.revision)===v)){msg('Este plano ya tiene esa revisión. Elige otro número.',true);return}
  const doc=pdfDocument,page=Number(upload.elements.page.value);
  setBusy(true);msg(pdf?'Preparando la hoja seleccionada…':'Subiendo imagen…');
  try{
   const imageFile=pdf?await renderSiteDrawingSheet(doc,page):file;
   if(!safeAdmin())return;
   const key=crypto.randomUUID(),path=WORKSPACE_ID+'/'+key+'.'+formats[imageFile.type];
   const payload={name,revision:v,path};
   if(pdf)Object.assign(payload,{sourceName:file.name,sourcePage:page,pageCount:doc.numPages});
   const data={key,payload};retain(data);msg('Subiendo imagen…');
   const {error}=await bucket.upload(path,imageFile,{upsert:false,contentType:imageFile.type});if(error)throw error;
   if(!safeAdmin())return;
   await register(data);
  }catch(error){if(alive())msg((pending?'El registro de la revisión sigue pendiente. ':'')+(error.message||String(error)),true)}
  finally{if(alive()){setBusy(false);showPending()}}
 }
 upload.onsubmit=e=>{e.preventDefault();void performUpload()};
 upload.elements.name.onchange=()=>{
  const numbers=revisions.filter(r=>fold(r.payload.name)===fold(upload.elements.name.value)).map(r=>Number(r.payload.revision)||0);
  upload.elements.revision.value=String(Math.max(0,...numbers)+1);
 };
 action('retry').onclick=async()=>{
  if(!safeAdmin()||busy||!pending)return;setBusy(true);msg('');
  try{await register(pending)}catch(error){if(alive())msg(error.message||String(error),true)}
  finally{if(alive()){setBusy(false);showPending()}}
 };
 action('discard').onclick=async()=>{
  if(!safeAdmin()||busy||!pending||!confirm('¿Descartar esta carga pendiente? Las revisiones publicadas se conservan.'))return;
  const entry=pending;setBusy(true);msg('');
  try{
   if(await registered(entry)){if(safeAdmin())await register(entry);return}
   if(!safeAdmin())return;
   const {error}=await bucket.remove([entry.payload.path]);if(error)throw error;
   retain(null);if(alive())msg('Carga pendiente descartada.');
  }catch(error){if(alive())msg(error.message||String(error),true)}
  finally{if(alive()){setBusy(false);showPending()}}
 };
 try{
  revisions=planRecords('drawing').filter(r=>r?.key&&r.payload?.name&&r.payload.path&&Number(r.payload.revision)>0);
  const pinnedKeys=new Set((activity()?.fieldPlan?.pins||[]).map(p=>p.drawing));
  selectedKey=revisions.filter(r=>pinnedKeys.has(r.key)).sort((a,b)=>Number(b.payload.revision)-Number(a.payload.revision))[0]?.key||'';
  try{const p=JSON.parse(sessionStorage.getItem(pendingKey));if(p?.key&&p.payload?.name&&p.payload.path?.startsWith(WORKSPACE_ID+'/'))retain(p)}catch{}
  if(pending&&revisions.some(r=>r.key===pending.key&&r.payload.path===pending.payload.path))retain(null);
  showActivities();setupSelectors();showPending();await showRevision();
 }catch(error){if(alive())msg(error.message||String(error),true)}
}
