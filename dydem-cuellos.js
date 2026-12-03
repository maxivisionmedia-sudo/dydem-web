// Diagnose the forecast for one delivery, using the same calendar and anchors as the Gantt.
function bottleneckInputs(result,node){
 if(!Number.isFinite(node.forecastResume))return [];
 return node.effectiveDependencies.flatMap(id=>{
  const parent=result.byId.get(id);
  if(!Number.isFinite(parent?.forecastEnd)||!Number.isFinite(parent.forecastStart))return [];
  const release=planEdgeStart(node,id,parent.forecastStart,parent.forecastEnd,node.remaining);
  const gap=workCount(release+1,node.forecastResume,node.natural);
  return [{id,release,gap}];
 }).sort((a,b)=>b.release-a.release||a.id-b.id);
}
function bottleneckDiagnosis(result,id){
 const target=result.byId.get(Number(id));
 const inputs=target?bottleneckInputs(result,target):[];
 const drivers=inputs.filter(r=>r.release===target.forecastResume);
 const other=inputs.filter(r=>r.release!==target.forecastResume);
 const own=!!target&&Number.isFinite(target.forecastFloor)&&target.forecastFloor===target.forecastResume;
 const ancestors=new Set(),missing=new Set(),queue=target?[target.id]:[];
 for(let i=0;i<queue.length;i++){
  const current=queue[i];if(ancestors.has(current))continue;ancestors.add(current);
  const node=result.byId.get(current);
  if(!node?.included||node.duration==null){missing.add(current);continue}
  for(const parent of node.predecessors)if(!ancestors.has(parent))queue.push(parent);
 }
 // Follow only binding links. A recorded start stays fixed even when the work remaining moves.
 const chain=new Set(),expanded=new Set(),trace=target?[{id:target.id,anchor:'F'}]:[];
 for(let i=0;i<trace.length;i++){
  const item=trace[i],node=result.byId.get(item.id);
  if(!node||expanded.has(node.id)||!Number.isFinite(node.forecastResume))continue;
  if(item.anchor==='S'&&activityFocus.progress(node.t)>0&&node.originalStart!==null&&node.originalStart<cgDateDay(activityFocus.todayISO()))continue;
  expanded.add(node.id);
  for(const r of bottleneckInputs(result,node)){
   if(r.release!==node.forecastResume)continue;
   chain.add(r.id);trace.push({id:r.id,anchor:(node.rules[r.id]||defaultPlanRule).type[0]});
  }
 }
 return {target,drivers,other,own,chain:[...chain],ancestors:[...ancestors],missing:[...missing],
  complete:!!target&&Number.isFinite(target.forecastEnd)&&!missing.size};
}
function bottleneckRecovery(diagnosis){
 const {target:n,drivers,other,own}=diagnosis;
 if(!drivers.length||!diagnosis.complete)return null;
 // Shift the release constraint one target-calendar workday, holding everything else fixed.
 const nextLimit=Math.max(n.forecastFloor,...other.map(x=>x.release));
 const nextResume=Math.max(nextLimit,moveWork(n.forecastResume,-1,n.natural));
 const gain=workCount(scheduledEnd(n,nextResume,n.remaining)+1,n.forecastEnd,n.natural);
 return {gain,capacity:workCount(nextLimit+1,n.forecastResume,n.natural),next:other.filter(x=>x.release===nextLimit).map(x=>x.id),floor:nextLimit===n.forecastFloor,own};
}
function bottleneckShift(before,after,natural){
 if(!Number.isFinite(before)||!Number.isFinite(after))return 'Sin fecha calculable';
 if(before===after)return 'Sin cambio';
 const n=workCount(Math.min(before,after)+1,Math.max(before,after),natural);
 return (after<before?'Adelanto de ':'Retraso de ')+n+' '+(natural?(n===1?'día natural':'días naturales'):(n===1?'jornada':'jornadas'));
}
function bottleneckClosed(n){return activityFocus.finished(n.t)||activityFocus.workDone(n.t)||!!n.due.actual}
function bottleneckWouldCycle(result,subject,peer){
 const pending=[peer],seen=new Set();
 while(pending.length){
  const id=pending.pop();
  if(id===subject)return true;
  if(seen.has(id))continue;
  seen.add(id);
  const node=result.byId.get(id);
  if(node)for(const predecessor of node.predecessors)pending.push(predecessor);
 }
 return false;
}
function bottleneckChange(source,subject,operation){
 const n=source.result.byId.get(subject);
 if(!n||!n.included||bottleneckClosed(n))throw Error('Elige una actividad incluida con trabajo pendiente.');
 const value=operation.value,mode=operation.kind;
 let fields,links=null,ruleMap=null;
 if(mode==='remaining'||mode==='plannedDays'){
  if(n.milestone)throw Error('Los hitos tienen duración cero.');
  if(mode==='plannedDays'&&n.due.revised)throw Error('La duración programada se calcula con la propuesta vigente. Puedes ajustar el trabajo restante.');
  if(!Number.isInteger(value)||value<1||value>3650)throw Error('Indica una duración entre 1 y 3650.');
  fields={fieldPlan:{...n.t.fieldPlan,[mode]:value}};
 }else if(mode==='start'||mode==='end'){
  if(!dateResizeAllowed(n.t,n.due))throw Error('Esta actividad requiere fechas válidas para ajustar su intervalo.');
  if(!activityFocus.validDate(value))throw Error('Elige una fecha válida.');
  if(mode==='start'&&(n.due.canAppend||value>n.due.current||n.due.revised&&value<activityFocus.firstProposalDate())||mode==='end'&&value<n.due.currentStart)throw Error('Revisa el inicio y el fin de la propuesta vigente. Si ya venció, registra otra propuesta.');
  if(mode==='end'&&(n.due.canAppend||n.due.revised)&&value<activityFocus.firstProposalDate())throw Error('La fecha de propuesta debe ser posterior a hoy.');
  if(mode==='end'&&n.due.canAppend){
   const start=operation.start??fsMinimum(n.t,activityFocus.firstProposalDate(),source);
   const period={start,date:value},error=activityFocus.validatePeriod(period)||fsStartError(n.t,start,source);if(error)throw Error(error);
   fields=activityFocus.historyFields([...n.due.proposals,period]);
  }else{
   const error=fsStartError(n.t,mode==='start'?value:n.due.currentStart,source);if(error)throw Error(error);
   fields=resizeFields(n.t,n.due,mode,value);
  }
 }else if(mode==='relation'){
  const peerId=operation.peer,peer=source.result.byId.get(peerId);
  if(!Number.isSafeInteger(peerId)||peerId<=0||peerId===subject)throw Error('Elige otra actividad como predecesora.');
  const ids=new Set(n.predecessors),exists=ids.has(peerId);
  ruleMap={...n.rules};
  if(operation.remove){
   if(!exists)throw Error('Selecciona una relación existente para quitarla.');
   ids.delete(peerId);delete ruleMap[peerId];
  }else{
   if(!peer?.included||peer.duration==null)throw Error('La predecesora debe estar incluida y tener fechas.');
   if(!['FS','SS','FF','SF'].includes(operation.type)||!Number.isInteger(operation.lag)||(Math.abs(operation.lag)>999||operation.type==='FS'&&operation.lag<0))throw Error('Revisa el tipo de relación y su desfase.');
   if(!exists&&bottleneckWouldCycle(source.result,subject,peerId))throw Error('Esta dependencia formaría un ciclo.');
   if(exists){const old=n.rules[peer.id]||defaultPlanRule;if(old.type===operation.type&&old.lag===operation.lag)throw Error('Elige un cambio para simular.')}
   ids.add(peer.id);ruleMap[peer.id]={type:operation.type,lag:operation.lag};
  }
  links=[...ids];fields={fieldPlan:{...n.t.fieldPlan,rules:ruleMap}};
 }else throw Error('Elige un cambio.');
 if(!links&&Object.entries(fields).every(([key,v])=>JSON.stringify(n.t[key])===JSON.stringify(v)))throw Error('Elige un valor distinto al actual.');
 return {id:subject,operation,fields,links,ruleMap};
}
function bottleneckScenario(source,subject,operation){
 const change=bottleneckChange(source,subject,operation);
 const config=new Map(source.config);
 if(change.links)config.set(subject,{included:true,predecessors:change.links});
 const rows=source.rows.map(r=>Number(r.id)===subject?{...r,data:{...r.data,...change.fields}}:r);
 const result=computeCriticalCPM(rows,config);
 return {change,result};
}
function bottleneckFingerprint(rows,config){
 return JSON.stringify([activityFocus.todayISO(),obraCalendar,rows.map(r=>[Number(r.id),r.revision]).sort((a,b)=>a[0]-b[0]),
  [...config].sort((a,b)=>a[0]-b[0]).map(([id,c])=>[id,c.included,[...c.predecessors].sort((a,b)=>a-b)])]);
}
