const names=['Propuesta','Revisión','Autorizado','Avance de Obra','Verificación','Evidencia','Finalizado'];
const KEY='dydem-actividades-v2', OLD='dydem-actividades-v1';
const WORKSPACE_ID='00000000-0000-4000-8000-00000000d1de';
let cachedRows=new Map(),rowCacheOwner=null,catalogUpdated=0,lastListDay='';
function rememberRow(row){
 if(currentAccount&&row?.data&&Number.isInteger(row.revision))cachedRows.set(Number(row.id),{...row,id:Number(row.id)});
}
function editingBoardField(){const el=document.activeElement;return !!el?.closest('#board')&&el.matches('input:not([type="checkbox"]),select,textarea')}
const CATEGORY_SELECTION_KEY='dydem-rubro-activo-v1';
let activeCategory='',workCategories=[],categoryRecords=[],allActivityIndex=new Map(),loadSequence=0;
let criticalMode=false,criticalActivities=[],criticalConfiguration=new Map(),criticalSelectedId=null;
function categoryName(){return activeCategory||'Sin rubro asignado'}
function rubroViewKey(){return 'dydem-vista-rubro:'+currentAccount?.id}
let rubroView='activities',pinnedActivityId=null;
let viewScroll={activities:null,timeline:null,agenda:null};
function updateSummaryLayout(){
 $('rubro-stats').classList.toggle('total-only',rubroView==='activities'&&!compactActivityList);
}
function displayRubroView(){
 updateSummaryLayout();
 for(const view of ['activities','timeline','agenda']){
  const active=rubroView===view,tab=$('tab-'+view);
  tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;
  $('panel-'+view).hidden=!active;
 }
}
function switchRubroView(view,restore=true){
 if(view===rubroView)return;
 if(rubroView!=='activities'||pinnedActivityId===null)viewScroll[rubroView]=window.scrollY;
 if(view!=='activities')pinnedActivityId=null;
 rubroView=view;storeSet(rubroViewKey(),view);displayRubroView();
 if(restore&&viewScroll[view]!==null)window.scrollTo({top:viewScroll[view],behavior:'instant'});
}
function returnToResults(){
 pinnedActivityId=null;render();$('tab-activities').focus({preventScroll:true});
 if(viewScroll.activities!==null)window.scrollTo({top:viewScroll.activities,behavior:'instant'});
}
function renderCategoryPicker(){
 const select=$('category-select');
 select.innerHTML=workCategoryOptions(activeCategory);
 $('category-description').textContent=categoryRecords.find(r=>r.name===activeCategory)?.description||'';
 $('category-admin-actions').hidden=!isAdmin()||criticalMode;
 $('category-new').hidden=!isAdmin();
 $('category-delete').hidden=!isAdmin()||!activeCategory;
 $('critical-show').hidden=!isAdmin();
 $('category-switcher').hidden=!isSignedIn();
 $('category-workspace').hidden=criticalMode;
}
async function loadCategories(restoreSelection=false){
 const account=currentAccount;
 const {data,error}=await cloud.from('work_categories').select('name,description,sort_order').order('sort_order');
 if(error)throw error;
 if(!isSignedIn()||account!==currentAccount)return;
 const records=data||[];
 if(!restoreSelection&&JSON.stringify(records)===JSON.stringify(categoryRecords))return;
 categoryRecords=records;workCategories=records.map(r=>r.name);
 const prior=restoreSelection?storeGet(CATEGORY_SELECTION_KEY):activeCategory;
 activeCategory=prior===''||workCategories.includes(prior)?prior:(workCategories[0]||'');
 storeSet(CATEGORY_SELECTION_KEY,activeCategory);
 renderCategoryPicker();
}
async function selectCategory(name,discardAlreadyConfirmed=false){
 const account=currentAccount;
 if(criticalMode&&ganttNodes.busy)await ganttNodes.flush();
 if(account!==currentAccount)return;
 if(!isSignedIn()||(name&&!workCategories.includes(name)))return;
 if(saveBusy||isDirty()&&!discardAlreadyConfirmed&&!confirm('¿Descartar los cambios pendientes y cambiar de rubro?')){renderCategoryPicker();return}
 timelineFiltered=false;agendaWeekOffset=0;pinnedActivityId=null;viewScroll={activities:null,timeline:null,agenda:null};
 activeCategory=name;storeSet(CATEGORY_SELECTION_KEY,name);criticalMode=false;activityListFilter='all';$('search').value='';
 $('critical-path-panel').hidden=true;$('category-create-form').hidden=true;
 ++loadSequence;
 for(const t of tasks){const rev=revisions.get(t.id);if(rev>(cachedRows.get(t.id)?.revision??Infinity))rememberRow({id:t.id,data:JSON.parse(lastSynced.get(t.id)),revision:rev})}
 closeAttachmentPreview();tasks=[];commentDrafts.clear();deadlineDrafts.clear();commentFileRefsDrafts.clear();
 lastSynced.clear();revisions.clear();openStageByActivity.clear();
 selectedActivityId=null;renderCategoryPicker();
 if(rowCacheOwner===account.id&&!discardAlreadyConfirmed){
  displayCategoryRows([...cachedRows.values()]);render();loadVisibleComments();return;
 }
 render();await reloadActivities(true);
}
const fallbackStorage=new Map();
function storeGet(key){try{return localStorage.getItem(key)}catch(e){return fallbackStorage.get(key)??null}}
function storeSet(key,value){fallbackStorage.set(key,value);try{localStorage.setItem(key,value);return true}catch(e){return false}}
function weekInfo(date=new Date()){const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));d.setUTCDate(d.getUTCDate()-(d.getUTCDay()||7)+1);const start=new Date(d),end=new Date(d);end.setUTCDate(end.getUTCDate()+6);const th=new Date(d);th.setUTCDate(th.getUTCDate()+3);const year=th.getUTCFullYear(),jan4=new Date(Date.UTC(year,0,4));jan4.setUTCDate(jan4.getUTCDate()-(jan4.getUTCDay()||7)+1);const week=1+Math.round((d-jan4)/604800000),iso=x=>x.toISOString().slice(0,10);return {year,week,start:iso(start),end:iso(end),code:`${year}-S${String(week).padStart(2,'0')}`}}
function workCategoryOptions(selected=""){
 return '<option value="">Sin rubro asignado</option>'+workCategories.map(c=>`<option value="${esc(c)}" ${c===selected?'selected':''}>${esc(c)}</option>`).join('');
}
const fresh=t=>({...t,start:'',end:'',before:'',after:'',reviewers:'',reviewAnnex:'',authorizer:'',progress:0,evidenceProgress:0,verification:0,attachments:[],proposalAttachments:[],reviewAttachments:[],manualApprovals:{review:false,authorization:false,verification:false},proposalDescription:'',completedDate:'',workCompletedDate:'',responsibles:{review:[],authorization:[],verification:[]},approvals:{review:[],authorization:[],verification:[]},steps:[false,false,false,false,false,false,false]});
function migrate(t){
 const n=fresh({id:t.id,title:t.title});
 const keys=['review','authorization','verification'],responsibles={},approvals={};
 for(const k of keys){
  responsibles[k]=Array.isArray(t.responsibles?.[k])?t.responsibles[k]:[];
  approvals[k]=Array.isArray(t.approvals?.[k])?t.approvals[k]:[];
 }
 return {...n,...t,steps:Array.isArray(t.steps)?t.steps.slice(0,7):n.steps,
  attachments:Array.isArray(t.attachments)?t.attachments:[],
  proposalAttachments:Array.isArray(t.proposalAttachments)?t.proposalAttachments:[],
  reviewAttachments:Array.isArray(t.reviewAttachments)?t.reviewAttachments:[],
  manualApprovals:{review:!!t.manualApprovals?.review,authorization:!!t.manualApprovals?.authorization,verification:!!t.manualApprovals?.verification},
  proposalDescription:typeof t.proposalDescription==='string'?t.proposalDescription:'',
  progress:Math.max(0,Math.min(100,Number(t.progress)||0)),
  evidenceProgress:Math.max(0,Math.min(100,Number(t.evidenceProgress)||0)),
  verification:0,workCompletedDate:t.workCompletedDate||'',responsibles,approvals};
}
let tasks=[];
const deadlineDrafts=new Map();
let activityListFilter='all';
const activityFocus=DydemActivityFocus;
const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Autenticación y datos centralizados: nunca se almacenan contraseñas en DYDEM.
let currentAccount=null,cloud=null,authReady=false,subscription=null,refreshTimer=null;
let commentsByActivity=new Map(),commentDrafts=new Map(),commentFileRefsDrafts=new Map(),sectionOpen=new Map();
// Expanded stage panels are UI state, not server data: preserve them across
// periodic Supabase refreshes and while other users edit the activity.
const openStageByActivity=new Map();
function rememberOpenStages(){
 const visible=new Map();
 document.querySelectorAll('#board .step details[data-stage-index][data-stage-activity]').forEach(panel=>{
  const id=panel.dataset.stageActivity;
  if(!visible.has(id))visible.set(id,null);
  if(panel.open)visible.set(id,Number(panel.dataset.stageIndex));
 });
 for(const [id,stage] of visible){
  if(stage===null)openStageByActivity.delete(id);
  else openStageByActivity.set(id,stage);
 }
}

