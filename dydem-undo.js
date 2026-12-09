// One server receipt for the signed-in editor, shared by all planning views.
const planningUndo=(()=>{
 const button=document.getElementById('undo-change'),notice=document.getElementById('undo-result');
 let receipt=null,owner=null,reads=0,writes=0,applying=false,checking=false,timer=null;
 const filesNotice='El último cambio fue de archivos adjuntos. Deshacer está desactivado.';
 const mutation=/\/rest\/v1\/(?:work_categories|activity_comments|rpc\/(?:dydem_create_planned_activity|dydem_save_gantt_order|create_category_activity|delete_activity|update_activity(?:_custom)?|dydem_set_critical_activity|dydem_save_plan_links|dydem_write_blocker|dydem_save_field_update|dydem_freeze_plan|dydem_put_plan_record|vote_activity_stage|set_activity_responsibles|import_initial_activities|(?:complete|attach|remove)_(?:activity|review|proposal)_(?:upload|file)))(?:[?]|$)/;
 function paint(){
  const reason=receipt&&!receipt.available?'La última operación cambió archivos y no se puede deshacer.':'Aún no hay un cambio guardado que deshacer.';
  button.disabled=!receipt?.available||!!writes||applying||checking;
  for(const inline of document.querySelectorAll('[data-inline-undo]')){inline.disabled=button.disabled;inline.title=receipt?.available?'Deshacer '+receipt.label:reason}
  button.textContent=applying?'Deshaciendo…':'↶ Deshacer';
  button.title=receipt?.available?'Deshacer '+receipt.label:reason;
  button.setAttribute('aria-label',receipt?.available?button.title:'Deshacer el último cambio');
 }
 function result(message){notice.textContent=message;notice.hidden=!message}
 function account(){
  const id=currentAccount?.id||null;
  if(id===owner)return;
  owner=id;reads++;receipt=null;writes=0;checking=false;applying=false;clearTimeout(timer);result('');paint();
  if(id)schedule();
 }
 async function refresh(){
  clearTimeout(timer);
  if(!owner||!cloud||writes)return;
  const id=owner,seq=++reads;
  try{
   const {data,error}=await cloud.rpc('dydem_last_planning_change');
   if(id!==owner||seq!==reads)return;
   if(error)throw error;
   receipt=data;
   if(data&&!data.available)result(filesNotice);
   else if(notice.textContent===filesNotice)result('');
  }catch{
   if(id!==owner||seq!==reads)return;
   receipt=null;result('No se pudo consultar el último cambio. Pulsa Actualizar para reintentar.');
  }finally{if(id===owner&&seq===reads){checking=false;paint()}}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(refresh,70)}
 async function fetchWithReceipt(input,options){
  const url=typeof input==='string'?input:input.url||String(input);
  const method=(options?.method||input.method||'GET').toUpperCase();
  if(!owner||!['POST','PATCH','DELETE'].includes(method)||!mutation.test(url))return fetch(input,options);
  const id=owner;writes++;reads++;checking=true;result('');paint();
  try{return await fetch(input,options)}
  finally{if(owner===id){writes--;if(!writes)schedule()}}
 }
 async function apply(){
  if(!receipt?.available||writes||checking||applying||!owner)return;
  if(saveBusy||isDirty()||activeDateResize||attachmentUploadBusy||unconfirmedActivityWrites.size){
   result('Espera a que se guarden los cambios pendientes antes de deshacer.');return;
  }
  if(criticalMode&&hasUnsavedCriticalDraft()){
   result('Guarda o descarta la edición de dependencias antes de deshacer.');return;
  }
  const last=receipt,id=owner;applying=true;paint();result('');
  try{
   const {data,error}=await cloud.rpc('dydem_undo_planning_change',{p_token:last.token});
   if(owner!==id)return;
   if(error)throw error;
   if(data!==true)throw Error('El servidor no confirmó la operación.');
   receipt=null;result('Se deshizo el último cambio ('+last.label+').');
   try{
    await reloadActivities();
    if(owner===id&&criticalMode)await loadCriticalPath();
   }catch{if(owner===id)result('Cambio deshecho. Pulsa Actualizar para volver a cargar la vista.')}
  }catch(error){if(owner===id)result(messageError(error))}
  finally{if(owner===id){await refresh();if(owner===id){applying=false;paint()}}}
 }
 button.addEventListener('click',apply);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&owner)schedule()});
 return {account,apply,refresh:schedule,fetch:fetchWithReceipt,get available(){return !!receipt?.available&&!writes&&!checking&&!applying}};
})();
