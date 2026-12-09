// A category owns one shared sequence. Filters only hide rows from that sequence.
const ganttOrder=(()=>{
 let records=new Map(),owner=null,editing=false,saving=false,picked=null,dragId=null,read=0;
 const mode=$('gantt-order-mode'),edit=$('gantt-order-edit'),note=$('gantt-order-note'),dialog=$('gantt-position');
 const category=n=>n.t.workCategory||'';
 const manual=()=>mode.value==='manual';
 const grouped=()=>!['global-date','global-annex'].includes(mode.value);
 const collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
 function annexKey(t){
  const annex=String(t.annex||'').trim().replaceAll('_','-');
  const year=/^(\d{4})/.exec(t.weekCode||t.weekStart||'')?.[1];
  return year&&/^\d{1,2}-\d+$/.test(annex)?year+'-'+annex:annex;
 }
 function compareAnnex(a,b){
  const x=annexKey(a.t),y=annexKey(b.t);
  return Number(!x)-Number(!y)||collator.compare(x,y)||a.id-b.id;
 }
 function compare(a,b){
  if(mode.value==='global-annex'||mode.value==='group-annex')return compareAnnex(a,b);
  if(manual()){
   const ranks=records.get(category(a))?.ranks;
   const diff=(ranks?.get(a.id)??Infinity)-(ranks?.get(b.id)??Infinity);
   if(diff)return diff;
  }
  const start=n=>{
   const latest=mode.value==='global-date'&&ganttFreeDates?cgLatestPeriod(n):null;
   return latest?.startDay??latest?.day??n.earlyStart??n.reference?.from??n.start??Infinity;
  };
  return start(a)-start(b)||a.id-b.id;
 }
 function ordered(nodes,holdRows=false){
  const byCategory=grouped();
  return nodes.slice().sort((a,b)=>(byCategory?cgCompareGroups(a,b):0)||
   (holdRows?ganttNodes.order(a.id)-ganttNodes.order(b.id):0)||compare(a,b));
 }
 function group(n){return displayedCriticalPlan.all.filter(x=>category(x)===category(n)).sort(compare)}
 function index(row){return {...row,ranks:new Map(row.activity_ids.map((id,i)=>[Number(id),i]))}}
 async function load(){
  const account=currentAccount,token=++read;
  if(owner!==account?.id){records.clear();owner=account?.id;editing=false;const saved=storeGet('gantt-order:'+owner);mode.value=[...mode.options].some(o=>o.value===saved)?saved:'date';note.textContent=''}
  const {data,error}=await cloud.from('dydem_gantt_order').select('category,activity_ids,version');
  if(token!==read||account!==currentAccount)return false;
  if(error)throw error;
  const next=new Map(data.map(row=>[row.category,index(row)]));
  const changed=next.size!==records.size||[...next].some(([k,row])=>records.get(k)?.version!==row.version);
  records=next;controls();return changed;
 }
 function controls(){edit.hidden=!manual()||!isAdmin();edit.disabled=saving;mode.disabled=saving;
  edit.setAttribute('aria-pressed',String(editing));edit.textContent=editing?'Terminar de ordenar':'Reordenar'}
 function handle(n,pos){return editing&&manual()&&isAdmin()?'<button type="button" class="gantt-move" draggable="true" data-gantt-move="'+n.id+'" aria-label="Mover a posición · '+esc(n.t.title)+'" title="Arrastrar o elegir posición">⠿ '+pos+'</button>':''}
 mode.onchange=()=>{editing=false;note.textContent='';storeSet('gantt-order:'+currentAccount.id,mode.value);controls();renderCriticalGantt()};
 edit.onclick=()=>{editing=!editing;controls();note.textContent=editing?'Arrastra el asa o púlsala para elegir la posición en el rubro.':'';renderCriticalGantt()};
 async function move(n,pos,ids,version){
  if(saving||!isAdmin()||!criticalMode||!manual())return false;
  const account=currentAccount,cat=category(n),list=ids.filter(id=>id!==n.id);
  if(!Number.isInteger(pos)||pos<1||pos>ids.length)return false;
  list.splice(pos-1,0,n.id);if(list.every((id,i)=>id===ids[i]))return true;
  saving=true;controls();
  try{
   const {data,error}=await cloud.rpc('dydem_save_gantt_order',{p_category:cat,p_ids:list,p_version:version});
   if(account!==currentAccount)return false;
   if(error)throw error;
   ++read;records.set(cat,index(data));note.textContent='Orden del rubro guardado.';renderCriticalGantt();return true;
  }catch(err){if(account===currentAccount){try{await load();renderCriticalGantt()}catch{}note.textContent=messageError(err);$('gantt-position-error').textContent=messageError(err)}return false}
  finally{saving=false;controls()}
 }
 const host=$('critical-gantt');
 host.addEventListener('click',e=>{
  const b=e.target.closest('[data-gantt-move]');if(!b||saving)return;
  const n=displayedCriticalPlan.byId.get(Number(b.dataset.ganttMove));if(!n)return;
  const ids=group(n).map(x=>x.id);picked={n,ids,version:records.get(category(n))?.version??null};
  const input=$('gantt-position-value');input.max=ids.length;input.value=ids.indexOf(n.id)+1;
  $('gantt-position-name').textContent=n.t.title+' · '+cgCategory(n);$('gantt-position-error').textContent='';
  dialog.showModal();input.select();
 });
 $('gantt-position-form').onsubmit=async e=>{e.preventDefault();const p=picked;if(!p||saving)return;
  if(await move(p.n,Number($('gantt-position-value').value),p.ids,p.version))dialog.close()};
 $('gantt-position-cancel').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{picked=null});
 host.addEventListener('dragstart',e=>{
  const b=e.target.closest('[data-gantt-move]');if(!b||saving)return;
  const n=displayedCriticalPlan.byId.get(Number(b.dataset.ganttMove));
  dragId={n,ids:group(n).map(x=>x.id),version:records.get(category(n))?.version??null};
  e.dataTransfer.setData('text/plain',String(n.id));e.dataTransfer.effectAllowed='move';
 });
 function target(e){const r=e.target.closest('[data-critical-row]');return dragId&&r&&dragId.ids.includes(Number(r.dataset.criticalRow))?r:null}
 host.addEventListener('dragover',e=>{const row=target(e);if(!row)return;e.preventDefault();e.dataTransfer.dropEffect='move';row.classList.add('gantt-drop')});
 host.addEventListener('dragleave',e=>e.target.closest('[data-critical-row]')?.classList.remove('gantt-drop'));
 host.addEventListener('drop',e=>{const row=target(e),p=dragId;if(!row)return;e.preventDefault();row.classList.remove('gantt-drop');dragId=null;
  void move(p.n,p.ids.indexOf(Number(row.dataset.criticalRow))+1,p.ids,p.version)});
 host.addEventListener('dragend',()=>{dragId=null;host.querySelectorAll('.gantt-drop').forEach(r=>r.classList.remove('gantt-drop'))});
 return {load,grouped,ordered,handle,positions(nodes){const positions=new Map();if(editing){const counters=new Map();for(const n of [...nodes].sort((a,b)=>cgCompareGroups(a,b)||compare(a,b))){const k=category(n),p=(counters.get(k)||0)+1;counters.set(k,p);positions.set(n.id,p)}}return positions}};
})();