let availableResponsibles=[];
let lastSynced=new Map(),revisions=new Map(),saveBusy=false,savePending=false,refreshQueued=false,refreshDelay=null;
// El enlace puede abrirse en otra pestaña; esta preferencia no autoriza ninguna sesión.
const RECOVERY_PENDING_KEY='dydem-recovery-pending-v1';
const authHashParams=new URLSearchParams(location.hash.replace(/^#/,''));
const authSearchParams=new URLSearchParams(location.search);
// General / addressed registration: #invite carries one nonreusable bearer token.
// Email invitations instead rely on the Supabase Auth email-verification link.
let inviteToken=String(authHashParams.get('invite')||'');
let inviteMode=!!inviteToken||
 authHashParams.get('type')==='invite'||authSearchParams.get('type')==='invite'||
 authSearchParams.get('registration')==='email';
let emailInviteMode=inviteMode&&(!inviteToken||authHashParams.get('kind')==='magiclink');
let invitationEmail='',invitationLoaded=false;
function setInvitationEmail(email,fixed){
 invitationEmail=fixed?String(email||'').trim().toLowerCase():'';
 $('invite-registration-email-wrap').hidden=!!fixed;
 $('invite-fixed-email').hidden=!fixed;
 $('invite-fixed-email').textContent=fixed?'Correo de la invitación: '+invitationEmail:'';
 $('invite-registration-email').required=!fixed;
 $('invite-registration-email').value=fixed?invitationEmail:'';
}
async function prepareInvitationForm(){
 showInvitationForm();
 const feedback=$('invite-activation-feedback'),submit=$('invite-activation-submit');
 submit.disabled=true;feedback.textContent='Verificando el enlace de registro…';
 try{
  if(!emailInviteMode){
   const {data,error}=await cloud.functions.invoke('register-invitation',{
    body:{action:'inspect',token:inviteToken}
   });
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error||!data?.ok)throw Error(data?.error||'No se pudo validar el enlace.');
   setInvitationEmail(data.email||'',!!data.email_fixed);
   $('invite-registration-description').textContent=data.email_fixed
    ?'Tu correo ya está establecido por el Administrador. Elige tu nombre y contraseña para completar el registro.'
    :'Escribe tu correo, elige tu nombre y crea una contraseña. El enlace solo permite registrar una cuenta.';
  }else{
   // A pending account is intentionally hidden by profiles_read RLS.
   // Show only the email returned by the own-account verified invitation RPC.
   $('invite-registration-email-wrap').hidden=true;
   $('invite-registration-email').required=false;
   $('invite-fixed-email').hidden=false;
   $('invite-fixed-email').textContent='Verificando el correo de tu invitación…';
   let {data:{session},error:sessionError}=await cloud.auth.getSession();
   if(sessionError)throw sessionError;
   const hash=inviteToken||authHashParams.get('token_hash')||authSearchParams.get('token_hash');
   const kind=authHashParams.get('kind')==='magiclink'?'magiclink':'invite';
   let usableSession=false;
   if(session?.user?.id){
    const {data:check,error:checkError}=await cloud.rpc('dydem_check_email_invitation');
    usableSession=!checkError&&check?.ok===true&&
      String(check.email).toLowerCase()===String(session.user.email||'').toLowerCase();
   }
   if(!usableSession&&hash){
    const {data,error}=await cloud.auth.verifyOtp({token_hash:hash,type:kind});
    if(error)throw Error('No se pudo validar el enlace recibido: '+messageError(error));
    session=data?.session;
   }
   if(!session?.user?.id)
    throw Error('Primero abre el enlace de invitación más reciente recibido por correo.');
   const {data:invitation,error}=await cloud.rpc('dydem_check_email_invitation');
   if(error)throw Error('No se pudo consultar la invitación de tu cuenta: '+messageError(error));
   if(!invitation?.ok){
    if(invitation?.reason==='not_verified')throw Error('El correo aún no está verificado. Abre el enlace recibido por email.');
    if(invitation?.reason==='not_pending')
     throw Error('Esta cuenta ya no tiene una invitación pendiente. Si todavía no terminaste el registro, solicita un enlace nuevo al Administrador.');
    throw Error('La invitación no corresponde a esta sesión. Abre el enlace correcto desde tu correo.');
   }
   if(String(session.user.email||'').toLowerCase()!==String(invitation.email||'').toLowerCase())
    throw Error('La cuenta autenticada no corresponde al correo invitado.');
   setInvitationEmail(invitation.email,true);
   $('invite-registration-description').textContent=
    'Tu correo fue verificado por Supabase y se asignó automáticamente. Solo elige tu nombre de usuario y tu contraseña.';
  }
  invitationLoaded=true;
  feedback.textContent='';
  submit.disabled=false;
 }catch(err){
  invitationLoaded=false;feedback.textContent='No se puede completar el registro: '+messageError(err);
 }
}
let recoverMode=authHashParams.get('type')==='recovery'||authSearchParams.get('type')==='recovery'||
  (storeGet(RECOVERY_PENDING_KEY)==='1'&&(authHashParams.has('access_token')||authSearchParams.has('code')));
function showRecoveryForm(){
 recoverMode=true;
 $('access-title').textContent='Establecer nueva contraseña';
 $('access-help').textContent='Escribe tu nueva contraseña de al menos diez caracteres.';
 $('access-form').hidden=true;$('recover-password').hidden=true;
 $('otp-container').hidden=true;$('reset-container').hidden=false;$('invite-activation').hidden=true;$('access-gate').hidden=false;
}
function showInvitationForm(){
 $('access-title').textContent='Registro por invitación a DYDEM';
 $('access-help').textContent='Solo puedes registrarte utilizando un enlace emitido por el Administrador.';
 $('access-form').hidden=true;
 $('recover-password').hidden=true;
 $('otp-container').hidden=true;
 $('reset-container').hidden=true;
 $('invite-activation').hidden=false;
 $('access-gate').hidden=false;
 $('invite-activation-feedback').textContent='';
 $('invite-activation-submit').disabled=true;
}
function showLoginForm(message=''){
 recoverMode=false;
 inviteMode=false;
 $('invite-activation').hidden=true;
 $('access-title').textContent='Acceso a DYDEM en línea';
 $('access-help').textContent='Inicia sesión con el correo electrónico de tu cuenta.';
 $('access-form').hidden=false;$('recover-password').hidden=false;
 $('otp-container').hidden=true;$('reset-container').hidden=true;
 $('access-gate').hidden=isSignedIn();$('access-error').textContent=message;
}
const isAdmin=()=>!!currentAccount&&currentAccount.role==='admin'&&currentAccount.active;
const isSignedIn=()=>!!currentAccount&&currentAccount.active;
const isCustom=()=>isSignedIn()&&currentAccount.role==='custom';
function emptyPermissions(){return {steps:[false,false,false,false,false,false,false],add:false,delete:false,comment:false,doc_add:false,doc_delete:false}}
function accountPermissions(){const p=currentAccount?.permissions;return p&&Array.isArray(p.steps)&&p.steps.length===7?p:emptyPermissions()}
function canAddDocument(){return isAdmin()||(isCustom()&&accountPermissions().doc_add===true)}
function canDeleteDocument(){return isAdmin()||(isCustom()&&accountPermissions().doc_delete===true)}
function canEditStep(i){
 const stage=Number(i);
 return isAdmin()||(isCustom()&&(stage===5?(canAddDocument()||canDeleteDocument()):
  stage===6&&accountPermissions().steps[6]===true));
}
function canEditAnyStep(){return names.some((_,i)=>canEditStep(i))}
function canAddActivity(){return isAdmin()||(isCustom()&&accountPermissions().add===true)}
function canDeleteActivity(){return isAdmin()||(isCustom()&&accountPermissions().delete===true)}
function canPostComment(){return isAdmin()||(isCustom()&&accountPermissions().comment===true)}
function stageForField(f){return (['title','start','end','before','after','proposalDescription','workCategory'].includes(f))?0:f==='progress'||f==='workCompletedDate'?3:f==='evidenceProgress'?5:f==='completedDate'?6:-1}
function permissionChooser(prefix,p){
 const perms=p&&Array.isArray(p.steps)?p:emptyPermissions();
 const documentado=`<fieldset class="permission-documentado"><legend>6. Evidencia</legend>
 <label class="permission-item"><input type="checkbox" data-custom-action="doc_add" ${perms.doc_add?'checked':''}><span><b>Añadir información</b><small>Subir y registrar archivos en Evidencia</small></span></label>
 <label class="permission-item"><input type="checkbox" data-custom-action="doc_delete" ${perms.doc_delete?'checked':''}><span><b>Eliminar información</b><small>Quitar archivos de Evidencia</small></span></label></fieldset>`;
 const stagePermissions=names.map((name,i)=>{
  if(i===5)return documentado;
  if(i===0||i===3)return `<div class="permission-item permission-info" role="note"><span><b>${i+1}. ${esc(name)}</b><small>Exclusivo del Administrador</small></span></div>`;
  if([1,2,4].includes(i))return `<div class="permission-item permission-info" role="note"><span><b>${i+1}. ${esc(name)}</b><small>Confirmación únicamente por usuarios asignados como responsables. Asignaciones administradas por el Administrador.</small></span></div>`;
  return `<label class="permission-item"><input type="checkbox" data-custom-step="${i}" ${perms.steps[i]?'checked':''}><span><b>${i+1}. ${esc(name)}</b></span></label>`;
 }).join('');
 return '<div class="permission-choices">'+stagePermissions+
 `<label class="permission-item"><input type="checkbox" data-custom-action="add" ${perms.add?'checked':''}><span><b>Agregar actividades</b></span></label>
 <label class="permission-item"><input type="checkbox" data-custom-action="delete" ${perms.delete?'checked':''}><span><b>Eliminar actividades</b></span></label>
 <label class="permission-item"><input type="checkbox" data-custom-action="comment" ${perms.comment?'checked':''}><span><b>Publicar notas</b><small>Sin este permiso puede leer las notas existentes</small></span></label></div>`;
}
function readPermissions(root){
 const docAdd=!!root.querySelector('[data-custom-action="doc_add"]')?.checked;
 const docDelete=!!root.querySelector('[data-custom-action="doc_delete"]')?.checked;
 return {steps:names.map((_,i)=>i===5?(docAdd||docDelete):i===6?!!root.querySelector('[data-custom-step="6"]')?.checked:false),
  add:!!root.querySelector('[data-custom-action="add"]')?.checked,
  delete:!!root.querySelector('[data-custom-action="delete"]')?.checked,
  comment:!!root.querySelector('[data-custom-action="comment"]')?.checked,
  doc_add:docAdd,doc_delete:docDelete};
}
function roleLabel(role){return role==='admin'?'Administrador':role==='custom'?'Personalizado':'Visualizador'}
function permissionSummary(p){if(!p?.steps)return 'Sin etapas concedidas';const a=p.steps[6]?['Finalizado']:[];if(p.doc_add)a.push('Evidencia: Añadir');if(p.doc_delete)a.push('Evidencia: Eliminar');if(p.add)a.push('Agregar actividades');if(p.delete)a.push('Eliminar actividades');if(p.comment)a.push('Publicar notas');return a.length?a.join(', '):'Solo lectura y ver notas'}

function syncState(message,error=false,busy=false){const el=$('sync-state');if(!el)return;el.textContent=message;el.classList.toggle('is-error',error);el.classList.toggle('is-busy',busy)}
function messageError(err){return (err&&err.message)||String(err||'Error desconocido')}
async function edgeErrorMessage(err){
 const response=err?.context;
 if(response&&typeof response.json==='function'){
  try{
   const payload=await response.clone().json();
   if(payload?.error)return String(payload.error);
  }catch(_){}
  if(response.status===429)return 'Supabase ha limitado el envío de correos. Prueba la opción de contraseña temporal o configura SMTP propio.';
  return 'Error de servidor (HTTP '+response.status+').';
 }
 return messageError(err);
}
function connectionConfig(){const cfg=window.DYDEM_CONFIG||{};if(!cfg.url||!/^https:\/\/[^/]+/.test(cfg.url)||!cfg.anonKey||cfg.anonKey.includes('REEMPLAZAR')||!window.supabase?.createClient)return null;return cfg}
function showSetupError(){const el=$('access-error');$('access-help').textContent='La instalación todavía no está conectada a Supabase.';el.textContent='Configura site/config.js con la URL y la clave pública de DYDEM. Después publica el sitio por HTTPS. Consulta INSTRUCCIONES.md.';$('access-submit').disabled=true}
function enterAccount(profile){
 const name=String(profile.display_name||profile.email||'Usuario').trim();
 const switched=currentAccount?.id!==profile.id;
 if(switched){
  if(newActivityDialog.open)newActivityDialog.close();
  $('cg-creation-notice').replaceChildren();
  delete $('cg-creation-notice').dataset.activity;
 }
 currentAccount={...profile,name};planningUndo.account();
 if(switched){$('critical-search').value='';$('search').value='';cachedRows.clear();rowCacheOwner=null;catalogUpdated=0;clearObraRecords();compactActivityList=storeGet('dydem-lista:'+profile.id)!=='cards';compactOrder='end';compactDescending=false;timelineFiltered=false;agendaWeekOffset=0;configuredLinks=null;pinnedActivityId=null;viewScroll={activities:null,timeline:null,agenda:null};const savedView=storeGet(rubroViewKey());rubroView=['timeline','agenda'].includes(savedView)?savedView:'activities'}
 displayRubroView();
 $('add').hidden=!canAddActivity();$('save').hidden=!canEditAnyStep();document.body.classList.add('signed-in');document.body.classList.toggle('viewer-mode',!isAdmin()&&!isCustom());document.body.classList.toggle('custom-mode',isCustom());if(recoverMode)showRecoveryForm();else {$('access-gate').hidden=true;$('reset-container').hidden=true;}$('session-label').textContent='Conectado: '+currentAccount.name+' · '+roleLabel(currentAccount.role);$('manage-users').hidden=!isAdmin();$('user-management').hidden=true;$('category-switcher').hidden=false;renderCategoryPicker();render();}
async function loadAccount(){const {data:sessionData,error:sessionError}=await cloud.auth.getSession();if(sessionError)throw sessionError;const user=sessionData.session?.user;if(!user){await leaveAccount(false);return}const {data:profile,error}=await cloud.from('profiles').select('id,email,display_name,role,permissions,active').eq('id',user.id).single();if(error||!profile||!profile.active){await cloud.auth.signOut();throw Error('Esta cuenta no tiene acceso activo a DYDEM. Consulta a un administrador.')}
 // Register last login and resolve a missing display_name from the account.
 // The registered profile name always takes precedence over editable metadata.
 let loginName=profile.display_name;
 try{
  const registration=await cloud.rpc('dydem_register_login');
  if(registration.error)throw registration.error;
  if(registration.data?.display_name)loginName=registration.data.display_name;
 }catch(registrationError){
  console.warn('No se pudo registrar la fecha de acceso:',messageError(registrationError));
 }
 enterAccount({...profile,display_name:loginName||user.user_metadata?.display_name||profile.email});await loadCategories(true);
 {await reloadActivities(true);startRealtime()}
 if(isAdmin()&&!recoverMode)setTimeout(startup,150)}
async function leaveAccount(signout=true){cachedRows.clear();rowCacheOwner=null;catalogUpdated=0;if(refreshTimer){clearInterval(refreshTimer);refreshTimer=null}if(subscription&&cloud){await cloud.removeChannel(subscription);subscription=null}if(signout&&cloud)await cloud.auth.signOut();currentAccount=null;window.dismissActivitySheet?.();clearObraRecords();closeSiteDrawing();if($('obra-dialog').open)$('obra-dialog').close();planningUndo.account();configuredLinks=null;dependencyIndex.clear();timelineDateSelection=null;for(const id of ['plan-dialog','impact-dialog','diagram-picker','cg-rel-dialog','bn-dialog','new-activity-dialog'])if($(id)?.open)$(id).close();activityListFilter='all';$('search').value='';loadSequence++;activeCategory='';workCategories=[];categoryRecords=[];allActivityIndex.clear();criticalMode=false;displayedCriticalPlan=null;criticalActivities=[];criticalConfiguration.clear();criticalSelectedId=null;
 $('category-switcher').hidden=true;$('category-create-form').hidden=true;$('category-workspace').hidden=false;$('critical-path-panel').hidden=true;
 for(const entry of editFeedback.values())$('edit-note-'+entry.key)?.remove();
 editFeedback.clear();unconfirmedActivityWrites.clear();
 tasks=[];commentsByActivity.clear();pendingAttachmentIntents.clear();pendingFileRegistrations.clear();commentDrafts.clear();deadlineDrafts.clear();lastSynced.clear();revisions.clear();document.body.classList.remove('signed-in','viewer-mode','custom-mode');$('access-gate').hidden=false;$('user-management').hidden=true;
 if($('generated-invitation')){
  $('generated-invitation').hidden=true;
  $('generated-invitation-link').value='';
 }
 $('access-pass').value='';render();syncState('Sin sesión')}
function isDirty(){return tasks.some(t=>JSON.stringify(t)!==lastSynced.get(Number(t.id)))}
const commentReads=new Map();
function visibleCommentIds(){return [...new Set([...document.querySelectorAll('[data-comment-feed]')].filter(el=>!el.closest('[hidden]')).map(el=>Number(el.dataset.commentFeed)))]}
function loadVisibleComments(){reloadComments().catch(e=>syncState('Comentarios pendientes · '+messageError(e),true))}
async function reloadComments(ids=visibleCommentIds()){
 if(!isSignedIn()||!ids.length)return;
 const account=currentAccount,token=Symbol();
 ids.forEach(id=>commentReads.set(id,token));
 const next=new Map();
 for(let offset=0;;offset+=500){
  const {data,error}=await cloud.from('activity_comments').select('id,activity_id,body,created_at,author_id,author_name,thread,attachment_refs')
   .eq('project_id',WORKSPACE_ID).in('activity_id',ids).order('created_at').order('id').range(offset,offset+499);
  if(error)throw error;if(account!==currentAccount)return;
  for(const item of data){const key=(item.thread==='dudas'?'dudas':'notes')+':'+item.activity_id;
   if(!next.has(key))next.set(key,[]);next.get(key).push(item)}
  if(data.length<500)break;
 }
 for(const id of ids)if(commentReads.get(id)===token){
  for(const thread of ['notes','dudas']){
   const key=thread+':'+id,items=next.get(key)||[];commentsByActivity.set(key,items);
   for(const feed of document.querySelectorAll('[data-comment-feed="'+id+'"][data-comment-thread="'+thread+'"]')){
    const t=task(id)||allActivityIndex.get(id);if(!t)continue;
    feed.innerHTML=commentListHTML(t,thread);
    const count=feed.closest('.comments-section')?.querySelector('.comment-count');if(count)count.textContent=items.length;
   }
  }
 }
}
function displayCategoryRows(records){
 allActivityIndex=new Map(records.map(r=>[Number(r.id),migrate({...structuredClone(r.data),id:Number(r.id)})]));
 const data=records.filter(r=>(r.data.workCategory||'')===activeCategory);
 tasks=data.map(r=>allActivityIndex.get(Number(r.id)));
 if(!collapsePreferencesInitialized){if(storeGet(COLLAPSE_KEY)===null){records.forEach(r=>collapsedActivities.add(String(r.id)));persistCollapsed()}collapsePreferencesInitialized=true}
 lastSynced=new Map(tasks.map(t=>[t.id,JSON.stringify(t)]));revisions=new Map(data.map(r=>[Number(r.id),r.revision]));
}
async function reloadActivities(force=false){
 if(!isSignedIn())return;
 if((saveBusy||activeDateResize||isDirty()||editingBoardField())&&!force){refreshQueued=true;return}
 const token=++loadSequence;
 syncState('Actualizando…',false,true);
 const account=currentAccount,refreshCatalogs=force||Date.now()-catalogUpdated>60000;
 if(refreshCatalogs){
  await Promise.all([loadCategories(),loadResponsibleUsers().catch(err=>console.warn(messageError(err))),reconcileAttachmentIntents().catch(err=>console.warn(messageError(err)))]);
  if(token!==loadSequence||account!==currentAccount)return;
  catalogUpdated=Date.now();
 }
 if(token!==loadSequence)return;
 const records=[],useIndex=!force&&rowCacheOwner===account.id;
 for(let from=0;;from+=500){
  const {data,error}=await cloud.from('activities').select(useIndex?'id,revision':'id,data,revision').is('deleted_at',null).order('id').range(from,from+499);
  if(error)throw error;
  if(token!==loadSequence)return;
  records.push(...data);
  if(data.length<500)break;
 }
 if(useIndex){
  const changed=records.filter(r=>cachedRows.get(Number(r.id))?.revision!==r.revision).map(r=>r.id),updates=new Map();
  for(let i=0;i<changed.length;i+=80){
   const {data,error}=await cloud.from('activities').select('id,data,revision').in('id',changed.slice(i,i+80)).is('deleted_at',null);
   if(error)throw error;if(token!==loadSequence)return;
   data.forEach(r=>updates.set(Number(r.id),r));
  }
  for(let i=records.length-1;i>=0;i--){const row=records[i],id=Number(row.id);
   if(updates.has(id))records[i]=updates.get(id);else if(cachedRows.get(id)?.revision===row.revision)records[i]=cachedRows.get(id);else records.splice(i,1)}
 }
 const [linkResult,planChanged,orderChanged]=await Promise.all([cloud.rpc('dydem_activity_predecessor_links'),loadObraRecords(),criticalMode?ganttOrder.load():false]);
 if(token!==loadSequence||!isSignedIn())return;
 if(saveBusy||activeDateResize||(!force&&(isDirty()||editingBoardField()))){refreshQueued=true;return}
 if(criticalMode&&criticalActivities.length){
  const prior=new Map(criticalActivities.map(r=>[r.id,r.revision]));
  const nextLinks=linkResult.data||{};
  const configChanged=!linkResult.error&&JSON.stringify(Object.fromEntries([...criticalConfiguration].sort((a,b)=>a[0]-b[0]).map(([id,c])=>[id,[c.included,c.predecessors]])))!==JSON.stringify(Object.fromEntries(Object.entries(nextLinks).map(([id,c])=>[id,[c.included!==false,c.ids]])));
  if(configChanged)criticalConfiguration=new Map(Object.entries(nextLinks).map(([id,c])=>[Number(id),{included:c.included!==false,predecessors:c.ids}]));
  const changed=configChanged||prior.size!==records.length||records.some(r=>prior.get(Number(r.id))!==r.revision);
  if(changed||planChanged||orderChanged){criticalActivities=records.map(r=>({...r,id:Number(r.id)}));renderCriticalGantt()}
 }
 if(force){
  unconfirmedActivityWrites.clear();
  for(const [key,entry] of editFeedback)if(key.startsWith('field-')&&entry.state!=='saved')editFeedback.delete(key);
 }
 const today=activityFocus.todayISO(),links=linkResult.error?null:linkResult.data;
 const listChanged=force||refreshCatalogs||refreshQueued||rowCacheOwner!==account.id||lastListDay!==today||planChanged||
  records.length!==cachedRows.size||records.some(r=>cachedRows.get(Number(r.id))?.revision!==r.revision)||JSON.stringify(configuredLinks)!==JSON.stringify(links);
 configuredLinks=links;lastListDay=today;
 if(!listChanged){loadVisibleComments();syncState('Actualizado');return}
 cachedRows=new Map(records.map(r=>[Number(r.id),r]));rowCacheOwner=account.id;
 displayCategoryRows(records);render();loadVisibleComments();syncState('Actualizado');refreshQueued=false}
function scheduleCloudRefresh(){if(refreshDelay)clearTimeout(refreshDelay);refreshDelay=setTimeout(()=>{refreshDelay=null;reloadActivities().catch(e=>syncState('No se pudo sincronizar',true))},450)}
function startRealtime(){if(subscription){cloud.removeChannel(subscription);subscription=null}subscription=cloud.channel('dydem-obra-'+WORKSPACE_ID).on('postgres_changes',{event:'*',schema:'public',table:'activities',filter:`project_id=eq.${WORKSPACE_ID}`},()=>scheduleCloudRefresh()).on('postgres_changes',{event:'INSERT',schema:'public',table:'activity_comments',filter:`project_id=eq.${WORKSPACE_ID}`},()=>scheduleCloudRefresh()).on('postgres_changes',{event:'DELETE',schema:'public',table:'activity_comments'},()=>scheduleCloudRefresh()).subscribe();if(refreshTimer)clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(isSignedIn())planningUndo.refresh();if(isSignedIn())reloadActivities().catch(()=>syncState('Error de actualización',true))},15000)}
const editFeedback=new Map(),unconfirmedActivityWrites=new Map();
let autosaveRequest=null;
function setEditFeedback(key,id,place,state,text,retry=null){
 const entry={key,id:Number(id),place,state,text,retry};
 editFeedback.set(key,entry);paintEditFeedback(entry);
 return entry;
}
function paintEditFeedback(entry){
 let output=document.getElementById('edit-note-'+entry.key);
 const card=$('activity-'+entry.id);
 let anchor=null;
 if(entry.place==='timeline'||entry.place==='critical-gantt')anchor=$(entry.place);
 else if(entry.place==='proposal-date')anchor=active?.type==='proposal-date'&&Number(active.id)===entry.id?$('edited-proposal-date'):null;
 else if(entry.place==='proposal'){
  anchor=card?.querySelector('.proposal-next')||card?.querySelector('[data-proposal-history]')||card?.querySelector('.head');
 }else if(entry.place==='title'){
  anchor=card?.querySelector('.head');
 }else if(entry.place.startsWith('step-')){
  anchor=card?.querySelector('[data-step="'+entry.place.slice(5)+'"]')?.closest('label');
 }else{
  anchor=card?.querySelector('[data-field="'+entry.place+'"]');
 }
 if(entry.place==='timeline'&&!tasks.some(t=>Number(t.id)===entry.id))anchor=null;
 if(!anchor){output?.remove();return}
 if(!output){
  output=document.createElement('div');output.id='edit-note-'+entry.key;
  output.className='edit-save-note';output.setAttribute('role','status');
  if(entry.place==='timeline'||entry.place==='critical-gantt')anchor.before(output);
  else anchor.after(output);
 }
 const detail=entry.state+'|'+entry.text+'|'+Boolean(entry.retry);
 if(output.dataset.detail===detail)return;
 output.dataset.detail=detail;output.dataset.state=entry.state;output.textContent=entry.text;
 if(entry.state==='saved'){
  const undo=document.createElement('button');undo.type='button';undo.className='btn secondary edit-retry';undo.dataset.inlineUndo='';undo.dataset.sheetUndo='';undo.disabled=!planningUndo.available;undo.textContent='Deshacer';output.append(' ',undo);
 }
 if(entry.retry){
  const button=document.createElement('button');button.type='button';button.className='btn secondary edit-retry';
  button.dataset.retryEdit=entry.key;button.textContent='Reintentar';output.append(' ',button);
 }
}
function repaintEditFeedback(){for(const entry of editFeedback.values())paintEditFeedback(entry)}
document.addEventListener('click',event=>{
 const button=event.target.closest('button[data-retry-edit]');
 if(button&&!saveBusy)void editFeedback.get(button.dataset.retryEdit)?.retry?.();
});
function preserveNewerEdits(local,sent,saved){
 for(const key of new Set([...Object.keys(local),...Object.keys(sent),...Object.keys(saved)])){
  if(JSON.stringify(local[key])!==JSON.stringify(sent[key]))continue;
  if(Object.hasOwn(saved,key))local[key]=saved[key];else delete local[key];
 }
}
function save(){
 if(!canEditAnyStep())return Promise.resolve(false);
 savePending=true;
 if(autosaveRequest)return autosaveRequest;
 if(saveBusy)return Promise.resolve(false);
 autosaveRequest=flushActivityEdits().finally(()=>{autosaveRequest=null});
 return autosaveRequest;
}
async function reconcileActivityWrite(id,local,account){
 const attempted=unconfirmedActivityWrites.get(id);
 if(!attempted)return;
 const {data,error}=await cloud.from('activities').select('id,data,revision').eq('id',id).single();
 if(error)throw error;
 if(currentAccount!==account)return;
 const base=JSON.parse(lastSynced.get(id)),saved=migrate({...data.data,id});
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(const field of new Set([...Object.keys(local),...Object.keys(base)])){
  if(equal(local[field],base[field])||equal(saved[field],base[field])||equal(saved[field],attempted[field])||equal(saved[field],local[field]))continue;
  throw Error('Otra persona editó la misma actividad. Conserva una copia de tu cambio y actualiza los datos para revisarlo.');
 }
 preserveNewerEdits(local,base,saved);
 ++loadSequence;rememberRow({...data,id});revisions.set(id,data.revision);lastSynced.set(id,JSON.stringify(saved));unconfirmedActivityWrites.delete(id);
}
function confirmEditFeedback(edits){
 for(const entry of edits)if(editFeedback.get(entry.key)===entry)setEditFeedback(entry.key,entry.id,entry.place,'saved','Guardado');
}
async function flushActivityEdits(){
 const account=currentAccount;
 saveBusy=true;syncState('Guardando…',false,true);
 try{
  while(savePending){
   savePending=false;
   for(const local of tasks){
    const id=Number(local.id);
    const edits=[...editFeedback.values()].filter(x=>x.id===id&&x.key.startsWith('field-')&&x.state!=='saved');
    if(unconfirmedActivityWrites.has(id))await reconcileActivityWrite(id,local,account);
    if(currentAccount!==account)return false;
    const sent=JSON.stringify(local);
    if(sent===lastSynced.get(id)){confirmEditFeedback(edits);continue}
    const expected=revisions.get(id);
    if(expected===undefined)throw Error('Actividad sin versión de servidor: '+id);
    for(const x of edits){x.state='saving';x.text='Guardando…';x.retry=null;paintEditFeedback(x)}
    const snapshot=JSON.parse(sent);unconfirmedActivityWrites.set(id,snapshot);
    const {data,error}=await cloud.rpc(isAdmin()?'update_activity':'update_activity_custom',{p_id:id,p_expected_revision:expected,p_data:snapshot});
    if(currentAccount!==account)return false;
    if(error)throw error;
    ++loadSequence;unconfirmedActivityWrites.delete(id);
    const saved=migrate({...data.data,id});
    preserveNewerEdits(local,snapshot,saved);
    rememberRow({...data,id});revisions.set(id,data.revision);lastSynced.set(id,JSON.stringify(saved));
    confirmEditFeedback(edits);
   }
  }
  tasks=tasks.filter(t=>(t.workCategory||'')===activeCategory);
  syncState('Guardado');render();return true;
 }catch(error){
  if(currentAccount===account){
   savePending=false;syncState('Cambios pendientes de guardar',true);
   for(const x of editFeedback.values()){
    if(x.key.startsWith('field-')&&x.state!=='saved')setEditFeedback(x.key,x.id,x.place,'error','Pendiente · '+messageError(error),save);
   }
  }
  return false;
 }finally{
  saveBusy=false;
  if(currentAccount===account&&refreshQueued&&!isDirty())reloadActivities().catch(()=>syncState('Sincronización pendiente',true));
 }
}
$('invite-activation').addEventListener('submit',async e=>{
 e.preventDefault();
 const submit=$('invite-activation-submit'),feedback=$('invite-activation-feedback');
 if(!cloud||!inviteMode||!invitationLoaded)return;
 const name=$('invite-display-name').value.trim();
 const email=invitationEmail||$('invite-registration-email').value.trim().toLowerCase();
 const password=$('invite-activation-password').value;
 const confirmation=$('invite-activation-confirm').value;
 if(name.length<2||name.length>120){
  feedback.textContent='Elige un nombre de usuario de 2 a 120 caracteres.';return;
 }
 if(password.length<12||password.length>128||password!==confirmation){
  feedback.textContent='La contraseña debe tener entre 12 y 128 caracteres y coincidir en ambos campos.';return;
 }
 if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
  feedback.textContent='Escribe un correo electrónico válido.';return;
 }
 submit.disabled=true;feedback.textContent='Registrando tu cuenta…';
 try{
  if(emailInviteMode){
   const {data:{session}}=await cloud.auth.getSession();
   if(!session?.user?.id||session.user.email?.toLowerCase()!==email)
    throw Error('La sesión no corresponde al correo invitado.');
   const change=await cloud.auth.updateUser({password,data:{display_name:name}});
   if(change.error)throw change.error;
   const {data,error}=await cloud.rpc('dydem_complete_email_invitation',{p_display_name:name});
   if(error)throw error;
   if(!data?.ok)throw Error('El servidor no confirmó el registro.');
  }else{
   const {data,error}=await cloud.functions.invoke('register-invitation',{
    body:{action:'register',token:inviteToken,name,email,password}
   });
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error||!data?.ok)throw Error(data?.error||'El registro no fue autorizado.');
   const login=await cloud.auth.signInWithPassword({email,password});
   if(login.error)throw Error('Tu cuenta se creó correctamente. Inicia sesión manualmente con tu correo y contraseña: '+messageError(login.error));
  }
  inviteMode=false;inviteToken='';emailInviteMode=false;invitationLoaded=false;
  history.replaceState(null,'',location.pathname+location.search.replace(/[?&]registration=email\b/,''));
  $('invite-activation').reset();$('invite-activation').hidden=true;
  feedback.textContent='';
  await loadAccount();
  syncState('Registro completado. Bienvenido a DYDEM');
 }catch(err){
  feedback.textContent='No se pudo completar el registro: '+messageError(err);
 }finally{submit.disabled=false}
});
$('access-form').addEventListener('submit',async e=>{e.preventDefault();if(!cloud)return;const btn=$('access-submit');btn.disabled=true;$('access-error').textContent='';try{const {error}=await cloud.auth.signInWithPassword({email:$('access-user').value.trim(),password:$('access-pass').value});if(error)throw error;await loadAccount()}catch(err){$('access-error').textContent='No se pudo iniciar sesión: '+messageError(err)}finally{btn.disabled=false;$('access-pass').value=''}});
$('signout').onclick=()=>{if((isDirty()||saveBusy)&&!confirm('Hay cambios que aún no se han guardado. ¿Cerrar sesión y descartarlos?'))return;leaveAccount().catch(e=>alert(messageError(e)))};
$('reload-cloud').onclick=()=>{planningUndo.refresh();if((saveBusy||isDirty())&&!confirm('Hay cambios aún no confirmados. ¿Descartar los cambios locales y actualizar desde el servidor?'))return;reloadActivities(true).catch(e=>alert('Error: '+messageError(e)))};
function setRecoveryCodeMode(useCode){
 const token=$('otp-token');
 token.disabled=!useCode;token.required=useCode;
 if(!useCode)token.value='';
 $('otp-code-field').hidden=!useCode;
 $('verify-otp').textContent=useCode?'Verificar código':'Enviar correo de recuperación';
 $('use-recovery-code').textContent=useCode?'Solicitar un correo':'Ya tengo un código';
 $('use-recovery-code').setAttribute('aria-expanded',String(useCode));
}
$('recover-password').onclick=()=>{
 $('access-title').textContent='Recuperar contraseña';
 $('access-help').textContent='Solicita un correo para recuperar tu cuenta. Si ya recibiste un código, puedes ingresarlo aquí.';
 $('access-form').hidden=true;$('recover-password').hidden=true;
 $('reset-container').hidden=true;$('otp-container').hidden=false;
 $('access-error').textContent='';$('recovery-status').textContent='';
 $('otp-email').value=$('access-user').value.trim();
 setRecoveryCodeMode(false);$('otp-email').focus();
};
$('use-recovery-code').onclick=()=>{
 const useCode=$('otp-token').disabled;
 setRecoveryCodeMode(useCode);
 $('access-error').textContent='';$('recovery-status').textContent='';
 (useCode&&$('otp-email').value?$('otp-token'):$('otp-email')).focus();
};
$('back-to-login').onclick=()=>{
 $('access-user').value=$('otp-email').value;setRecoveryCodeMode(false);
 showLoginForm();$('access-user').focus();
};
$('otp-form').onsubmit=async e=>{
 e.preventDefault();if(!cloud||!e.currentTarget.reportValidity())return;
 const btn=$('verify-otp'),toggle=$('use-recovery-code'),back=$('back-to-login'),emailField=$('otp-email'),codeField=$('otp-token');
 if(btn.disabled)return;
 const verifying=!codeField.disabled,email=emailField.value.trim();
 btn.disabled=toggle.disabled=back.disabled=true;
 emailField.readOnly=codeField.readOnly=true;$('access-error').textContent='';
 $('recovery-status').textContent=verifying?'Verificando código…':'Solicitando correo…';
 try{
  if(verifying){
   const {error}=await cloud.auth.verifyOtp({email,token:codeField.value.trim(),type:'recovery'});
   if(error)throw error;
   codeField.value='';showRecoveryForm();$('reset-password').focus();
  }else{
   const {error}=await cloud.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
   if(error)throw error;
   storeSet(RECOVERY_PENDING_KEY,'1');
   $('recovery-status').textContent='Correo solicitado. Abre el enlace más reciente o elige «Ya tengo un código» si recibiste un código numérico.';
  }
 }catch(err){
  $('recovery-status').textContent='';
  $('access-error').textContent=(verifying?'No se pudo validar el código. ':'No se pudo enviar el correo. ')+messageError(err);
 }finally{btn.disabled=toggle.disabled=back.disabled=false;emailField.readOnly=codeField.readOnly=false}
};
$('reset-form').onsubmit=async e=>{
 e.preventDefault();if(!cloud)return;
 const password=$('reset-password').value;
 if(password.length<10){$('access-error').textContent='Utiliza al menos 10 caracteres.';return}
 const btn=$('set-new-password');btn.disabled=true;$('access-error').textContent='Actualizando contraseña…';
 try{
  const {data:{session},error:sessionError}=await cloud.auth.getSession();
  if(sessionError)throw sessionError;
  if(!session)throw Error('El enlace ya expiró o no se validó. Vuelve a solicitar la recuperación e ingresa desde el correo más reciente.');
  const {error}=await cloud.auth.updateUser({password});if(error)throw error;
  storeSet(RECOVERY_PENDING_KEY,'0');$('reset-password').value='';
  history.replaceState(null,'',location.pathname);
  const {error:signoutError}=await cloud.auth.signOut();
  if(signoutError)throw Error('Se cambió la contraseña, pero no se pudo cerrar la sesión automáticamente. Cierra sesión y vuelve a entrar.');
  await leaveAccount(false);
  showLoginForm('Contraseña actualizada correctamente. Inicia sesión con tu nueva contraseña.');
 }catch(error){$('access-error').textContent=messageError(error)}
 finally{btn.disabled=false}
};
$('change-password').onclick=()=>{
 if(!isSignedIn())return;
 showRecoveryForm();$('access-help').textContent='Sesión activa: introduce una nueva contraseña de al menos diez caracteres.';$('access-error').textContent='';
};
$('cancel-password').onclick=()=>{storeSet(RECOVERY_PENDING_KEY,'0');showLoginForm();};
async function showUsers(){
 if(!isAdmin())return;
 const {data,error}=await cloud.from('profiles').select('id,email,display_name,role,permissions,active,last_login_at,removed_at,invite_pending').is('removed_at',null).order('created_at',{ascending:true});
 if(error){$('user-error').textContent=messageError(error);return}
 $('user-list').innerHTML=(data||[]).map(a=>{
  const self=a.id===currentAccount.id, pending=!!a.invite_pending, p=a.permissions||emptyPermissions();
  const opts=['viewer','custom','admin'].map(r=>`<option value="${r}" ${r===a.role?'selected':''}>${roleLabel(r)}</option>`).join('');
  return `<div class="user-entry">
   <div class="user-summary"><b>${esc(a.display_name||a.email)}</b><span>${esc(a.email)} · ${roleLabel(a.role)} · ${pending?'Invitación pendiente':a.active?'Activo':'Desactivado'}</span><small>Último acceso: ${a.last_login_at?esc(new Date(a.last_login_at).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})):'Aún no registrado'}</small>${a.role==='custom'?`<small>${esc(permissionSummary(p))}</small>`:''}</div>
   <div class="user-actions"><button class="btn secondary" type="button"
   data-change-username="${esc(a.id)}" data-current-name="${esc(a.display_name||'')}">Editar nombre</button>
   ${self?'<span class="muted">(sesión actual)</span>':`${pending?
   `<button class="btn secondary" type="button" data-renew-copy-invite="${esc(a.id)}">Regenerar enlace</button>`:
   `<button class="btn secondary" type="button" data-toggle-user="${esc(a.id)}" data-active="${a.active?'true':'false'}">${a.active?'Desactivar':'Reactivar'}</button>`}
  <button class="btn secondary" type="button" data-configure-user="${esc(a.id)}">Configurar permisos</button><button class="btn danger user-remove-btn" type="button" data-remove-user="${esc(a.id)}" data-user-name="${esc(a.display_name||a.email)}">Remover usuario</button>`}</div>
   ${self?'':`<div class="user-permissions-editor" data-editor-user="${esc(a.id)}" hidden>
    <label>Tipo de permiso<select data-edit-role>${opts}</select></label>
    <fieldset class="permission-panel" data-edit-custom ${a.role==='custom'?'':'hidden'}><legend>Permitir modificar estas etapas</legend>${permissionChooser(a.id,p)}</fieldset>
    <div class="user-actions"><button class="btn" type="button" data-save-user-permissions="${esc(a.id)}">Guardar permisos</button><button class="btn secondary" type="button" data-cancel-user-permissions="${esc(a.id)}">Cancelar</button></div>
   </div>`}
  </div>`;
 }).join('');
}

/* Avisos diarios por correo: solo el administrador puede modificar la
   configuración y las exclusiones por usuario. Nunca devolver la API key. */
