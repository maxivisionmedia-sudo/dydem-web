/* Presentation-only activity filters. No changes to stages, dates or permissions. */
(function(root){
 'use strict';
 const filters=Object.freeze({all:'Todas',approval:'Requieren mi aprobación',overdue:'Plazo vigente vencido',closure:'Cierre pendiente'});
 const progress=t=>Math.max(0,Math.min(100,Number(t.progress)||0));
 const finished=t=>t.steps?.[6]===true;
 const workDone=t=>t.steps?.[3]===true||progress(t)===100;
 function validDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
  const stamp=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value;
 }
 const mexicoDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'});
 function todayISO(now=new Date()){
  const parts=mexicoDate.formatToParts(now);
  const value=type=>parts.find(p=>p.type===type).value;
  return value('year')+'-'+value('month')+'-'+value('day');
 }
 function firstProposalDate(today=todayISO()){
  return today;
 }
 const closure=t=>!finished(t)&&workDone(t);
 let references=new Map(),referenceDay='';
 function setReferences(nodes,day){references=nodes;referenceDay=day}
 function referenceFor(t,today=todayISO()){return referenceDay===today?references.get(Number(t.id)):null}
 function deadline(t,today=todayISO(),reference=referenceFor(t,today)){
  const original=validDate(t.end)?t.end:'';
  const proposals=[];
  let current=original;
  if(original&&validDate(t.revisedEnd)){
   for(const date of [t.revisedEnd,...(Array.isArray(t.additionalEnds)?t.additionalEnds:[])]){
    // Proposal numbers follow registration order. An administrator can correct an older target.
    const i=proposals.length,start=t.proposalStarts?.[i],tag=t.freeProposalDates?.[i];
    const free=validDate(start)&&start<=date&&Array.isArray(tag)&&tag[0]===start&&tag[1]===date;
    if(!validDate(date)||!free&&date<=original)break;
    proposals.push({number:proposals.length+2,date,...(free?{free:true}:{}),...(validDate(start)&&start<=date?{start}:{})});
    current=date;
   }
  }
  const revised=proposals.length?current:'';
  const actual=[t.workCompletedDate,finished(t)?t.completedDate:''].find(v=>validDate(v)&&v<=today)||'';
  const pending=!actual&&!finished(t)&&!workDone(t);
  const waiting=!!reference?.waiting&&pending&&progress(t)===0;
  const overdue=!!original&&original<today&&pending&&!waiting;
  const until=original&&(actual>original?actual:overdue?today:'');
  const days=until?(Date.parse(until+'T00:00:00Z')-Date.parse(original+'T00:00:00Z'))/86400000:0;
  return {waiting,originalStart:validDate(t.start)?t.start:'',currentStart:proposals.at(-1)?.start||(validDate(t.start)?t.start:''),original,revised,current,proposals,canAppend:overdue&&current<today,actual,overdue,until,days};
 }
 function historyFields(proposals,previous){
  const dates=proposals.map(p=>p.date);
  const tagged=proposals.some(p=>p.free);
  return {...(tagged||previous?.freeProposalDates?{freeProposalDates:tagged?proposals.map(p=>p.free?[p.start,p.date]:null):undefined}:{}),revisedEnd:dates[0],additionalEnds:dates.length>1?dates.slice(1):undefined,
   proposalStarts:proposals.some(p=>p.start)?proposals.map(p=>p.start||null):undefined};
 }
 function periods(due){
  return due.proposals.length?[{number:1,start:due.originalStart,date:due.original},...due.proposals]:[];
 }
 // Use inclusive calendar days. A newer proposal takes over on its recorded start.
 function proposalSegments(periods,delayUntil){
  // A backdated revision may precede an older interval. Keep every uncovered day
  // and give the most recently registered proposal priority where intervals overlap.
  if(periods.some(p=>p.free)&&periods.some((p,i)=>i&&((p.startDay??p.day)<(periods[i-1].startDay??periods[i-1].day)||p.day<periods[i-1].day))){
   const spans=periods.map((p,i)=>({period:p,start:p.startDay??p.day,end:p.day,
    kind:i===0?'original':i===periods.length-1?'current':'previous'})).filter(p=>Number.isFinite(p.start)&&Number.isFinite(p.end));
   const delayStart=periods[0].day+1;
   const cuts=new Set(spans.flatMap(p=>[p.start,p.end+1]));
   if(Number.isFinite(delayUntil)&&delayUntil>=delayStart){cuts.add(delayStart);cuts.add(delayUntil+1)}
   const days=[...cuts].sort((a,b)=>a-b),result=[];
   for(let i=1;i<days.length;i++){
    const start=days[i-1],end=days[i]-1;
    const owner=spans.findLast(p=>p.start<=start&&end<=p.end);
    if(!owner&&(start<delayStart||!Number.isFinite(delayUntil)||end>delayUntil))continue;
    const kind=owner?.kind||'delay',last=result.at(-1);
    if(last&&last.kind===kind&&last.period===owner?.period&&last.end+1===start)last.end=end;
    else result.push({...owner,kind,start,end});
   }
   return result;
  }
  const proposals=[];
  let nextStart=Infinity;
  for(let i=periods.length-1;i>=0;i--){
   const p=periods[i],start=p.startDay??p.day,end=Math.min(p.day,nextStart-1);
   if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)continue;
   const kind=i===periods.length-1?'current':p.number===1?'original':'previous';
   proposals.push({start,end,kind,period:p});
   nextStart=start;
  }
  const result=[];
  for(const part of proposals.reverse()){
   const previous=result.at(-1);
   if(previous){
    const start=previous.end+1;
    // A restart in the future does not add days to the recorded delay.
    const end=Math.min(part.start-1,delayUntil??-Infinity);
    if(end>=start)result.push({start,end,kind:'delay'});
   }
   result.push(part);
  }
  const last=result.at(-1);
  if(last&&Number.isFinite(delayUntil)&&delayUntil>last.end)result.push({kind:'delay',start:last.end+1,end:delayUntil});
  return result;
 }
 function segmentLabel(part){
  if(part.kind==='delay')return 'Retraso';
  if(part.kind==='original')return 'Propuesta original';
  return (part.period.startDay==null?'Fin de propuesta ':'Propuesta ')+part.period.number;
 }
 function segmentTitle(part){
  if(part.period)return segmentLabel(part)+' · '+periodText(part.period);
  const iso=day=>new Date(day*86400000).toISOString().slice(0,10);
  return 'Retraso · '+periodText({start:iso(part.start),date:iso(part.end)});
 }
 function periodText(p){
  const format=d=>d.split('-').reverse().join('/');
  return (p.start?format(p.start):'Inicio sin registrar')+' – '+format(p.date);
 }
 function validatePeriod(p,previous,minimum=firstProposalDate()){
  if(!validDate(p.date))return 'Indica una fecha de fin válida.';
  if(p.date!==(previous?.date||'')&&p.date<minimum)return 'Elige una fecha de fin a partir de hoy.';
  if(!p.start&&previous&&!previous.start)return '';
  if(!validDate(p.start))return 'Indica una fecha de inicio válida.';
  if(p.start!==previous?.start&&p.start<minimum)return 'Elige una fecha de inicio a partir de hoy.';
  return p.start>p.date?'El fin debe ser igual o posterior al inicio.':'';
 }
 const overdue=(t,today=todayISO())=>deadline(t,today).overdue;
 function stage(t){
  if(finished(t))return 6;
  return [0,1,2,3,4,5,6].find(i=>!t.steps?.[i]);
 }
 const normalized=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function annexParts(t){return /^(\d{4})-(\d{2})-(\d+)$/.exec(t?.annex||'')}
 function shortAnnex(t,year=false){const p=annexParts(t);return p?(year?p[1]+' · ':'')+'S'+p[2]+'-'+String(Number(p[3])).padStart(2,'0'):String(t?.annex||'Sin anexo')}
 function annexHint(t){const p=annexParts(t);return p?'Semana '+Number(p[2])+' de '+p[1]+' · Actividad '+Number(p[3])+' · '+t.annex:String(t.annex||'')}
 function mixedYears(items){return new Set(items.map(t=>annexParts(t)?.[1]).filter(Boolean)).size>1}
 // Small spelling differences are useful for words, but neighboring annex numbers identify different work.
 function closeWord(a,b){
  if(a.length<4||!/^\p{L}+$/u.test(a)||!/^\p{L}+$/u.test(b)||Math.abs(a.length-b.length)>1)return false;
  let i=0;while(i<a.length&&a[i]===b[i])i++;
  if(a.length!==b.length)return a.length<b.length?a.slice(i)===b.slice(i+1):a.slice(i+1)===b.slice(i);
  return a.slice(i+1)===b.slice(i+1)||(a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
 }
 function searchMatcher(query){
  const clean=s=>normalized(s).trim().replace(/[_–—]/g,'-').replace(/\s+/g,' ');
  const q=clean(query),number=/^#?(\d+)$/.exec(q),annexQuery=/^(?:\d{4}-)?s?\d{1,2}-\d+$/u.test(q),tokens=s=>s.match(/[\p{L}\p{N}]+/gu)||[],words=tokens(q);
  return (t,category=t.workCategory)=>{
   if(!words.length)return Infinity;
   const p=annexParts(t),codes=[t.id,t.annex,shortAnnex(t),shortAnnex(t,true)];
   if(p)codes.push(p[2]+'-'+Number(p[3]),'s'+p[2]+'-'+Number(p[3]));
   const refs=codes.filter(v=>v!=null).map(clean),name=clean(t.title),rubro=clean(category);
   if(number){
    if(String(t.id)===number[1])return 0;
    if(q.startsWith('#'))return Infinity;
    const parts=tokens(clean(t.annex));
    return parts.some(part=>Number(part)===Number(q))?2:Infinity;
   }
   if(refs.includes(q)||name===q)return 0;
   if(annexQuery)return refs.some(code=>code.startsWith(q))?2:Infinity;
   if(name.startsWith(q)||rubro===q)return 1;
   if(name.includes(q)||rubro.includes(q)||refs.some(c=>c.includes(q)))return 2;
   const all=tokens([name,rubro,...refs].join(' '));
   const found=w=>all.some(x=>x.startsWith(w));
   if(words.every(found))return 3;
   return words.every(w=>found(w)||all.some(x=>closeWord(w,x)))?4:Infinity;
  };
 }
 const matchesSearch=(t,q)=>!String(q??'').trim()||Number.isFinite(searchMatcher(q)(t));
 function matchesFilter(t,filter,{today=todayISO(),pendingApproval=false}={}){
  if(filter==='approval')return !finished(t)&&pendingApproval;
  if(filter==='overdue')return deadline(t,today).canAppend;
  if(filter==='closure')return closure(t);
  return true;
 }
 const api=Object.freeze({setReferences,referenceFor,historyFields,periods,proposalSegments,segmentLabel,segmentTitle,periodText,validatePeriod,filters,progress,finished,workDone,validDate,todayISO,firstProposalDate,closure,deadline,overdue,stage,shortAnnex,annexHint,mixedYears,searchMatcher,matchesSearch,matchesFilter});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.DydemActivityFocus=api;
})(typeof globalThis==='undefined'?this:globalThis);
