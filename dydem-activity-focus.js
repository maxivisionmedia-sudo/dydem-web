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
  return new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 }
 const closure=t=>!finished(t)&&workDone(t);
 function deadline(t,today=todayISO()){
  const original=validDate(t.end)?t.end:'';
  const proposals=[];
  let current=original;
  if(original&&validDate(t.revisedEnd)&&t.revisedEnd>original){
   for(const date of [t.revisedEnd,...(Array.isArray(t.additionalEnds)?t.additionalEnds:[])]){
    // Proposal numbers follow registration order. An administrator can correct an older target.
    if(!validDate(date)||date<=original)break;
    const start=t.proposalStarts?.[proposals.length];
    proposals.push({number:proposals.length+2,date,...(validDate(start)&&start<=date?{start}:{})});
    current=date;
   }
  }
  const revised=proposals.length?current:'';
  const actual=[t.workCompletedDate,finished(t)?t.completedDate:''].find(v=>validDate(v)&&v<=today)||'';
  const pending=!actual&&!finished(t)&&!workDone(t);
  const overdue=!!original&&original<today&&pending;
  const until=original&&(actual>original?actual:overdue?today:'');
  const days=until?(Date.parse(until+'T00:00:00Z')-Date.parse(original+'T00:00:00Z'))/86400000:0;
  return {originalStart:validDate(t.start)?t.start:'',currentStart:proposals.at(-1)?.start||(validDate(t.start)?t.start:''),original,revised,current,proposals,canAppend:overdue&&current<today,actual,overdue,until,days};
 }
 function historyFields(proposals){
  const dates=proposals.map(p=>p.date);
  return {revisedEnd:dates[0],additionalEnds:dates.length>1?dates.slice(1):undefined,
   proposalStarts:proposals.some(p=>p.start)?proposals.map(p=>p.start||null):undefined};
 }
 function periods(due){
  return due.proposals.length?[{number:1,start:due.originalStart,date:due.original},...due.proposals]:[];
 }
 function periodText(p){
  const format=d=>d.split('-').reverse().join('/');
  return (p.start?format(p.start):'Inicio sin registrar')+' – '+format(p.date);
 }
 function validatePeriod(p,previous){
  if(!validDate(p.date)||p.date!==(previous?.date||'')&&p.date<firstProposalDate())return 'El fin propuesto debe ser posterior a hoy.';
  if(!p.start&&previous&&!previous.start)return '';
  if(!validDate(p.start)||p.start!==previous?.start&&p.start<firstProposalDate())return 'El inicio propuesto debe ser posterior a hoy.';
  return p.start>p.date?'El fin debe ser igual o posterior al inicio.':'';
 }
 const overdue=(t,today=todayISO())=>deadline(t,today).overdue;
 function stage(t){
  if(finished(t))return 6;
  return [0,1,2,3,4,5,6].find(i=>!t.steps?.[i]);
 }
 const normalized=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const matchesSearch=(t,query)=>normalized(`${t.id} ${t.annex||''} ${t.title||''}`).includes(normalized(query).trim());
 function matchesFilter(t,filter,{today=todayISO(),pendingApproval=false}={}){
  if(filter==='approval')return !finished(t)&&pendingApproval;
  if(filter==='overdue')return deadline(t,today).canAppend;
  if(filter==='closure')return closure(t);
  return true;
 }
 const api=Object.freeze({historyFields,periods,periodText,validatePeriod,filters,progress,finished,workDone,validDate,todayISO,firstProposalDate,closure,deadline,overdue,stage,matchesSearch,matchesFilter});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.DydemActivityFocus=api;
})(typeof globalThis==='undefined'?this:globalThis);