function renderReminderAdminSettings(data){
 if(!isAdmin()||!data)return;
 $('email-reminders-enabled').checked=!!data.enabled;
 $('email-reminders-from').value=data.sender||'';
 $('email-reminders-api-key').value='';
 const state=data.enabled
  ?'Recordatorios activados · Revisiones desde las 08:00 (Ciudad de México).'
  :data.configured
   ?'Recordatorios desactivados por el Administrador. Credencial guardada.'
   :'Recordatorios desactivados · Configura el remitente verificado y la clave de Resend.';
 $('email-reminders-status').textContent=state;
 const people=Array.isArray(data.recipients)?data.recipients:[];
 $('email-reminders-user-list').innerHTML=people.map(p=>
  `<div class="reminder-user-row"><span><strong>${esc(p.name||'Usuario')}</strong> · ${esc(p.email||'Sin correo')}
  ${p.active?'':' · Cuenta inactiva'}</span><label><input type="checkbox"
    data-email-reminder-user="${esc(p.id)}" ${p.enabled?'checked':''} ${p.active?'':'disabled'}>
    Enviar recordatorios</label></div>`).join('')||'<p class="muted">Sin usuarios registrados.</p>';
}
async function showReminderAdminSettings(){
 if(!isAdmin())return;
 $('email-reminders-status').textContent='Consultando la configuración de correo…';
 const {data,error}=await cloud.rpc('dydem_reminder_admin_settings');
 if(error){
  $('email-reminders-status').textContent='No se pudo cargar la configuración: '+messageError(error);
  return;
 }
 renderReminderAdminSettings(data);
}
$('email-reminders-form').onsubmit=async event=>{
 event.preventDefault();
 if(!isAdmin())return;
 const submit=$('email-reminders-save'),feedback=$('email-reminders-feedback');
 const enabled=$('email-reminders-enabled').checked;
 const sender=$('email-reminders-from').value.trim();
 const key=$('email-reminders-api-key').value.trim();
 submit.disabled=true;feedback.textContent='Guardando ajustes de notificaciones…';
 try{
  const {data,error}=await cloud.rpc('dydem_set_reminder_config',{
   p_enabled:enabled,p_from_address:sender||null,p_resend_api_key:key||null
  });
  if(error)throw error;
  renderReminderAdminSettings(data);
  feedback.textContent=data.enabled
   ?'Recordatorios activados. Cada responsable recibirá como máximo un resumen al día.'
   :'Recordatorios desactivados para todo el equipo.';
 }catch(err){
  feedback.textContent='No se pudo guardar: '+messageError(err);
 }finally{submit.disabled=false}
};
$('email-reminders-user-list').addEventListener('change',async event=>{
 const toggle=event.target.closest('input[data-email-reminder-user]');
 if(!toggle||!isAdmin())return;
 const newState=toggle.checked;
 toggle.disabled=true;
 const feedback=$('email-reminders-feedback');
 try{
  const {error}=await cloud.rpc('dydem_set_user_reminders',{
   p_user_id:toggle.dataset.emailReminderUser,p_enabled:newState
  });
  if(error)throw error;
  feedback.textContent='Preferencia de correo del usuario actualizada.';
  await showReminderAdminSettings();
 }catch(err){
  toggle.checked=!newState;
  toggle.disabled=false;
  feedback.textContent='No se pudo cambiar el permiso de correo: '+messageError(err);
 }
});
$('manage-users').onclick=()=>{if(!isAdmin())return;$('user-management').hidden=!$('user-management').hidden;if(!$('user-management').hidden){showUsers();void showReminderAdminSettings()}};
function displayGeneratedInvitation(data){
 if(!isAdmin()||!data?.link)throw Error('El servidor no entregó un enlace verificable.');
 $('generated-invitation-link').value=data.link;
 const recipient=data.email?'dirigido a '+data.email:'general (el invitado indicará su correo)';
 const expiry=data.expires_at
   ?' · válido hasta '+new Date(data.expires_at).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})
   :' · caduca según la configuración de Supabase Auth';
 $('generated-invitation-expiry').textContent=
  'Enlace '+recipient+expiry+'. Se utiliza una sola vez. No requiere código adicional.';
 $('generated-invitation').hidden=false;
}
async function copyGeneratedCredential(inputId,buttonId,label){
 if(!isAdmin())return;
 const input=$(inputId),button=$(buttonId);
 if(!input?.value)return;
 try{
  await navigator.clipboard.writeText(input.value);
  button.textContent=label+' copiado';
 }catch(err){
  input.focus();input.select();
  $('user-error').textContent='Selecciona el texto resaltado y copia con Ctrl+C.';
 }
}
$('copy-generated-invitation-link').onclick=()=>copyGeneratedCredential('generated-invitation-link','copy-generated-invitation-link','Enlace');
$('new-method').onchange=()=>{
 const method=$('new-method').value,temporary=method==='temporary',link=method==='copy-link';
 $('user-create').querySelector('button[type="submit"]').textContent=link?'Generar enlace de registro':
  temporary?'Crear cuenta con contraseña temporal':'Enviar invitación por correo';
 $('new-method-hint').textContent=link?'Deja el correo vacío para generar un enlace general o indica el correo de la persona invitada.':
  temporary?'DYDEM mostrará una contraseña temporal para compartir directamente con la persona.':
  'La persona recibirá una invitación para elegir su nombre y contraseña.';
 $('new-user-label').textContent=link?'Correo del invitado (opcional)':'Correo electrónico';
 $('new-user').required=!link;
 $('new-name-field').hidden=!temporary;
 $('new-name').disabled=!temporary;$('new-name').required=temporary;
};
$('user-create').onsubmit=async e=>{
 e.preventDefault();if(!isAdmin())return;
 const btn=e.submitter||$('user-create').querySelector('button[type="submit"]');
 const temporary=$('new-method').value==='temporary';
 const copiedLink=$('new-method').value==='copy-link';
 const role=$('new-role').value;const permissions=role==='custom'?readPermissions($('new-custom-permissions')):emptyPermissions();
 btn.disabled=true;
 $('temporary-access').hidden=true;
 $('temporary-password').value='';
 $('generated-invitation').hidden=true;
 $('generated-invitation-link').value='';
  $('copy-generated-invitation-link').textContent='Copiar enlace';
  $('user-error').textContent=copiedLink?'Generando enlace exclusivo…':temporary?'Creando cuenta…':'Enviando invitación…';
 try{
  const {data,error}=await cloud.functions.invoke('manage-users',{
   body:{action:copiedLink?'create-copy-link':temporary?'create-password-user':'invite',
     email:$('new-user').value.trim(),name:temporary?$('new-name').value.trim():'',role,permissions}
  });
  if(error)throw Error(await edgeErrorMessage(error));
  if(data?.error)throw Error(data.error);
  if(copiedLink){
   displayGeneratedInvitation(data);
   $('user-error').textContent='Enlace de registro creado. Cópialo y compártelo; el invitado elegirá su nombre y contraseña.';
  }else if(temporary){
   if(!data?.temporaryPassword)throw Error('La cuenta fue creada, pero la contraseña temporal no se recibió. Consulta el administrador de Supabase.');
   $('temporary-password').value=data.temporaryPassword;
   $('temporary-access').hidden=false;
   $('user-error').textContent='Cuenta creada. Copia la contraseña temporal y compártela por un canal privado; no se enviará por correo.';
  }else{
   $('user-error').textContent='Invitación enviada. La persona deberá aceptar el correo y establecer su contraseña.';
  }
  $('user-create').reset();$('new-custom-permissions').hidden=true;$('new-method').onchange();
  await showUsers();
 }catch(err){
  $('user-error').textContent='No se pudo '+(copiedLink?'generar el enlace':temporary?'crear el acceso':'enviar la invitación')+': '+messageError(err);
 }finally{btn.disabled=false}
};
$('copy-temporary-password').onclick=async()=>{
 const input=$('temporary-password');if(!input.value)return;
 try{
  await navigator.clipboard.writeText(input.value);
  $('copy-temporary-password').textContent='Copiada';
 }catch(err){
  input.select();
  $('user-error').textContent='Selecciona la contraseña temporal y cópiala con Ctrl+C.';
 }
};
$('new-custom-permissions').insertAdjacentHTML('beforeend',permissionChooser('new',emptyPermissions()));
$('new-role').onchange=()=>{$('new-custom-permissions').hidden=$('new-role').value!=='custom'};
$('new-method').onchange();
$('user-list').addEventListener('change',e=>{
 const sel=e.target.closest('select[data-edit-role]');
 if(sel){const edit=sel.closest('[data-editor-user]');edit.querySelector('[data-edit-custom]').hidden=sel.value!=='custom'}
});
$('user-list').onclick=async e=>{
 const toggle=e.target.closest('[data-toggle-user]');
 const renew=e.target.closest('button[data-renew-copy-invite]');
 const rename=e.target.closest('button[data-change-username]');
 const remove=e.target.closest('button[data-remove-user]');
 const config=e.target.closest('[data-configure-user]');
 const cancel=e.target.closest('[data-cancel-user-permissions]');
 const submit=e.target.closest('[data-save-user-permissions]');
 if(!isAdmin())return;
 if(rename){
  const newName=prompt('Nombre que se mostrará en DYDEM:',
    rename.dataset.currentName||'');
  if(newName===null)return;
  const display=newName.trim();
  if(display.length<2||display.length>120){
   $('user-error').textContent='El nombre debe tener entre 2 y 120 caracteres.';return;
  }
  rename.disabled=true;
  try{
   const {data,error}=await cloud.functions.invoke('manage-users',{
    body:{action:'set-display-name',user_id:rename.dataset.changeUsername,display_name:display}
   });
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error||!data?.ok)throw Error(data?.error||'No fue posible guardar el nombre.');
   if(rename.dataset.changeUsername===currentAccount.id){
    currentAccount.name=display;currentAccount.display_name=display;
    $('session-label').textContent='Conectado: '+display+' · '+roleLabel(currentAccount.role);
   }
   $('user-error').textContent='Nombre de usuario actualizado.';
   await showUsers();
   await loadResponsibleUsers();render();
  }catch(err){
   $('user-error').textContent='No se pudo modificar el nombre: '+messageError(err);
   rename.disabled=false;
  }
  return;
 }
 if(renew){
  if(!confirm('¿Generar un enlace nuevo de un solo uso para esta invitación pendiente? No hará falta código adicional.'))return;
  renew.disabled=true;
  $('user-error').textContent='Generando nueva invitación…';
  try{
   const {data,error}=await cloud.functions.invoke('manage-users',{
    body:{action:'renew-copy-link',user_id:renew.dataset.renewCopyInvite}
   });
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error)throw Error(data.error);
   displayGeneratedInvitation(data);
   $('user-error').textContent='Nuevo enlace generado. Copia y comparte únicamente el enlace de registro.';
   await showUsers();
  }catch(err){
   $('user-error').textContent='No se pudo regenerar el enlace: '+messageError(err);
   renew.disabled=false;
  }
  return;
 }
 if(remove){
  const id=remove.dataset.removeUser,name=remove.dataset.userName||'este usuario';
  if(id===currentAccount.id)return;
  const warning='¿Eliminar definitivamente la cuenta de '+name+'?\n\n'
    +'Se borrará su identidad de Supabase Auth y el correo quedará libre para crear una cuenta NUEVA.\n'
    +'El usuario perderá sus contraseñas, sesiones y permisos anteriores.\n'
    +'Se conservarán sus comentarios y registros históricos sin vincularlos a la nueva cuenta.\n'
    +'Si tiene confirmaciones pendientes, primero deberás reasignarlas.\n\n'
    +'¿Confirmar la eliminación?';
  if(!confirm(warning))return;
  remove.disabled=true;
  $('user-error').textContent='Removiendo usuario…';
  try{
   const {data,error}=await cloud.functions.invoke('manage-users',{
    body:{action:'remove-user',user_id:id}
   });
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error)throw Error(data.error);
   if(!data?.ok||!data?.deleted_from_auth||!data?.email_released)
    throw Error('No se verificó la liberación del correo en Supabase.');
   $('user-error').textContent='Cuenta eliminada de Supabase. El correo puede recibir una invitación como usuario completamente nuevo. Se conservó el historial de obra.';
   await showUsers();
   try{await showReminderAdminSettings()}catch(e){console.warn(messageError(e))}
   try{await loadResponsibleUsers();render()}catch(e){console.warn(messageError(e))}
  }catch(err){
   $('user-error').textContent='No se pudo remover al usuario: '+messageError(err);
   remove.disabled=false;
  }
  return;
 }
 if(config){const box=$('user-list').querySelector('[data-editor-user="'+config.dataset.configureUser+'"]');if(box)box.hidden=!box.hidden;return}
 if(cancel){const box=$('user-list').querySelector('[data-editor-user="'+cancel.dataset.cancelUserPermissions+'"]');if(box)box.hidden=true;return}
 if(submit){
  const id=submit.dataset.saveUserPermissions,box=$('user-list').querySelector('[data-editor-user="'+id+'"]');
  if(!box)return;
  const role=box.querySelector('[data-edit-role]').value;
  const permissions=role==='custom'?readPermissions(box.querySelector('[data-edit-custom]')):emptyPermissions();
  if(!confirm('¿Guardar los permisos de este usuario? Los cambios se aplicarán al actualizar su sesión.'))return;
  submit.disabled=true;$('user-error').textContent='Guardando permisos…';
  try{
   const {data,error}=await cloud.functions.invoke('manage-users',{body:{action:'set-permissions',user_id:id,role,permissions}});
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error)throw Error(data.error);
   $('user-error').textContent='Permisos actualizados correctamente.';
   await showUsers();
  }catch(err){$('user-error').textContent='No se pudieron guardar los permisos: '+messageError(err)}
  finally{submit.disabled=false}
  return;
 }
 if(toggle){
  const activate=toggle.dataset.active!=='true';
  if(!confirm((activate?'¿Reactivar':'¿Desactivar')+' el acceso de este usuario?'))return;
  toggle.disabled=true;
  try{
   const {data,error}=await cloud.functions.invoke('manage-users',{body:{action:'set-active',user_id:toggle.dataset.toggleUser,active:activate}});
   if(error)throw Error(await edgeErrorMessage(error));
   if(data?.error)throw Error(data.error);
   await showUsers()
  }catch(err){$('user-error').textContent=messageError(err)}
  finally{toggle.disabled=false}
 }
};
async function initializeOnline(){
 const cfg=connectionConfig();if(!cfg){showSetupError();return}
 cloud=window.supabase.createClient(cfg.url,cfg.anonKey,{global:{fetch:planningUndo.fetch},auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
 // Only administrator-issued one-time invites use the #invite= fragment.
 // Do not auto-redeem on page load (chat previews must not consume links).
 if(inviteMode)showInvitationForm();
 else if(recoverMode)showRecoveryForm();
 cloud.auth.onAuthStateChange((event)=>{
  if(event==='PASSWORD_RECOVERY'){
   showRecoveryForm();$('access-error').textContent='Enlace validado. Escribe tu nueva contraseña.';
  }
  if(event==='SIGNED_IN'&&recoverMode)showRecoveryForm();
  if(event==='SIGNED_OUT'&&currentAccount)void leaveAccount(false);
 });
 try{
  if(inviteMode){
   await prepareInvitationForm();
   syncState(invitationLoaded?'Completa tu registro por invitación':'Enlace de invitación no disponible',!invitationLoaded);
   return;
  }
  await loadAccount();
  if(recoverMode){
   const {data:{session}}=await cloud.auth.getSession();
   showRecoveryForm();
   $('access-error').textContent=session?'Enlace validado. Ahora establece tu nueva contraseña.':'No se pudo validar el enlace. Si expiró, vuelve al inicio y solicita uno nuevo.';
  }
  syncState('Conectado');
 }catch(e){$('access-error').textContent=messageError(e);syncState('Error de acceso',true)}
}
const task=id=>tasks.find(t=>t.id===Number(id))||allActivityIndex.get(Number(id));

// Nombres visibles y aprobaciones vinculadas a cuentas reales de DYDEM.
const approvalStageKey=i=>({1:'review',2:'authorization',4:'verification'})[Number(i)]||null;
function stagePeople(t,i){
 const key=approvalStageKey(i);
 return key&&Array.isArray(t.responsibles?.[key])?t.responsibles[key]:[];
}
function approvedPeople(t,i){
 const key=approvalStageKey(i);
 return key&&Array.isArray(t.approvals?.[key])?t.approvals[key]:[];
}
function responsibleName(id){
 const u=availableResponsibles.find(p=>p.id===id);
 return u?.display_name||'Usuario no disponible ('+String(id).slice(0,8)+')';
}
async function loadResponsibleUsers(){
 if(!isSignedIn())return;
 const {data,error}=await cloud.rpc('list_dydem_responsibles');
 if(error)throw error;
 availableResponsibles=Array.isArray(data)?data.map(p=>({id:String(p.id),display_name:String(p.display_name||'Usuario')})):[];
}
function canApproveStage(t,i){
 return isSignedIn()&&approvalStageKey(i)!==null&&
  (stagePeople(t,i).includes(currentAccount?.id)||(isAdmin()&&i!==2&&stagePeople(t,i).length===0));
}
function canAddReviewFile(t){return !!t&&isSignedIn()&&(isAdmin()||
 (!!t.steps?.[0]&&!t.steps?.[1]&&(stagePeople(t,1).includes(currentAccount.id)||canAddDocument())))}
function canRemoveReviewFile(t){return !!t&&isSignedIn()&&(isAdmin()||
 (!!t.steps?.[0]&&!t.steps?.[1]&&(stagePeople(t,1).includes(currentAccount.id)||canDeleteDocument())))}
function canManageReviewFiles(t){return canAddReviewFile(t)||canRemoveReviewFile(t)}
function reviewFilesSection(t){
 return `<div class="review-files-panel"><b>Archivos para Revisión (opcionales)</b>
 <div class="review-files-list">${viewerReviewLinks(t)}</div>
 ${canManageReviewFiles(t)?`<button type="button" class="btn secondary" data-review-files="${t.id}" data-id="${t.id}">Gestionar archivos de Revisión</button>`:''}
 ${t.steps[1]&&!isAdmin()?'<small class="muted">Revisión finalizada. Archivos de solo lectura.</small>':''}</div>`;
}
function isApprovalReady(t,i){
 return i===1?!!t.steps?.[0]:i===2?!!t.steps?.[1]:i===4?!!t.steps?.[2]&&!!t.steps?.[3]:false;
}
function pendingMyApprovalStages(t){
 if(!isSignedIn())return [];
 return [1,2,4].filter(i=>!t.steps?.[i]&&isApprovalReady(t,i)&&
  stagePeople(t,i).includes(currentAccount.id)&&
  !approvedPeople(t,i).includes(currentAccount.id));
}
function needsMyApproval(t){return pendingMyApprovalStages(t).length>0}

const activityStageLabel=i=>({2:'Autorización',6:'Finalización'})[i]||names[i];
function activityNextAction(t){
 if(activityFocus.finished(t))return {stage:6,text:'Actividad finalizada',mine:false};
 const mine=pendingMyApprovalStages(t);
 if(mine.length)return {stage:mine[0],text:'Requiere tu confirmación en '+activityStageLabel(mine[0]),mine:true};
 const stage=activityFocus.stage(t);
 let text='';
 if(approvalStageKey(stage)!==null){
  const people=stagePeople(t,stage),approved=new Set(approvedPeople(t,stage));
  const pending=people.filter(id=>!approved.has(id));
  if(!people.length)text=stage===2?'Asignar responsables de Autorización · Administrador':'Aprobación de '+activityStageLabel(stage)+' · Administrador';
  else if(pending.length){
   const display=pending.slice(0,2).map(responsibleName).join(', ');
   text='Esperando a '+display+(pending.length>2?' y '+(pending.length-2)+' más':'')+' · '+activityStageLabel(stage);
  }else text='Revisar cierre de '+activityStageLabel(stage)+' · Administrador';
 }else if(stage===0)text=(requiredDates(t)?'Confirmar propuesta':'Completar fechas de la propuesta')+' · Administrador';
 else if(stage===3)text=(activityFocus.workDone(t)?'Confirmar fin de obra':'Actualizar avance de obra')+' · Administrador';
 else if(stage===5)text='Completar archivos de Evidencia · Administrador o usuario con permiso';
 else text=(t.completedDate?'Confirmar finalización':'Registrar fecha de finalización')+' · Administrador o usuario con permiso';
 return {stage,text,mine:false};
}
function sheetStageAction(t,stage){
 if(approvalStageKey(stage)){
  const label=activityStageLabel(stage).toLowerCase();
  if(isApprovalReady(t,stage)&&!t.steps[stage]&&canApproveStage(t,stage)&&!approvedPeople(t,stage).includes(currentAccount?.id))
   return {action:'vote',label:'Confirmar '+label};
  if(isAdmin()&&!stagePeople(t,stage).length)return {action:'assign',label:'Asignar responsable'};
  return {action:'inspect',label:'Ver '+label};
 }
 if(stage===0&&isAdmin())return requiredDates(t)&&!t.steps[0]?{action:'confirm',label:'Confirmar propuesta'}:{action:'dates',label:requiredDates(t)?'Editar fechas':'Completar fechas'};
 if(stage===3&&isAdmin())return {action:'progress',label:'Actualizar avance'};
 if(stage===5&&canAddDocument())return {action:'evidence',label:'Subir evidencia'};
 if(stage===6&&canEditStep(6)&&!t.steps[6])return {action:'finish',label:'Registrar finalización'};
 return {action:'inspect',label:'Ver '+activityStageLabel(stage).toLowerCase()};
}
function activityFocusHTML(t){
 const next=activityNextAction(t),finished=activityFocus.finished(t),closure=activityFocus.closure(t),late=activityFocus.deadline(t).canAppend;
 const end=activityFocus.validDate(t.end)?t.end.split('-').reverse().join('/'):'Sin fecha';
 const ready=readinessText(t);
 const badge=finished?'Finalizada':closure?'Cierre pendiente':activityFocus.deadline(t).waiting?'En espera de predecesora':late?'Plazo vigente vencido':'';
 return `<div class="activity-focus ${next.mine?'activity-focus-mine':''}">
  <div class="activity-focus-meta"><span>Obra: <b>${activityFocus.progress(t)}%</b></span><span>${finished?'Estado':'Etapa'}: <b>${esc(finished?'Finalizada':activityStageLabel(activityFocus.stage(t)))}</b></span></div>
  ${ready?'<div class="planning-ready">'+esc(ready)+'</div>':''}<div class="activity-focus-dates"><span>Fin original: ${esc(end)}</span>${deadlineNote(t,true)}${badge?`<span class="activity-focus-badge ${late?'is-overdue':closure?'is-closure':'is-finished'}">${esc(badge)}</span>`:''}</div>
  ${!finished?`<div class="activity-next-action"><p>${esc(next.text)}</p><button type="button" class="btn secondary activity-open-stage" data-open-activity-stage="${next.stage}" data-id="${t.id}" aria-label="${esc(sheetStageAction(t,next.stage).label)} · ${esc(t.annex||t.title)}">${esc(sheetStageAction(t,next.stage).label)}</button></div>`:''}
 </div>`;
}
function activityMatchesFilter(t,today=activityFocus.todayISO()){
 return activityFocus.matchesFilter(t,activityListFilter,{today,pendingApproval:needsMyApproval(t)});
}
function renderActivityFilters(visibleCount,filtered){
 const today=activityFocus.todayISO();
 for(const [key,label] of Object.entries(activityFocus.filters)){
  const button=$('activity-filter-'+key);
  if(!button)continue;
  const count=tasks.filter(t=>activityFocus.matchesFilter(t,key,{today,pendingApproval:needsMyApproval(t)})).length;
  button.setAttribute('aria-pressed',String(activityListFilter===key));
  button.querySelector('[data-filter-count]').textContent=String(count);
  button.setAttribute('aria-label',label+': '+count+(count===1?' actividad':' actividades'));
 }
 const summary=$('activity-filter-summary');
 if(summary)summary.textContent=`Mostrando ${visibleCount} de ${tasks.length} actividades · ${activityFocus.filters[activityListFilter]}`+(visibleCount?'':'. No hay coincidencias.');
 $('activity-filters-clear').hidden=!filtered;
 $('calendar-filter').hidden=!filtered;
}
function openActivityStage(id,stage){
 if(!isSignedIn()||!task(id)||!Number.isInteger(stage)||stage<0||stage>6)return;
 if(collapsedActivities.delete(String(id)))persistCollapsed();
 render();
 const article=$('activity-'+id);
 if(!article)return;
 const outer=article.querySelector('details.viewer-stages');
 if(outer){outer.open=true;sectionOpen.set('stages:'+id,true)}
 const target=article.querySelector('[data-focus-stage="'+stage+'"]');
 if(!target)return;
 const detail=target.querySelector('details[data-stage-index]');
 if(detail){
  article.querySelectorAll('details[data-stage-index]').forEach(other=>{other.open=other===detail});
  openStageByActivity.set(String(id),stage);
 }
 target.tabIndex=-1;
 target.focus({preventScroll:true});
 target.scrollIntoView({behavior:'smooth',block:'center',inline:'nearest'});
 highlightActivity(id);
 history.replaceState(null,'','#activity-'+encodeURIComponent(String(id)));
}

function approvalStageSummary(t,i,editable=false){
 const responsible=stagePeople(t,i),approved=new Set(approvedPeople(t,i));
 const confirmed=responsible.filter(id=>approved.has(id));
 const pending=responsible.filter(id=>!approved.has(id));
 const namesList=(ids,empty)=>ids.length?
  `<ul class="approval-compact-names">${ids.map(id=>`<li>${esc(responsibleName(id))}</li>`).join('')}</ul>`:
  `<span class="approval-compact-empty">${empty}</span>`;
 const myVote=canApproveStage(t,i),manual=isAdmin()&&i!==2&&responsible.length===0;
 const prevReady=isApprovalReady(t,i);
 const mine=manual?!!t.manualApprovals?.[approvalStageKey(i)]:approved.has(currentAccount?.id);
 const locked=!!t.steps[i]&&!isAdmin();
 const vote=myVote?`<label class="approval-vote"><input type="checkbox" data-vote-stage="${i}" data-id="${t.id}" ${mine?'checked':''} ${(!prevReady&&!mine)||locked?'disabled':''}>
 <span>${manual?(mine?'Aprobación administrativa registrada':'Aprobar etapa como Administrador'):locked?'Etapa finalizada · confirmación bloqueada':mine?'He aprobado esta etapa':'Confirmar mi aprobación'}</span></label>`:'';
 const config=isAdmin()?`<button type="button" class="btn secondary approval-config" data-edit="${i}" data-id="${t.id}">Asignar responsables</button>`:'';
 return `<div class="approval-compact">
  <div class="approval-compact-line"><b>Pendientes:</b>${namesList(pending,responsible.length?'Ninguno':i===2?'Asignación obligatoria: selecciona al menos un responsable':'Sin responsables asignados')}</div>
  <div class="approval-compact-line"><b>Confirmaron:</b>${namesList(confirmed,'Ninguno')}</div>
  ${manual&&mine?'<small class="muted">Confirmada por el Administrador (sin responsables).</small>':''}
  ${vote||config?`<div class="approval-compact-actions">${vote}${config}</div>`:''}
 </div>`;
}
async function applyApprovalResponse(data){
 if(!data?.data||!Number.isInteger(Number(data.revision)))throw Error('El servidor no confirmó la aprobación');
 const id=Number(data.id||data.data.id),next=migrate({...data.data,id});
 const index=tasks.findIndex(t=>Number(t.id)===id);
 if(index>=0)tasks[index]=next;
 allActivityIndex.set(id,next);
 revisions.set(id,Number(data.revision));lastSynced.set(id,JSON.stringify(next));
 render();
}
function evidencePct(t){return Math.max(0,Math.min(100,Number(t.evidenceProgress)||0))}
function status(t){return t.steps[6]?'Terminado':Number(t.progress)>0?'En proceso':'Por empezar'}
function isBuilt(t){return !t.steps[6]&&t.steps[3]===true}
function selectOptions(self,selected,all=false){return '<option value="">Ninguna</option>'+[...allActivityIndex.values()].filter(t=>t.id!==self&&(all||String(t.id)===String(selected))).map(t=>`<option value="${t.id}" ${String(selected)===String(t.id)?'selected':''}>${esc(activityFocus.shortAnnex(t))} · ${esc(t.title.slice(0,65))} · ${esc(t.workCategory||'Sin rubro')}</option>`).join('')}

function commitmentText(due,today=activityFocus.todayISO()){
 if(!due.revised)return '';
 const latest=due.proposals.at(-1);
 const delta=Math.round((Date.parse(latest.date)-Date.parse(today))/86400000);
 const unit=n=>Math.abs(n)+' día'+(Math.abs(n)===1?'':'s');
 const timing=due.actual||!due.overdue?'':delta===0?' · vence hoy':delta>0?' · vence en '+unit(delta):' · venció hace '+unit(delta);
 return 'Propuesta '+latest.number+(due.overdue?' vigente':'')+' · '+activityFocus.periodText(latest)+timing;
}
function dependencyReferenceNote(t){
 const ref=activityFocus.referenceFor(t);
 if(ref?.provisionalFinish)return 'Fin provisional para las sucesoras · Hoy, '+shortDate(activityFocus.todayISO());
 return ref?.projected?'Fechas previstas por dependencia · '+shortDate(cgISO(ref.from))+' – '+shortDate(cgISO(ref.to)):'';
}
function deadlineNote(t,latestOnly=false){
 const due=activityFocus.deadline(t),dates=latestOnly?[]:due.proposals.slice(0,-1),reference=dependencyReferenceNote(t);
 return dates.map(p=>`<small>Propuesta ${p.number} · ${esc(activityFocus.periodText(p))}</small>`).join('')+
  (reference?'<small>'+esc(reference)+'</small>':'')+
  (due.revised?'<small class="ux-commitment">'+esc(commitmentText(due))+'</small>':'')+delayNote(due);
}
function delayNote(due){
 return due.days?`<small class="deadline-note">${due.days} día${due.days===1?'':'s'} desde el fin original${due.actual?' al terminar':''}</small>`:'';
}
function proposalBandHTML(parts,range,renderPart){
 return parts.filter(part=>part.kind!=='current').map(part=>{
  const rect=range(part.start,part.end);
  return rect?renderPart(part,rect):'';
 }).join('');
}
function proposalMarkers(proposals,css,left){
 const byDate=new Map();
 for(const p of proposals){
  if(p.number<2)continue;
  if(!byDate.has(p.date))byDate.set(p.date,[]);
  byDate.get(p.date).push(p);
 }
 return Array.from(byDate.values(),group=>{
  const first=group[0],label=group.map(p=>'Propuesta '+p.number+' · '+activityFocus.periodText(p)).join(' / ');
  const sameDay=group.length>1;
  const numbers=sameDay?group.map(p=>`<span data-proposal="${p.number}" title="Propuesta ${p.number} · ${activityFocus.periodText(p)}">${p.number}</span>`).join(' / '):first.number;
  return `<span class="${css}" style="left:${left(first)}" ${sameDay?'':'data-proposal="'+first.number+'"'} title="${label}" aria-label="${label}">${numbers}</span>`;
 }).join('');
}
const proposalKey=due=>[due.originalStart,due.original,...due.proposals.flatMap(p=>[p.start||'',p.date])].join(',');
function editOriginalButton(t){
 return isAdmin()?`<button type="button" class="btn secondary" data-open-unified="${t.id}" data-quick-tab="original">Editar propuesta original</button>`:'';
}
function proposalHistory(t,due){
 if(!isAdmin()||!due.proposals.length)return '';
 const rows=due.proposals.map(p=>`<li>
  <span><strong>Propuesta ${p.number}</strong>${p.number===due.proposals.length+1?(activityFocus.workDone(t)||activityFocus.finished(t)||due.actual?' · Última registrada':' · Vigente'):''} ${activityFocus.periodText(p)}</span>
  <div><button type="button" class="btn secondary" data-proposal-action="edit" data-number="${p.number}" aria-label="Editar propuesta ${p.number}">Editar</button>
  <button type="button" class="btn secondary proposal-remove" data-proposal-action="remove" data-number="${p.number}" aria-label="Eliminar propuesta ${p.number}">Eliminar</button></div></li>`).join('');
 return `<section class="proposal-history" data-proposal-history="${t.id}" data-dates="${proposalKey(due)}">
  <h4>Propuestas por retraso</h4><ul><li><span><strong>Propuesta 1 · Original</strong> ${activityFocus.periodText(activityFocus.periods(due)[0])}</span>${editOriginalButton(t)}</li>${rows}</ul>${due.proposals.length>1?'<button type="button" class="btn secondary proposal-remove" data-proposal-action="clear">Eliminar todas las propuestas por retraso</button>':''}</section>`;
}
function proposalDateInputs(start,date,previous,minimum='',free=false){
 const min=free?'':activityFocus.firstProposalDate();
 if(free)minimum='';
 const earliest=(v)=>v&&v<min?v:min;
 return `<div class="row"><div class="field"><label>Inicio propuesto<input type="date" name="proposalStart" min="${[minimum,earliest(previous?.start)].sort().at(-1)}" value="${start||''}" ${previous&&!previous.start?'':'required'}></label></div>
 <div class="field"><label>Fin propuesto<input type="date" name="proposal" min="${earliest(previous?.date)}" value="${date||''}" required></label></div></div>`;
}
function proposalHistoryClick(event){
 const button=event.target.closest('button[data-proposal-action]');
 if(!button||!isAdmin())return;
 const box=button.closest('[data-proposal-history]'),id=Number(box.dataset.proposalHistory);
 const record=resizeRecord(id,!!box.closest('#critical-config-panel'));
 if(!record)return;
 const due=activityFocus.deadline(record.data);
 if(box.dataset.dates!==proposalKey(due)){alert('Las propuestas cambiaron. Revisa las fechas actualizadas.');return}
 const action=button.dataset.proposalAction,n=Number(button.dataset.number),dates=[...due.proposals];
 if(action!=='clear'&&(!Number.isInteger(n)||n<2||n>dates.length+1))return;
 const ref=record.data.annex||String(id);
 if(action==='edit'){
  modal('Editar propuesta '+n+' · '+ref,'Ajusta el intervalo de esta propuesta.',
   proposalDateInputs(dates[n-2].start,dates[n-2].date,dates[n-2],fsMinimum(record.data),freeDateEditing('critical-gantt')),
   {type:'proposal-date',id,number:n,gantt:!!box.closest('#critical-config-panel'),history:box.dataset.dates});
  $('modal-form').querySelector('[name=proposalStart]').focus();return;
 }
 if(saveBusy){syncState('Espera a que termine el guardado actual.');return}
 if(action==='clear'){
  if(!confirm('¿Eliminar las '+dates.length+' propuestas por retraso de '+ref+'? Se conservará la fecha original.'))return;
  dates.length=0;
 }else if(action==='remove'){
  const message='¿Eliminar la propuesta '+n+' ('+activityFocus.periodText(dates[n-2])+') de '+ref+'?';
  if(!confirm(message+(n<dates.length+1?' Las siguientes se renumerarán.':'')))return;
  dates.splice(n-2,1);
 }else return;
 return persistScheduleFields(record,activityFocus.historyFields(dates,record.data),action==='clear'?'Propuestas por retraso eliminadas':'Propuesta '+n+' eliminada',box.closest('#critical-config-panel')?'critical-gantt':'proposal');
}
async function saveEditedProposal(action,start,date){
 if(!isAdmin())return false;
 if(saveBusy)throw Error('Espera a que termine el guardado actual.');
 const record=resizeRecord(action.id,action.gantt);
 if(!record)throw Error('La actividad ya no está disponible.');
 const due=activityFocus.deadline(record.data),dates=[...due.proposals];
 const i=action.number-2;
 const attempt=start+','+date;
 if(dates[i]?.date===date&&(dates[i].start||'')===start&&(action.history===proposalKey(due)||action.attempt===attempt))return true;
 if(action.history!==proposalKey(due))throw Error('Las propuestas cambiaron. Cierra y vuelve a abrir la que deseas editar.');
 const free=action.gantt&&freeDateEditing('critical-gantt');
 const period={start,date,...(free?{free:true}:{})},error=activityFocus.validatePeriod(period,dates[i],free?'':undefined)||(!free&&fsStartError(record.data,start||record.data.start));if(error)throw Error(error);
 action.attempt=attempt;dates[i]=period;
 return persistScheduleFields(record,activityFocus.historyFields(dates,record.data),'Propuesta '+action.number+' actualizada','proposal-date');
}
function revisedEndField(t){
 const due=activityFocus.deadline(t);
 if(!isAdmin())return deadlineNote(t);
 const history=proposalHistory(t,due)+delayNote(due);
 if(!due.canAppend)return history;
 const limit=fsStartLimit(t),min=fsMinimum(t,activityFocus.firstProposalDate());
 const number=due.proposals.length+2,draft=deadlineDrafts.get(t.id);
 return history+`<div class="field proposal-next"><strong>Nueva propuesta ${number}</strong><small>${esc(fsStartHint(limit))}</small>
  <div><label>Inicio propuesto<input type="date" id="revised-start-${t.id}" data-deadline-for="${t.id}" data-previous="${due.current}" min="${min}" value="${esc(draft?.previous===due.current?(draft.start??min):min)}" required></label><label>Fin propuesto<input type="date" id="revised-end-${t.id}" data-deadline-for="${t.id}" data-previous="${due.current}" min="${min}" value="${esc(draft?.previous===due.current?(draft.date||''):'')}" required></label>
  <button type="button" class="btn secondary" data-append-deadline data-id="${t.id}">Añadir propuesta ${number}</button></div></div>`;
}
async function appendDeadline(t){
 if(!canEditStep(0))return;
 const input=$('revised-end-'+t.id),startInput=$('revised-start-'+t.id);
 if(!input||!startInput.reportValidity()||!input.reportValidity())return;
 const due=activityFocus.deadline(t),date=input.value;
 if(!due.canAppend||input.dataset.previous!==due.current||!activityFocus.validDate(date)||date<activityFocus.firstProposalDate()){
  alert('Comprueba el plazo vigente y selecciona una fecha a partir de hoy.');render();return;
 }
 if(saveBusy){syncState('Guardando cambios. Vuelve a pulsar Añadir propuesta al terminar.');return}
 const id=Number(t.id),snapshot=JSON.parse(lastSynced.get(id));
 if(activityFocus.deadline(snapshot).current!==due.current){alert('Guarda la fecha vigente antes de añadir otra propuesta.');return}
 const period={start:startInput.value,date},error=activityFocus.validatePeriod(period)||fsStartError(t,period.start);
 if(error){alert(error);return}
 const fields=activityFocus.historyFields([...due.proposals,period]);
 await persistScheduleFields({id,data:snapshot,revision:revisions.get(id)},fields,'Propuesta '+(due.proposals.length+2)+' guardada');
}
async function persistScheduleFields(record,fields,success,place='proposal',onError=null){
 if(saveBusy||!canEditStep(0)){
  onError?.(saveBusy?'Hay otro cambio guardándose. Espera un momento.':'Tu cuenta requiere permiso para editar las fechas.');
  return;
 }
 const {id}=record,account=currentAccount;
 const key='schedule-'+place+(place==='timeline'||place==='critical-gantt'?'':'-'+id);
 const ref=activityFocus.shortAnnex(record.data);
 const note=(state,text,retry)=>setEditFeedback(key,id,place,state,'Actividad '+ref+' · '+text,retry);
 note('saving','Guardando fechas…');
 saveBusy=true;syncState('Guardando fechas…',false,true);
 try{
  const {data,error}=await cloud.rpc('update_activity',{p_id:id,p_expected_revision:record.revision,p_data:{...record.data,...fields}});
  if(error)throw error;
  if(currentAccount!==account)return;
  ++loadSequence; // Discard any activity list fetched before this write.
  const saved=migrate({...data.data,id}),local=task(id);
  // Preserve unrelated unsaved edits while accepting the server's new revision.
  const previous=lastSynced.has(id)?JSON.parse(lastSynced.get(id)):null;
  if(local)for(const key of new Set([...Object.keys(saved),...Object.keys(fields)])){
   if(previous&&JSON.stringify(local[key])!==JSON.stringify(previous[key]))continue;
   if(Object.hasOwn(saved,key))local[key]=saved[key];else delete local[key];
  }
  if(previous){revisions.set(id,data.revision);lastSynced.set(id,JSON.stringify(saved))}
  const row=criticalActivities.find(r=>r.id===id);
  if(row){row.data=data.data;row.revision=data.revision}
  deadlineDrafts.delete(id);syncState(success);note('saved',success);refreshQueued=true;return true;
 }catch(error){
  if(currentAccount===account){
   const reason=messageError(error);
   onError?.(/failed to fetch|networkerror|load failed/i.test(reason)?'Se perdió la comunicación con el servidor. Actualiza la actividad para comprobar si se guardaron las fechas.':reason);
   syncState('No se pudieron confirmar las fechas',true);
   const retry=async()=>{
    if(saveBusy||!canEditStep(0)||currentAccount!==account)return;
    note('saving','Verificando las fechas…');
    let latest;
    try{
     const result=await cloud.from('activities').select('id,data,revision').eq('id',id).single();
     if(result.error)throw result.error;
     latest={id,revision:result.data.revision,data:migrate({...result.data.data,id})};
    }catch(err){if(currentAccount===account)note('error','Fechas pendientes · '+messageError(err),retry);return}
    if(currentAccount!==account)return;
    const keys=['start','end','revisedEnd','additionalEnds','proposalStarts'];
    if(Object.keys(fields).every(k=>JSON.stringify(latest.data[k])===JSON.stringify(fields[k]))){note('saved',success);scheduleCloudRefresh();return}
    if(fields.fieldPlan)keys.push('fieldPlan');
    if(Object.hasOwn(fields,'freeProposalDates'))keys.push('freeProposalDates');
    if(keys.some(k=>JSON.stringify(latest.data[k])!==JSON.stringify(record.data[k]))){
     note('error','Otra persona modificó las fechas. Revisa el plazo vigente antes de ajustarlo.');return;
    }
    await persistScheduleFields(latest,fields,success,place);
   };
   note('error','Fechas pendientes · '+messageError(error),place==='proposal-date'?null:retry);
   if(place==='proposal-date'){
    const submit=$('modal-form').querySelector('button[type="submit"]');if(submit)submit.textContent='Reintentar';
   }
   refreshQueued=true;
  }
 }finally{
  saveBusy=false;
  if(currentAccount===account){
   render();if(criticalMode)renderCriticalGantt();
   if(savePending||isDirty())await save();
   else if(refreshQueued)await reloadActivities().catch(()=>syncState('Sincronización pendiente',true));
  }
 }
}
function timelineData(items=tasks,plan=null){
 const valid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')&&!isNaN(Date.parse(x+'T00:00:00Z'));
 const day=x=>Math.round(Date.parse(x+'T00:00:00Z')/86400000);
 const wi=weekInfo(),today=activityFocus.todayISO(),values=items.flatMap(t=>{
  const due=activityFocus.deadline(t,today);
  const node=plan?.byId.get(Number(t.id));
  const edges=node?[node.forecastStart,node.forecastEnd,node.target,...(planShowBaseline()?[node.baseline?.start,node.baseline?.end]:[])].filter(Number.isFinite).map(cgISO):[];
  const ref=node?.reference??activityFocus.referenceFor(t,today);
  return [t.start,t.end,...(ref?.projected?[cgISO(ref.from),cgISO(ref.to)]:[]),...due.proposals.flatMap(p=>[p.start,p.date]),t.workCompletedDate,due.until,...edges];
 }).filter(valid).concat([wi.start,wi.end,today]).map(day);
 let lo=Math.min(...values),hi=Math.max(...values);
 lo-=(new Date(lo*86400000).getUTCDay()+6)%7;
 hi+=6-(new Date(hi*86400000).getUTCDay()+6)%7;
 return {valid,day,lo,hi,total:hi-lo+1};
}
function statusDot(t){const st=status(t);const verified=t.steps[4]===true;const color=verified?'#8747db':st==='Terminado'?'#18a566':st==='En proceso'?'#f2c230':'#e34848';const label=verified?'Verificación aprobada':st;return `<span class="activity-status-dot" style="background:${color}" title="${label}" aria-label="Estado: ${label}"></span>`}

function commentsFor(id,thread='notes'){return commentsByActivity.get((thread==='dudas'?'dudas':'notes')+':'+Number(id))||[]}
function displayCommentTime(value){
 const date=new Date(value);
 return isNaN(date.getTime())?'':date.toLocaleString('es-MX',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
}
function commentListHTML(t,thread='notes'){
 const comments=commentsFor(t.id,thread);
 if(!comments.length)return `<div class="comment-empty">${thread==='dudas'?'Todavía no hay dudas.':'Todavía no hay notas.'}</div>`;
 return `<div class="comment-list">${comments.map(c=>{
  const refs=thread==='dudas'&&Array.isArray(c.attachment_refs)?c.attachment_refs:[];
  const files=refs.map(id=>{
   const file=(t.reviewAttachments||[]).find(a=>a.id===id);
   return file?attachmentActions(t,file):`<span class="comment-file-unavailable">Archivo retirado (${esc(String(id).slice(0,8))})</span>`;
  }).join('');
  return `<article class="comment-item"><span class="comment-avatar" aria-hidden="true">👤</span><div class="comment-bubble"><div class="comment-meta"><b>${esc(c.author_name||'Usuario')}</b><time>${esc(displayCommentTime(c.created_at))}</time>${isAdmin()?`<button type="button" class="comment-delete" data-delete-comment="${Number(c.id)}" data-comment-activity="${Number(t.id)}" data-comment-thread="${thread}" aria-label="Eliminar ${thread==='dudas'?'duda':'nota'}" title="Eliminar este mensaje">Eliminar</button>`:""}</div><div class="comment-text">${esc(c.body)}</div>${files?`<div class="comment-referenced-files"><b>Archivos de Revisión referenciados:</b><div>${files}</div></div>`:''}</div></article>`;
 }).join('')}</div>`;
}
function sectionIsOpen(id,name){return sectionOpen.get(name+':'+id)!==false}
// Visible only when the activity is expanded. Uses the exact same delegated
// event handler as clicking its title or annex; no duplicate navigation logic.
function activityCardHeader(t,collapsed){
 const annex=activityFocus.shortAnnex(t,listMixedYears);
 return `<div class="head"><span class="number" title="${esc(activityFocus.annexHint(t))}">${esc(annex)}</span>
  <div class="activity-heading"><h3>${statusDot(t)}<span class="activity-name-text">${esc(t.title)}</span></h3>
  <button type="button" class="obra-card-btn sheet-card-button" data-open-unified="${t.id}">Ficha</button> <button type="button" class="activity-show-timeline" data-jump-timeline="${t.id}" aria-label="Ver en cronograma · ${esc(annex)} · ${esc(t.title)}">Ver en cronograma</button> <button type="button" class="obra-card-btn" data-obra="field" data-id="${t.id}">Planificación y campo</button>${openIssues(t).length?'<button type="button" class="obra-card-btn" data-obra="issues" data-id="'+t.id+'">'+openIssues(t).length+' bloqueo(s)</button>':''}</div>
  <button type="button" class="btn collapse-btn" data-collapse="${t.id}" aria-expanded="${!collapsed}" aria-label="${collapsed?'Expandir':'Minimizar'} actividad ${esc(annex)}" title="Minimizar o expandir actividad">${collapsed?'+':'−'}</button></div>`;
}
function threadSection(t,thread='notes'){
 const doubts=thread==='dudas',name=doubts?'Dudas':'Notas',kind=doubts?'dudas':'comments';
 const open=sectionIsOpen(t.id,kind)?' open':'';
 const key=thread+':'+Number(t.id);
 const closed=doubts&&!!t.steps[1]&&!isAdmin();
 const files=Array.isArray(t.reviewAttachments)?t.reviewAttachments:[];
 const chosen=new Set(commentFileRefsDrafts.get(key)||[]);
 const picker=doubts&&files.length?`<label class="comment-files-label" for="comment-files-${t.id}">Referenciar archivos de Revisión (opcional)</label>
  <select class="comment-files-select" id="comment-files-${t.id}" data-comment-refs="${t.id}" data-comment-thread="dudas" multiple size="${Math.min(5,Math.max(2,files.length))}">
   ${files.map(a=>`<option value="${esc(a.id)}" ${chosen.has(a.id)?'selected':''}>${esc(a.name)}</option>`).join('')}
  </select><small class="comment-files-help">Selecciona uno o varios archivos (Ctrl+clic). Las referencias aparecerán como archivos que se pueden abrir desde la Duda.</small>`: '';
 const composer=canPostComment()&&!closed?`<form class="comment-form" data-comment-form="${t.id}" data-comment-thread="${thread}"><label class="comment-input-label" for="comment-input-${thread}-${t.id}">${doubts?'Escribe una duda':'Añade una nota'}</label><div class="comment-compose"><textarea id="comment-input-${thread}-${t.id}" data-comment-input="${t.id}" data-comment-thread="${thread}" maxlength="2000" rows="2" placeholder="${doubts?'Escribe una duda para el equipo':'Añade una nota'}" required>${esc(commentDrafts.get(key)||'')}</textarea><button type="submit" class="btn comment-submit" aria-label="Publicar ${doubts?'duda':'nota'} de la actividad ${esc(t.annex)}" title="Publicar ${doubts?'duda':'nota'}">↑</button></div>${picker}<span class="comment-feedback" data-comment-feedback="${t.id}" role="status"></span></form>`:
  `<p class="comment-readonly-note">${closed?'Revisión finalizada. Las Dudas permanecen visibles, pero solo el Administrador puede publicar mensajes nuevos.':`Puedes leer ${doubts?'las dudas':'las notas'}, pero no publicar mensajes con tus permisos actuales.`}</p>`;
 return `<details class="viewer-section comments-section ${doubts?'dudas-section':''}" data-activity-section="${t.id}" data-section-kind="${kind}"${open}><summary>${name} <span class="comment-count">${commentsFor(t.id,thread).length}</span></summary><div class="viewer-section-inner">${composer}<div data-comment-feed="${t.id}" data-comment-thread="${thread}">${commentListHTML(t,thread)}</div></div></details>`;
}
function commentsSection(t){return threadSection(t,'notes')}
function dudasSection(t){return threadSection(t,'dudas')}
function viewerLinkedActivity(value){
 if(!value)return 'Ninguna';
 const linked=task(value);
 return linked?activityRef(linked):'Actividad no disponible';
}

// Límite actual comprobado del bucket en Supabase: 50 MiB. Aumentarlo requiere configuración del plan.
const CURRENT_STORAGE_LIMIT_BYTES=50*1024*1024;
const attachmentAssets=new Map();
let attachmentPreviewSequence=0,attachmentPreviewOpener=null;
let attachmentUploadBusy=false;
const attachmentPreviewUrls=new Set();
function revokeAttachmentPreviewUrls(){
 for(const url of attachmentPreviewUrls)URL.revokeObjectURL(url);
 attachmentPreviewUrls.clear();
}
function attachmentSize(n){return n>1024*1024?(n/(1024*1024)).toFixed(1)+' MB':n>1024?(n/1024).toFixed(0)+' KB':(n||0)+' bytes'}
function attachmentActions(t,a){
 const kind=attachmentFileKind(a);
 const types={
  image:{icon:'🖼️',label:'Imagen'},
  heic:{icon:'📷',label:'Imagen HEIC o HEIF'},
  pdf:{icon:'📕',label:'Documento PDF'},
  video:{icon:'🎞️',label:'Video'},
  audio:{icon:'🎵',label:'Audio'},
  text:{icon:'📝',label:'Documento de texto'},
  unsupported:{icon:'📎',label:'Archivo adjunto'}
 };
 const type=types[kind]||types.unsupported;
 return `<button type="button" class="attachment-file attachment-file-${kind}" data-preview="${esc(a.id)}" data-id="${t.id}" aria-label="Abrir ${esc(type.label)}: ${esc(a.name)}" title="Abrir archivo: ${esc(a.name)}"><span class="attachment-file-icon" aria-hidden="true">${type.icon}</span><span class="attachment-file-name">${esc(a.name)}</span></button>`;
}
function attachmentFileKind(meta){
 const name=String(meta?.name||'').toLowerCase(),type=String(meta?.type||'').toLowerCase();
 if(/\.hei[cf]$/.test(name)||/^image\/hei[cf](?:-sequence)?$/.test(type))return 'heic';
 if(type.startsWith('image/')||/\.(png|jpe?g|gif|webp|bmp|avif|svg)$/.test(name))return 'image';
 if(type==='application/pdf'||/\.pdf$/.test(name))return 'pdf';
 if(type.startsWith('video/')||/\.(mp4|mov|webm|m4v|ogg|ogv)$/.test(name))return 'video';
 if(type.startsWith('audio/')||/\.(mp3|m4a|wav|opus|flac)$/.test(name))return 'audio';
 if((type.startsWith('text/')||/\.(txt|csv|md|log|json|xml)$/.test(name))&&(!meta.size||meta.size<=1024*1024))return 'text';
 return 'unsupported';
}
function ensureCloudFile(meta){
 if(!isSignedIn())throw Error('Inicia sesión para acceder a los archivos');
 if(!meta?.path)throw Error('Este anexo no está disponible en la nube. Solicita que se vuelva a cargar el original.');
 if(!meta.path.startsWith(WORKSPACE_ID+'/'))throw Error('La referencia del archivo no pertenece a esta obra');
}
async function signedAttachmentUrl(meta){
 ensureCloudFile(meta);
 const {data,error}=await cloud.storage.from('activity-attachments').createSignedUrl(meta.path,600);
 if(error||!data?.signedUrl)throw error||Error('No se pudo generar el acceso temporal al archivo');
 return data.signedUrl;
}
function loadAttachmentLibrary(name,src){
 if(window[name])return Promise.resolve(window[name]);
 if(attachmentAssets.has(name))return attachmentAssets.get(name);
 const loader=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=src;script.async=true;
  script.onload=()=>window[name]?resolve(window[name]):reject(Error('El visor no está disponible'));
  script.onerror=()=>reject(Error('No se pudo cargar el componente de vista previa. Puedes descargar el archivo.'));
  document.head.appendChild(script);
 });
 attachmentAssets.set(name,loader);
 loader.catch(()=>attachmentAssets.delete(name));
 return loader;
}
function closeAttachmentPreview(){
 attachmentPreviewSequence++;
 const box=$('attachment-preview');
 if(!box)return;
 box.querySelectorAll('video,audio').forEach(el=>{try{el.pause();el.removeAttribute('src');el.load()}catch(_){}});
 $('attachment-preview-body').replaceChildren();
 revokeAttachmentPreviewUrls();
 box.hidden=true;if(box.parentElement===$('activity-sheet'))document.body.append(box);
 if(attachmentPreviewOpener?.isConnected)attachmentPreviewOpener.focus({preventScroll:true});
 attachmentPreviewOpener=null;
}
async function previewAttachment(t,meta){
 if(!t||!meta)return;
 const request=++attachmentPreviewSequence;
 const modal=$('attachment-preview'),body=$('attachment-preview-body'),note=$('attachment-preview-note');
 if(modal.hidden)attachmentPreviewOpener=document.activeElement;
 if($('activity-sheet')?.open)$('activity-sheet').append(modal);
 modal.hidden=false;modal.querySelector('.modal-box').scrollTop=0;
 $('attachment-preview-close').focus({preventScroll:true});
 $('attachment-preview-title').textContent=meta.name||'Archivo adjunto';
 $('attachment-preview-download').dataset.download=meta.id;
 $('attachment-preview-download').dataset.id=String(t.id);
 body.replaceChildren();
 revokeAttachmentPreviewUrls();
 note.textContent='Cargando vista previa…';
 const showFailure=()=>{if(request!==attachmentPreviewSequence)return;body.replaceChildren();const p=document.createElement('p');p.className='preview-unavailable';p.textContent='No se puede abrir una vista previa de este archivo. Puedes descargarlo.';body.appendChild(p);note.textContent='Vista previa no disponible.'};
 const kind=attachmentFileKind(meta);
 if(kind==='unsupported'){showFailure();return}
 try{
  const url=await signedAttachmentUrl(meta);
  if(request!==attachmentPreviewSequence)return;
  if(kind==='image'){
   const img=document.createElement('img');img.className='preview-image';img.alt='Vista previa de '+meta.name;
   img.onerror=showFailure;img.src=url;body.appendChild(img);
   note.textContent='Imagen original. Archivo disponible para descargar.';
  }else if(kind==='heic'){
   // Safari puede mostrar HEIC de manera nativa. Otros navegadores necesitan
   // convertir una copia temporal a JPEG; la descarga conserva el HEIC original.
   const img=document.createElement('img');img.className='preview-image';img.alt='Vista previa de '+meta.name;
   let attemptedConversion=false;
   img.onload=()=>{
    if(request!==attachmentPreviewSequence)return;
    note.textContent=attemptedConversion?
     'Vista previa convertida a JPEG. Al descargar se conserva el HEIC/HEIF original.':
     'Imagen HEIC/HEIF. Puedes descargar el archivo original.';
   };
   img.onerror=async()=>{
    if(request!==attachmentPreviewSequence)return;
    if(attemptedConversion){showFailure();return}
    attemptedConversion=true;
    note.textContent='Preparando vista previa HEIC/HEIF…';
    try{
     const converter=await loadAttachmentLibrary('heic2any','https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js');
     if(request!==attachmentPreviewSequence)return;
     const original=await getFile(meta);
     if(request!==attachmentPreviewSequence)return;
     const converted=await converter({blob:original,toType:'image/jpeg',quality:0.85});
     if(request!==attachmentPreviewSequence)return;
     const image=Array.isArray(converted)?converted[0]:converted;
     if(!(image instanceof Blob))throw Error('No se pudo interpretar la imagen HEIC');
     const convertedURL=URL.createObjectURL(image);
     if(request!==attachmentPreviewSequence){URL.revokeObjectURL(convertedURL);return}
     attachmentPreviewUrls.add(convertedURL);
     img.src=convertedURL;
    }catch(error){
     if(request!==attachmentPreviewSequence)return;
     showFailure();
     note.textContent='No se puede abrir el HEIC/HEIF en este dispositivo: '+messageError(error)+'. Puedes descargar el original.';
    }
   };
   body.appendChild(img);
   img.src=url;
   note.textContent='Abriendo imagen HEIC/HEIF…';
  }else if(kind==='pdf'){
   const lib=await loadAttachmentLibrary('pdfjsLib','https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js');
   if(request!==attachmentPreviewSequence)return;
   lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
   const pdf=await lib.getDocument({url,rangeChunkSize:131072}).promise;
   try{
    if(request!==attachmentPreviewSequence)return;
    const page=await pdf.getPage(1),base=page.getViewport({scale:1});
    const scale=Math.min(1.75,Math.max(.35,850/base.width));
    const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
    const ratio=Math.min(window.devicePixelRatio||1,1.5);
    canvas.width=Math.round(viewport.width*ratio);canvas.height=Math.round(viewport.height*ratio);
    canvas.style.width=Math.round(viewport.width)+'px';canvas.style.height=Math.round(viewport.height)+'px';
    canvas.className='preview-pdf-canvas';
    await page.render({canvasContext:canvas.getContext('2d'),viewport,transform:ratio!==1?[ratio,0,0,ratio,0,0]:null}).promise;
    if(request===attachmentPreviewSequence){body.replaceChildren(canvas);note.textContent='Primera página del PDF. Descarga el archivo para consultar todas las páginas.'}
   }finally{await pdf.destroy()}
  }else if(kind==='video'){
   const video=document.createElement('video');
   video.controls=true;video.playsInline=true;video.preload='metadata';
   video.className='preview-video';video.src=url;
   video.onseeking=()=>{if(video.currentTime>30)video.currentTime=30};
   video.ontimeupdate=()=>{if(video.currentTime>=30){video.pause();video.currentTime=30;note.textContent='Vista previa finalizada (30 segundos). Descarga el video para verlo completo.'}};
   video.onplay=()=>{if(video.currentTime>=30)video.currentTime=0};
   video.onerror=showFailure;
   body.appendChild(video);
   note.textContent='Video: reproducción limitada a los primeros 30 segundos.';
  }else if(kind==='audio'){
   const audio=document.createElement('audio');audio.controls=true;audio.preload='metadata';audio.src=url;audio.onerror=showFailure;body.appendChild(audio);
   note.textContent='Audio disponible para escuchar o descargar.';
  }else if(kind==='text'){
   const file=await getFile(meta);
   if(request!==attachmentPreviewSequence)return;
   if(file.size>1024*1024){showFailure();return}
   const pre=document.createElement('pre');pre.className='preview-text';pre.textContent=(await file.text()).slice(0,25000);body.appendChild(pre);
   note.textContent='Vista previa de texto (primeros 25,000 caracteres).';
  }
 }catch(err){if(request!==attachmentPreviewSequence)return;showFailure();note.textContent='No se puede abrir la vista previa: '+messageError(err)}
}
function viewerAttachmentLinks(t){
 const saved=t.attachments.map(a=>attachmentActions(t,a)).join(' ');
 const pending=pendingForActivity(t.id).map(a=>`<span class="pending-attachment-label" title="Se verificará automáticamente al recuperar la conexión">⏳ ${esc(a.file_name)} (pendiente)</span>`).join(' ');
 return (saved+' '+pending).trim()||'<span class="muted">Sin anexos adjuntos</span>';
}

function viewerReviewLinks(t){
 const saved=(Array.isArray(t.reviewAttachments)?t.reviewAttachments:[]).map(a=>attachmentActions(t,a)).join(' ');
 const pending=pendingForActivity(t.id,'review').map(a=>
  `<span class="pending-attachment-label">⏳ ${esc(a.file_name)} (pendiente)</span>`).join(' ');
 return (saved+' '+pending).trim()||'<span class="muted">Sin archivos para Revisión</span>';
}
function viewerCard(t){
 const state=status(t),stateClass=state==='Por empezar'?'status-pending':state==='Terminado'?'status-finished':'status-active';
 const collapsed=collapsedActivities.has(String(t.id));
 const stageOpen=sectionIsOpen(t.id,'stages')?' open':'';
 const progress=Math.max(0,Math.min(100,Number(t.progress)||0));

 const phase=`<details class="viewer-section viewer-stages" data-activity-section="${t.id}" data-section-kind="stages"${stageOpen}><summary>7 etapas · consulta</summary><div class="viewer-section-inner"><div class="viewer-step" data-focus-stage="0"><b>1. Propuesta:</b><span>${esc(t.start||'Sin fecha')} – ${esc(t.end||'Sin fecha')}${deadlineNote(t)}<small>Puede empezar cuando termine: ${esc(viewerLinkedActivity(t.after))}</small><small>Al terminar, permite iniciar: ${esc(viewerLinkedActivity(t.before))}</small></span></div><div class="viewer-step proposal-view"><b>Descripción (opcional):</b><span class="proposal-description-text">${esc(t.proposalDescription||'Sin descripción')}</span></div><div class="viewer-step review-with-dudas" data-focus-stage="1"><b>2. Revisión:</b><div class="viewer-approval-value">${approvalStageSummary(t,1)}</div><div class="review-dudas-wide">${reviewFilesSection(t)}${dudasSection(t)}</div></div><div class="viewer-step" data-focus-stage="2"><b>3. Autorizado:</b><div class="viewer-approval-value">${approvalStageSummary(t,2)}</div></div><div class="viewer-step" data-focus-stage="3"><b>4. Avance de Obra:</b><span>${progress}%<small>Fin real de obra: ${esc(t.workCompletedDate||'Sin fecha')}</small></span></div><div class="viewer-progress"><div style="width:${progress}%"></div></div><div class="viewer-step" data-focus-stage="4"><b>5. Verificación:</b><div class="viewer-approval-value">${approvalStageSummary(t,4)}</div></div><div class="viewer-step" data-focus-stage="5"><b>6. Evidencia (obligatoria):</b><span><strong>Progreso de Evidencia: ${evidencePct(t)}%</strong><small>${t.steps[5]?'Archivos requeridos: completos':'Archivos requeridos: pendientes'}</small>${viewerAttachmentLinks(t)}</span></div><div class="viewer-progress"><div style="width:${evidencePct(t)}%"></div></div><div class="viewer-step" data-focus-stage="6"><b>7. Finalizado:</b><span>${t.steps[6]?esc(t.completedDate||'Sí'):'Pendiente'}</span></div></div></details>`;
 return `<article class="task task-viewer ${stateClass} ${isBuilt(t)?'status-built':''} ${needsMyApproval(t)?'needs-my-approval':''} ${collapsed?'is-collapsed':''}" id="activity-${t.id}">${activityCardHeader(t,collapsed)}${activityFocusHTML(t)}${collapsed?'':`<div class="task-details"><div class="muted viewer-subheading">Rubro: ${esc(t.workCategory||"Sin rubro asignado")} · Anexo ${esc(t.annex)} · Semana de alta: ${esc(t.weekStart)} al ${esc(t.weekEnd)}</div>${phase}${commentsSection(t)}</div>`}</article>`;
}
function calendarPeriods(due,day){
 return activityFocus.periods(due).map(p=>({...p,startDay:p.start?day(p.start):null,day:day(p.date)}));
}
function timelineHTML(){
 const source=calendarItems().filter(t=>!scheduleIssue(t));
 renderDateSelection('timeline',source.find(t=>Number(t.id)===timelineDateSelection));
 const plan=source.length&&typeof computeCriticalCPM==='function'?allPlanNodes():null;
 const d=timelineData(source,plan),todayISO=activityFocus.todayISO(),todayDay=d.day(todayISO);
 const zoom=diagramZoom.layout('timeline',d.lo,d.total);
 if(!source.length)return '<p class="empty">Sin actividades programadas en esta vista.</p>';
 const pos=n=>(100*(n-d.lo)/zoom.total).toFixed(7),width=n=>(100*n/zoom.total).toFixed(7);
 const head=`<div class="tl-head-ref">${diagramZoom.header(zoom,todayDay)}<span class="tl-today-tag" style="left:${pos(todayDay+.5)}%">HOY</span></div>`;
 const rows=source.map(registered=>{
  const t=referenceTask(registered,plan?.byId.get(Number(registered.id))?.reference);
  const title=t.title||'Actividad';
  const start=d.day(t.start),end=d.day(t.end),real=d.valid(t.workCompletedDate)?d.day(t.workCompletedDate):null;
  const progress=Math.min(100,Math.max(0,Number(t.progress)||0));
  const due=activityFocus.deadline(t,todayISO);
  const period=due.proposals.at(-1);
  const cardStart=period?d.day(period.start||period.date):start,cardEnd=period?d.day(period.date):end;
  const periods=calendarPeriods(due,d.day);
  const segments=activityFocus.proposalSegments(periods,due.until?d.day(due.until):null);
  const style=(a,b)=>`left:${pos(a)}%;width:${width(b-a+1)}%`;
  const selected=Number(t.id)===timelineDateSelection;
  const label=`<button class="tl-card-link" data-date-select="${t.id}" aria-label="${esc(activityRef(t))}" aria-pressed="${selected}" title="Seleccionar: ${esc(title)}"><span class="tl-annex">${esc(t.annex)}</span><span class="tl-title-text">${esc(title)}</span></button>`;
  const cls=status(t)==='Por empezar'?'tl-pending':status(t)==='Terminado'?'tl-finished':isBuilt(t)?'tl-built':'tl-active';
  const cardBody=`<div class="tl-card-top"><div class="tl-card-title">${statusDot(t)}${label}</div></div>`;
  const meter=`<div class="tl-card-progress"><div style="width:${progress}%"></div></div>`;
  function activityBar(position,p,kind=''){
   const detail=p?activityFocus.periodText(p):t.start+' – '+t.end;
   const hint=[activityRef(t),p?(p.number===1?'Propuesta original':'Propuesta '+p.number)+' · '+detail:'Proyectado: '+detail,'Avance: '+progress+'%'];
   if(t!==registered)hint.push('Fechas previstas por dependencia');
   if(due.revised&&p?.number===period?.number)hint.push(commitmentText(due));
   const dates=(p&&!p.start?'':shortDate(p?.start||t.start)+' – ')+shortDate(p?.date||t.end);
   return `<div data-date-select="${t.id}" class="tl-project-card ${cls} ${kind} ${needsMyApproval(t)?'needs-my-approval':''}" style="${position}" title="${esc(hint.join(' · '))}">${cardBody}${zoom.level>=72?`<small class="zoom-details">${esc(dates)} · ${progress}%</small>`:''}${meter}</div>`;
  }
  const card=activityBar(style(cardStart,cardEnd),period);
  const delayLabel=due.days+' día'+(due.days===1?'':'s')+' desde el fin original';
  const delayBar=position=>`<div class="tl-delay tl-overrun" style="${position}" title="${delayLabel} · ${due.original} a ${due.until}" aria-label="${delayLabel}"><span>${delayLabel}</span></div>`;
  const band=proposalBandHTML(segments,style,(part,position)=>part.kind==='delay'?delayBar(position):
   activityBar(position,part.period,part.kind==='original'?'tl-original':'proposal-previous'));
  const red=!period&&due.days?delayBar(style(end+1,end+due.days)):'';
  const revised=proposalMarkers(periods,'tl-revised',p=>pos(p.day+.5)+'%');
  const actual=real!==null?`<span class="tl-actual-marker" style="left:${pos(real+.5)}%" title="Fin real de obra: ${t.workCompletedDate}">◆</span>`:'';
  const recorded=activityFocus.deadline(registered,todayISO);
  const editable=Number(t.id)===timelineDateSelection&&dateResizeAllowed(registered,recorded);
  const interval=editable?diagramDateInterval('timeline',registered,recorded):null;
  const editStart=interval?d.day(interval.start):null;
  const editRange=interval?dateResizeRange(registered,recorded,pos(editStart)+'%',width(d.day(interval.end)-editStart+1)+'%','',interval,false):'';
  return `<div class="planning-line"><button class="planning-annex ${plan?.byId.get(Number(t.id))?.crewConflicts.length?'obra-conflict':''}" type="button" data-jump="${t.id}" title="${esc(activityRef(t))}${plan?.byId.get(Number(t.id))?.crewConflicts.length?' · Traslape de cuadrilla':''}" aria-label="${esc(activityRef(t))}"><span>${esc(activityFocus.shortAnnex(t))}</span><span class="zoom-row-name">${esc(title)}</span></button><div class="tl-row-ref${period?' is-reprogrammed':''}${red||segments.some(p=>p.kind==='delay')?' has-overrun':''}" data-timeline-activity="${t.id}" ${Number(t.id)===timelineDateSelection?'data-date-selected="true"':''}><div class="tl-row-cells"></div>${card}${red}${band}${revised}${actual}${editRange}${planTimelineLayers(plan?.byId.get(Number(t.id)),pos,width)}<span class="planning-today" style="left:${pos(todayDay+.5)}%"></span></div></div>`;
 }).join('');
 return `<div class="tl-reference-grid" ${diagramZoom.attrs(zoom)}><div class="planning-line planning-header"><span class="planning-annex">Anexo</span>${head}</div>${rows}</div>`;
}

// One transient selection is highlighted on BOTH representations. A subsequent
// refresh can replace the elements without losing the highlight before it expires.
const NAV_HALO_DURATION_MS=4200;
let selectedActivityId=null,selectionExpiresAt=0,selectionTimer=null;
function showSelectedActivity(){
 document.querySelectorAll('.dydem-selection-halo').forEach(el=>el.classList.remove('dydem-selection-halo'));
 if(!selectedActivityId||Date.now()>=selectionExpiresAt){selectedActivityId=null;return}
 const id=String(selectedActivityId),listCard=$('activity-'+id);
 const timelineCard=$('timeline')?.querySelector('[data-timeline-activity="'+id+'"] .tl-project-card');
 listCard?.classList.add('dydem-selection-halo');
 timelineCard?.classList.add('dydem-selection-halo');
}
function highlightActivity(id){
 selectedActivityId=String(id);selectionExpiresAt=Date.now()+NAV_HALO_DURATION_MS;
 if(selectionTimer!==null)clearTimeout(selectionTimer);
 showSelectedActivity();
 selectionTimer=setTimeout(()=>{selectionTimer=null;selectedActivityId=null;showSelectedActivity()},NAV_HALO_DURATION_MS);
}
function jumpToActivity(id){
 if(!task(id))return;
 if(rubroView==='activities'&&pinnedActivityId===null)viewScroll.activities=window.scrollY;
 switchRubroView('activities',false);pinnedActivityId=String(id);
 if(collapsedActivities.delete(String(id)))persistCollapsed();
 render();
 highlightActivity(id);
 const target=$('activity-'+id);
 if(target)target.scrollIntoView({behavior:'smooth',block:'center',inline:'nearest'});
 history.replaceState(null,'','#activity-'+encodeURIComponent(String(id)));
}
function jumpToTimeline(id){
 if(!task(id))return;
 if(timelineFiltered&&!calendarItems().some(t=>String(t.id)===String(id)))timelineFiltered=false;
 switchRubroView('timeline',false);render();
 if(scheduleIssue(task(id))){
  const pending=$('calendar-backlog').querySelector('[data-unscheduled="'+Number(id)+'"]');
  if(pending){pending.scrollIntoView({block:'center'});pending.querySelector('button')?.focus({preventScroll:true})}return;
 }
 const timeline=$('timeline');
 let row=timeline?.querySelector('[data-timeline-activity="'+String(id)+'"]');
 if(!row){render();row=timeline?.querySelector('[data-timeline-activity="'+String(id)+'"]')}
 if(!row)return;
 highlightActivity(id);
 // Scroll the timeline horizontally to the beginning of the selected bar,
 // and vertically to its row, even if that row is far down the cronograma.
 const card=row.querySelector('.tl-project-card');
 if(card&&timeline){
  const focusOffset=Math.min(card.offsetWidth/2,Math.max(12,timeline.clientWidth*.35));
  const pinned=timeline.querySelector('.planning-annex')?.offsetWidth||0;
  const desired=card.offsetLeft+focusOffset-(timeline.clientWidth-pinned)/2;
  timeline.scrollTo({left:Math.max(0,Math.min(timeline.scrollWidth-timeline.clientWidth,desired)),behavior:'smooth'});
 }
 timeline.scrollTop+=row.getBoundingClientRect().top-timeline.getBoundingClientRect().top-timeline.clientHeight*.47;
 timeline.scrollIntoView({block:'nearest',behavior:'smooth'});
 history.replaceState(null,'','#timeline');
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-jump]');
 if(b)jumpToActivity(b.dataset.jump);
});

