// The finder only decorates rendered rows. Filters, selected activities and exports keep their own state.
(()=>{
 function revealGantt(row,host){
  host.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  const frame=host.getBoundingClientRect(),r=row.getBoundingClientRect();
  const top=frame.top+(host.querySelector('.critical-header')?.offsetHeight||0);
  const bottom=frame.top+host.clientHeight;
  if(r.top<top||r.bottom>bottom)host.scrollTop+=(r.top+r.bottom-top-bottom)/2;
  const bar=row.querySelector('.cg-work-bar');
  if(!bar)return;
  const rect=bar.getBoundingClientRect(),left=frame.left+row.querySelector('.critical-row-info').offsetWidth,right=frame.left+host.clientWidth;
  if(right>left&&(rect.right<=left||rect.left>=right))host.scrollLeft+=rect.left-left-Math.max(0,(right-left-rect.width)/2);
 }
 for(const toolbar of document.querySelectorAll('[data-find-host]')){
  const host=document.getElementById(toolbar.dataset.findHost),gantt=host.id==='critical-gantt';
  const input=toolbar.querySelector('input'),output=toolbar.querySelector('[role="status"]'),buttons=[...toolbar.querySelectorAll('[data-find-step]')];
  let hits=[],activeIndex=-1,lastQuery='',approximate=false;
  function mark(hit,current){
   for(const row of hit.rows){
    row.classList.add('find-hit');row.classList.toggle('find-current',current);
    if(current)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');
   }
  }
  function updateControls(){
   const message=!input.value.trim()?'':!hits.length?'Sin coincidencias':(activeIndex+1)+' de '+hits.length+(approximate?' · aprox.':'');
   if(output.textContent!==message)output.textContent=message;
   buttons.forEach(b=>b.disabled=hits.length<2);
  }
  function reveal(){
   const row=hits[activeIndex]?.rows[0];if(!row?.isConnected)return;
   if(gantt)revealGantt(row,host);
   else (row.querySelector('.head')||row).scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  }
  function refresh(jump=false){
   const q=input.value.trim(),prior=q===lastQuery?hits[activeIndex]?.id:null;
   lastQuery=q;
   for(const hit of hits)for(const row of hit.rows){
    row.classList.remove('find-hit','find-current');row.removeAttribute('aria-current');
   }
   hits=[];activeIndex=-1;approximate=false;
   if(q){
    const rank=activityFocus.searchMatcher(q),groups=new Map();
    const activities=gantt?null:new Map(tasks.map(t=>[Number(t.id),t]));
    for(const row of host.querySelectorAll(gantt?'[data-critical-row]':'[data-find-id],article.task[id^="activity-"]')){
     const id=Number(row.dataset.criticalRow||row.dataset.findId||row.id.slice(9));
     if(groups.has(id)){groups.get(id).rows.push(row);continue}
     const node=gantt?displayedCriticalPlan?.byId.get(id):null,t=gantt?node?.t:activities.get(id);
     if(!t)continue;
     const score=rank(t,gantt?cgCategory(node):t.workCategory||'Sin rubro asignado');
     if(Number.isFinite(score))groups.set(id,{id,score,rows:[row]});
    }
    hits=[...groups.values()].sort((a,b)=>a.score-b.score);
    approximate=hits[0]?.score===4;
    if(!approximate)hits=hits.filter(h=>h.score<4);
    if(hits.length)activeIndex=Math.max(0,hits.findIndex(h=>h.id===prior));
    hits.forEach((h,i)=>mark(h,i===activeIndex));
   }
   updateControls();if(jump)reveal();
  }
  function step(delta){
   if(!hits.length)return;
   mark(hits[activeIndex],false);activeIndex=(activeIndex+hits.length+delta)%hits.length;
   mark(hits[activeIndex],true);updateControls();reveal();
  }
  buttons.forEach(b=>b.addEventListener('click',()=>step(Number(b.dataset.findStep))));
  input.addEventListener('input',e=>{if(!e.isComposing)refresh(true)});
  input.addEventListener('compositionend',()=>refresh(true));
  toolbar.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(e.target===input&&e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1)}
   if(e.key==='Escape'&&input.value){
    e.preventDefault();e.stopPropagation();input.value='';refresh();input.focus({preventScroll:true});
   }
  });
  new MutationObserver(()=>{if(input.value||lastQuery)refresh()}).observe(host,{childList:true});
 }
})();
