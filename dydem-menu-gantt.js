// The chart menu opens the same editors as the activity list and planning panel.
(()=>{
 const host=$('critical-gantt'),menu=$('cg-activity-menu'),trigger=$('critical-context-open');
 const commands=[...menu.querySelectorAll('[role="menuitem"]')];
 // Manual popover keeps the right button release from dismissing the menu on platforms
 // that dispatch contextmenu on mouse down. Outside clicks and Escape are handled below.
 const native=typeof menu.showPopover==='function';
 let context=null;
 function close(restore=false){
  const prior=context;if(!prior)return;
  context=null;if(native&&menu.matches(':popover-open'))menu.hidePopover();menu.hidden=true;
  if(restore)(prior.opener.isConnected?prior.opener:host.querySelector('[data-critical-row="'+prior.id+'"] .critical-row-label'))?.focus({preventScroll:true});
 }
 function show(id,opener,x,y,category=activeCategory){
  const node=displayedCriticalPlan?.byId.get(id);
  if(!isAdmin()||!criticalMode||!displayedCriticalPlan||(id!==null&&!node))return;
  close();
  context={id,opener,category:node?node.t.workCategory||'':category,account:currentAccount,left:host.scrollLeft,top:host.scrollTop};
  for(const button of commands)button.hidden=!node&&button.dataset.cgAction!=='add';
  if(node)menu.querySelector('[data-cg-action="dates"]').textContent=editingFreeProposal(host.id,node.due)&&dateResizeAllowed(node.t,node.due)?proposalEditTitle(node.due):'Fechas y propuestas';
  $('cg-menu-title').textContent=node?activityRef(node.t):category||'Ruta crítica';
  menu.hidden=false;menu.style.left='0';menu.style.top='0';if(native)menu.showPopover();
  const r=menu.getBoundingClientRect(),margin=6;
  menu.style.left=Math.max(margin,Math.min(x,document.documentElement.clientWidth-r.width-margin))+'px';
  menu.style.top=Math.max(margin,Math.min(y,document.documentElement.clientHeight-r.height-margin))+'px';
  commands.find(button=>!button.hidden).focus({preventScroll:true});
 }
 host.addEventListener('contextmenu',e=>{
  if(!isAdmin()||!criticalMode||!displayedCriticalPlan)return;
  const row=e.target.closest('[data-critical-row]');
  e.preventDefault();
  const opener=e.target.closest('button')||row?.querySelector('.critical-row-label')||host;
  const category=e.target.closest('[data-gantt-category]')?.dataset.ganttCategory;
  const r=opener.getBoundingClientRect();
  show(row?Number(row.dataset.criticalRow):null,opener,e.clientX||r.left,e.clientY||r.bottom,category);
 });
 host.addEventListener('keydown',e=>{
  if(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10'))return;
  const row=e.target.closest('[data-critical-row]');if(!row)return;
  e.preventDefault();const r=e.target.getBoundingClientRect();show(Number(row.dataset.criticalRow),e.target,r.left,r.bottom);
 });
 trigger.onclick=()=>{const r=trigger.getBoundingClientRect();show(criticalSelectedId,trigger,r.left,r.bottom)};
 menu.addEventListener('toggle',()=>{if(native&&!menu.matches(':popover-open')){context=null;menu.hidden=true}});
 menu.addEventListener('keydown',e=>{
  const visible=commands.filter(button=>!button.hidden);
  const i=visible.indexOf(document.activeElement),n=visible.length;
  if(e.key==='Escape'){e.preventDefault();close(true);return}
  if(e.key==='Tab'){close(true);return}
  const next={ArrowDown:(i+1)%n,ArrowUp:(i+n-1)%n,Home:0,End:n-1}[e.key];
  if(next!==undefined){e.preventDefault();visible[next].focus()}
 });
 menu.addEventListener('click',async e=>{
  const action=e.target.closest('[data-cg-action]')?.dataset.cgAction,s=context;
  if(!action||!s)return;close(action==='add');
  if(!isAdmin()||!criticalMode||s.account!==currentAccount||!displayedCriticalPlan)return;
  const n=displayedCriticalPlan.byId.get(s.id);
  if(action==='add'){
   openActivityCreation(n?.t.workCategory??s.category,n?.id);
   return;
  }
  if(!n)return;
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
 host.addEventListener('scroll',()=>{
  if(context&&(host.scrollLeft!==context.left||host.scrollTop!==context.top))close();
 },{passive:true});
 window.addEventListener('resize',()=>close());
})();