const COLLAPSE_KEY='dydem-online-collapsed-activities-v1';
let collapsePreferencesInitialized=false;
const savedCollapsed=storeGet(COLLAPSE_KEY);
let collapsedIds;
try{collapsedIds=savedCollapsed===null?tasks.map(t=>String(t.id)):JSON.parse(savedCollapsed).map(String)}
catch(e){collapsedIds=tasks.map(t=>String(t.id))}
const collapsedActivities=new Set(collapsedIds);
// Guardar preferencias después de la primera carga compartida, no antes.
function persistCollapsed(){storeSet(COLLAPSE_KEY,JSON.stringify([...collapsedActivities]))}

let listMixedYears=false;
function render(){
 if(activeDateResize?.host.id==='timeline')finishDateResize(false);
 if(criticalMode&&typeof renderCriticalGantt==='function'&&criticalDisplayDate!==activityFocus.todayISO())renderCriticalGantt();
 rememberOpenStages();
 buildDependencyIndex();
 if(criticalMode&&displayedCriticalPlan&&displayedCriticalPlan.asOf===activityFocus.todayISO())activityFocus.setReferences(displayedCriticalPlan.references,displayedCriticalPlan.asOf);
 else if(criticalMode&&criticalActivities.length)refreshDependencyReferences(criticalActivities,criticalConfiguration);
 else refreshDependencyReferences([...allActivityIndex.values()],rubroDependencyConfig());
 const w=weekInfo();
 document.querySelector('header small').textContent=`CONTROL DE OBRA · ${categoryName().toUpperCase()} · SEMANA ${w.week} / ${w.year}`;
 document.querySelector('header p').textContent=`Semana actual: ${w.start} al ${w.end} · Seguimiento por 7 etapas`;
 const counts={'Por empezar':0,'En proceso':0,'Terminado':0};
 tasks.forEach(t=>counts[status(t)]++);
 $('total').textContent=tasks.length;$('nstart').textContent=counts['Por empezar'];
 $('nprogress').textContent=counts['En proceso'];$('ndone').textContent=counts['Terminado'];
 const banner=$('pending-approvals-banner');
 if(banner){
  const pending=tasks.filter(needsMyApproval).length;
  banner.hidden=!pending;
  banner.textContent=pending?`Tienes ${pending} actividad${pending===1?'':'es'} pendiente${pending===1?'':'s'} de tu aprobación. Ver pendientes del rubro →`:'';
 }
 const today=activityFocus.todayISO();
 const visible=tasks.filter(t=>activityMatchesFilter(t,today));
 listMixedYears=activityFocus.mixedYears(visible);
 const filtered=activityListFilter!=='all';
 if(!filtered)timelineFiltered=false;
 renderActivityFilters(visible.length,filtered);
 updateSummaryLayout();
 const pinned=pinnedActivityId===null?null:task(pinnedActivityId);
 const external=pinned&&!visible.includes(pinned);
 $('ux-return').hidden=!pinned;
 $('ux-return-label').textContent=external?'Esta actividad está fuera de tus filtros.':'';
 $('list-mode').setAttribute('aria-pressed',String(compactActivityList));$('compact-tools').hidden=!compactActivityList;
 $('list-sort').value=compactOrder;$('list-direction').textContent=compactDescending?'Descendente ↓':'Ascendente ↑';
 $('board').classList.toggle('is-compact-list',compactActivityList);
 if(criticalMode)return;
 if(rubroView==='activities'&&editingBoardField()){refreshQueued=true;return}
 if(rubroView==='agenda'){renderWeeklyAgenda();return}
 if(rubroView==='timeline'){renderCalendarScope();$('timeline').innerHTML=timelineHTML();showSelectedActivity();return}
 if(compactActivityList)$('board').innerHTML=(pinned?'<div class="ux-pinned">'+card(pinned)+'</div>':'')+compactListHTML(visible);
 else $('board').innerHTML=(external?'<div class="ux-pinned">'+card(pinned)+'</div>':'')+['Por empezar','En proceso','Terminado'].map(st=>{
  const list=visible.filter(t=>status(t)===st),counter=filtered?list.length+' de '+counts[st]:String(list.length);
  return `<section class="column"><h2>${st} (${counter})</h2>${list.length?list.map(card).join(''):'<div class="empty">Sin actividades'+(counts[st]?' con estos filtros':'')+'</div>'}</section>`;
 }).join('');
 showSelectedActivity();repaintEditFeedback();
}
function hybridReadOnlyStage(t,i){
 if(approvalStageKey(i)!==null)return `<div class="hybrid-readonly-step ${i===1?'review-with-dudas':''}" data-step-readonly="${i}" data-focus-stage="${i}"><b class="hybrid-read-label">${i+1}. ${esc(names[i])}:</b><div class="hybrid-read-value">${approvalStageSummary(t,i)}</div>${i===1?`<div class="review-dudas-wide">${reviewFilesSection(t)}${dudasSection(t)}</div>`:''}</div>`;
 const pct=value=>Math.max(0,Math.min(100,Number(value)||0));
 let content='';
 let progress='';
 if(i===0){
  content=`${esc(t.start||'Sin fecha')} – ${esc(t.end||'Sin fecha')}${deadlineNote(t)}
   <small>Al terminar, permite iniciar: ${esc(viewerLinkedActivity(t.before))}</small>
   <small>Puede empezar cuando termine: ${esc(viewerLinkedActivity(t.after))}</small>
   <span class="proposal-description-text"><b>Descripción (opcional):</b> ${esc(t.proposalDescription||'Sin descripción')}</span>
`;
 }else if(i===3){
  const value=pct(t.progress);
  content=`<strong>${value}%</strong>${i===3?`<small>Fin real de obra: ${esc(t.workCompletedDate||'Sin fecha')}</small>`:''}`;
  progress=`<div class="viewer-progress hybrid-progress"><div style="width:${value}%"></div></div>`;
 }else if(i===5){
  const value=evidencePct(t);
  content=`<strong>Progreso de Evidencia: ${value}%</strong><small>${t.steps[5]?'Archivos requeridos: completos':'Archivos requeridos: pendientes'}</small>${viewerAttachmentLinks(t)}`;
  progress=`<div class="viewer-progress hybrid-progress"><div style="width:${value}%"></div></div>`;
 }else if(i===6){
  content=t.steps[6]?esc(t.completedDate||'Sí'):'No';
 }
 return `<div class="hybrid-readonly-step" data-step-readonly="${i}" data-focus-stage="${i}">
  <b class="hybrid-read-label">${i+1}. ${esc(names[i])}:</b>
  <div class="hybrid-read-value">${content}</div>
  ${progress}
 </div>`;
}
function originalDatesHTML(t,inSheet){
 const due=activityFocus.deadline(t,activityFocus.todayISO(),null);
 if(due.revised&&!inSheet)return ''; // The list already includes the original in its proposal history.
 if(due.revised||due.overdue||activityFocus.finished(t)){
  const edit=inSheet?sheetButton('original','Editar propuesta original'):editOriginalButton(t);
  return `<div class="sheet-original"><span>Propuesta original · ${shortDate(t.start)} – ${shortDate(t.end)}</span>${isAdmin()?edit:''}</div>`;
 }
 const disabled=isAdmin()?'':'disabled';
 return `<div class="row" style="margin-top:8px">
  <div class="field"><label>Inicio de la propuesta original</label><input type="date" data-id="${t.id}" data-field="start" min="${fsMinimum(t)}" ${disabled} value="${esc(t.start)}"></div>
  <div class="field"><label>Terminación propuesta original</label><input type="date" data-id="${t.id}" data-field="end" ${disabled} value="${esc(t.end)}"></div>
 </div>`;
}
function activityStepsHTML(t,inSheet=false){return names.map((n,i)=>{
 if(approvalStageKey(i)!==null&&!isAdmin())return `<div class="viewer-step approval-stage-readonly ${i===1?'review-with-dudas':''}" data-focus-stage="${i}"><b>${i+1}. ${esc(n)}:</b><div class="viewer-approval-value">${approvalStageSummary(t,i)}</div>${i===1?`<div class="review-dudas-wide">${reviewFilesSection(t)}${dudasSection(t)}</div>`:''}</div>`;
 if(isCustom()&&!canEditStep(i))return hybridReadOnlyStage(t,i);const canEdit=canEditStep(i);let detail='';
 if(i===0)detail=originalDatesHTML(t,inSheet)+`<div class="row" style="margin-top:8px"><div class="field"><label for="after-${t.id}">Puede empezar cuando termine</label><select id="after-${t.id}" data-id="${t.id}" data-field="after" ${canEdit?'':'disabled'}>${selectOptions(t.id,t.after)}</select></div><div class="field"><label for="before-${t.id}">Al terminar, permite iniciar</label><select id="before-${t.id}" data-id="${t.id}" data-field="before" ${canEdit?'':'disabled'}>${selectOptions(t.id,t.before)}</select></div></div>`;
if(i===0)detail+=(inSheet?deadlineNote(t)+sheetButton('dates','Fechas e historial de propuestas'):revisedEndField(t))+`<div class="field"><label for="proposal-category-${t.id}">Rubro de obra</label><select id="proposal-category-${t.id}" data-id="${t.id}" data-field="workCategory" ${canEdit?'':'disabled'}>${workCategoryOptions(t.workCategory)}</select></div><div class="field proposal-optional-section"><label for="proposal-description-${t.id}">Descripción (opcional)</label><textarea id="proposal-description-${t.id}" data-id="${t.id}" data-field="proposalDescription" rows="3" maxlength="10000" placeholder="Descripción adicional de la propuesta (opcional)" ${canEdit?'':'disabled'}>${esc(t.proposalDescription||'')}</textarea></div>`;
if(i===3){const v=t.progress;detail=`<div class="row" style="margin-top:6px"><span class="muted">Avance de obra</span><input class="pct" type="number" min="0" max="100" data-id="${t.id}" data-field="progress" ${canEdit?'':'disabled'} value="${v}">%</div><div class="progress"><div style="width:${v}%"></div></div>`}
if(i===5){
 const value=evidencePct(t);
 const percentControl=isAdmin()?`<input class="pct" type="number" min="0" max="100" step="1" aria-label="Progreso de Evidencia" data-id="${t.id}" data-field="evidenceProgress" value="${value}">`:`<strong class="evidence-progress-percent">${value}%</strong>`;
 detail=`<div class="row evidence-progress-line" style="margin-top:6px"><span class="muted">Progreso de Evidencia</span>${percentControl}${isAdmin()?'%':''}</div>
 <div class="progress evidence-progress-track"><div style="width:${value}%"></div></div>
 <small class="muted evidence-progress-independent">Porcentaje independiente de los archivos de Evidencia.</small>
 <div class="detail evidence-file-list">${viewerAttachmentLinks(t)}</div>`;
}
if(i===3)detail+=`<div class="field" style="margin-top:9px"><label>Fecha en que terminó la obra</label><input type="date" data-id="${t.id}" data-field="workCompletedDate" ${canEdit?'':'disabled'} value="${esc(t.workCompletedDate||'')}"></div>`;
if(approvalStageKey(i)!==null)detail=approvalStageSummary(t,i,true)+(i===1?reviewFilesSection(t)+dudasSection(t):'');
if(i===6)detail=`<div class="row" style="margin-top:6px"><div class="field"><label>Fecha de finalización</label><input type="date" data-id="${t.id}" data-field="completedDate" ${canEdit?'':'disabled'} value="${esc(t.completedDate)}">${inSheet&&!t.completedDate?'<small class="muted">Al finalizar se registrará la fecha de hoy, salvo que elijas otra.</small>':''}</div></div>`;
return `<div class="step" data-focus-stage="${i}"><label><input type="checkbox" data-step="${i}" data-id="${t.id}" ${[1,2,4,5].includes(i)||!canEdit||inSheet&&i===6?'disabled':''} ${t.steps[i]?'checked':''}>${i+1}. ${n}</label><details data-stage-activity="${t.id}" data-stage-index="${i}" ${(inSheet?sheet.stage:openStageByActivity.get(String(t.id)))===i?'open':''}><summary>Ver / editar datos</summary>${detail}${i===5&&canEdit?`<button class="btn secondary" style="margin:7px 0 0 24px" data-edit="${i}" data-id="${t.id}">Gestionar Archivos</button>`:''}</details></div>` }).join('')}
function card(t){
 if(!isAdmin()&&!isCustom())return viewerCard(t);
 const collapsed=collapsedActivities.has(String(t.id));
 const steps=collapsed?'':activityStepsHTML(t);
 return `<article class="task ${isCustom()?'task-hybrid':''} ${status(t)==='Por empezar'?'status-pending':status(t)==='Terminado'?'status-finished':'status-active'} ${isBuilt(t)?'status-built':''} ${needsMyApproval(t)?'needs-my-approval':''} ${collapsedActivities.has(String(t.id))?'is-collapsed':''}" id="activity-${t.id}">${activityCardHeader(t,collapsedActivities.has(String(t.id)))}${activityFocusHTML(t)}${collapsed?'':`<div class="task-details"><div class="field"><label for="work-category-${t.id}">Rubro de obra</label>${canEditStep(0)?`<select id="work-category-${t.id}" data-id="${t.id}" data-field="workCategory">${workCategoryOptions(t.workCategory)}</select>`:esc(t.workCategory||"Sin rubro asignado")}</div><div class="muted" style="margin-top:7px">Anexo ${esc(t.annex)} · Semana de alta: ${esc(t.weekStart)} al ${esc(t.weekEnd)}</div>${isCustom()?`<details class="viewer-section viewer-stages hybrid-stages" data-activity-section="${t.id}" data-section-kind="stages" ${sectionIsOpen(t.id,'stages')?'open':''}><summary>7 etapas · ${t.steps.filter(Boolean).length}/7 completadas</summary><div class="viewer-section-inner hybrid-steps">${steps}</div></details>`:`<div class="section-title">7 ETAPAS · ${t.steps.filter(Boolean).length}/7 completadas</div><div class="steps">${steps}</div>`}${canEditStep(0)?`<button class="btn secondary" style="margin-top:10px" data-rename="${t.id}">Editar descripción</button>`:''} ${canDeleteActivity()?`<button type="button" class="btn secondary" style="margin-top:10px;border-color:#c93434;color:#a52121" data-delete="${t.id}">Eliminar actividad</button>`:''}${commentsSection(t)}</div>`}</article>`}
