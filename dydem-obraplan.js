// Civil-day scheduling. Integer days are UTC midnights; "today" comes from Mexico City.
let obraRecords=[],obraRecordOwner=null,obraReadGeneration=0,obraReady=false;
let chosenBaseline='',displayBaseline=true;
const planRecords=kind=>obraRecords.filter(r=>r.kind===kind);
const planShowBaseline=()=>displayBaseline;
const openIssues=t=>(t.fieldPlan?.blockers||[]).filter(i=>i.status!=='closed');
const calendarDefaults={week:[1,2,3,4,5,6,0],closed:[]};
let obraCalendar=calendarDefaults;
function clearObraRecords(){
 activityFocus.setReferences(new Map(),'');obraReadGeneration++;obraRecords=[];obraRecordOwner=null;obraReady=false;obraCalendar=calendarDefaults;chosenBaseline='';
}
async function loadObraRecords(){
 const account=currentAccount,seq=++obraReadGeneration;
 if(!account)return;
 const records=[];
 for(let offset=0;;offset+=250){
  const {data,error}=await cloud.from('dydem_plan_records').select('kind,key,payload,version,changed_at').order('kind').order('key').range(offset,offset+249);
  if(error)throw error;
  if(currentAccount!==account||seq!==obraReadGeneration)return false;
  records.push(...data);if(data.length<250)break;
 }
 const changed=JSON.stringify(records)!==JSON.stringify(obraRecords);
 obraRecords=records;obraRecordOwner=account.id;obraReady=true;
 obraCalendar=planRecords('calendar')[0]?.payload||calendarDefaults;
 if(!planRecords('baseline').some(r=>r.key===chosenBaseline))chosenBaseline=planRecords('baseline').sort((a,b)=>b.changed_at.localeCompare(a.changed_at))[0]?.key||'';
 return changed;
}
function currentPlanBaseline(){return planRecords('baseline').find(r=>r.key===chosenBaseline)?.payload}
function planIsWorkDay(day,cal=obraCalendar){return cal.week.includes(new Date(day*86400000).getUTCDay())&&!cal.closed.includes(cgISO(day))}
function workCount(a,b,natural=false,cal=obraCalendar){
 if(b<a)return 0;
 const len=b-a+1;
 if(natural||cal.week.length===7&&!cal.closed.length)return len;
 let count=Math.floor(len/7)*cal.week.length;
 for(let d=b-len%7+1;d<=b;d++)if(cal.week.includes(new Date(d*86400000).getUTCDay()))count++;
 const first=cgISO(a),last=cgISO(b);
 for(const iso of cal.closed)if(iso>=first&&iso<=last&&cal.week.includes(new Date(iso+'T00:00:00Z').getUTCDay()))count--;
 return count;
}
function alignWork(day,dir,natural){
 if(natural)return day;
 while(!planIsWorkDay(day))day+=dir;
 return day;
}
function moveWork(day,amount,natural=false){
 if(!amount)return day;
 if(natural||obraCalendar.week.length===7&&!obraCalendar.closed.length)return day+amount;
 const sign=Math.sign(amount),target=Math.abs(amount);
 let lo=1,hi=Math.ceil(target/obraCalendar.week.length+1)*7+7*obraCalendar.closed.length;
 while(lo<hi){
  const mid=Math.floor((lo+hi)/2);
  const count=sign>0?workCount(day+1,day+mid):workCount(day-mid,day-1);
  if(count>=target)hi=mid;else lo=mid+1;
 }
 return day+sign*lo;
}
function scheduledEnd(n,start,duration=n.duration){return moveWork(start,Math.max(0,duration-1),n.natural)}
function scheduledStart(n,end,duration=n.duration){return moveWork(alignWork(end,-1,n.natural),-Math.max(0,duration-1),n.natural)}
const defaultPlanRule=Object.freeze({type:'FS',lag:0});
function planEdgeStart(node,predId,pStart,pEnd,duration=node.duration){
 const rule=node.rules[predId]||defaultPlanRule;
 let anchor=rule.type[0]==='F'?pEnd:pStart;
 if(rule.type==='FS')anchor=moveWork(anchor,1,node.natural);
 anchor=alignWork(anchor,1,node.natural);
 anchor=moveWork(anchor,rule.type==='FS'?Math.max(0,rule.lag):rule.lag,node.natural);
 return rule.type[1]==='F'?scheduledStart(node,anchor,duration):anchor;
}
// When an editor saves displayed dates, their separation is measured from the release
// that was visible at the time, until the registered interval changes again.
function savedDiagramRelease(t,due){
 const basis=t.diagramBasis;
 return basis&&basis.number===due.proposals.length+1&&basis.start===due.currentStart&&basis.end===due.current?cgDateDay(basis.release):null;
}
// A base belongs to the proposal that was current when the administrator saved it.
function savedGanttDates(t,due){
 const base=t.ganttDateBase;
 if(!base||base.proposal!==due.proposals.length+1||base.sourceStart!==due.currentStart||base.sourceEnd!==due.current)return null;
 if(!activityFocus.validDate(base.start)||!activityFocus.validDate(base.end)||base.end<base.start)return null;
 if(t.fieldPlan?.milestone&&base.start!==base.end)return null;
 return base;
}
function dependencyReferences(rows,configuration,todayISO,useGanttDates=false){
 const nodes=new Map();
 if(!rows.length)return nodes;
 const today=cgDateDay(todayISO);
 for(const row of rows){
  const t=row.data||row,id=Number(row.id),f=t.fieldPlan||{};
  const due=activityFocus.deadline(t,todayISO,null),actual=cgDateDay(due.actual);
  const base=useGanttDates?savedGanttDates(t,due):null;
  const registeredStart=cgDateDay(due.currentStart)??(f.milestone?cgDateDay(f.target||due.current):null);
  const registeredEnd=f.milestone?registeredStart:cgDateDay(due.current);
  const start=base?cgDateDay(base.start):registeredStart,end=base?cgDateDay(base.end):registeredEnd;
  const done=actual!==null||activityFocus.finished(t)||activityFocus.workDone(t);
  nodes.set(id,{id,t,natural:!!f.natural,rules:f.rules||{},start,end,registeredStart,registeredEnd,manual:!!base,actual,done,
   pending:!done&&activityFocus.progress(t)===0,parents:new Set(configuration.get(id)?.predecessors?.map(Number)||[]),
   children:[],waiting:false,projected:false,from:start,to:end,drivers:[],gap:0,anchor:base?null:savedDiagramRelease(t,due),release:null,variable:false});
 }
 for(const n of nodes.values()){
  const after=Number(n.t.after),before=nodes.get(Number(n.t.before));
  if(after&&!configuration.has(n.id))n.parents.add(after);
  if(before&&!configuration.has(before.id))before.parents.add(n.id);
 }
 const queue=[];
 for(const n of nodes.values()){
  n.degree=0;
  for(const id of n.parents){
   const p=nodes.get(id);if(!p)continue;
   p.children.push(n.id);n.degree++;
   if(n.pending&&!p.done&&(n.rules[id]?.type||'FS')==='FS')n.waiting=true;
  }
  if(!n.degree)queue.push(n);
 }
 for(let i=0;i<queue.length;i++){
  const n=queue[i];
  const duration=n.start!==null&&n.end!==null?Math.max(1,workCount(n.start,n.end,n.natural)):1;
  let previous=null,next=null,movingParent=false;
  for(const id of n.parents){
   const p=nodes.get(id);if(!p)continue;
   const type=n.rules[id]?.type||'FS';
   const end=p.actual??p.end,startAnchor=type[0]==='S';
   if((startAnchor?p.start:end)===null)continue;
   let reference=p.actual??p.to;
   if(type==='FS'&&!p.done&&reference!==null)reference=Math.max(reference,today);
   // Keep the registered gap of an untouched successor when a parent receives a new Gantt base.
   const previousStart=n.manual?p.start:(p.registeredStart??p.start);
   const previousEnd=n.manual?end:(p.actual??p.registeredEnd??end);
   const base=planEdgeStart(n,id,previousStart,previousEnd,duration);
   const release=planEdgeStart(n,id,p.from,reference,duration);
   movingParent ||= release!==base;
   previous=previous===null?base:Math.max(previous,base);
   if(next===null||release>next){next=release;n.drivers=[]}
   if(release===next)n.drivers.push(id);
  }
  n.release=next;
  const basis=n.anchor??previous;
  n.variable=n.pending&&(next!==previous||n.anchor!==null);
  if(n.pending&&n.start!==null&&n.end!==null&&n.end>=n.start&&next!==null&&
     (next!==basis||n.start<next&&(movingParent||n.waiting&&n.end<today))){
   n.gap=workCount(basis,n.start-1,n.natural);
   n.from=moveWork(next,n.gap,n.natural);
   n.to=moveWork(n.from,duration-1,n.natural);
   n.projected=n.from!==n.start||n.to!==n.end;
  }
  for(const id of n.children){const child=nodes.get(id);if(--child.degree===0)queue.push(child)}
 }
 return new Map([...nodes].map(([id,n])=>{
  const provisionalFinish=!n.done&&!n.waiting&&n.end!==null&&n.end<today&&n.children.some(child=>(nodes.get(child).rules[id]?.type||'FS')==='FS');
  return [id,{waiting:n.waiting,projected:n.projected,release:n.release,variable:n.variable,from:n.from,to:n.to,parents:[...n.parents],drivers:n.drivers,gap:n.gap,provisionalFinish}];
 }));
}
function referenceTask(t,ref=activityFocus.referenceFor(t)){
 if(!ref?.projected)return t;
 const start=cgISO(ref.from),end=cgISO(ref.to),due=activityFocus.deadline(t);
 if(!due.revised)return {...t,start,end};
 const periods=due.proposals.slice();periods[periods.length-1]={start,date:end};
 return {...t,...activityFocus.historyFields(periods)};
}
function refreshDependencyReferences(rows,configuration,today=activityFocus.todayISO()){
 const refs=dependencyReferences(rows,configuration,today);
 activityFocus.setReferences(refs,today);
 return refs;
}
function rubroDependencyConfig(){return new Map(Object.entries(configuredLinks||{}).map(([id,row])=>[Number(id),{included:row.included!==false,predecessors:row.ids}]))}

