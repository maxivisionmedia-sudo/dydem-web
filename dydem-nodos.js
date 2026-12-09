// Edición directa de dependencias desde la barra o la lista del Gantt.
const ganttNodes=(()=>{
 const host=$('critical-gantt'),info=$('cg-node-status'),done=$('cg-node-done');
 const labels={in:'predecesoras',out:'sucesoras'};
 let session=null,gesture=null,swallow=null;

 function ports(n,rect){
  const button=side=>{
   const label='Elegir '+labels[side]+' de '+activityRef(n.t);
   const style=rect?' style="--node-edge:'+((side==='in'?rect.left:rect.left+rect.width))+'px"':'';
   return '<button type="button" class="cg-port" data-node-side="'+side+'" data-node-id="'+n.id+'" aria-pressed="false" aria-label="'+esc(label)+'" title="'+esc(label)+'"'+style+'></button>';
  };
  return rect?button('in')+button('out'):'<span class="cg-undated-ports">'+button('in')+button('out')+'</span>';
 }
 function endpoints(id,side,peer){return side==='in'?[peer,id]:[id,peer]}
 function related(result,from,to){return !!result?.byId.get(to)?.predecessors.includes(from)}
 function createsCycle(result,from,to){
  const pending=[from],seen=new Set();
  while(pending.length){
   const id=pending.pop();
   if(id===to)return true;
   if(seen.has(id))continue;
   seen.add(id);
   for(const parent of result.byId.get(id)?.predecessors||[])pending.push(parent);
  }
  return false;
 }
 function say(message){if(info.textContent!==message)info.textContent=message}
 function current(s){return session===s&&currentAccount===s.account&&criticalMode&&isAdmin()}
 function rowOrder(){return new Map(Array.from(host.querySelectorAll('[data-critical-row]'),(row,i)=>[Number(row.dataset.criticalRow),i]))}
 function order(id){return session?.picking&&session.mode===$('gantt-order-mode').value?(session.order.get(id)??Number.MAX_SAFE_INTEGER):0}
 async function flush(){
  const s=session;
  while(s?.pending.size&&current(s))await s.tail;
 }
 function paint(fresh=false){
  const s=session,plan=displayedCriticalPlan;
  const picking=!!s?.picking;
  host.classList.toggle('cg-picking',picking);
  done.hidden=!picking;done.disabled=!!s?.pending.size;
  $('cg-node-hint').textContent=picking?'Elige '+labels[s.side]+' de '+activityRef(plan?.byId.get(s.id)?.t||s.task)+'. Pulsa un nombre para agregarlo o quitarlo. Cada cambio se guarda.':
   'Arrastra un punto para conectar actividades o púlsalo para elegir en la lista. Izquierdo: predecesoras. Derecho: sucesoras.';
  if(fresh&&!picking&&!s?.pending.size)return;
  for(const row of host.querySelectorAll('[data-critical-row]')){
   const id=Number(row.dataset.criticalRow),label=row.querySelector('.critical-row-label');
   const pair=picking&&endpoints(s.id,s.side,id),on=picking&&related(plan,...pair);
   const pending=s?.pending.get(id);
   row.classList.toggle('cg-node-origin',picking&&s.id===id);
   row.classList.toggle('cg-node-linked',picking&&(pending===undefined?on:pending));
   row.classList.toggle('cg-node-pending',pending!==undefined);
   if(picking){
    label.setAttribute('aria-pressed',String(pending===undefined?on:pending));
    label.setAttribute('aria-disabled',String(id===s.id||pending!==undefined));
   }else{label.removeAttribute('aria-pressed');label.removeAttribute('aria-disabled')}
   for(const btn of row.querySelectorAll('.cg-port'))btn.setAttribute('aria-pressed',String(picking&&id===s.id&&s.side===btn.dataset.nodeSide));
  }
 }
 function stopDrag(){
  const g=gesture;if(!g)return;
  gesture=null;host.classList.remove('cg-node-dragging');cancelAnimationFrame(g.frame);g.svg?.remove();g.hit?.classList.remove('cg-node-target');
  if(g.button.hasPointerCapture(g.pointer))g.button.releasePointerCapture(g.pointer);
 }
 function reset(){stopDrag();session=null;swallow=null;say('');done.hidden=true;host.classList.remove('cg-picking')}
 function redraw(){
  // A refresh can replace the element holding pointer capture.
  if(gesture&&!gesture.button.isConnected)stopDrag();
  if(session&&(!current(session)||!displayedCriticalPlan.byId.has(session.id)))reset();
  if(session?.picking&&session.mode!==$('gantt-order-mode').value){
   session.order=rowOrder();session.mode=$('gantt-order-mode').value;
  }
  paint(true);
 }
 function endPick(){
  if(session?.pending.size){say('Espera a que se guarden los vínculos seleccionados.');return}
  const s=session;session=null;say('');renderCriticalGantt();
  if(s)host.querySelector('[data-node-id="'+s.id+'"][data-node-side="'+s.side+'"]')?.focus({preventScroll:true});
 }
 function start(id,side,picking){
  if(!isAdmin()||!criticalMode||!displayedCriticalPlan?.byId.has(id))return;
  if(session?.pending.size){say('Espera a que se guarden los vínculos seleccionados.');return}
  if(hasUnsavedCriticalDraft()){say('Guarda primero los cambios pendientes en «Selección múltiple e inclusión».');return}
  const t=displayedCriticalPlan.byId.get(id).t;
  // Hold row order while the user chooses several names, even as CPM recalculates.
  session={id,side,task:t,account:currentAccount,picking,order:rowOrder(),mode:$('gantt-order-mode').value,pending:new Map(),tail:Promise.resolve()};
  criticalSelectedId=id;if(!isolatedChain)cgRelationMode='related';
  say('');renderCriticalGantt();
  return session;
 }
 function choosePort(id,side){
  if(session?.picking&&session.id===id&&session.side===side){endPick();return}
  if(start(id,side,true))host.querySelector('[data-node-id="'+id+'"][data-node-side="'+side+'"]')?.focus({preventScroll:true});
 }
 async function persist(s,peer,wanted){
  if(!current(s))return;
  const plan=displayedCriticalPlan,[from,to]=endpoints(s.id,s.side,peer),child=plan.byId.get(to);
  if(!child||!plan.byId.has(from))throw Error('Una de las actividades ya no está disponible.');
  if(related(plan,from,to)===wanted)return;
  if(wanted&&createsCycle(plan,from,to))throw Error('Este vínculo formaría un ciclo. Elige otra actividad.');
  if(hasUnsavedCriticalDraft())throw Error('Guarda primero los cambios del panel de dependencias.');
  const ids=new Set(child.predecessors),rules={...child.rules};
  if(wanted){ids.add(from);rules[from]=defaultPlanRule}else{ids.delete(from);delete rules[from]}
  const conf=criticalConfiguration.get(to),revision=criticalActivities.find(r=>r.id===to)?.revision;
  if(!Number.isInteger(revision))throw Error('Actualiza el Gantt para obtener la versión actual de la actividad.');
  try{
   await cgSave(to,child.included,[...ids],'',{revision,prior:conf?[conf.included,conf.predecessors]:null,rules});
  }catch(error){
   // The write may have reached Supabase even if its response was lost.
   if(!current(s))throw error;
   try{await loadCriticalPath()}catch{throw error}
   if(!current(s)||!displayedCriticalPlan.byId.has(from)||!displayedCriticalPlan.byId.has(to)||related(displayedCriticalPlan,from,to)!==wanted)throw error;
  }
 }
 function queueLink(s,peer,addOnly){
  if(!current(s)||s.pending.has(peer)||!displayedCriticalPlan.byId.has(peer))return;
  if(peer===s.id){say('Elige otra actividad para crear el vínculo.');return}
  const [from,to]=endpoints(s.id,s.side,peer),on=related(displayedCriticalPlan,from,to),wanted=addOnly||!on;
  if(addOnly&&on){say('Estas actividades ya están vinculadas en ese sentido.');return}
  if(wanted&&createsCycle(displayedCriticalPlan,from,to)){say('Este vínculo formaría un ciclo. Elige otra actividad.');return}
  s.pending.set(peer,wanted);paint();say('Guardando dependencia…');
  const pair=activityRef(displayedCriticalPlan.byId.get(from).t)+' → '+activityRef(displayedCriticalPlan.byId.get(to).t);
  s.tail=s.tail.then(async()=>{
   try{await persist(s,peer,wanted);if(current(s))say((wanted?'Dependencia guardada. ':'Dependencia retirada. ')+pair)}
   catch(e){if(current(s))say(messageError(e))}
   finally{s.pending.delete(peer);if(current(s))paint()}
  });
 }
 done.onclick=endPick;
 host.addEventListener('click',e=>{
  if(!criticalMode||!isAdmin())return;
  const port=e.target.closest('.cg-port');
  if(swallow&&e.detail!==0&&performance.now()-swallow<650){
   swallow=null;e.preventDefault();e.stopImmediatePropagation();return;
  }
  if(port){e.preventDefault();e.stopImmediatePropagation();choosePort(Number(port.dataset.nodeId),port.dataset.nodeSide);return}
  const label=e.target.closest('.critical-row-label'),cell=e.target.closest('.critical-row-info');
  if(session?.picking&&(label||cell&&!e.target.closest('button,input'))){
   e.preventDefault();e.stopImmediatePropagation();
   queueLink(session,Number((label||cell).closest('[data-critical-row]').dataset.criticalRow),false);
  }else if(session?.picking&&e.target.closest('[data-critical-pick]')&&!e.target.closest('[data-open-activity],.date-grip')){
   if(session.pending.size){e.stopImmediatePropagation();return}
   session=null;say('');paint();
  }
 },true);
 function destination(g,x,y){
  const hit=document.elementFromPoint(x,y);
  if(!hit||!host.contains(hit))return null;
  const port=hit.closest('.cg-port');
  const activity=port||hit.closest('.critical-bar,.cg-current,.critical-original,.critical-row-label,.date-grip');
  if(!activity||port&&port.dataset.nodeSide===g.side)return null;
  const row=activity.closest('[data-critical-row]'),id=Number(row.dataset.criticalRow);
  if(id===g.id)return null;
  const opposite=g.side==='in'?'out':'in';
  return {id,row,socket:row.querySelector('[data-node-side="'+opposite+'"]')};
 }
 function middle(el){const b=el.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}}
 function draw(g){
  const hit=destination(g,g.x,g.y);
  if(g.hit!==hit?.row){g.hit?.classList.remove('cg-node-target');g.hit=hit?.row;g.hit?.classList.add('cg-node-target')}
  const anchor=middle(g.button),tip=hit?.socket?middle(hit.socket):{x:g.x,y:g.y};
  const [a,b]=g.side==='in'?[tip,anchor]:[anchor,tip],bend=Math.min(100,Math.max(22,Math.abs(b.x-a.x)*.4));
  g.path.setAttribute('d','M '+a.x+' '+a.y+' C '+(a.x+bend)+' '+a.y+' '+(b.x-bend)+' '+b.y+' '+b.x+' '+b.y);
 }
 function scrollDrag(g){
  if(gesture!==g)return;
  const box=host.getBoundingClientRect(),head=host.querySelector('.critical-header').getBoundingClientRect();
  const delta=(pos,lo,hi)=>pos<lo+26?-12:pos>hi-26?12:0;
  if(g.x>=box.left&&g.x<=box.right&&g.y>=box.top&&g.y<=box.bottom){
   const x=delta(g.x,box.left,box.right),y=delta(g.y,Math.min(head.bottom,box.bottom-30),box.bottom);
   if(x||y){host.scrollBy(x,y);draw(g)}
  }
  g.frame=requestAnimationFrame(()=>scrollDrag(g));
 }
 function startArrow(g){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.classList.add('cg-node-wire');svg.setAttribute('aria-hidden','true');
  svg.innerHTML='<defs><marker id="cg-node-tip" orient="auto" markerWidth="7" markerHeight="7" refX="6" refY="3.5"><path d="M0,0 L7,3.5 L0,7 Z" fill="currentColor"/></marker></defs><path fill="none" stroke="currentColor" stroke-width="2" marker-end="url(#cg-node-tip)"/>';
  host.classList.add('cg-node-dragging');document.body.append(svg);g.svg=svg;g.path=svg.lastElementChild;g.frame=requestAnimationFrame(()=>scrollDrag(g));
 }
 host.addEventListener('pointerdown',e=>{
  swallow=null;
  const btn=e.target.closest('.cg-port');
  if(!btn||gesture||e.button!==0||!e.isPrimary||!criticalMode||!isAdmin())return;
  e.preventDefault();btn.focus({preventScroll:true});
  gesture={id:Number(btn.dataset.nodeId),side:btn.dataset.nodeSide,button:btn,pointer:e.pointerId,x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY};
  try{btn.setPointerCapture(e.pointerId)}catch{}
 });
 host.addEventListener('pointermove',e=>{
  const g=gesture;if(!g||g.pointer!==e.pointerId)return;
  g.x=e.clientX;g.y=e.clientY;
  if(!g.svg&&Math.hypot(g.x-g.x0,g.y-g.y0)>=5)startArrow(g);
  if(g.svg){e.preventDefault();draw(g)}
 });
 host.addEventListener('pointerup',e=>{
  const g=gesture;if(!g||g.pointer!==e.pointerId)return;
  const dragged=!!g.svg,peer=dragged&&destination(g,e.clientX,e.clientY);
  stopDrag();swallow=performance.now();e.preventDefault();
  if(!dragged){choosePort(g.id,g.side);return}
  if(!peer){say('Suelta la flecha sobre otra barra, su punto opuesto o su nombre.');return}
  const s=start(g.id,g.side,false);if(s)queueLink(s,peer.id,true);
 });
 for(const type of ['pointercancel','lostpointercapture'])host.addEventListener(type,e=>{if(gesture?.pointer===e.pointerId)stopDrag()});
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!criticalMode||document.querySelector('dialog[open]'))return;
  if(gesture){stopDrag();e.preventDefault()}else if(session?.picking){endPick();e.preventDefault()}
 });
 return {ports,redraw,reset,order,flush,get busy(){return !!session?.pending.size}};
})();