let active=null;function modal(title,help,fields,action){if(!isAdmin()&&!(action?.type==='files'&&canEditStep(5))&&!(action?.type==='review-files'&&canManageReviewFiles(task(action.id))))return;active=action;$('modal-title').textContent=title;$('modal-help').textContent=help;$('modal-fields').innerHTML=fields;$('modal-error').textContent='';const submit=$('modal-form').querySelector('button[type="submit"]');if(submit)submit.textContent=['files','review-files'].includes(action?.type)?'Subir archivos':'Guardar';if($('activity-sheet')?.open)$('activity-sheet').append($('modal'));if(submit)submit.style.display=(action?.type==='files'&&!canAddDocument()||action?.type==='review-files'&&!canAddReviewFile(task(action.id)))?'none':'';$('modal').hidden=false;if(submit)submit.disabled=false;if(['files','review-files'].includes(action?.type))renderUploadQueue();}
function close(){if(attachmentUploadBusy){alert('La carga de archivos sigue en curso. Espera a que termine.');return}if(active?.type==='proposal-date')editFeedback.delete('schedule-proposal-date-'+active.id);active=null;$('modal').hidden=true;if($('modal').parentElement===$('activity-sheet')){document.body.append($('modal'));void refreshActivitySheet()}render()}
$('modal-cancel').onclick=close;
function requiredDates(t){return !!t.start&&!!t.end&&t.end>=t.start}
function missing(){return tasks.filter(t=>!requiredDates(t)||t.steps[6]&&!t.completedDate)}
function startup(){
 const incomplete=missing();if(!incomplete.length)return;
 const fields=incomplete.map(t=>`<fieldset style="border:1px solid #dce3ed;border-radius:8px"><legend>${esc(activityFocus.shortAnnex(t))} — ${esc(t.title.slice(0,75))}</legend><div class="row">
 ${!requiredDates(t)?`<div class="field"><label>Inicio tentativo *</label><input type="date" name="start-${t.id}" min="${fsMinimum(t)}" value="${esc(t.start)}" required></div><div class="field"><label>Final tentativo *</label><input type="date" name="end-${t.id}" value="${esc(t.end)}" required></div>`:''}
 ${t.steps[6]&&!t.completedDate?`<div class="field"><label>Fecha de finalización *</label><input type="date" name="completedDate-${t.id}" required></div>`:''}
 </div></fieldset>`).join('');
 modal('Completar datos obligatorios',`Hay ${incomplete.length} actividad(es) con fechas pendientes. Puedes cerrarlas y completarlas después.`,fields,{type:'startup',ids:incomplete.map(t=>t.id)});
}
function editReviewFiles(t){
 if(!canManageReviewFiles(t))return;
 const mayAdd=canAddReviewFile(t);
 const fields=`${mayAdd?`<div class="field"><label for="attachments-input">Subir archivos para Revisión</label>
 <input type="file" id="attachments-input" multiple>
 <p class="attachment-upload-help">Hasta 50 MB por archivo.</p>
 <span id="attachment-upload-status" role="status"></span><ul id="upload-queue" class="upload-queue"></ul></div>`:''}
 <div id="attachment-list">${attachmentList(t,'review')}</div>`;
 modal(`Archivos para Revisión · Actividad ${t.annex}`,
 'Se pueden gestionar antes de terminar Revisión; después solo el Administrador podrá modificarlos.',
 fields,{type:'review-files',id:t.id,step:1});
}
async function editStep(t,i){
 if(!canEditStep(i)||(approvalStageKey(i)!==null&&!isAdmin()))return;
 if(approvalStageKey(i)!==null){
  let eligible=[];
  try{
   const {data,error}=await cloud.rpc('list_dydem_stage_responsibles',{p_stage:Number(i)});
   if(error)throw error;
   eligible=Array.isArray(data)?data:[];
  }catch(err){alert('No se pudo consultar los usuarios activos: '+messageError(err));return}
  const chosen=new Set(stagePeople(t,i));
  const options=eligible.map(u=>`<label class="approval-choice"><input type="checkbox" name="responsible" value="${esc(u.id)}" ${chosen.has(u.id)?'checked':''}><span>${esc(u.display_name)}</span></label>`).join('');
  const fields=`<fieldset class="responsible-chooser"><legend>Usuarios Responsables</legend>
   ${options||'<p>No hay usuarios activos disponibles.</p>'}
   </fieldset><p class="muted">${i===2?'<strong>Obligatorio:</strong> en Autorizado debes asignar por lo menos un usuario responsable. No existe aprobación administrativa sin responsables. ':'La asignación de responsables es opcional en esta etapa. '}Cada responsable asignado deberá confirmar. Cambiar los responsables reiniciará las aprobaciones anteriores.</p>`;
  modal(`${names[i]} · Actividad ${t.annex}`,'Selecciona usuarios activos de DYDEM. Solo los responsables asignados podrán aprobar usando su propia cuenta.',fields,{type:'assign',id:t.id,step:i});
  return;
 }
 if(i===5){
  modal(`Evidencia · Actividad ${t.annex}`,canAddDocument()?'Añade archivos para acreditar la actividad. La Evidencia es obligatoria para finalizar.':'Puedes quitar archivos existentes; no tienes permiso para subir archivos.',
  `${canAddDocument()?`<div class="field"><label for="attachments-input">Agregar archivos</label><input type="file" id="attachments-input" multiple><p class="attachment-upload-help">Hasta 50 MB por archivo.</p><span id="attachment-upload-status" role="status"></span><ul id="upload-queue" class="upload-queue"></ul></div>`:''}<div id="attachment-list">${attachmentList(t)}</div>`,
  {type:'files',id:t.id,step:i});
 }
}
function attachmentList(t,section='evidence'){
 const review=section==='review',saved=review?t.reviewAttachments:t.attachments;
 const mayAdd=review?canAddReviewFile(t):canAddDocument(),mayDelete=review?canRemoveReviewFile(t):canDeleteDocument();
 const files=(saved||[]).map(a=>`<div class="attachment">${attachmentActions(t,a)}${mayDelete?`<button type="button" class="btn danger" data-remove-file="${esc(a.id)}" data-id="${t.id}">Quitar</button>`:''}</div>`).join('');
 const pending=pendingForActivity(t.id,section).filter(a=>!active?.uploadRows?.some(row=>row.id===a.id||row.intent?.id===a.id)).map(a=>`<div class="attachment pending-attachment"><span class="pending-attachment-info">⏳ <b>${esc(a.file_name)}</b><small> Pendiente: ${a.last_error?'No se pudo confirmar.':'Se recuperará automáticamente cuando esté completo.'} ${esc(a.last_error||'')}</small></span>${mayAdd?`<button type="button" class="btn secondary" data-recover-upload="${esc(a.id)}" data-id="${t.id}">Comprobar</button>`:''}</div>`).join('');
 return (files+pending)||'<span class="muted">No hay archivos adjuntos.</span>';
}
function canCheck(t,i){
 if([1,2,4,5].includes(i))return 'Esta etapa se valida automáticamente mediante aprobaciones o Evidencia.';
 if(i===0&&!requiredDates(t))return 'Completa las fechas tentativas de inicio y final.';
 if(i===3&&t.progress!==100)return 'El avance de obra debe llegar al 100 %.';
 if(i===6&&![0,1,2,3,4,5].every(n=>t.steps[n]))return 'Para Finalizado deben completarse Revisión, Autorización, Avance de Obra, Verificación y Evidencia.';
 if(i===6&&!t.completedDate)return 'Indica la fecha de finalización.';
 if(i===6&&t.after&&task(t.after)&&!task(t.after).steps[6])return 'La actividad anterior enlazada debe estar finalizada.';
 return '';
}
function autoCheck(t,i){if(!canCheck(t,i))t.steps[i]=true}
function uncheck(t,i){t.steps[i]=false}
function linkError(t,field,value){if(!value)return '';if(String(value)===String(t.id))return 'No se puede enlazar una actividad consigo misma.';if(field==='before'&&String(t.after)===String(value)||field==='after'&&String(t.before)===String(value))return 'Las dos dependencias no pueden apuntar a la misma actividad.';let next=task(value),seen=new Set([t.id]);while(next){if(seen.has(next.id))return 'Esta relación crearía un ciclo de dependencias.';seen.add(next.id);next=task(field==='before'?next.before:next.after)}return ''}
// Storage privado de Supabase. metadata.path pertenece al bucket; nunca al navegador.
async function putFile(t,file,intent,report){
 if(intent?.section==='review'?!canAddReviewFile(t):!canAddDocument())throw Error('Sin permisos para adjuntar archivos');
 if(file.size>CURRENT_STORAGE_LIMIT_BYTES)throw Error('El límite es de 50 MB por archivo.');
 if(!intent?.id||!intent?.path)throw Error('Falta el registro previo de la carga');
 const {id,path}=intent;
 report('Subiendo…');
 if(file.size<=6*1024*1024){
  const {error}=await cloud.storage.from('activity-attachments').upload(path,file,{upsert:false,contentType:file.type||'application/octet-stream'});
  if(error)throw error;
 }else{
  // El protocolo TUS evita retransmitir el archivo completo al fallar una conexión móvil.
  const tus=await loadAttachmentLibrary('tus','https://cdn.jsdelivr.net/npm/tus-js-client@3.1.3/dist/tus.min.js');
  const {data:{session}}=await cloud.auth.getSession();
  if(!session?.access_token)throw Error('La sesión expiró. Vuelve a iniciar sesión.');
  const host=new URL(connectionConfig().url).hostname;
  const ref=host.split('.')[0];
  if(!/^[a-z0-9-]+$/.test(ref))throw Error('Configuración de almacenamiento no válida');
  await new Promise((resolve,reject)=>{
   const up=new tus.Upload(file,{
    endpoint:`https://${ref}.storage.supabase.co/storage/v1/upload/resumable`,
    headers:{authorization:'Bearer '+session.access_token,'x-upsert':'false'},
    retryDelays:[0,3000,5000,10000,20000],
    uploadDataDuringCreation:true,removeFingerprintOnSuccess:true,
    // A resume fingerprint must include the exact Storage destination, not only
    // the local filename: two activities can upload files with identical names.
    fingerprint:(source,opts)=>Promise.resolve(
      ['dydem-v2',opts.metadata.objectName,source.name,source.size,source.lastModified||0].join('|')),
    metadata:{bucketName:'activity-attachments',objectName:path,contentType:file.type||'application/octet-stream',cacheControl:'3600'},
    chunkSize:6*1024*1024,
    onError:reject,
    onProgress:(sent,total)=>report('Subiendo · '+Math.round(sent/Math.max(total,1)*100)+' %'),
    onSuccess:resolve
   });
   up.findPreviousUploads().then(prev=>{
    if(prev.length)up.resumeFromPreviousUpload(prev[0]);
    up.start()
   }).catch(reject);
  });
 }
 report('Verificando…');
 return {id,name:file.name,size:file.size,type:file.type,path};
}