// Apply the same FS release calendar to committed dates and to the diagram.
function fsStartLimit(t,source){
 const gantt=typeof criticalMode!=='undefined'&&criticalMode;
 const records=source?.rows??(gantt?criticalActivities:null);
 const rows=records?records.map(r=>r.data?{...r.data,id:Number(r.id)}:r):[...allActivityIndex.values()];
 const today=activityFocus.todayISO(),todayDay=cgDateDay(today);
 const isolated=source?dependencyReferences(rows,source.config,today):null;
 const configured=source?source.config.get(Number(t.id))?.predecessors:gantt?criticalConfiguration.get(Number(t.id))?.predecessors:configuredLinks?.[t.id]?.ids;
 const ids=new Set(configured?.map(Number)??[Number(t.after),...rows.filter(r=>Number(r.before)===Number(t.id)).map(r=>Number(r.id))]);
 ids.delete(0);ids.delete(NaN);ids.delete(Number(t.id));
 let min='',name='',missing='';
 const rules=t.fieldPlan?.rules||{},natural=!!t.fieldPlan?.natural;
 for(const id of ids){
  if((rules[id]?.type||'FS')!=='FS')continue;
  const parent=rows.find(r=>Number(r.id)===id);
  if(!parent){missing='#'+id;continue}
  const due=activityFocus.deadline(parent);
  const end=due.actual||(parent.fieldPlan?.milestone?(due.currentStart||parent.fieldPlan.target||due.current):due.current);
  const label=parent.annex||parent.title||'#'+id;
  if(!activityFocus.validDate(end)){missing=label;continue}
  const ref=isolated?isolated.get(id):activityFocus.referenceFor(parent);
  const reference=due.actual?cgDateDay(due.actual):ref?.to??cgDateDay(end);
  const done=due.actual||activityFocus.finished(parent)||activityFocus.workDone(parent);
  const day=done?reference:Math.max(reference,todayDay);
  const release=cgISO(planEdgeStart({rules,natural},id,day,day,1));
  if(release>min){min=release;name=label}
 }
 return {min,name,missing};
}
function fsMinimum(t,other='',source){const {min}=fsStartLimit(t,source);return min>other?min:other}
function fsStartHint(limit){
 if(limit.missing)return 'Falta la fecha de fin de la predecesora '+limit.missing+'.';
 return limit.min?'Inicio permitido desde '+shortDate(limit.min)+' por la predecesora '+limit.name+'.':'';
}
function fsStartError(t,start,source){
 const limit=fsStartLimit(t,source);
 return limit.missing||limit.min&&(!start||start<limit.min)?fsStartHint(limit):'';
}
function fsPlannedFinish(parent,child,finish){
 if((child.rules[parent.id]?.type||'FS')!=='FS')return finish;
 return cgDateDay(parent.due.actual)??Math.max(parent.end,finish);
}
function forecastRelease(child,parent,today){
 const overdue=parent.manual?parent.end<today&&!parent.due.actual&&!parent.due.waiting&&!activityFocus.workDone(parent.t)&&!activityFocus.finished(parent.t):parent.due.canAppend;
 const useToday=(child.rules[parent.id]?.type||'FS')==='FS'&&overdue;
 const finish=useToday?today:parent.forecastEnd;
 const release=planEdgeStart(child,parent.id,parent.forecastStart,finish,child.remaining);
 const ref=child.reference;
 return ref?.projected&&ref.drivers.includes(parent.id)?moveWork(release,ref.gap,child.natural):release;
}
function latestAllowed(parent,child,upper){
 // The forward constraint is monotone, including mixed calendars and FF/SF relationships.
 let lo=parent.earlyStart,hi=upper;
 while(lo<hi){
  const mid=Math.ceil((lo+hi)/2),start=alignWork(mid,-1,parent.natural);
  if(planEdgeStart(child,parent.id,start,fsPlannedFinish(parent,child,scheduledEnd(parent,start)))<=child.lateStart)lo=mid;else hi=mid-1;
 }
 return alignWork(lo,-1,parent.natural);
}
function computeObraSchedule(rows,configuration){
 const todayISO=activityFocus.todayISO(),today=cgDateDay(todayISO),base=currentPlanBaseline()?.rows||{};
 const references=dependencyReferences(rows,configuration,todayISO,true);
 const all=rows.map(r=>{
  const t=r.data||r,id=Number(r.id),conf=configuration.get(id)||{},f=t.fieldPlan||{};
  const reference=references.get(id),due=activityFocus.deadline(t,todayISO,reference),original=cgDateDay(due.original),revised=cgDateDay(due.revised);
  const milestone=!!f.milestone,natural=!!f.natural,target=cgDateDay(f.target);
  const manual=savedGanttDates(t,due);
  const originalStart=cgDateDay(t.start),requestedStart=cgDateDay(manual?.start||due.currentStart);
  const start=milestone?(requestedStart??target??original):requestedStart;
  const end=milestone?start:manual?cgDateDay(manual.end):(revised??original);
  const duration=start===null||end===null||end<start?null:milestone?0:!manual&&!revised&&Number.isInteger(f.plannedDays)&&f.plannedDays>0?f.plannedDays:Math.max(1,workCount(start,end,natural));
  const snapshot=base[id],baseline=snapshot&&Number.isFinite(snapshot.start)&&Number.isFinite(snapshot.end)?snapshot:null;
  return {id,t,conf,due,reference,manual,original,originalStart,revised,start,end,natural,duration,milestone,target,baseline,rules:f.rules||{},
   periods:activityFocus.periods(due).map(p=>({...p,startDay:cgDateDay(p.start),day:cgDateDay(p.date)})),
   delayStart:due.days?original+1:null,delayEnd:cgDateDay(due.until),proposals:due.proposals.map(p=>({...p,day:cgDateDay(p.date)})),
   included:conf.included!==false,predecessors:reference.parents,successors:[],effectiveDependencies:[],
   earlyStart:null,earlyEnd:null,lateStart:null,lateEnd:null,slack:null,critical:false,forecastStart:null,forecastEnd:null,forecastFloor:null,forecastResume:null,remaining:null,bottleneck:null,forecastPartial:false};
 });
 const byId=new Map(all.map(n=>[n.id,n]));
 const selected=all.filter(n=>n.included),scheduled=selected.filter(n=>n.duration!==null);
 const nodes=new Map(scheduled.map(n=>[n.id,n]));
 let missingLinks=0,links=0;
 for(const n of scheduled){
  for(const id of n.predecessors){
   if(!nodes.has(id)){missingLinks++;continue}
   n.effectiveDependencies.push(id);nodes.get(id).successors.push(n.id);links++;
  }
 }
 const degrees=new Map(scheduled.map(n=>[n.id,n.effectiveDependencies.length]));
 const ready=scheduled.filter(n=>degrees.get(n.id)===0).sort((a,b)=>a.start-b.start||a.id-b.id);
 const ordered=[];
 const constrainedBy=new Map();
 for(let i=0;i<ready.length;i++){
  const n=ready[i],done=!!n.due.actual||activityFocus.workDone(n.t)||activityFocus.finished(n.t);
  n.earlyStart=alignWork(n.reference.projected?n.reference.from:n.start,1,n.natural);
  for(const id of n.effectiveDependencies){
   const p=nodes.get(id);
   const finish=fsPlannedFinish(p,n,p.earlyEnd);
   n.earlyStart=Math.max(n.earlyStart,planEdgeStart(n,id,p.earlyStart,finish));
  }
  n.earlyEnd=scheduledEnd(n,n.earlyStart);
  n.forecastPartial=n.predecessors.length!==n.effectiveDependencies.length||n.effectiveDependencies.some(id=>nodes.get(id).forecastPartial);
  // Actual completion controls the forecast. The approved schedule remains comparable.
  if(done){
   n.forecastStart=n.originalStart??n.start;n.forecastEnd=cgDateDay(n.due.actual)??Math.min(n.earlyEnd,today);
   n.forecastStart=Math.min(n.forecastStart,n.forecastEnd);
  }else{
   const pct=activityFocus.progress(n.t),estimate=n.t.fieldPlan?.remaining;
   const remaining=n.milestone?0:Number.isInteger(estimate)&&estimate>0?estimate:Math.max(1,Math.ceil(n.duration*(1-pct/100)));
   n.remaining=remaining;
   n.forecastFloor=alignWork(Math.max(today,n.reference.from??n.start),1,n.natural);
   let resume=n.forecastFloor;
   const drivers=[];
   for(const id of n.effectiveDependencies){
    const p=nodes.get(id);
    const release=forecastRelease(n,p,today);
    if(release<resume)continue;
    if(release>resume){drivers.length=0;resume=release}
    // A finished job or an already recorded start cannot slip in the future.
    const rule=n.rules[id]||defaultPlanRule;
    const fixedStart=rule.type[0]==='S'&&activityFocus.progress(p.t)>0&&p.originalStart!==null&&p.originalStart<=today;
    if(p.forecastResume!==null&&!fixedStart)drivers.push(id);
   }
   n.forecastResume=resume;
   n.forecastStart=pct>0&&n.originalStart<today?(n.originalStart??resume):resume;n.forecastEnd=scheduledEnd(n,resume,remaining);
   const commitment=n.target??cgDateDay(n.due.current);
   const pastCommitment=commitment!==null&&n.forecastEnd>commitment;
   for(const id of drivers){
    if(!constrainedBy.has(id))constrainedBy.set(id,[]);
    constrainedBy.get(id).push({id:n.id,shared:drivers.length>1,pastCommitment,commitment});
   }
  }
  ordered.push(n);
  for(const id of n.successors){degrees.set(id,degrees.get(id)-1);if(!degrees.get(id))ready.push(nodes.get(id))}
 }
 const cyclic=ordered.length!==scheduled.length;
 let bottleneckCount=0;
 for(const [id,deliveries] of constrainedBy){
  const n=nodes.get(id),overdue=n.due.canAppend,blocked=openIssues(n.t).length>0;
  if(overdue||blocked||deliveries.length>1||deliveries.some(d=>d.shared||d.pastCommitment)){
   n.bottleneck={deliveries,overdue,blocked};
   bottleneckCount++;
  }
 }
 const finish=ordered.length?Math.max(...ordered.map(n=>n.earlyEnd)):null;
 if(!cyclic&&finish!==null){
  for(const n of ordered.slice().reverse()){
   n.lateStart=scheduledStart(n,finish);
   for(const id of n.successors)n.lateStart=Math.min(n.lateStart,latestAllowed(n,nodes.get(id),n.lateStart));
   n.lateEnd=scheduledEnd(n,n.lateStart);n.slack=workCount(n.earlyStart+1,n.lateStart,n.natural);n.critical=n.slack===0;
  }
 }
 // A crew is one execution team. Only intersecting shifts count as a double booking.
 const crews=new Map();
 for(const n of all){
  n.crewConflicts=[];
  const crew=String(n.t.fieldPlan?.crew||'').trim().normalize('NFKC').toLocaleLowerCase('es-MX');
  if(!crew||n.milestone||n.due.actual||activityFocus.workDone(n.t)||activityFocus.finished(n.t))continue;
  const start=Math.max(today,n.forecastStart??n.start??Infinity),end=n.forecastEnd??n.end;
  if(end===null||start>end)continue;
  const group=crews.get(crew)||[];crews.set(crew,group);
  for(const other of group){
   const from=Math.max(start,other.start),to=Math.min(end,other.end);
   if(workCount(from,to,n.natural&&other.n.natural)>0){n.crewConflicts.push(other.n.id);other.n.crewConflicts.push(n.id)}
  }
  group.push({n,start,end});
 }
 const span=all.flatMap(n=>[n.originalStart,n.start,n.end,n.earlyStart,n.earlyEnd,n.forecastStart,n.forecastEnd,n.target,n.delayStart,n.delayEnd,...(planShowBaseline()?[n.baseline?.start,n.baseline?.end]:[]),...n.periods.flatMap(p=>[p.startDay,p.day])]).filter(Number.isFinite);
 const start=span.length?Math.min(...span):today;
 return {asOf:todayISO,references,all,byId,selected,scheduled,ordered,cyclic,links,missingLinks,bottleneckCount,criticalCount:scheduled.filter(n=>n.critical).length,
  omittedDates:selected.length-scheduled.length,finish,start,last:Math.max(start+27,...span),provisional:!links||!!missingLinks||scheduled.length!==selected.length||cyclic};
}
