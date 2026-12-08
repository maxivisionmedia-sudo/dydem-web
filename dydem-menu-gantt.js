// The chart menu opens the same editors as the activity list and planning panel.
(()=>{
 const host=$('critical-gantt'),menu=$('cg-activity-menu'),trigger=$('critical-context-open');
 const commands=[...menu.querySelectorAll('[role="menuitem"]')];
 const native=typeof menu.showPopover==='function';
 let context=null;
 function close(restore=false){
  const prior=context;if(!prior)return;
  context=null;if(native&&menu.matches(':popover-open'))menu.hidePopover();menu.hidden=true;
  if(restore)(prior.opener.isConnected?prior.opener:host.querySelector('[data-critical-row="'+prior.id+'"] .critical-row-label'))?.focus({preventScroll:true});
 }
 function show(id,opener,x,y){
  const node=displayedCriticalPlan?.byId.get(id);
  if(!isAdmin()||!criticalMode||!node)return;
  close();context={id,opener,account:currentAccount};
  menu.querySelector('[data-cg-action="dates"]').textContent=editingFreeProposal(host.id,node.due)&&dateResizeAllowed(node.t,node.due)?proposalEditTitle(node.due):'Fechas y propuestas';
  $('cg-menu-title').textContent=activityRef(node.t);
  menu.hidden=false;menu.style.left='0';menu.style.top='0';if(native)menu.showPopover();
  const r=menu.getBoundingClientRect(),margin=6;
  menu.style.left=Math.max(margin,Math.min(x,document.documentElement.clientWidth-r.width-margin))+'px';
  menu.style.top=Math.max(margin,Math.min(y,document.documentElement.clientHeight-r.height-margin))+'px';
  commands[0].focus({preventScroll:true});
 }
 host.addEventListener('contextmenu',e=>{
  const row=e.target.closest('[data-critical-row]');if(!row||!isAdmin()||!criticalMode)return;
  e.preventDefault();
  const opener=e.target.closest('button')||row.querySelector('.critical-row-label'),r=opener.getBoundingClientRect();
  show(Number(row.dataset.criticalRow),opener,e.clientX||r.left,e.clientY||r.bottom);
 });
 host.addEventListener('keydown',e=>{
  if(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10'))return;
  const row=e.target.closest('[data-critical-row]');if(!row)return;
  e.preventDefault();const r=e.target.getBoundingClientRect();show(Number(row.dataset.criticalRow),e.target,r.left,r.bottom);
 });
 trigger.onclick=()=>{const r=trigger.getBoundingClientRect();show(criticalSelectedId,trigger,r.left,r.bottom)};
 menu.addEventListener('toggle',()=>{if(native&&!menu.matches(':popover-open')){context=null;menu.hidden=true}});
 menu.addEventListener('keydown',e=>{
  const i=commands.indexOf(document.activeElement),n=commands.length;
  if(e.key==='Escape'){e.preventDefault();close(true);return}
  if(e.key==='Tab'){close(true);return}
  const next={ArrowDown:(i+1)%n,ArrowUp:(i+n-1)%n,Home:0,End:n-1}[e.key];
  if(next!==undefined){e.preventDefault();commands[next].focus()}
 });
 menu.addEventListener('click',async e=>{
  const action=e.target.closest('[data-cg-action]')?.dataset.cgAction,s=context;
  if(!action||!s)return;close();
  if(!isAdmin()||!criticalMode||s.account!==currentAccount||!displayedCriticalPlan?.byId.has(s.id))return;
  const n=displayedCriticalPlan.byId.get(s.id);
  if(action==='dates'&&editingFreeProposal(host.id,n.due)&&dateResizeAllowed(n.t,n.due)){openDatePicker(host,s.id,'start');return}
  if(action==='card'||action==='dates'){await openActivitySheet(s.id,action,s.opener);return}
  if(action==='field'){await showObra('field',s.id);return}
  if(ganttNodes.busy)await ganttNodes.flush();
  if(!criticalMode||s.account!==currentAccount||!displayedCriticalPlan?.byId.has(s.id))return;
  if(criticalSelectedId!==s.id&&hasUnsavedCriticalDraft()&&!confirm('¿Descartar la edición pendiente de dependencias para cambiar de actividad?'))return;
  ganttNodes.reset();criticalSelectedId=s.id;renderCriticalGantt();
  const section=$('critical-config-panel').querySelector('.rel-bulk');
  if(section){section.open=true;$('predecessor-search').focus()}
 });
 document.addEventListener('pointerdown',e=>{if(context&&!menu.contains(e.target)&&!trigger.contains(e.target))close()});
 host.addEventListener('scroll',()=>close(),{passive:true});
 window.addEventListener('resize',()=>close());
})();