const pendingFileRegistrations=new Map();
let pendingAttachmentIntents=new Map();
let attachmentRecoveryRunning=false;
function pendingForActivity(id,section='evidence'){return (pendingAttachmentIntents.get(Number(id))||[]).filter(x=>(x.section||'evidence')===section)}
function addPendingIntent(intent){
 const id=Number(intent.activity_id);
 const list=(pendingAttachmentIntents.get(id)||[]).filter(x=>x.id!==intent.id);
 list.push(intent);pendingAttachmentIntents.set(id,list);
}
function forgetPendingIntent(intentId,activityId){
 const id=Number(activityId);
 const left=(pendingAttachmentIntents.get(id)||[]).filter(x=>x.id!==intentId);
 if(left.length)pendingAttachmentIntents.set(id,left);else pendingAttachmentIntents.delete(id);
}
async function reconcileAttachmentIntents(){
 if(!isSignedIn()||attachmentRecoveryRunning)return;
 attachmentRecoveryRunning=true;
 try{
  const targets=[
   {table:'activity_upload_intents',section:'evidence',rpc:'complete_activity_upload'},
   {table:'proposal_upload_intents',section:'review',rpc:'complete_review_upload'}
  ];
  const outstanding=new Map(),repaired=[];
  for(const target of targets){
   const {data,error}=await cloud.from(target.table)
    .select('id,activity_id,file_name,file_size,mime_type,storage_path,created_at')
    .eq('uploaded_by',currentAccount.id).eq('status','pending')
    .order('created_at',{ascending:true});
   if(error)throw error;
   for(const found of data||[]){
    const intent={...found,section:target.section};
    let completed=null;
    try{
     const result=await cloud.rpc(target.rpc,{p_upload_id:intent.id});
     if(result.error)throw result.error;
     completed=result.data;
    }catch(err){intent.last_error=messageError(err)}
    if(completed?.status==='linked'){repaired.push(intent.id);continue}
    const id=Number(intent.activity_id),items=outstanding.get(id)||[];
    items.push(intent);outstanding.set(id,items);
   }
  }
  if(attachmentUploadBusy)for(const [id,items] of pendingAttachmentIntents){
   for(const item of items){
    if(repaired.includes(item.id))continue;
    if(!outstanding.has(id))outstanding.set(id,[]);
    if(!outstanding.get(id).some(x=>x.id===item.id))outstanding.get(id).push(item);
   }
  }
  pendingAttachmentIntents=outstanding;
  if(repaired.length)syncState('Se recuperaron '+repaired.length+' archivo(s) pendientes');
 }finally{attachmentRecoveryRunning=false}
}
function addUploadFiles(action,files){
 action.uploadRows??=[];
 for(const file of files){
  const key=[file.name,file.size,file.lastModified].join('::');
  if(action.uploadRows.some(row=>row.key===key))continue;
  const blocked=file.size>CURRENT_STORAGE_LIMIT_BYTES;
  action.uploadRows.push({id:crypto.randomUUID(),key,file,intent:null,state:blocked?'blocked':'ready',text:blocked?'Supera el límite de 50 MB':'Listo para subir'});
 }
}
function renderUploadQueue(){
 const list=$('upload-queue'),summary=$('attachment-upload-status'),input=$('attachments-input');
 if(!list||!summary||!active)return;
 const rows=active.uploadRows||[];
 list.innerHTML=rows.map(row=>`<li data-upload-state="${row.state}"><div><b>${esc(row.file.name)}</b><small>${esc(attachmentSize(row.file.size))} · ${esc(row.text)}</small></div>${row.state==='error'?`<button type="button" class="btn secondary" data-retry-file="${row.id}" ${attachmentUploadBusy?'disabled':''}>Reintentar</button>`:''}</li>`).join('');
 const done=rows.filter(row=>row.state==='saved').length;
 const failed=rows.filter(row=>row.state==='error'||row.state==='blocked').length;
 const message=rows.length?`${done} de ${rows.length} guardados${failed?' · '+failed+' con error':''}`:'';
 if(summary.textContent!==message)summary.textContent=message;
 if(input)input.disabled=attachmentUploadBusy;
 const submit=$('modal-form').querySelector('button[type="submit"]');
 if(submit)submit.disabled=attachmentUploadBusy||!rows.some(row=>row.state==='ready');
}
async function uploadSelectedFiles(action,onlyId){
 const section=action.type==='review-files'?'review':'evidence';
 const rows=(action.uploadRows||[]).filter(row=>onlyId?row.id===onlyId&&row.state==='error':row.state==='ready');
 if(!rows.length)return;
 if(isDirty()||saveBusy){
  await save();
  if(isDirty()||saveBusy)throw Error('Hay cambios pendientes. Guárdalos antes de subir archivos.');
 }
 const account=currentAccount;
 for(const row of rows){
  if(currentAccount!==account||active!==action)return;
  const current=task(action.id);
  const update=(state,text)=>{if(row.state===state&&row.text===text)return;row.state=state;row.text=text;if(active===action)renderUploadQueue()};
  update('working','Verificando carga…');
  try{
   if(!current||(section==='review'?!canAddReviewFile(current):!canAddDocument()))throw Error('Sin permiso para añadir archivos.');
   row.intent??=await prepareAttachmentUpload(current,row.file,section,row.id);
   const prior=await cloud.rpc(section==='review'?'complete_review_upload':'complete_activity_upload',{p_upload_id:row.intent.id});
   if(prior.error)throw prior.error;
   if(!['linked','pending'].includes(prior.data?.status))throw Error('El servidor no pudo verificar la carga.');
   if(prior.data.status==='pending'){
    await putFile(current,row.file,row.intent,msg=>update('working',msg));
    update('working','Verificando…');
    await confirmUploadedAttachment(task(action.id)||current,row.intent,section);
   }else{
    if(!prior.data.data||!Number.isInteger(Number(prior.data.revision)))throw Error('La confirmación está pendiente.');
    forgetPendingIntent(row.intent.id,action.id);
    applyAttachmentServerData(action.id,prior.data.data,prior.data.revision);
   }
   update('saved','Guardado y verificado');
  }catch(error){update('error','Error · '+messageError(error))}
 }
}
function applyAttachmentServerData(activityId,data,revision){
 ++loadSequence;
 const id=Number(activityId),next=migrate({...data,id});
 const index=tasks.findIndex(a=>Number(a.id)===id);
 if(index>=0)tasks[index]=next;
 allActivityIndex.set(id,next);
 revisions.set(id,Number(revision));
 lastSynced.set(id,JSON.stringify(next));
 const list=$('attachment-list');
 if(list&&['files','review-files'].includes(active?.type)&&Number(active.id)===id)list.innerHTML=attachmentList(next,active.type==='review-files'?'review':'evidence');
 return next;
}
async function prepareAttachmentUpload(t,file,section='evidence',uploadId=crypto.randomUUID()){
 if(section==='review'?!canAddReviewFile(t):!canAddDocument())throw Error('Sin permiso para añadir archivos');
 const available=pendingForActivity(t.id,section).find(a=>a.file_name===file.name&&Number(a.file_size)===file.size);
 if(available)return {id:available.id,path:available.storage_path,activity_id:t.id,
  name:available.file_name,size:Number(available.file_size),type:available.mime_type,section};
 const safeName=file.name.replace(/[^a-zA-Z0-9._-]+/g,'_').slice(-100)||'anexo';
 const rpc=section==='review'?'begin_review_upload':'begin_activity_upload';
 const {data,error}=await cloud.rpc(rpc,{
  p_activity_id:Number(t.id),p_upload_id:uploadId,p_file_name:file.name,
  p_storage_name:safeName,p_file_size:file.size,p_mime_type:file.type||'application/octet-stream'
 });
 if(error)throw error;
 if(!data?.id||!data.path)throw Error('No se pudo crear el registro previo del archivo');
 addPendingIntent({id:data.id,activity_id:Number(t.id),file_name:data.name,
  file_size:data.size,mime_type:data.type,storage_path:data.path,section,created_at:new Date().toISOString()});
 const list=$('attachment-list');
 if(list&&((active?.type==='review-files'&&section==='review')||(active?.type==='files'&&section==='evidence')))
  list.innerHTML=attachmentList(task(t.id)||t,section);
 return {...data,section};
}
async function confirmUploadedAttachment(t,intent,section=intent?.section||'evidence'){
 if(section==='review'?!canAddReviewFile(t):!canAddDocument())throw Error('Sin permiso para añadir archivos');
 const id=Number(t.id),rpc=section==='review'?'complete_review_upload':'complete_activity_upload';
 const {data,error}=await cloud.rpc(rpc,{p_upload_id:intent.id});
 if(error)throw error;
 if(data?.status!=='linked'||!data.data||!Number.isInteger(Number(data.revision)))
  throw Error('El archivo aún está pendiente de confirmación en Supabase');
 forgetPendingIntent(intent.id,id);
 pendingFileRegistrations.delete(intent.id);
 const next=applyAttachmentServerData(id,data.data,data.revision);
 syncState('Archivo guardado y verificado');
 return next;
}
async function getFile(meta){if(!isSignedIn())throw Error('Acceso requerido');if(!meta?.path)throw Error('Este anexo procede de una versión local. Debes volver a cargar el archivo original en DYDEM en línea.');if(!meta.path.startsWith(WORKSPACE_ID+'/'))throw Error('Referencia de archivo inválida');const {data,error}=await cloud.storage.from('activity-attachments').download(meta.path);if(error)throw error;return data}
async function deleteFile(meta,section='evidence'){const activity=task(active?.id);if(section==='review'?!canRemoveReviewFile(activity):!canDeleteDocument())throw Error('Sin permisos');if(!meta?.path)return;const {error}=await cloud.storage.from('activity-attachments').remove([meta.path]);if(error)throw error}
$('board').addEventListener('click',proposalHistoryClick);
$('board').addEventListener('click',async e=>{
 const shortcut=e.target.closest('button[data-open-activity-stage]');
 if(shortcut){void openActivitySheet(shortcut.dataset.id,'next',shortcut);return}
 const target=e.target.closest('button[data-jump-timeline]');
 if(target){jumpToTimeline(target.dataset.jumpTimeline);return}
 const b=e.target.closest('button');if(!b)return;
 const t=task(b.dataset.id||b.dataset.delete||b.dataset.rename||b.dataset.collapse);
 if(!t)return;
 if(b.hasAttribute('data-append-deadline')){await appendDeadline(t);return}
 if(b.dataset.collapse){
  const id=String(t.id);
  if(collapsedActivities.has(id))collapsedActivities.delete(id);
  else{
   collapsedActivities.add(id);
   $('activity-'+id)?.querySelectorAll('details[data-stage-index]').forEach(panel=>{panel.open=false});
   openStageByActivity.delete(id);
  }
  persistCollapsed();render();if(!collapsedActivities.has(id))loadVisibleComments();return
 }
 if(b.dataset.delete){if(!canDeleteActivity())return;if(!confirm(`¿Eliminar ${activityRef(t)}?\n\nCada sucesora directa quedará vinculada a las predecesoras de esta actividad. Los vínculos directos que ya existan se conservarán.`))return;syncState('Eliminando…',false,true);const {error}=await cloud.rpc('delete_activity',{p_id:t.id,p_expected_revision:revisions.get(Number(t.id))});if(error){alert('No se pudo eliminar: '+messageError(error));await reloadActivities(true);return}collapsedActivities.delete(String(t.id));persistCollapsed();await reloadActivities(true);return}
 if(b.dataset.rename){if(!canEditStep(0))return;let title=prompt('Descripción de la actividad:',t.title);if(title?.trim()){t.title=title.trim();setEditFeedback('field-'+t.id+'-title',t.id,'title','saving','Guardando…');save();render()}return}
 if(b.dataset.reviewFiles!==undefined){editReviewFiles(t);return}
 if(b.dataset.edit!==undefined){const i=Number(b.dataset.edit);if((approvalStageKey(i)!==null?isAdmin():canEditStep(i)))editStep(t,i)}
});
document.addEventListener('toggle',event=>{
 const d=event.target;
 if(!(d instanceof HTMLDetailsElement)||!d.isConnected)return;
 if(d.matches('details[data-stage-activity][data-stage-index]')){
  const id=d.dataset.stageActivity,stage=Number(d.dataset.stageIndex);
  if(d.open){
   const article=d.closest('article.task');
   article?.querySelectorAll('details[data-stage-activity][data-stage-index]').forEach(other=>{
    if(other!==d&&other.open)other.open=false;
   });
   if(d.closest('#sheet-card')){if(sheet)sheet.stage=stage;return}
   openStageByActivity.set(id,stage);
  }else if(d.closest('#sheet-card')){
   if(sheet?.stage===stage)sheet.stage=null;
  }else if(openStageByActivity.get(id)===stage){
   openStageByActivity.delete(id);
  }
  return;
 }
 if(d.matches('[data-activity-section]')){
  sectionOpen.set(d.dataset.sectionKind+':'+d.dataset.activitySection,d.open);
 }
},true);
$('board').addEventListener('input',event=>{
 const el=event.target;
 if(el.dataset.deadlineFor)deadlineDrafts.set(Number(el.dataset.deadlineFor),{previous:el.dataset.previous,date:$('revised-end-'+el.dataset.deadlineFor).value,start:$('revised-start-'+el.dataset.deadlineFor).value});
 if(el.matches('textarea[data-comment-input]'))commentDrafts.set((el.dataset.commentThread||'notes')+':'+Number(el.dataset.commentInput),el.value);
 if(el.matches('select[data-comment-refs]'))commentFileRefsDrafts.set('dudas:'+Number(el.dataset.commentRefs),[...el.selectedOptions].map(o=>o.value));
 if(el.matches('textarea[data-field="proposalDescription"]')&&isAdmin()){
  const t=task(el.dataset.id);
  if(t)t.proposalDescription=el.value.slice(0,10000);
 }
});
function bindActivityComments(host){
 host.addEventListener('click',async event=>{
 const button=event.target.closest('button[data-delete-comment]');
 if(!button)return;
 if(!isAdmin()){
  alert('Solo los administradores pueden eliminar notas.');
  return;
 }
 const activityId=Number(button.dataset.commentActivity),commentId=Number(button.dataset.deleteComment),thread=button.dataset.commentThread==='dudas'?'dudas':'notes';
 const activity=task(activityId);
 if(!activity || !commentsFor(activityId,thread).some(c=>Number(c.id)===commentId))return;
 if(!confirm('¿Eliminar definitivamente este mensaje? Esta acción no se puede deshacer.'))return;
 const section=button.closest('.comments-section');
 const feedback=section?.querySelector('.comment-feedback');
 button.disabled=true;
 if(feedback)feedback.textContent='Eliminando comentario…';
 try{
  const {data,error}=await cloud.from('activity_comments').delete()
    .eq('id',commentId).eq('activity_id',activityId).eq('project_id',WORKSPACE_ID).eq('thread',thread)
    .select('id');
  if(error)throw error;
  if(!data||data.length!==1)throw Error('No se confirmó la eliminación. Comprueba tus permisos y actualiza la página.');
  await reloadComments([activityId]);
  if(section?.isConnected){
   const feed=section.querySelector('[data-comment-feed]');
   if(feed)feed.innerHTML=commentListHTML(activity,thread);
   const count=section.querySelector('.comment-count');
   if(count)count.textContent=String(commentsFor(activityId,thread).length);
   if(feedback)feedback.textContent='Mensaje eliminado.';
  }
 }catch(error){
  if(feedback)feedback.textContent='No se pudo eliminar: '+messageError(error);
  button.disabled=false;
 }
});
host.addEventListener('submit',async event=>{
 const form=event.target.closest('form[data-comment-form]');
 if(!form)return;
 event.preventDefault();
 if(!canPostComment())return;
 const activityId=Number(form.dataset.commentForm),activity=task(activityId),thread=form.dataset.commentThread==='dudas'?'dudas':'notes';
 if(!activity)return;
 if(thread==='dudas'&&activity.steps[1]&&!isAdmin()){
  const status=form.querySelector('.comment-feedback');if(status)status.textContent='Revisión finalizada. No se permiten nuevas Dudas.';return;
 }
 const input=form.querySelector('textarea[data-comment-input]'),button=form.querySelector('button[type="submit"]'),feedback=form.querySelector('.comment-feedback');
 const body=input.value.trim();
 if(!body||body.length>2000){feedback.textContent='Escribe entre 1 y 2000 caracteres.';return}
 button.disabled=true;feedback.textContent='Publicando comentario…';
 try{
  const select=form.querySelector('select[data-comment-refs]');
  const refs=thread==='dudas'&&select?[...select.selectedOptions].map(o=>o.value):[];
  const {error}=await cloud.from('activity_comments').insert({project_id:WORKSPACE_ID,activity_id:activityId,body,thread,attachment_refs:refs});
  if(error)throw error;
  input.value='';commentDrafts.delete(thread+':'+activityId);commentFileRefsDrafts.delete(thread+':'+activityId);if(select)[...select.options].forEach(o=>o.selected=false);
  await reloadComments([activityId]);
  const feed=form.closest('.comments-section').querySelector('[data-comment-feed]');
  if(feed)feed.innerHTML=commentListHTML(activity,thread);
  const count=form.closest('.comments-section').querySelector('.comment-count');
  if(count)count.textContent=String(commentsFor(activityId,thread).length);
  feedback.textContent=thread==='dudas'?'Duda publicada.':'Nota publicada.';
 }catch(error){feedback.textContent='No se pudo publicar la nota: '+messageError(error)}
 finally{button.disabled=false}
});
}
bindActivityComments($('board'));
bindActivityComments($('sheet-body'));
$('board').addEventListener('change',async event=>{
 const checkbox=event.target.closest('input[data-vote-stage]');
 if(!checkbox)return;
 const t=task(checkbox.dataset.id),stage=Number(checkbox.dataset.voteStage);
 if(!t||!canApproveStage(t,stage)||t.steps[stage]&&!isAdmin())return;
 checkbox.disabled=true;
 try{
  if(isDirty()){
   await save();
   if(isDirty())throw Error('Guarda los cambios pendientes antes de aprobar.');
  }
  const {data,error}=await cloud.rpc('vote_activity_stage',{
   p_id:Number(t.id),p_stage:stage,p_approved:checkbox.checked
  });
  if(error)throw error;
  await applyApprovalResponse(data);
  syncState('Aprobación registrada');
 }catch(err){checkbox.checked=!checkbox.checked;alert('No se pudo registrar tu aprobación: '+messageError(err));checkbox.disabled=false}
});
function loadDependencyOptions(event){
 const select=event.target.closest('select[data-field="before"],select[data-field="after"]');
 if(!select||select.disabled||select.dataset.loaded)return;
 select.innerHTML=selectOptions(Number(select.dataset.id),select.value,true);select.dataset.loaded='true';
}
document.addEventListener('focusin',loadDependencyOptions);
document.addEventListener('pointerdown',loadDependencyOptions,true);
$('board').addEventListener('focusout',()=>{if(refreshQueued)setTimeout(()=>{if(!editingBoardField()&&!isDirty())scheduleCloudRefresh()},0)});
function applyActivityField(t,field,value){
  if(field==='start'&&value){const error=fsStartError(t,value);if(error)return error}
  if(field==='evidenceProgress'){
   if(!isAdmin())return 'Se requiere acceso de administrador.';
   t.evidenceProgress=Math.max(0,Math.min(100,Number(value)||0));
  }else if(field==='progress'){
   const p=Math.max(0,Math.min(100,Number(value)||0));
   t.progress=p;
   if(p<100)uncheck(t,3);else autoCheck(t,3);
  }else if(field==='before'||field==='after'){
   const err=linkError(t,field,value);if(err)return err;
   t[field]=value;
  }else{
   t[field]=value;
   if(field==='start'||field==='end'){
    if(!requiredDates(t))uncheck(t,0);else autoCheck(t,0);
   }
   if(field==='completedDate'){
    if(!value)uncheck(t,6);else autoCheck(t,6);
   }
  }
 return '';
}
$('board').addEventListener('change',e=>{
 const el=e.target,t=task(el.dataset.id);
 if(!t||!isSignedIn())return;
 if(el.dataset.step!==undefined){
  const i=Number(el.dataset.step);
  if([1,2,4,5].includes(i)||!canEditStep(i))return;
  if(!el.checked)uncheck(t,i);
  else{const err=canCheck(t,i);if(err){alert(err);render();return}t.steps[i]=true}
 }else if(el.dataset.field){
  const field=el.dataset.field,stage=stageForField(field);
  if(!canEditStep(stage))return;
  const value=el.value;
  const error=applyActivityField(t,field,value);
  if(error){alert(error);render();return}
 }else return;
 const place=el.dataset.field||'step-'+el.dataset.step;
 setEditFeedback('field-'+t.id+'-'+place,t.id,place,'saving','Guardando…');
 save();render();
});
$('modal-form').onsubmit=async e=>{e.preventDefault();if(!active||attachmentUploadBusy||!(isAdmin()||active.type==='files'&&canAddDocument()||active.type==='review-files'&&canAddReviewFile(task(active.id))))return;const submitButton=e.target.querySelector('button[type="submit"]');if(submitButton)submitButton.disabled=true;attachmentUploadBusy=['files','review-files'].includes(active.type);let form=new FormData(e.target);let err='';try{
 if(active.type==='proposal-date'){
  const action=active;
  if(await saveEditedProposal(action,String(form.get('proposalStart')||''),String(form.get('proposal')||''))&&active===action)close();
  return;
 }
 if(active.type==='assign'){
  if(!isAdmin())throw Error('Solo el Administrador puede asignar responsables.');
  const selected=[...$('modal-fields').querySelectorAll('input[name="responsible"]:checked')].map(n=>n.value);
  if(Number(active.step)===2&&selected.length===0)
   throw Error('Autorizado requiere al menos un usuario responsable. Selecciona uno antes de guardar.');
  if(isDirty()){
   await save();if(isDirty())throw Error('Primero guarda los cambios pendientes de actividades.');
  }
  const {data,error}=await cloud.rpc('set_activity_responsibles',{
   p_id:Number(active.id),p_stage:Number(active.step),p_users:selected
  });
  if(error)throw error;
  await applyApprovalResponse(data);
  close();
  return;
 }
 if(active.type==='startup'){for(let id of active.ids){let t=task(id);for(let f of ['start','end','completedDate']){let k=f+'-'+id;if(form.has(k))t[f]=String(form.get(k)).trim()}if(requiredDates(t))autoCheck(t,0);if(!requiredDates(t))err=`Las fechas de la actividad ${activityFocus.shortAnnex(t)} deben estar completas y la final no puede ser anterior a la inicial.`}}else if(['files','review-files'].includes(active.type)){
 const action=active,retryId=action.retryId;
 action.retryId=null;$('modal-error').textContent='';renderUploadQueue();
 await uploadSelectedFiles(action,retryId);
 return;
}if(err){$('modal-error').textContent=err;return}await save();if(isDirty()){$('modal-error').textContent='Hay cambios pendientes; pulsa Guardar para reintentar antes de cerrar.';return}attachmentUploadBusy=false;close()}catch(ex){$('modal-error').textContent='No se pudo guardar: '+ex.message}finally{attachmentUploadBusy=false;if(submitButton)submitButton.disabled=false;if(['files','review-files'].includes(active?.type))renderUploadQueue()}};
$('modal-fields').addEventListener('click',async e=>{
 const retry=e.target.closest('button[data-retry-file]');
 if(retry){
  if(!active||attachmentUploadBusy)return;
  active.retryId=retry.dataset.retryFile;
  $('modal-form').requestSubmit();return;
 }
 const recovery=e.target.closest('button[data-recover-upload]');
 if(recovery){
  const section=active?.type==='review-files'?'review':'evidence';
  if(section==='review'?!canAddReviewFile(task(recovery.dataset.id)):!canAddDocument())return;
  recovery.disabled=true;
  try{
   const {data,error}=await cloud.rpc(section==='review'?'complete_review_upload':'complete_activity_upload',{p_upload_id:recovery.dataset.recoverUpload});
   if(error)throw error;
   if(data?.status==='linked'){
    forgetPendingIntent(recovery.dataset.recoverUpload,recovery.dataset.id);
    applyAttachmentServerData(recovery.dataset.id,data.data,data.revision);
    $('modal-error').textContent='Anexo recuperado correctamente.';
   }else $('modal-error').textContent='El archivo todavía no está completo en Storage. Selecciónalo nuevamente para continuar la carga.';
   const current=task(recovery.dataset.id);
   if(current)$('attachment-list').innerHTML=attachmentList(current,section);
  }catch(err){$('modal-error').textContent='No se pudo recuperar: '+messageError(err)}
  finally{recovery.disabled=false}
  return;
 }
 const button=e.target.closest('button[data-remove-file]');
 const section=active?.type==='review-files'?'review':'evidence';
 if(!button||(section==='review'?!canRemoveReviewFile(task(button.dataset.id)):!canDeleteDocument())||attachmentUploadBusy)return;
 const t=task(button.dataset.id),fileId=button.dataset.removeFile;
 if(!t||!confirm('¿Quitar este anexo de la actividad?'))return;
 button.disabled=true;
 try{
  // Never overwrite unsaved Proposal description or other activity edits.
  if(isDirty()){
   await save();
   if(isDirty())throw Error('Guarda los cambios pendientes antes de quitar archivos.');
  }
  const {data,error}=await cloud.rpc(section==='review'?'remove_review_file':'remove_activity_file',{p_activity_id:Number(t.id),p_file_id:fileId});
  if(error)throw error;
  if(!data?.data)throw Error('No se confirmó la eliminación');
  applyAttachmentServerData(t.id,data.data,data.revision);
  if(data.removed_file?.path){
   try{await deleteFile(data.removed_file,section)}
   catch(error){alert('Se quitó la referencia, pero el archivo aún debe eliminarse de Storage: '+messageError(error))}
  }
  $('modal-error').textContent='Anexo eliminado correctamente.';
 }catch(err){$('modal-error').textContent='No se pudo quitar el anexo: '+messageError(err)}
 finally{button.disabled=false}
});
document.addEventListener('click',async e=>{
 const open=e.target.closest('[data-preview]');
 if(open){
  e.preventDefault();const t=task(open.dataset.id),meta=[...(t?.attachments||[]),...(t?.reviewAttachments||[])].find(x=>x.id===open.dataset.preview);
  if(meta)await previewAttachment(t,meta);
  return;
 }
 const a=e.target.closest('[data-download]');
 if(!a)return;
 e.preventDefault();
 const t=task(a.dataset.id),meta=[...(t?.attachments||[]),...(t?.reviewAttachments||[])].find(x=>x.id===a.dataset.download);
 if(!meta)return;
 try{
  const signed=await signedAttachmentUrl(meta),url=new URL(signed);
  url.searchParams.set('download',meta.name||'archivo');
  const link=document.createElement('a');link.href=url.toString();link.download=meta.name||'archivo';
  document.body.appendChild(link);link.click();link.remove();
 }catch(err){alert('No se pudo descargar: '+messageError(err))}
});
$('attachment-preview-close').onclick=closeAttachmentPreview;
$('attachment-preview').addEventListener('click',e=>{if(e.target===$('attachment-preview'))closeAttachmentPreview()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('attachment-preview').hidden)closeAttachmentPreview()});
$('modal-fields').addEventListener('change',e=>{
 if(e.target.id!=='attachments-input'||!active||attachmentUploadBusy)return;
 addUploadFiles(active,e.target.files);e.target.value='';renderUploadQueue();
});

const newActivityDialog=$('new-activity-dialog');
let creationRequest='',newParents=new Map();
function resetCreation(category,suggestedId){
 $('new-activity-form').reset();creationRequest=crypto.randomUUID();
 $('new-activity-category').innerHTML=workCategoryOptions(category);
 $('new-activity-plan').hidden=!canEditStep(0);$('new-predecessor-label').hidden=!isAdmin();
 $('new-activity-error').textContent='';$('new-activity-saved').textContent='';
 $('new-activity-start').min='';$('new-activity-end').min='';
 const rows=criticalMode?criticalActivities.map(r=>({...r.data,id:r.id})):[...allActivityIndex.values()];
 const multi=activityFocus.mixedYears(rows);
 const parentLabel=t=>activityFocus.shortAnnex(t,multi)+' · '+t.title;
 newParents=new Map(rows.map(t=>[parentLabel(t),t]));
 $('new-predecessors').innerHTML=isAdmin()?[...newParents].map(([label])=>'<option value="'+esc(label)+'"></option>').join(''):'';
 const shortcut=$('new-use-parent'),source=rows.find(t=>t.id===suggestedId);
 shortcut.value=source?parentLabel(source):'';
 shortcut.textContent=source?'Usar '+activityFocus.shortAnnex(source,multi)+' como predecesora':'';
 updateNewParent();
}
function openActivityCreation(category,suggestedId){
 if(!canAddActivity()||newActivityDialog.open)return;
 resetCreation(category,suggestedId);
 newActivityDialog.showModal();
}
$('add').onclick=()=>openActivityCreation(activeCategory);
function selectedNewParent(){
 const value=$('new-predecessor').value.trim();
 if(!value||!isAdmin())return null;
 if(newParents.has(value))return newParents.get(value).id;
 const same=[...newParents.values()].filter(t=>[t.annex,activityFocus.shortAnnex(t)].some(code=>String(code).toLowerCase()===value.toLowerCase()));
 return same.length===1?same[0].id:null;
}
function newStartLimit(){
 const parent=selectedNewParent();
 return parent?fsStartLimit({id:-1,after:parent}):{min:'',missing:''};
}
function updateNewParent(){
 const limit=newStartLimit(),shortcut=$('new-use-parent');
 $('new-activity-start').min=limit.min;
 $('new-activity-limit').textContent=fsStartHint(limit)||'Las fechas y la predecesora son opcionales.';
 shortcut.hidden=!shortcut.value||!!$('new-predecessor').value.trim();
}
$('new-use-parent').onclick=()=>{
 $('new-predecessor').value=$('new-use-parent').value;
 updateNewParent();
 $('new-activity-start').focus();
};
$('new-predecessor').oninput=updateNewParent;
$('new-activity-start').oninput=()=>{$('new-activity-end').min=$('new-activity-start').value};
$('new-activity-cancel').onclick=()=>newActivityDialog.close();
newActivityDialog.addEventListener('cancel',event=>{if($('new-activity-submit').disabled)event.preventDefault()});
$('new-activity-form').onsubmit=async event=>{
 event.preventDefault();
 const buttons=['new-activity-submit','new-activity-another','new-activity-cancel'].map($);
 const title=$('new-activity-title').value.trim(),category=$('new-activity-category').value;
 const again=event.submitter===$('new-activity-another'),account=currentAccount;
 if(!canAddActivity()||buttons[0].disabled||!newActivityDialog.open)return;
 const start=$('new-activity-start').value,end=$('new-activity-end').value;
 const query=$('new-predecessor').value.trim(),parent=selectedNewParent(),limit=newStartLimit();
 const error=$('new-activity-error');
 if(!title){error.textContent='Escribe la descripción de la actividad.';$('new-activity-title').focus();return}
 if(query&&!parent){error.textContent='Selecciona una actividad de la lista de predecesoras.';return}
 if(Boolean(start)!==Boolean(end)||start&&start>end){error.textContent='Completa ambas fechas o deja ambas vacías.';return}
 if(start&&(limit.missing||limit.min>start)){error.textContent=fsStartHint(limit);return}
 buttons.forEach(b=>b.disabled=true);error.textContent='';
 try{
  const {data,error:err}=await cloud.rpc('dydem_create_planned_activity',{p_request:creationRequest,p_title:title,p_category:category,p_start:start||null,p_end:end||null,p_predecessor:parent});
  if(err)throw err;if(account!==currentAccount)return;
  ++loadSequence;rememberRow(data);collapsedActivities.add(String(data.id));persistCollapsed();
  if(configuredLinks&&parent)configuredLinks[data.id]={ids:[parent],included:true};
  if(!isDirty()){displayCategoryRows([...cachedRows.values()]);render()}
  const label='Actividad '+activityFocus.shortAnnex(data.data)+' guardada.';
  scheduleCloudRefresh();
  if(!again){newActivityDialog.close();syncState(label)}
  if(criticalMode){
   try{showCreatedActivity(data,parent)}
   catch{syncState(label+' Actualiza el Gantt para verla.',true)}
  }
  if(again){resetCreation(category);$('new-activity-saved').textContent=label;$('new-activity-title').focus()}
 }catch(err){error.textContent=messageError(err)}
 finally{buttons.forEach(b=>b.disabled=false)}
};
$('return-results').onclick=returnToResults;
for(const view of ['activities','timeline','agenda']){
 const tab=$('tab-'+view);
 tab.onclick=()=>{switchRubroView(view);render();if(view==='activities')loadVisibleComments()};
 tab.onkeydown=e=>{
  if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
  e.preventDefault();const views=['activities','timeline','agenda'];
  const next=e.key==='Home'?views[0]:e.key==='End'?views[2]:views[(views.indexOf(view)+(e.key==='ArrowRight'?1:2))%3];
  $('tab-'+next).click();$('tab-'+next).focus({preventScroll:true});
 };
}
$('pending-approvals-banner').onclick=()=>{
 if(criticalMode)closeCriticalPath();switchRubroView('activities',false);
 pinnedActivityId=null;activityListFilter='approval';render();
 $('activity-filter-approval').focus();$('activity-list-heading').scrollIntoView({block:'start'});
};
for(const menu of document.querySelectorAll('.ux-menu')){
 menu.addEventListener('click',e=>{if(e.target.closest('button'))menu.open=false});
 document.addEventListener('click',e=>{if(!menu.contains(e.target))menu.open=false});
 menu.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.open=false;menu.querySelector('summary').focus()}});
}
function diagramLegend(critical){
 return '<div class="ux-legend" aria-label="Leyenda del calendario"><span><i class="ux-today"></i>Hoy</span><span><i class="ux-delay"></i>Días desde el fin original</span><span><b class="ux-marker">② ③ …</b>Reprogramaciones</span>'+
 (critical?'<span><b class="ux-prev">↳</b>Entra de predecesora</span><span><b class="ux-next">↗</b>Sale hacia sucesora</span>':'<span><b class="ux-real">◆</b>Fin real de obra</span>')+'</div>';
}
$('timeline-key').innerHTML=diagramLegend(false);$('gantt-key').innerHTML=diagramLegend(true);
$('timeline-today').onclick=()=>{
 const host=$('timeline'),mark=host.querySelector('.tl-today-tag');
 const pinned=host.querySelector('.planning-annex')?.offsetWidth||0;
 if(mark)host.scrollLeft+=mark.getBoundingClientRect().left+mark.offsetWidth/2-host.getBoundingClientRect().left-(host.clientWidth+pinned)/2;
};
$('activity-filters').addEventListener('click',event=>{
 const button=event.target.closest('button[data-activity-filter]');
 if(!button||!Object.hasOwn(activityFocus.filters,button.dataset.activityFilter))return;
 pinnedActivityId=null;activityListFilter=button.dataset.activityFilter;render();
});
$('activity-filters-clear').onclick=()=>{
 pinnedActivityId=null;activityListFilter='all';render();$('activity-filter-all').focus();
};
$('save').onclick=()=>save();
$('backup').onclick=()=>{if(!isAdmin())return;let blob=new Blob([JSON.stringify({obra:'DYDEM',rubro:categoryName(),version:5,exportedAt:new Date().toISOString(),tasks},null,2)],{type:'application/json'});let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='respaldo_dydem_'+categoryName().toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,30)+'_'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)};
$('import').onclick=()=>{if(isAdmin())$('importfile').click()};
$('importfile').onchange=async e=>{if(!isAdmin())return;try{let data=JSON.parse(await e.target.files[0].text());if(!Array.isArray(data.tasks))throw Error('Archivo inválido');if(!confirm('La importación inicial solo se permite cuando la base de datos está vacía. Los archivos adjuntos no se transfieren en el JSON y deberán subirse de nuevo. ¿Continuar?'))return;syncState('Importando…',false,true);const {data:response,error}=await cloud.rpc('import_initial_activities',{p_activities:data.tasks.map(migrate)});if(error)throw error;collapsedActivities.clear();await reloadActivities(true);tasks.forEach(t=>collapsedActivities.add(String(t.id)));persistCollapsed();render();alert('Importadas '+response+' actividades. Recuerda volver a subir los anexos originales.')}catch(err){syncState('Error de importación',true);alert('Error al importar: '+messageError(err))}e.target.value=''};
let releasePrintReport=null;
function printWindow(title,content,css,landscape=false){
 releasePrintReport?.();
 const opener=document.activeElement,previousTitle=document.title;
 const report=document.createElement('div');
 report.id='dydem-print-report';report.hidden=true;
 // Only the report is printed. Its typography and page breaks stay independent of the app.
 const shadow=report.attachShadow({mode:'open'});
 const styles=document.createElement('style'),body=document.createElement('body');
 styles.textContent='*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#18243b;margin:0}'+css;
 body.innerHTML=content;
 shadow.append(styles,body);
 const printStyle=document.createElement('style');
 printStyle.media='print';
 printStyle.textContent=`
  @page{size:A4 ${landscape?'landscape':'portrait'};margin:${landscape?'7mm':'9mm'}}
  html,body{display:block!important;margin:0!important;padding:0!important;background:white!important}
  body > :not(#dydem-print-report){display:none!important}
  #dydem-print-report{display:block!important}
 `;
 function release(restoreFocus=false){
  if(releasePrintReport!==release)return;
  releasePrintReport=null;
  window.removeEventListener('afterprint',afterPrint);
  document.removeEventListener('pointerdown',nextInteraction,true);
  document.removeEventListener('keydown',nextInteraction,true);
  report.remove();printStyle.remove();
  if(document.title===title)document.title=previousTitle;
  if(restoreFocus&&document.activeElement===document.body&&opener?.isConnected)opener.focus({preventScroll:true});
 }
 function afterPrint(){setTimeout(()=>release(true),0)}
 function nextInteraction(){release()}
 releasePrintReport=release;
 document.head.append(printStyle);
 document.body.append(report);
 document.title=title;
 window.addEventListener('afterprint',afterPrint,{once:true});
 // Some browsers omit afterprint on Cancel. Discard the hidden report on the
 // next interaction without taking focus from the control the user is opening.
 document.addEventListener('pointerdown',nextInteraction,true);
 document.addEventListener('keydown',nextInteraction,true);
 try{window.print()}
 catch{release(true);alert('No se pudo abrir la impresión. Vuelve a pulsar el botón de exportar.')}
}
function pdf(){
 const wi=weekInfo(),tr=(k,v)=>`<tr><th>${esc(k)}</th><td>${esc(v??'—')}</td></tr>`;
 const approvalText=(t,i)=>{const users=stagePeople(t,i),accepted=new Set(approvedPeople(t,i));return users.length?users.map(id=>responsibleName(id)+' — '+(accepted.has(id)?'Aprobó':'Pendiente')).join(' | '):'Sin responsables asignados'};
 const body=tasks.map(t=>{
  const current=t.steps[6]?'Finalizado':names[Math.max(0,t.steps.findIndex(x=>!x))];
  return `<section class="activity"><h2>Anexo ${esc(t.annex)} · ${esc(t.title)}</h2><table>
  ${tr('Semana de alta',t.weekStart+' al '+t.weekEnd)}${tr('Etapa actual',current)}${tr('Estado',status(t))}
  ${tr('Inicio tentativo',t.start)}${tr('Terminación propuesta original',t.end)}${activityFocus.deadline(t).proposals.map(p=>tr('Propuesta '+p.number,activityFocus.periodText(p))).join('')}${activityFocus.deadline(t).days?tr('Días desde el fin original',activityFocus.deadline(t).days):''}
  ${activityFocus.deadline(t).revised?tr('Último compromiso',commitmentText(activityFocus.deadline(t))):''}
  ${tr('Puede empezar cuando termine',viewerLinkedActivity(t.after))}
  ${tr('Al terminar, permite iniciar',viewerLinkedActivity(t.before))}
  ${tr('Revisión · Usuarios Responsables',approvalText(t,1))}
  ${tr('Autorización · Usuarios Responsables',approvalText(t,2))}
  ${tr('Descripción de Revisión',t.proposalDescription||'Sin descripción')}
  ${tr('Archivos de Revisión',t.reviewAttachments.length?t.reviewAttachments.map(a=>a.name).join(', '):'Sin archivos')}
  ${tr('Avance de Obra',t.progress+' %')}${tr('Fecha real de término de obra',t.workCompletedDate||'Sin fecha')}
  ${tr('Verificación · Usuarios Responsables',approvalText(t,4))}
  ${tr('Progreso de Evidencia',evidencePct(t)+' %')}${tr('Evidencia obligatoria',t.attachments.length?t.attachments.map(a=>a.name).join(', '):'Pendiente')}
  ${tr('Finalizado',t.steps[6]?'Sí':'Pendiente')}
  ${t.completedDate?tr('Fecha de finalización',t.completedDate):''}</table></section>`;
 }).join('');
 const content=`<h1>Actividades Obra DYDEM</h1><p>Semana ${wi.week} · ${wi.start} al ${wi.end} · Reporte generado ${new Date().toLocaleDateString('es-MX')}</p><p>Total: ${tasks.length}</p>${body}`;
 const css=`h1{font-size:19px}h2{font-size:12px}.activity{border:1px solid #bdc8d8;border-radius:5px;padding:9px;margin:12px 0;break-inside:avoid}table{width:100%;border-collapse:collapse}td,th{border:1px solid #cfd8e4;padding:5px 7px;text-align:left;vertical-align:top}th{background:#edf1f7;width:35%}`;
 printWindow('DYDEM - '+categoryName()+' - Reporte de actividades',content,css);
}
function pdfTimeline(){
 const filtered=rubroView==='timeline'&&timelineFiltered,items=filtered?calendarItems():tasks;
 const backlog=items.filter(scheduleIssue),scheduled=items.filter(t=>!scheduleIssue(t));
 const d=timelineData(scheduled),DAYS=28,WEEKS=4,MAX_ROWS=22,dayMS=86400000;
 const today=new Date(),todayISO=activityFocus.todayISO(today),todayDay=d.day(todayISO);
 const generated=today.toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'});
 const fDate=n=>{const a=new Date(n*dayMS);return String(a.getUTCDate()).padStart(2,'0')+'/'+String(a.getUTCMonth()+1).padStart(2,'0')};
 const pct=n=>(n*100/DAYS).toFixed(5);
 const clip=(a,b,start)=>{
  if(a===null||b===null||a>b)return null;
  const x=Math.max(a,start),y=Math.min(b,start+DAYS-1);
  return x<=y?{left:pct(x-start),width:pct(y-x+1),days:y-x+1,fromEarlier:a<start,toLater:b>start+DAYS-1}:null;
 };
 const records=scheduled.map(registered=>{
  const t=referenceTask(registered);
  const a=d.day(t.start),b=d.day(t.end);
  const real=d.valid(t.workCompletedDate)?d.day(t.workCompletedDate):null;
  const due=activityFocus.deadline(t,todayISO);
  const latest=due.proposals.at(-1);
  const proposals=calendarPeriods(due,d.day),until=due.until?d.day(due.until):null;
  return {t,due,latest,from:latest?d.day(latest.start||latest.date):a,to:latest?d.day(latest.date):b,real,proposals,
   segments:activityFocus.proposalSegments(proposals,until),
   delayStart:!latest&&due.days?b+1:null,delayEnd:until};
 });
 const weeksCount=Math.max(1,Math.ceil(d.total/DAYS)),pages=[],sections=[];
 for(let block=0;block<weeksCount&&(scheduled.length||!backlog.length);block++){
  const from=d.lo+block*DAYS,to=from+DAYS-1;
  const visible=records.filter(r=>clip(r.from,r.to,from)||r.segments.some(p=>clip(p.start,p.end,from))||clip(r.delayStart,r.delayEnd,from)||r.real!==null&&r.real>=from&&r.real<=to||r.proposals.some(p=>p.number>1&&p.day>=from&&p.day<=to));
  const parts=Math.max(1,Math.ceil(visible.length/MAX_ROWS));
  for(let part=0;part<parts;part++){
   const chosen=visible.slice(part*MAX_ROWS,(part+1)*MAX_ROWS);
   sections.push({block,part,parts,from,to,visible,chosen});
  }
 }
 cgPrintContinuations(sections,page=>page.chosen.map(r=>r.t.id));
 for(const section of sections){
   const {block,part,parts,from,to,visible,chosen}=section;
   const rowHeight=chosen.length<=15?8.7:chosen.length<=18?7.5:chosen.length<=20?6.7:6.15;
   const weekHeader=Array.from({length:WEEKS},(_,n)=>{
    const first=from+n*7,monday=new Date(first*dayMS);
    const wk=weekInfo(new Date(monday.getUTCFullYear(),monday.getUTCMonth(),monday.getUTCDate()));
    return `<div class="rp-week rp-${n%2?'white':'blue'}">Sem-${wk.week}</div>`;
   }).join('');
   const days=Array.from({length:DAYS},(_,i)=>{
    const day=from+i;
    return `<div class="rp-day rp-${Math.floor(i/7)%2?'white':'blue'} ${day===todayDay?'rp-today-date':''}">${cgPrintDateCells(day)}</div>`;
   }).join('');
   const bg=Array.from({length:DAYS},(_,i)=>`<span class="rp-cell rp-${Math.floor(i/7)%2?'white':'blue'} ${i%7===0?'rp-week-edge':''}"></span>`).join('');
   const rows=chosen.map(r=>{
    const t=r.t,main=clip(r.from,r.to,from),overrun=clip(r.delayStart,r.delayEnd,from);
    const st=status(t),done=st==='Terminado',pending=st==='Por empezar',built=!done&&!pending&&isBuilt(t);
    const cls=done?'rp-finished':pending?'rp-pending':built?'rp-built':'rp-active';
    const verified=!!t.steps?.[4];
    const dot=verified?'rp-verified-dot':done?'rp-done-dot':pending?'rp-pending-dot':'rp-active-dot';
    const progress=Math.max(0,Math.min(100,Number(t.progress)||0));
    const name=String(t.title||'Sin descripción');
    function activityBar(rect,p,kind=''){
     const short=rect.days<=2;
     const label=`<span class="rp-dot ${dot}"></span>${short?'':`<span class="rp-name">${esc(name)}</span>`}`;
     const periodText=p?activityFocus.periodText(p):t.start+' – '+t.end;
     return `<div class="rp-bar ${cls} ${kind} ${overrun?'rp-joined':''} ${short?'rp-short':''} ${rect.days===1?'rp-tiny':''} ${rect.fromEarlier?'rp-from-previous':''} ${rect.toLater?'rp-to-next':''}" style="left:${rect.left}%;width:${rect.width}%" title="${esc(t.annex)} · ${esc(name)} · ${esc(periodText)} · ${progress}%"><div class="rp-bar-label">${label}</div><span class="rp-progress"><span style="width:${progress}%"></span></span></div>`;
    }
    const delayLabel=r.due.days+' día'+(r.due.days===1?'':'s')+' desde el fin original';
    const delayBar=rect=>`<div class="rp-delay ${rect.fromEarlier?'rp-from-previous':''} ${rect.toLater?'rp-to-next':''}" style="left:${rect.left}%;width:${rect.width}%" title="${esc(t.annex)} · ${delayLabel} · ${r.due.original} a ${r.due.until}">${r.latest&&rect.days>=4?delayLabel:''}</div>`;
    const band=proposalBandHTML(r.segments,(a,b)=>clip(a,b,from),(part,rect)=>part.kind==='delay'?delayBar(rect):
     activityBar(rect,part.period,part.kind==='original'?'rp-original':'rp-previous'));
    const bar=main?activityBar(main,r.latest):'';
    const late=overrun?delayBar(overrun):'';
    const actual=r.real!==null&&r.real>=from&&r.real<=to?
      `<span class="rp-actual" style="left:${pct(r.real-from+.5)}%" title="Fin real: ${esc(t.workCompletedDate)}">◆</span>`:'';
    const revision=proposalMarkers(r.proposals.filter(p=>p.day>=from&&p.day<=to),'rp-revised',p=>pct(p.day-from+.5)+'%');
    const continuedLabel=!main&&!r.segments.some(p=>p.kind!=='delay'&&clip(p.start,p.end,from))&&(band||overrun||revision)?`<span class="rp-continuation-label">${esc(activityFocus.shortAnnex(t))} · ${esc(name)}</span>`:'';
    return `<div class="rp-row${r.latest?' rp-reprogrammed':''}" data-activity="${esc(t.id)}"><div class="rp-cells">${bg}</div>${late}${band}${bar}${actual}${revision}${continuedLabel}</div>`;
   }).join('');
   const todayLine=todayDay>=from&&todayDay<=to?`<span class="rp-today-line" style="left:${pct(todayDay-from+.5)}%"><b>HOY</b></span>`:'';
   const number=pages.length+1;
   const footerCount=chosen.length?`Actividades ${part*MAX_ROWS+1}–${part*MAX_ROWS+chosen.length} de ${visible.length} en este periodo`:'Sin actividades programadas en este periodo';
   const more=parts>1?` · Grupo ${part+1} de ${parts}`:'';
   pages.push(`<section class="rp-sheet" style="--rp-row-height:${rowHeight}mm">
    <header class="rp-heading"><div><h1>DYDEM · ${esc(categoryName())}</h1><p>Periodo: ${fDate(from)} – ${fDate(to)} · 4 semanas por hoja${filtered?' · Resultados filtrados':''}</p></div>
    <div class="rp-info">Bloque semanal ${block+1} de ${weeksCount}${more}<br>Generado ${esc(generated)}</div></header>
    <div class="rp-board">
     <div class="rp-code-column"><strong>Anexo</strong>${chosen.map(({t})=>`<div>${esc(activityFocus.shortAnnex(t))}${cgCarryHTML(section.continuations.get(t.id),true)}</div>`).join('')}</div>
     <div class="rp-calendar"><div class="rp-weeks">${weekHeader}</div><div class="rp-days">${days}</div>
      <div class="rp-rows">${rows||'<div class="rp-no-activities">No hay actividades programadas en estas cuatro semanas.</div>'}</div>
      ${todayLine}
     </div>
    </div>
    <footer class="rp-footer"><div class="rp-legend">
     <span><i class="rp-pending-dot"></i>Por empezar</span>
     <span><i class="rp-active-dot"></i>En proceso</span>
     <span><i class="rp-done-dot"></i>Obra terminada</span>
     <span><i class="rp-finished-key"></i>Finalizado</span>
     <span><i class="rp-delay-key"></i>Retraso desde el fin original</span><span style="color:#63369a">② ③ … Reprogramaciones</span>
     ${section.continuations.size?'<span style="color:#105956">H = hoja</span>':''}
    </div><span>${footerCount} · Página ${number} de __TOTAL__</span></footer>
   </section>`);
 }
 for(let i=0;i<backlog.length;i+=12){
  const lines=backlog.slice(i,i+12).map(t=>'<tr><td>'+esc(activityFocus.shortAnnex(t))+'</td><td>'+esc(t.title)+'</td><td>'+esc(scheduleIssue(t))+'</td><td>'+esc(shortDate(t.workCompletedDate))+'</td></tr>').join('');
  pages.push('<section class="rp-sheet"><h1>'+esc(categoryName())+' · Por programar</h1><table class="rp-backlog"><thead><tr><th>Anexo</th><th>Actividad</th><th>Fecha pendiente</th><th>Fin real</th></tr></thead><tbody>'+lines+'</tbody></table><p>Página '+(pages.length+1)+' de __TOTAL__</p></section>');
 }
 const css=`
 .rp-backlog{width:100%;border-collapse:collapse;table-layout:fixed}.rp-backlog td,.rp-backlog th{text-align:left;border-bottom:1px solid #ccd7df;padding:1.6mm;overflow-wrap:anywhere}.rp-backlog td:nth-child(2){width:48%}.rp-backlog th:first-child{width:12%}.rp-backlog th:nth-child(2){width:50%}
 @page{size:A4 landscape;margin:7mm}
 *{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
 html,body{margin:0!important;padding:0!important;background:#fff!important;color:#1a293e;font-family:Arial,Helvetica,sans-serif}
 .rp-sheet{height:196mm;width:283mm;max-height:196mm;overflow:hidden;position:relative;background:#fff;page-break-inside:avoid;break-inside:avoid}
 .rp-sheet:not(:last-child){page-break-after:always;break-after:page}
 .rp-heading{height:17mm;display:flex;align-items:flex-start;justify-content:space-between;gap:7mm;padding-top:.7mm}
 .rp-heading h1{font-weight:700;font-size:15pt;line-height:1.2;margin:0 0 1.5mm}
 .rp-heading p{font-size:9.6pt;line-height:1.25;margin:0}
 .rp-info{text-align:right;white-space:nowrap;font-size:8.2pt;line-height:1.6;color:#526176;margin-top:.7mm}
 .rp-board{display:grid;grid-template-columns:24mm minmax(0,1fr);margin-top:14mm;width:100%;overflow:hidden}
 .rp-calendar{position:relative;min-width:0}
 .rp-code-column{border-right:1px solid #97a8b9;font-size:8pt;font-variant-numeric:tabular-nums}
 .rp-code-column>strong,.rp-code-column>div{display:flex;align-items:center;padding-left:1mm}
 .rp-code-column>strong{height:18mm;background:#eaf2f7}
 .rp-code-column>div{height:var(--rp-row-height);border-bottom:.4px solid #c8d4dc;white-space:nowrap;flex-direction:column;align-items:flex-start;justify-content:center;line-height:1.05}
 .rp-code-column .print-carry{font-weight:700;font-size:6.3pt;color:#105956;background:#d7efed;border-radius:.5mm;padding:.12mm .45mm}
 .rp-weeks,.rp-days{display:grid;grid-template-columns:repeat(28,minmax(0,1fr));width:100%}
 .rp-weeks{height:8mm}
 .rp-week{grid-column:span 7;border-right:.6px solid #8895a7;border-left:.5px solid #a6b3c2;padding:.8mm 1.1mm;display:flex;align-items:flex-start;font-size:10pt;color:#24354c}
 .rp-days{height:10mm}
 .rp-day{border-right:.4px solid #a6b4c0;display:flex;flex-direction:column;justify-content:center;align-items:center;min-width:0;padding-bottom:3mm;line-height:1.12;color:#22344e;font-size:8pt;font-weight:700}
 .rp-day b{font-size:7.5pt;color:#36536d}
 .rp-day:nth-child(7n+1){border-left:1px solid #8a9caf}
 .rp-today-date{background:#abf1d2!important}
 .rp-blue{background:#dbeeff}.rp-white{background:white}
 .rp-rows{position:relative;width:100%}
 .rp-row{position:relative;height:var(--rp-row-height);width:100%;overflow:hidden}
 .rp-cells{position:absolute;inset:0;display:grid;grid-template-columns:repeat(28,minmax(0,1fr))}
 .rp-cell{min-width:0;border-right:.4px solid #b3becc}
 .rp-cell.rp-week-edge{border-left:1px solid #97a8b9}
 .rp-bar{position:absolute;top:.8mm;bottom:.8mm;z-index:2;border:1pt solid #568bc0;background:#b9ddff;border-radius:2.2mm;overflow:hidden;min-width:0;padding:0 .6mm}
 .rp-bar.rp-pending{background:#ffdba5;border-color:#e3a473}
 .rp-bar.rp-active{background:#b9dcff;border-color:#5e92c2}
 .rp-bar.rp-built{background:#b9dcff;border-color:#5e92c2}
 .rp-bar.rp-finished{background:#c6eed5;border-color:#189458}
 .rp-bar.rp-from-previous{border-left:0;border-top-left-radius:0;border-bottom-left-radius:0}
 .rp-bar.rp-to-next{border-right:0;border-top-right-radius:0;border-bottom-right-radius:0}
 .rp-bar-label{height:calc(100% - 1.15mm);display:flex;align-items:center;min-width:0;gap:1mm;overflow:hidden;white-space:nowrap;font-size:7.4pt;font-weight:700;line-height:1.1}
 .rp-dot,.rp-legend i{width:2.8mm;height:2.8mm;display:inline-block;border-radius:50%;flex:none}
 .rp-dot{border:.3mm solid #fff;box-shadow:0 0 0 .2mm rgba(50,75,103,.2)}
 .rp-pending-dot{background:#e64c51}
 .rp-active-dot{background:#f1c332}
 .rp-done-dot{background:#367ec9}
 .rp-verified-dot{background:#8b50ce}
 .rp-finished-key{background:#17a66b}
 .rp-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
 .rp-tiny .rp-bar-label{gap:.2mm}
 .rp-tiny .rp-dot{width:2.1mm;height:2.1mm}
 .rp-progress{position:absolute;bottom:.5mm;left:1mm;right:1mm;height:1.1mm;border-radius:.7mm;background:rgba(255,255,255,.85);overflow:hidden}
 .rp-progress>span{display:block;height:100%;background:#317bcc;border-radius:.7mm}
 .rp-pending .rp-progress>span{background:#e88050}
 .rp-finished .rp-progress>span{background:#17a66b}
 .rp-revised{position:absolute;z-index:6;color:#542e81;font:bold 6.5pt/1 Arial;bottom:.1mm;transform:translateX(-50%);background:#faf6ff;border:.55pt solid #764a9e;border-radius:2.1mm;min-width:3.5mm;padding:.2mm .4mm;text-align:center}
 .rp-bar.rp-joined{border-top-right-radius:0;border-bottom-right-radius:0}
 .rp-delay{position:absolute;z-index:1;top:.8mm;bottom:.8mm;border:.7pt solid #af807a;border-radius:0 1.5mm 1.5mm 0;background:#ecd6d2}
 .rp-reprogrammed :is(.rp-delay,.rp-bar){box-sizing:border-box;top:.8mm;bottom:.8mm}
 .rp-reprogrammed .rp-delay{display:grid;place-items:center;color:#714e4c;font-size:6pt;white-space:nowrap;overflow:hidden}
 .rp-delay.rp-to-next{border-right:0;border-radius:0}
 .rp-delay.rp-from-previous{border-left:0}
 .rp-actual{position:absolute;z-index:5;top:.2mm;transform:translateX(-50%);font-size:8pt;color:#b22f38}
 .rp-today-line{position:absolute;top:18mm;bottom:0;border-left:1.3pt solid #06ab63;z-index:5;pointer-events:none;overflow:visible}
 .rp-today-line>b{position:absolute;left:0;top:-3mm;transform:translateX(-50%);background:#00ae68;color:white;font-weight:800;font-size:7.8pt;padding:1.15mm 1.5mm;border-radius:1.2mm;white-space:nowrap}
 .rp-no-activities{height:15mm;font-size:9pt;color:#6c7a8b;padding:5mm 2mm;text-align:center;background:#f7faff}
 .rp-continuation-label{position:absolute;z-index:2;left:1mm;top:50%;transform:translateY(-50%);max-width:80%;padding:0 .8mm;font-size:6.3pt;color:#242e40;background:white;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 .rp-undated-label{position:absolute;left:13mm;top:1.4mm;font-size:6.2pt;color:#4e5b6d}
 .rp-footer{position:absolute;bottom:3.2mm;left:0;right:0;display:flex;justify-content:space-between;align-items:center;gap:5mm;color:#46556a;font-size:7.3pt}
 .rp-footer>span{white-space:nowrap}
 .rp-legend{display:flex;flex-wrap:wrap;align-items:center;gap:2.7mm}
 .rp-legend span{display:inline-flex;align-items:center;gap:.9mm;white-space:nowrap}
 .rp-legend i{height:2mm;width:2mm}
 .rp-legend i.rp-delay-key{height:1.3mm;width:3.2mm;border:.6pt solid #af807a;background:#ecd6d2;border-radius:0}
 @media screen{.rp-sheet{margin:0 auto 7mm;outline:1px solid #d5dce5;box-shadow:0 3px 12px #e0e6ed}}
 `;
 printWindow('DYDEM - '+categoryName()+' · 4 semanas por hoja',pages.join('').replaceAll('__TOTAL__',String(pages.length)),css,true);
}
$('pdf').onclick=pdf;$('pdf-timeline').onclick=pdfTimeline;
// Arranque sin datos de ejemplo: la base de datos es la fuente única de verdad.
initPlanningUI();initImpactUI();initObraUI();render();
initializeOnline();
