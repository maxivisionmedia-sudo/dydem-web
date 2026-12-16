/* DYDEM: rubros separados y ruta crítica global.
 * Pantalla de administración. La autorización real la aplica Supabase:
 * El catálogo y la configuración de la ruta crítica requieren permisos de administrador.
 */
const CG_DAY_MS=86400000;
const cgDateDay=value=>{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return null;
 const n=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(n)?Math.round(n/CG_DAY_MS):null;
};
const cgISO=day=>new Date(day*CG_DAY_MS).toISOString().slice(0,10);
const cgDateText=day=>{const d=new Date(day*CG_DAY_MS);return String(d.getUTCDate()).padStart(2,'0')+'/'+String(d.getUTCMonth()+1).padStart(2,'0')};
const cgDigits=days=>Math.round(days)+' día'+(Math.round(days)===1?'':'s');
const cgWorkStates={
 pending:{label:'Por empezar',color:'#e64c51'},
 active:{label:'Obra en progreso',color:'#f1c332'},
 built:{label:'Obra completa · cierre documental pendiente',color:'#367ec9'},
 finished:{label:'Actividad terminada',color:'#17a66b'}
};
function cgWorkState(t){
 if(activityFocus.finished(t))return cgWorkStates.finished;
 if(activityFocus.workDone(t))return cgWorkStates.built;
 return activityFocus.progress(t)>0?cgWorkStates.active:cgWorkStates.pending;
}
function cgWorkDot(state){
 return `<i class="cg-work-dot" aria-hidden="true" style="--work-color:${state.color}"></i>`;
}
const cgWorkKey=Object.values(cgWorkStates).map(state=>`<span>${cgWorkDot(state)} ${state.label}</span>`).join(' ');
function criticalLegendHTML(){
 return `<details><summary id="critical-legend-title">Cómo leer y calcular la ruta crítica</summary>
 <dl class="critical-terms">
 <div><dt>Programación y holgura</dt><dd>El cálculo avanza por las dependencias y después recorre la red hacia atrás para medir cuánto puede desplazarse cada actividad. La holgura cero identifica la ruta crítica. Los trabajos excluidos o sin fecha pueden dejar el cálculo provisional.</dd></div>
 <div><dt>Calendario y duración</dt><dd>Las jornadas siguen el calendario laboral de obra. Las actividades configuradas en días naturales incluyen descansos y cierres. Los hitos señalan una entrega en un día concreto.</dd></div>
 <div><dt>Dependencias</dt><dd>Al mover el fin de una predecesora, las sucesoras de fin a inicio pendientes conservan la separación y la duración de su intervalo vigente. Si el fin vigente ya pasó y la obra sigue pendiente, hoy sirve como fin provisional para las sucesoras. La espera se recalcula cada día hasta que se registre otra propuesta o termine la obra. El avance de obra requiere que sus predecesoras de fin a inicio hayan terminado la obra. El vínculo puede relacionar el inicio o el fin de ambas actividades y llevar un desfase. Al seleccionar una actividad se muestran sus entradas en azul continuo y sus salidas en ocre discontinuo. En el PDF se distinguen por trazo, color y referencia a la hoja.</dd></div>
 <div><dt>Posible cuello de botella [!]</dt><dd>El Gantt marca una actividad pendiente cuando su dependencia determina la fecha de otra y hay una señal de riesgo: una entrega rebasa su compromiso, la actividad tiene un plazo vencido o un bloqueo abierto, o varias actividades dependen de la misma fecha. Pulsa el signo de admiración para ver qué entregas afecta.</dd></div>
 <div><dt>Línea base y pronóstico</dt><dd>La línea gris muestra el intervalo aprobado guardado. La línea verde discontinua proyecta el trabajo pendiente. El objetivo marca la fecha comprometida. La desviación compara el final calculado o pronosticado con la fecha de referencia.</dd></div>
 <div><dt>Retraso y propuestas</dt><dd>El retraso se cuenta desde el fin original hasta hoy o hasta el fin real. Los tramos de la actividad se acomodan en una sola fila y los marcadores ②, ③ y siguientes indican las fechas de fin reprogramadas.</dd></div>
 </dl></details>`;
}
function cgEntryMonday(t){
 // Imported activities keep their original week of entry, even if imported later.
 const start=cgDateDay(t.weekStart);
 if(start!==null&&new Date(start*CG_DAY_MS).getUTCDay()===1)return start;
 const code=/^(\d{4})-S(\d{1,2})$/.exec(t.weekCode||'');
 if(!code)return null;
 const year=Number(code[1]),week=Number(code[2]);
 if(week<1||week>53)return null;
 const jan4=new Date(Date.UTC(year,0,4));
 const monday=jan4.getTime()/CG_DAY_MS-(jan4.getUTCDay()+6)%7+(week-1)*7;
 return new Date((monday+3)*CG_DAY_MS).getUTCFullYear()===year?monday:null;
}
function computeCriticalCPM(rows,configuration){
 const result=computeObraSchedule(rows,configuration);
 const entries=result.all.map(n=>cgEntryMonday(n.t)).filter(Number.isFinite);
 result.firstEntryMonday=entries.length?Math.min(...entries):null;
 const freeStarts=result.all.flatMap(n=>n.due.proposals.filter(p=>p.free).map(p=>cgDateDay(p.start)));
 if(freeStarts.length&&result.firstEntryMonday!==null){
  const first=Math.min(...freeStarts);
  result.firstEntryMonday=Math.min(result.firstEntryMonday,first-(new Date(first*CG_DAY_MS).getUTCDay()+6)%7);
 }
 return result;
}
function cgRenderSummary(result){
 const forecasts=result.ordered.map(n=>n.forecastEnd).filter(Number.isFinite);
 const critical=result.criticalCount,days=result.finish!==null?cgDateText(result.finish):'Sin fechas';
 const stat=(number,label)=>`<div class="critical-stat"><strong>${esc(number)}</strong><small>${esc(label)}</small></div>`;
 $('critical-summary').innerHTML=stat(result.all.length,'Actividades de todos los rubros')+
 stat(result.selected.length,'Incluidas en el Gantt')+
 stat(result.all.length-result.selected.length,'Excluidas del cálculo')+
 stat(critical,'Actividades críticas')+stat(result.bottleneckCount,'Posibles cuellos de botella')+
 stat(days,'Fin programado')+stat(forecasts.length?cgDateText(Math.max(...forecasts)):'Sin fechas','Fin pronosticado')+
 `<div class="critical-stat" style="flex-basis:100%"><strong style="font-size:14px">${result.cyclic?'Revisar dependencias circulares':result.provisional?'Cálculo provisional':'Ruta crítica calculada'}</strong>
 <small>${result.links} ${result.links===1?'dependencia válida':'dependencias válidas'} · ${result.omittedDates} actividades incluidas sin fechas completas${result.missingLinks?' · '+result.missingLinks+' vínculos a actividades excluidas o sin fechas':''}.
 ${result.links===0?'Añade dependencias para identificar una ruta crítica real.':''}</small></div>`;
}
// Overlays have their own date spans: approved and forecast dates can lie outside the current bar.
function cgPlanningSpans(n){
 const spans=[];
 if(n.baseline && (typeof planShowBaseline!=='function'||planShowBaseline()) && Number.isFinite(n.baseline.start)&&Number.isFinite(n.baseline.end)&&n.baseline.end>=n.baseline.start)
  spans.push({kind:'baseline',label:'Línea base aprobada',start:n.baseline.start,end:n.baseline.end});
 if(Number.isFinite(n.forecastEnd)){
  const start=Number.isFinite(n.forecastStart)?Math.min(n.forecastStart,n.forecastEnd):n.forecastEnd;
  spans.push({kind:'forecast',label:'Pronóstico',start,end:n.forecastEnd});
 }
 if(Number.isFinite(n.target))spans.push({kind:'target',label:'Fecha objetivo',start:n.target,end:n.target});
 return spans;
}
function cgDateDifference(day,ref){
 const d=day-ref;
 return d===0?'en fecha':Math.abs(d)+' d '+(d>0?'después':'antes');
}
function cgPlanningSummary(n){
 const finish=n.forecastEnd??n.earlyEnd??n.reference?.to??n.end;
 if(!Number.isFinite(finish))return '';
 const notes=n.crewConflicts?.length?['Traslape de cuadrilla']:[];
 for(const span of cgPlanningSpans(n)){
  if(span.kind==='target')notes.push('Objetivo '+cgDateText(span.end)+' · '+cgDateDifference(finish,span.end));
  if(span.kind==='baseline')notes.push('Base '+cgDateText(span.end)+' · '+cgDateDifference(finish,span.end));
 }
 return notes.join(' / ');
}
function cgLayerHTML(spans,left,dayWidth){
 return spans.filter(span=>span.end>=left).map(span=>{
  const visibleStart=Math.max(left,span.start);
  const point=span.kind==='target',start=(visibleStart-left+(point?.5:0))*dayWidth;
  const title=span.label+' · '+cgISO(span.start)+(point?'':' – '+cgISO(span.end));
  const width=point?'':';width:'+((span.end-visibleStart+1)*dayWidth)+'px';
  return `<span class="cg-layer cg-layer-${span.kind}" role="img" aria-label="${title}" title="${title}" style="left:${start}px${width}"></span>`;
 }).join('');
}
function cgPlanningSVG(n,first,last,x,middle,h){
 return cgPlanningSpans(n).map(span=>{
  if(span.end<first||span.start>last)return '';
  const a=x(Math.max(first,span.start)),b=x(Math.min(last,span.end)+1);
  const title='<title>'+span.label+' · '+cgISO(span.start)+(span.kind==='target'?'':' – '+cgISO(span.end))+'</title>';
  if(span.kind==='target'){
   const cx=(a+b)/2,y=middle-h*.47,r=Math.min(4,(b-a)*.40);
   return `<g data-target="${n.id}">${title}<path d="M ${cx-r} ${y} H ${cx+r} L ${cx} ${y+h*.13} Z M ${cx} ${y+h*.13} v ${h*.12}" fill="#875b1b" stroke="#875b1b" stroke-width=".7"/></g>`;
  }
  const baseline=span.kind==='baseline',y=middle+h*(baseline?.44:.34);
  return `<g data-${span.kind}="${n.id}">${title}<line x1="${a}" x2="${b}" y1="${y}" y2="${y}" stroke="${baseline?'#667487':'#13705a'}" stroke-width="${Math.min(baseline?2.6:2.1,h*.065)}"${baseline?'':' stroke-dasharray="4 2"'}/></g>`;
 }).join('');
}
function cgDiamondSVG(n,day,first,last,x,y,h,color){
 if(!Number.isFinite(day)||day<first||day>last)return '';
 const a=x(day),b=x(day+1),cx=(a+b)/2,r=Math.min(8,h*.45,(b-a)*.5);
 return `<path data-milestone="${n.id}" d="M ${cx} ${y-r} l ${r} ${r} l ${-r} ${r} l ${-r} ${-r} Z" fill="${color}"><title>Hito · ${cgISO(day)}</title></path>`;
}
function cgRule(n,id){
 const r=n?.rules?.[id];
 return {type:['FS','SS','FF','SF'].includes(r?.type)?r.type:'FS',lag:Number.isFinite(r?.lag)?(r.type==='FS'?Math.max(0,r.lag):r.lag):0};
}
function cgRuleText(r){
 return r.type+(r.lag>0?'+'+r.lag:r.lag<0?String(r.lag):'');
}
let criticalLinkObserver;
const cgCategory=n=>workCategories.includes(n.t.workCategory)?n.t.workCategory:'Sin rubro asignado';
function cgCompareGroups(a,b){
 const labels=[...workCategories,'Sin rubro asignado'];
 return labels.indexOf(cgCategory(a))-labels.indexOf(cgCategory(b));
}
function cgWeekBands(first,last){
 const bands=[];
 for(let start=first;start<=last;){
  const utc=new Date(start*CG_DAY_MS);
  const week=weekInfo(new Date(utc.getUTCFullYear(),utc.getUTCMonth(),utc.getUTCDate()));
  const end=Math.min(last,cgDateDay(week.end));
  bands.push({start,end,week:week.week,year:week.year});
  start=end+1;
 }
 return bands;
}
let criticalDisplayDate='';
let isolatedChain=null;
const criticalFilters=['critical-only-included','critical-only-critical','critical-only-bottlenecks'];

// Read the declared links, including activities with no dates or excluded from CPM.
function cgConnectedIds(result,rootId){
 const connected=new Set();
 if(!result.byId.has(rootId))return connected;
 const children=new Map();
 for(const child of result.all)for(const parent of child.predecessors){
  if(!children.has(parent))children.set(parent,[]);
  children.get(parent).push(child.id);
 }
 const pending=[rootId];
 connected.add(rootId);
 while(pending.length){
  const id=pending.pop();
  for(const peer of [...result.byId.get(id).predecessors,...(children.get(id)||[])]){
   if(!result.byId.has(peer)||connected.has(peer))continue;
   connected.add(peer);pending.push(peer);
  }
 }
 return connected;
}
function cgEndIsolation(){
 if(isolatedChain)cgRelationMode=isolatedChain.arrowMode;
 isolatedChain=null;
}
function cgVisibleActivities(result){
 if(isolatedChain&&result.byId.has(isolatedChain.id)){
  const chain=cgConnectedIds(result,isolatedChain.id);
  return result.all.filter(n=>chain.has(n.id));
 }
 const included=$('critical-only-included').checked,critical=$('critical-only-critical').checked;
 const onlyBottlenecks=$('critical-only-bottlenecks').checked;
 return result.all.filter(n=>(!included||n.included)&&(!critical||n.critical)&&(!onlyBottlenecks||n.bottleneck));
}
function cgChainControls(result,visible,selected){
 const anchor=isolatedChain&&result.byId.get(isolatedChain.id),button=$('critical-chain');
 button.disabled=!anchor&&!selected;
 button.textContent=anchor?'Salir de la cadena':'Aislar cadena de dependencias';
 for(const id of criticalFilters)$(id).disabled=!!anchor;
 const hint=$('critical-chain-status');
 const label=anchor?'Cadena de '+activityRef(anchor.t)+' · '+(visible.length===1?'Sin dependencias':cgPrintCount(visible.length,'actividad','actividades')):
  selected?'':'Selecciona una actividad en el Gantt.';
 if(hint.textContent!==label)hint.textContent=label;
}
function cgUpdateBottleneckCount(result,visible){
 const total=result.bottleneckCount;
 const shown=visible.filter(n=>n.bottleneck).length;
 const parts=[total+' '+(total===1?'posible cuello de botella':'posibles cuellos de botella')];
 if(shown<total)parts.push(shown+' '+(shown===1?'visible':'visibles')+' con los filtros');
 if(result.cyclic||result.missingLinks||result.omittedDates)parts.push('cálculo parcial');
 const label=parts.join(' · '),counter=$('critical-bottleneck-count');
 if(counter.textContent!==label)counter.textContent=label;
}
let displayedCriticalPlan=null,ganttFreeDates=false;
function setGanttFreeDates(enabled){
 ganttFreeDates=enabled;
 $('critical-free-dates').setAttribute('aria-pressed',String(enabled));
 $('critical-free-help').hidden=!enabled;
 $('critical-date-help').hidden=enabled;
}
$('critical-free-dates').onclick=()=>{
 if(!criticalMode||!isAdmin()||saveBusy)return;
 if(activeDateResize)finishDateResize(false);
 setGanttFreeDates(!ganttFreeDates);
 renderCriticalGantt();
};
function showCreatedActivity(row,parent){
 const id=Number(row.id);
 // Realtime may have delivered the same activity while the save was in flight.
 if(!criticalActivities.some(r=>r.id===id)){
  criticalActivities.push({...row,id});
  if(parent)criticalConfiguration.set(id,{included:true,predecessors:[parent]});
 }
 renderCriticalGantt(false,id);
 const host=$('critical-gantt'),target=host.querySelector('[data-critical-row="'+id+'"]');
 if(target){
  revealGantt(target,host);
  if(!newActivityDialog.open)target.querySelector('.critical-row-label').focus({preventScroll:true});
 }else{
  const notice=$('cg-creation-notice');
  notice.dataset.activity=String(id);
  notice.textContent='Actividad '+activityFocus.shortAnnex(row.data)+' guardada fuera de la vista actual. ';
  const open=document.createElement('button');
  open.type='button';open.className='planning-link';open.textContent='Abrir ficha';
  open.dataset.openUnified=String(id);open.dataset.quickTab='card';notice.append(open);
 }
}
function renderCriticalGantt(zoomOnly=false,createdId=null){
 if(!criticalMode||!isAdmin())return;
 if(activeDateResize?.host.id==='critical-gantt')finishDateResize(false);
 criticalDisplayDate=activityFocus.todayISO();
 const result=zoomOnly&&displayedCriticalPlan?.asOf===criticalDisplayDate?displayedCriticalPlan:computeCriticalCPM(criticalActivities,criticalConfiguration);
 displayedCriticalPlan=result;
 activityFocus.setReferences(result.references,criticalDisplayDate);
 if(isolatedChain&&!result.byId.has(isolatedChain.id))cgEndIsolation();
 if(!zoomOnly)cgRenderSummary(result);
 const container=$('critical-gantt'),oldLeft=container.scrollLeft,oldTop=container.scrollTop;
 const focusedRow=container.classList.contains('cg-picking')&&document.activeElement?.closest('.critical-row-label')?.dataset.criticalPick;
 const visible=cgVisibleActivities(result);
 const notice=$('cg-creation-notice'),outside=Number(notice.dataset.activity);
 if(outside&&(createdId||!result.byId.has(outside)||visible.some(n=>n.id===outside))){
  notice.replaceChildren();delete notice.dataset.activity;
 }
 if(createdId&&visible.some(n=>n.id===createdId)&&!hasUnsavedCriticalDraft()&&!container.classList.contains('cg-picking')&&!ganttNodes.busy){
  criticalSelectedId=createdId;
 }
 const dateNode=visible.find(n=>n.id===criticalSelectedId);
 if(!zoomOnly){
  cgChainControls(result,visible,dateNode);
  cgUpdateBottleneckCount(result,visible);
  renderDateSelection('critical-gantt',dateNode&&{...dateNode.t,id:dateNode.id});
  cgUpdatePrintSummary(cgPrintPlan(result,visible,true));
 }
 const groupSizes=new Map();
 if(ganttOrder.grouped())for(const n of visible){
  const key=cgCategory(n);groupSizes.set(key,(groupSizes.get(key)||0)+1);
 }
 const nowDay=cgDateDay(criticalDisplayDate);
 let first=Math.min(result.start,nowDay),last=Math.max(result.last,nowDay);
 for(const n of visible)for(const span of cgPlanningSpans(n)){first=Math.min(first,span.start);last=Math.max(last,span.end)}
 const left=Math.max(result.firstEntryMonday??-Infinity,first-(new Date(first*CG_DAY_MS).getUTCDay()+6)%7);
 const right=last+6-(new Date(last*CG_DAY_MS).getUTCDay()+6)%7;
 const zoom=diagramZoom.layout('critical-gantt',left,Math.max(28,right-left+1)),dayWidth=zoom.unit;
 const header=diagramZoom.header(zoom,nowDay);
 const markToday=()=>{
  const now=cgDateDay(activityFocus.todayISO());
  return now!==null&&now>=left&&now<=right?`<span class="critical-today" style="left:${(now-left+.5)*dayWidth}px" title="Hoy"></span>`:'';
 };
 const trackRect=(start,end,clipStart=true)=>{
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>end||end<left)return null;
  const from=clipStart?Math.max(start,left):start;
  return {left:(from-left)*dayWidth,width:(end-from+1)*dayWidth};
 };
 const focus=result.byId.get(Number(criticalSelectedId));
 $('critical-mobile-selection').textContent=focus?activityRef(focus.t):'Toca un anexo para ver el nombre de la actividad.';
 const link=$('critical-open-activity');link.hidden=!focus;$('critical-context-open').hidden=!focus;
 if(focus){link.dataset.openActivity=String(focus.id);link.title='Abrir ficha de '+activityFocus.shortAnnex(focus.t)}else delete link.dataset.openActivity;
 const previous=new Set(focus?.predecessors||[]);
 const positions=ganttOrder.positions(result.all);
 const withYear=activityFocus.mixedYears(visible.map(n=>n.t));
 const rows=[];
 let previousGroup=null;
 for(const n of ganttOrder.ordered(visible,true)){
   const category=cgCategory(n);
   if(ganttOrder.grouped()&&category!==previousGroup){
    const count=groupSizes.get(category);
    rows.push(`<div class="critical-category-row" data-gantt-category="${esc(n.t.workCategory||'')}"><div class="critical-category-name">${esc(category)} · ${count} actividad${count===1?'':'es'}</div><div class="critical-category-rail"></div></div>`);
    previousGroup=category;
   }
   const role=n===focus?'Seleccionada':previous.has(n.id)?'Predecesora':focus&&n.predecessors.includes(focus.id)?'Sucesora':'';
   const accent=role==='Seleccionada'?'#8a5400':role==='Predecesora'?'#155782':'#934711';
   const color=n.critical?'is-critical':!n.included?'is-blocked':'';
   const selected=n.id===criticalSelectedId?'selected':'';
   const work=cgWorkState(n.t),progress=activityFocus.progress(n.t),dot=cgWorkDot(work);
   const workSummary=`${n.due.waiting?'En espera de predecesora · ':''}${work.label} · Avance de obra: ${progress}%`;
   const annex=esc(activityFocus.shortAnnex(n.t,withYear));
   const alertText=n.bottleneck?'Posible cuello de botella · '+activityRef(n.t):'';
   const riskButton=n.bottleneck?`<button class="cg-bn-mark" type="button" data-bottleneck="${n.id}" aria-label="${esc(alertText)}" title="${esc(alertText)}"><b aria-hidden="true">!</b></button>`:'';
   const spans=cgPlanningSpans(n),summary=cgPlanningSummary(n);
   const planned=trackRect(n.start,n.end);
   const calculated=Number.isFinite(n.earlyStart)&&Number.isFinite(n.earlyEnd);
   const period=cgLatestPeriod(n),separate=cgSeparatePlan(n);
   const freeBar=ganttFreeDates&&period;
   const scheduledStart=freeBar?(period.startDay??period.day):calculated?n.earlyStart:n.reference?.projected?n.reference.from:n.start;
   const scheduledEnd=freeBar?period.day:calculated?n.earlyEnd:n.reference?.projected?n.reference.to:n.end;
   const effective=freeBar||calculated||n.reference?.projected||!n.included||n.due.days?trackRect(scheduledStart,scheduledEnd):null;
   const ports=Number.isFinite(scheduledEnd)&&scheduledEnd<left?'':ganttNodes.ports(n,effective);
   const proposal=period&&trackRect(period.startDay??period.day,period.day);
   const placement=freeBar?'shared':cgSchedulePlacement(n);
   const editable=n.id===criticalSelectedId&&dateResizeAllowed(n.t,n.due);
   const interval=editable?diagramDateInterval('critical-gantt',{...n.t,id:n.id},n.due):null;
   // Keep the real width for drag distance when only the end is on screen.
   const editBar=interval&&(effective||proposal)?trackRect(cgDateDay(interval.start),cgDateDay(interval.end),false):null;
   const editRange=editBar?dateResizeRange({...n.t,id:n.id},n.due,editBar.left+'px',editBar.width+'px',
    interval.kind==='revision'?'revised-grips':'forecast-grips',interval):'';
   const original=separate&&!period?trackRect(n.originalStart,n.original):null;
   const delayText=cgDigits(n.due.days)+' desde el fin original';
   const caption=width=>annex+(width>110?' · '+esc(n.t.title):'');
   const titleFor=p=>esc(activityRef(n.t)+' · '+activityFocus.segmentTitle(p));
   const band=period?proposalBandHTML(cgRevisedSegments(n),trackRect,(p,rect)=>{
    const position=`left:${rect.left}px;width:${rect.width}px`;
    if(p.kind==='delay')return `<span class="critical-delay" style="${position}" title="${delayText} · ${n.due.original} a ${n.due.until}">${rect.width>=105?delayText:''}</span>`;
    return `<span class="critical-original ${p.kind==='previous'?'proposal-previous':''}" style="${position}" title="${titleFor(p)}">${caption(rect.width)}</span>`;
   }):'';
   const baseline=original?`<span class="critical-original" style="left:${original.left}px;width:${original.width}px" title="Propuesta original · ${n.t.start} – ${n.due.original}">${caption(original.width)}</span>`:'';
   const proposalTitle=period?titleFor({period,kind:'current'}):'';
   const sameProposal=proposal&&effective&&placement==='shared';
   const scheduleLabel=freeBar?'Propuesta '+period.number:separate||calculated&&(n.earlyStart!==n.start||n.earlyEnd!==n.end)?(n.earlyStart!==null?'CPM':'Prevista'):annex;
   const barContent=label=>`<span class="cg-bar-caption">${label}</span>${dot}`;
   const bar=effective?`<button type="button" class="critical-bar cg-work-bar ${effective.width<24?'cg-work-tiny':''} ${color} ${n.milestone?'cg-milestone':''} ${sameProposal?'cg-current':''}" aria-label="${n.milestone?'Hito · ':''}${esc(alertText||activityRef(n.t))} · ${workSummary}" data-critical-pick="${n.id}" style="left:${effective.left}px;width:${effective.width}px" title="${esc(n.t.annex)}: ${esc(n.t.title)} · ${workSummary} · ${esc(freeBar?'Plazo registrado':n.earlyStart!==null?'CPM '+cgISO(n.earlyStart)+' – '+cgISO(n.earlyEnd):'Fechas previstas')}${sameProposal?' · '+esc(activityFocus.segmentTitle({kind:'current',period})):''}">${barContent(n.milestone?'◆':scheduleLabel+(effective.width>110?' · '+esc(n.t.title):''))}</button>`:'';
   const current=proposal&&!sameProposal?`<button type="button" class="cg-current critical-original ${!effective?'cg-work-bar'+(proposal.width<24?' cg-work-tiny':''):''}" data-critical-pick="${n.id}" style="left:${proposal.left}px;width:${proposal.width}px" title="${proposalTitle}${!effective?' · '+workSummary:''}">${effective?caption(proposal.width):barContent(caption(proposal.width))}</button>`:'';
   const ghost=!period&&!separate&&planned&&n.included&&n.earlyStart!==null&&n.earlyStart!==n.start?`<span class="critical-planned" title="Fechas propuestas vigentes" style="left:${planned.left}px;width:${planned.width}px"></span>`:'';
   const delayRect=!period&&trackRect(n.delayStart,n.delayEnd);
   const delay=delayRect?`<span class="critical-delay" style="left:${delayRect.left}px;width:${delayRect.width}px" title="${delayText} · ${n.due.original} a ${n.due.until}">${delayRect.width>=105?delayText:''}</span>`:'';
   const revision=proposalMarkers(n.periods.filter(p=>p.day>=left),'critical-revised',p=>((p.day-left+.5)*dayWidth)+'px');
   const line=n.critical?'Crítica · Holgura: 0 días':!n.included?'Excluida':n.duration===null?'Sin fechas':n.slack===null?'Sin calcular':'Holgura: '+cgDigits(n.slack);
   rows.push(`<div class="critical-activity-row ${n.bottleneck?'cg-bn-row':''} ${!n.included?'is-blocked':''} ${selected}" data-critical-row="${n.id}">
    <div class="critical-row-info">${ganttOrder.handle(n,positions.get(n.id))}<input type="checkbox" data-critical-include="${n.id}" aria-label="Incluir actividad ${esc(n.t.annex)}" ${n.included?'checked':''}>
      <button type="button" class="critical-row-label" data-critical-pick="${n.id}" aria-label="${annex} · ${esc(n.t.title)} · ${workSummary}" title="${annex} · ${esc(n.t.title)} · ${workSummary} · ${esc(category)}">
       <b>${esc(n.t.title)}</b><span class="cg-work-identity"><span class="cg-work-ref">${dot}<span title="${esc(activityFocus.annexHint(n.t))}">${annex}</span></span><span class="cg-work-pct"><span>Avance </span>${progress}%</span>${ganttOrder.grouped()?'':'<span class="cg-row-category">'+esc(category)+'</span>'}</span><small>${role?`<strong style="color:${accent}">${role}</strong> · `:""}<span>${esc(line)}</span>${n.due.waiting?'<span>En espera de predecesora</span>':n.reference?.provisionalFinish?'<span>Fin provisional para sucesoras: hoy</span>':''}${n.due.days?'<span class="deadline-note">'+n.due.days+' d desde el fin original</span>':''}${n.duration!==null?'<span>Duración: '+cgDigits(n.duration)+'</span>':''}${n.milestone?'<span>Hito</span>':''}${summary?'<span>'+esc(summary)+'</span>':''}</small>
      </button>${riskButton}${n.critical?'<span class="critical-flag">CRÍTICA</span>':''}<button type="button" class="cg-open-activity" aria-haspopup="dialog" aria-controls="activity-sheet" data-open-activity="${n.id}" aria-label="Abrir ${annex} · ${esc(cgCategory(n))}" title="Abrir ficha de ${esc(n.t.title)}">Ficha</button></div>
    <div class="critical-rail${period?' cg-reprogrammed':''}${effective&&placement==='stacked'?' cg-stacked':''}${spans.length?' cg-has-layers':''}${separate?' has-forecast':delayRect?' ends-at-delay':''}" data-critical-pick="${n.id}">${ghost}${bar}${ports}${baseline}${delay}${band}${current}${revision}${markToday()}${editRange}${cgLayerHTML(spans,left,dayWidth)}</div></div>`);
 }
 const content=rows.join('')||'<p style="padding:18px">No hay actividades que coincidan con los filtros.</p>';
 container.innerHTML=`<div class="critical-chart" data-today-offset="${(nowDay-left+.5)*dayWidth}" ${diagramZoom.attrs(zoom)}>
 <div class="critical-header"><div class="critical-header-caption"><span class="cg-annex">Anexo</span><span class="cg-desktop">Actividades</span>${diagramZoom.columnHeader(zoom)}</div><div class="zoom-header">${header}</div></div>
 ${content}<svg class="critical-links" aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2"></svg></div>`;
 ganttNodes.redraw();
 if(focusedRow)container.querySelector('.critical-row-label[data-critical-pick="'+focusedRow+'"]')?.focus({preventScroll:true});
 if(!zoomOnly)cgRelationControls(focus);
 criticalLinkObserver?.disconnect();
 {
  const chart=container.firstElementChild;
  const draw=()=>cgRelationPaths(chart,focus,result);
  draw();
  if(typeof ResizeObserver!=='undefined'){criticalLinkObserver=new ResizeObserver(draw);criticalLinkObserver.observe(chart)}
 }
 container.scrollLeft=oldLeft;container.scrollTop=oldTop;
 if(!zoomOnly)renderCriticalInspector(result);
}
$('critical-today').onclick=()=>{
 const host=$('critical-gantt'),chart=host.querySelector('.critical-chart');
 if(!chart)return;
 const frozen=chart.querySelector('.critical-header-caption').offsetWidth;
 host.scrollLeft=Number(chart.dataset.todayOffset)-(host.clientWidth-frozen)/2;
};
let dependencyDraft=null;
function updatePredecessorChoices(){
 const panel=$('critical-config-panel'),query=$('predecessor-search');
 if(!dependencyDraft||!query)return;
 const normalize=v=>v.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const needle=normalize(query.value.trim()),selected=[];
 let visible=0;
 for(const row of panel.querySelectorAll('[data-peer]')){
  const input=row.querySelector('input'),id=Number(input.value);
  input.checked=dependencyDraft.ids.has(id);
  if(input.checked)selected.push('<button type="button" class="ux-chip" data-remove-peer="'+id+'" aria-label="Quitar '+esc(row.textContent.trim())+'">'+esc(row.dataset.annex||'Sin anexo')+' · '+esc(row.dataset.title)+' ×</button>');
  row.hidden=!normalize(row.textContent+' '+(row.dataset.fullAnnex||'')).includes(needle);if(!row.hidden)visible++;
 }
 $('predecessor-chips').innerHTML=selected.join('')||'Ninguna seleccionada';
 $('predecessor-empty').hidden=visible!==0;renderPlanRules();
}
$('critical-config-panel').addEventListener('input',e=>{
 if(!dependencyDraft)return;
 planRuleEdit(e);
 if(e.target.id==='predecessor-search'){dependencyDraft.query=e.target.value;updatePredecessorChoices()}
 if(e.target.id==='critical-edit-included')dependencyDraft.included=e.target.checked;
 if(e.target.matches('[data-peer] input')){
  const id=Number(e.target.value);if(e.target.checked)dependencyDraft.ids.add(id);else dependencyDraft.ids.delete(id);
  updatePredecessorChoices();
 }
});
$('critical-config-panel').addEventListener('click',e=>{
 const chip=e.target.closest('[data-remove-peer]');if(!chip||!dependencyDraft)return;
 dependencyDraft.ids.delete(Number(chip.dataset.removePeer));updatePredecessorChoices();$('predecessor-search').focus();
});
function renderCriticalInspector(result=computeCriticalCPM(criticalActivities,criticalConfiguration)){
 const node=result.byId.get(Number(criticalSelectedId));
 const box=$('critical-config-panel');
 if(!node){dependencyDraft=null;box.innerHTML='<h3>Dependencias y selección</h3><p class="muted">Selecciona una actividad de cualquier rubro en el Gantt. Podrás decidir si se incluye y cuáles son sus actividades predecesoras.</p>';return}
 const peers=result.all.filter(n=>n.id!==node.id).sort((a,b)=>cgCompareGroups(a,b)||String(a.t.annex).localeCompare(String(b.t.annex)));
 const chosen=new Set(node.predecessors);
 const signature=JSON.stringify([currentAccount?.id,node.id,node.included,[...chosen].sort((a,b)=>a-b),canonicalPlanRules(chosen,node.rules)]);
 if(dependencyDraft?.signature!==signature)dependencyDraft={signature,ids:new Set(chosen),rules:structuredClone(node.rules),query:'',included:node.included,revision:criticalActivities.find(r=>r.id===node.id)?.revision,prior:criticalConfiguration.has(node.id)?[node.included,criticalConfiguration.get(node.id).predecessors]:null};
 const peerYears=activityFocus.mixedYears(peers.map(n=>n.t));
 const options=peers.map(n=>`<label data-peer data-full-annex="${esc(n.t.annex)}" data-annex="${esc(activityFocus.shortAnnex(n.t,peerYears))}" data-title="${esc(n.t.title)}"><input type="checkbox" value="${n.id}"><span>${esc(cgCategory(n))} · ${esc(activityFocus.shortAnnex(n.t,peerYears))} · ${esc(n.t.title)}${n.included?'':' (excluida del cálculo)'}</span></label>`).join('');
 box.innerHTML=`<h3>Configurar · ${esc(node.t.annex)} · ${esc(node.t.title)}</h3>
 <p class="muted">Rubro: ${esc(cgCategory(node))} · Inicio vigente: ${esc(node.due.currentStart||'Sin fecha')} · Fin original: ${esc(node.t.end||'Sin fecha')}
 · Duración: ${node.duration!==null?node.duration+(node.milestone?' (hito)':node.natural?' días naturales':' jornadas'):'no disponible'}</p>
 ${cgRelationButtons(node,result)}
 ${obraButton('field','Planificación y campo','data-id="'+node.id+'"')}${deadlineNote(node.t,true)}${proposalHistory(node.t,node.due)}
 <details class="rel-bulk"><summary>Selección múltiple e inclusión</summary><form id="critical-edit-form">
 <label><input id="critical-edit-included" type="checkbox" ${dependencyDraft.included?'checked':''}> Incluir esta actividad en el Gantt global</label>
 <fieldset class="ux-peers"><legend>Predecesoras</legend>
 <label for="predecessor-search">Buscar por rubro, anexo o actividad</label>
 <input id="predecessor-search" type="search" value="${esc(dependencyDraft.query)}" autocomplete="off">
 <div id="predecessor-chips" class="ux-chips" aria-label="Predecesoras seleccionadas"></div>
 <div id="obra-rules"></div><div class="ux-peer-list">${options}<p id="predecessor-empty" class="muted" hidden>Sin coincidencias.</p></div></fieldset>
 <div class="critical-config-actions"><button class="btn" type="submit">Guardar inclusión y dependencias</button>
 <span id="critical-edit-status" role="status" class="muted">${node.critical?'En la ruta crítica calculada.':node.included?'Actividad incluida.':'Actividad excluida del cálculo.'}</span></div>
 </form></details>`;
 updatePredecessorChoices();
}
async function criticalPages(query){
 const records=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await query().range(offset,offset+499);
  if(error)throw error;
  records.push(...data);
  if(data.length<500)return records;
 }
}
async function loadCriticalPath(){
 if(!isAdmin())return;
 const account=currentAccount;
 if(!$('critical-gantt').querySelector('.critical-chart'))$('critical-gantt').innerHTML='<p style="padding:18px">Consultando las actividades…</p>';
 const [data,config]=await Promise.all([
  criticalPages(()=>cloud.from('activities').select('id,data,revision').is('deleted_at',null).order('id')),
  criticalPages(()=>cloud.from('dydem_critical_config').select('activity_id,included,predecessors').order('activity_id')),loadObraRecords(),ganttOrder.load()
 ]);
 if(currentAccount!==account||!criticalMode)return;
 criticalActivities=data.map(r=>({...r,id:Number(r.id)}));
 criticalConfiguration=new Map(config.map(x=>[Number(x.activity_id),{included:x.included,predecessors:x.predecessors||[]}]));
 if(criticalSelectedId&&!criticalActivities.some(n=>n.id===Number(criticalSelectedId)))criticalSelectedId=null;
 renderCriticalGantt();
}
async function showCriticalPath(){
 if(!isAdmin())return;
 if(saveBusy){alert('Termina primero el guardado pendiente.');return}
 if(isDirty()&&!confirm('Hay cambios de actividades sin guardar. ¿Abrir el Gantt general sin guardarlos?'))return;
 if(!criticalMode){setGanttFreeDates(false);cgEndIsolation();ganttNodes.reset()}
 $('critical-bottleneck-count').textContent='Calculando cuellos de botella…';
 criticalMode=true;$('category-admin-actions').hidden=true;$('category-workspace').hidden=true;$('critical-path-panel').hidden=false;
 $('category-create-form').hidden=true;$('critical-show').disabled=true;
 try{await loadCategories();await loadCriticalPath();syncState('Vista general de ruta crítica')}
 catch(e){$('critical-bottleneck-count').textContent='Conteo no disponible';$('critical-gantt').textContent='No se pudo cargar la ruta crítica: '+messageError(e);syncState('Error de ruta crítica',true)}
 finally{$('critical-show').disabled=false}
}
async function closeCriticalPath(){
 const account=currentAccount;
 if(ganttNodes.busy)await ganttNodes.flush();
 if(account!==currentAccount||!criticalMode)return;
 ganttNodes.reset();
 setGanttFreeDates(false);displayedCriticalPlan=null;
 criticalMode=false;dependencyDraft=null;$('critical-path-panel').hidden=true;$('category-workspace').hidden=false;
 renderCategoryPicker();render();syncState('Rubro: '+categoryName());
}
$('category-select').onchange=e=>selectCategory(e.target.value).catch(err=>alert(messageError(err)));
$('category-new').onclick=()=>{if(isAdmin()){$('category-create-form').hidden=false;$('category-create-name').focus()}};
$('category-create-cancel').onclick=()=>{$('category-create-form').hidden=true};
$('category-create-form').onsubmit=async event=>{
 event.preventDefault();if(!isAdmin())return;
 if(saveBusy||isDirty()){$('category-create-error').textContent='Guarda los cambios de la actividad antes de crear el rubro.';return}
 const name=$('category-create-name').value.trim(),button=$('category-create-submit');
 button.disabled=true;
 try{
  const {error}=await cloud.from('work_categories').insert({name,description:$('category-create-description').value.trim()});
  if(error)throw error;
  await loadCategories();event.target.reset();$('category-create-error').textContent='';
  await selectCategory(name,true);
 }catch(error){$('category-create-error').textContent=messageError(error)}
 finally{button.disabled=false}
};
$('category-delete').onclick=async()=>{
 if(!isAdmin()||!activeCategory)return;
 if(tasks.length){alert('Asigna las actividades a otro rubro antes de eliminar este rubro.');return}
 const name=activeCategory;
 if(!confirm('¿Eliminar el rubro vacío «'+name+'»?'))return;
 try{
  const {error}=await cloud.from('work_categories').delete().eq('name',name);
  if(error)throw error;
  await loadCategories();await selectCategory(activeCategory,true);
 }catch(error){alert(messageError(error))}
};
$('critical-show').onclick=()=>showCriticalPath();
$('critical-close').onclick=closeCriticalPath;
$('critical-refresh').onclick=async()=>{if(!isAdmin())return;try{await loadCategories();await loadCriticalPath()}catch(e){alert('No se pudo actualizar: '+messageError(e))}};
$('critical-chain').onclick=()=>{
 if(!criticalMode||!isAdmin())return;
 const host=$('critical-gantt');
 if(isolatedChain){
  const {scrollTop}=isolatedChain;
  cgEndIsolation();renderCriticalGantt();host.scrollTop=scrollTop;
 }else{
  if(!displayedCriticalPlan?.byId.has(criticalSelectedId))return;
  isolatedChain={id:criticalSelectedId,arrowMode:cgRelationMode,scrollTop:host.scrollTop};
  cgRelationMode='all';renderCriticalGantt();
  const row=host.querySelector('[data-critical-row="'+criticalSelectedId+'"]');
  if(row)host.scrollTop+=row.getBoundingClientRect().top-host.getBoundingClientRect().top-host.querySelector('.critical-header').offsetHeight;
 }
};
for(const name of criticalFilters){
 $(name)?.addEventListener('change',()=>{if(criticalMode)renderCriticalGantt()});
}
function hasUnsavedCriticalDraft(){
 if(!dependencyDraft)return false;
 const signature=JSON.stringify([currentAccount?.id,Number(criticalSelectedId),dependencyDraft.included,[...dependencyDraft.ids].sort((a,b)=>a-b),canonicalPlanRules(dependencyDraft.ids,dependencyDraft.rules)]);
 return dependencyDraft.signature!==signature;
}
let openActivityRequest=0;
async function openActivityFromGantt(button){
 if(!isAdmin()||!criticalMode)return;
 if(saveBusy){syncState('Espera a que termine el guardado.');return}
 if(hasUnsavedCriticalDraft()&&!confirm('¿Salir del Gantt y descartar los cambios de dependencias sin guardar?'))return;
 const id=Number(button.dataset.openActivity),account=currentAccount,request=++openActivityRequest;
 button.disabled=true;
 try{
  const {data,error}=await cloud.from('activities').select('work_category').eq('id',id).is('deleted_at',null).maybeSingle();
  if(error)throw error;
  if(request!==openActivityRequest||currentAccount!==account||!criticalMode)return;
  if(!data)throw Error('La actividad ya no está disponible.');
  const category=data.work_category||'';
  if(category&&!workCategories.includes(category))await loadCategories();
  if(request!==openActivityRequest||currentAccount!==account||!criticalMode)return;
  if(category&&!workCategories.includes(category))throw Error('El rubro ya no está disponible.');
  if(category===activeCategory&&task(id)){await closeCriticalPath()}
  else await selectCategory(category);
  if(request!==openActivityRequest||currentAccount!==account||criticalMode||activeCategory!==category)return;
  if(!task(id))throw Error('La actividad cambió de rubro o dejó de estar disponible. Actualiza el Gantt.');
  jumpToActivity(id);
  const card=$('activity-'+id);
  if(card){card.tabIndex=-1;card.focus({preventScroll:true})}
 }catch(error){if(currentAccount===account&&request===openActivityRequest)alert(messageError(error))}
 finally{button.disabled=false}
}
$('critical-open-activity').onclick=e=>openActivitySheet(e.currentTarget.dataset.openActivity,'card',e.currentTarget);
$('critical-gantt').addEventListener('click',e=>{
 const link=e.target.closest('[data-open-activity]');
 if(link){void openActivitySheet(link.dataset.openActivity,'card',link);return}
 const picked=e.target.closest('[data-critical-pick]');
 if(!picked||!isAdmin())return;
 const nextId=Number(picked.dataset.criticalPick);
 if(nextId!==criticalSelectedId){
  if(hasUnsavedCriticalDraft()&&!confirm('¿Descartar los cambios de selección múltiple para cambiar de actividad?'))return;
  if(!isolatedChain)cgRelationMode='related';
 }
 criticalSelectedId=nextId;
 renderCriticalGantt();
 if(e.detail===0)$('critical-gantt').querySelector('[data-critical-row="'+criticalSelectedId+'"] .critical-row-label')?.focus({preventScroll:true});
});
async function cgSave(activityId,included,predecessors,feedback,draft=null){
 const account=currentAccount,row=criticalActivities.find(r=>r.id===Number(activityId)),conf=criticalConfiguration.get(Number(activityId));
 if(!row)throw Error('Actividad no disponible.');
 const {data,error}=await cloud.rpc('dydem_save_plan_links',{p_id:Number(activityId),p_included:!!included,p_deps:predecessors.map(Number),
  p_rules:canonicalPlanRules(predecessors,draft?.rules||row.data.fieldPlan?.rules),p_revision:draft?.revision??row.revision,
  p_old:draft?draft.prior:conf?[conf.included,conf.predecessors]:null});
 if(currentAccount!==account)return;
 if(error)throw error;
 if(!data||Number(data.activity_id)!==Number(activityId))throw Error('No se confirmó la configuración');
 criticalConfiguration.set(Number(activityId),{included:data.included,predecessors:data.predecessors||[]});
 if(configuredLinks!==null)configuredLinks[Number(activityId)]={ids:data.predecessors||[],unavailable:false};
 dependencyDraft=null;await loadCriticalPath();scheduleCloudRefresh();
 if(feedback&&$('critical-edit-status'))$('critical-edit-status').textContent=feedback;
}
$('critical-gantt').addEventListener('change',async e=>{
 const element=e.target.closest('input[data-critical-include]');
 if(!element||!isAdmin())return;
 const id=Number(element.dataset.criticalInclude),calculated=computeCriticalCPM(criticalActivities,criticalConfiguration);
 const old=criticalConfiguration.get(id)||{included:true,predecessors:calculated.byId.get(id)?.predecessors||[]};
 element.disabled=true;
 try{await cgSave(id,element.checked,old.predecessors,element.checked?'Actividad añadida al Gantt.':'Actividad excluida del cálculo.')}
 catch(err){element.checked=!element.checked;element.disabled=false;alert('No se pudo modificar la inclusión: '+messageError(err))}
});
$('critical-config-panel').addEventListener('click',proposalHistoryClick);
$('critical-config-panel').addEventListener('submit',async e=>{
 if(e.target.id!=='critical-edit-form'||!isAdmin())return;
 e.preventDefault();
 const id=Number(criticalSelectedId),included=$('critical-edit-included').checked;
 const predecessors=[...dependencyDraft.ids];
 const btn=e.target.querySelector('button[type=submit]'),message=$('critical-edit-status');
 btn.disabled=true;message.textContent='Guardando dependencias…';
 try{await cgSave(id,included,predecessors,'Configuración guardada. Ruta crítica recalculada.',dependencyDraft)}
 catch(err){message.textContent='Error: '+messageError(err)}
 finally{btn.disabled=false}
});


// Continuity follows the actual printed occurrences, not the adjacent sheet:
// one period may occupy several sheets and some activities skip a period.
function cgPrintContinuations(pages,visibleIds){
 const last=new Map();
 pages.forEach((page,index)=>{
  page.continuations=new Map();
  for(const id of visibleIds(page)){
   const previous=last.get(id);
   if(previous===index)continue;
   if(previous!==undefined){
    const marks=pages[previous].continuations;
    marks.set(id,{...marks.get(id),next:index+1});
    page.continuations.set(id,{previous:previous+1});
   }
   last.set(id,index);
  }
 });
}
function cgCarryText(mark,compact=false){
 if(!mark)return '';
 if(!mark.next)return 'Viene de H'+mark.previous;
 if(!mark.previous)return 'Sigue en H'+mark.next;
 return 'De H'+mark.previous+(compact?' · A H':' · Sigue en H')+mark.next;
}
function cgCarryHTML(mark,compact=false){
 return mark?'<span class="print-carry">'+cgCarryText(mark,compact)+'</span>':'';
}
function cgCarrySVG(mark,measure,right,center,rowHeight){
 if(!mark)return {width:0,svg:''};
 const text=cgCarryText(mark);
 const size=Math.min(12.5,rowHeight*.66),height=size*1.35;
 measure.font='bold '+size+'px Arial';
 const width=Math.ceil(measure.measureText(text).width+size*.9);
 const svg=`<g class="print-carry" font-family="Arial,sans-serif">
  <rect x="${right-width}" y="${center-height/2}" width="${width}" height="${height}" rx="3" fill="#d7efed"/>
  <text x="${right-width/2}" y="${center+size*.34}" text-anchor="middle" fill="#105956" font-weight="bold" font-size="${size}">${text}</text></g>`;
 return {width:width+5,svg};
}
function cgCarryKey(page){
 return page.continuations?.size?'　<b style="color:#105956">H = hoja · Continuación de la misma actividad</b>':'';
}

// A relationship leaves the sheet containing the finish and enters the one
// containing the start. Keep both references, even when both bars share a sheet.
function cgPrintRelations(pages,activities,printRefs){
 const starts=new Map(),finishes=new Map(),known=new Set(activities.map(n=>n.id));
 const plans=pages.map((page,sheet)=>{
  const rows=page.nodes.map((node,row)=>{
   const endpoint={sheet,row,node};
   const a=node.earlyStart??node.reference?.from??node.start,b=node.earlyEnd??node.reference?.to??node.end;
   const dated=a!==null&&b!==null&&a<=b;
   if(dated||!starts.has(node.id)){
    if(!dated||a>=page.first&&a<=page.last)starts.set(node.id,endpoint);
    if(!dated||b>=page.first&&b<=page.last)finishes.set(node.id,endpoint);
   }
   return {incoming:[],outgoing:[]};
  });
  return {rows,local:[]};
 });
 function ref(id,other,sheet,provisional,edge,rule){
  const location=other?(other.sheet===sheet?'':'/H'+(other.sheet+1)):(known.has(id)?' (filtrada)':' (ausente)');
  return {id,edge,text:(printRefs.get(id)||'Sin referencia')+location+(rule.type==='FS'&&!rule.lag?'':' '+cgRuleText(rule))+(provisional?'†':'')};
 }
 for(const target of activities){
  for(const id of new Set(target.predecessors)){
   const rule=cgRule(target,id),fromEdge=rule.type[0],toEdge=rule.type[1];
   const end=(toEdge==='S'?starts:finishes).get(target.id);
   const start=(fromEdge==='S'?starts:finishes).get(id),provisional=!target.effectiveDependencies.includes(id);
   if(end)plans[end.sheet].rows[end.row].incoming.push(ref(id,start,end.sheet,provisional,toEdge,rule));
   if(start)plans[start.sheet].rows[start.row].outgoing.push(ref(target.id,end,start.sheet,provisional,fromEdge,rule));
   if(start&&end&&start.sheet===end.sheet&&start.row!==end.row){
    plans[start.sheet].local.push({from:start.row,to:end.row,fromEdge,toEdge});
   }
  }
 }
 return plans;
}

const cgPrintInk={in:'#124c79',out:'#944000'};
const cgLinkedLayout={width:1500,labelsEnd:485,inPort:659,firstX:675,lastX:1308,outPort:1324,header:45};

function cgPrintTip(x,y,dx,dy,size,filled){
 const bx=x-dx*size,by=y-dy*size,w=size*.53;
 const path=`M ${bx-dy*w} ${by+dx*w} L ${x} ${y} L ${bx+dy*w} ${by-dx*w}`;
 return filled?`<path d="${path} Z" fill="${cgPrintInk.in}"/>`:
  `<path d="${path}" fill="none" stroke="${cgPrintInk.out}" stroke-width="1.9" stroke-linejoin="round"/>`;
}

function cgPrintLinkLabel(measure,x,y,str,size,width,options={}){
 const {color='#182c41',bold=false,center=false,alignEnd=false}=options;
 const text=String(str);
 measure.font=(bold?'bold ':'')+size+'px Arial';
 const fit=measure.measureText(text).width>width?` textLength="${width}" lengthAdjust="spacingAndGlyphs"`:'';
 return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}"${center?' text-anchor="middle"':alignEnd?' text-anchor="end"':''}${bold?' font-weight="bold"':''}${fit}>${esc(text)}</text>`;
}

// Direct connections may only use free space. The labelled row connections
// remain available for every dependency, including dense fan-ins and fan-outs.
function cgPrintDirectPaths(local,bars,roles,h){
 const L=cgLinkedLayout;
 const clearance=Math.min(2,h*.095);
 const box=(x1,y1,x2,y2)=>({l:Math.min(x1,x2),r:Math.max(x1,x2),t:Math.min(y1,y2),b:Math.max(y1,y2)});
 const touches=(a,b)=>a.l<=b.r+clearance&&a.r>=b.l-clearance&&a.t<=b.b+clearance&&a.b>=b.t-clearance;
 const obstacles=bars.map((b,i)=>{
  const blocks=[box(roles[i].incoming.length?L.inPort:b.x1,b.y-b.half,
   roles[i].outgoing.length?L.outPort:b.x2,b.y+b.half)];
  if(b.planBounds)blocks.push(box(b.planBounds.left,b.tracks.planY-b.tracks.planH/2,
   b.planBounds.right,b.tracks.planY+b.tracks.planH/2));
  return blocks;
 });
 const occupied=[],usedFrom=new Set(),usedTo=new Set(),links=[];
 const candidates=local.slice().sort((a,b)=>Math.abs(a.to-a.from)-Math.abs(b.to-b.from)||a.from-b.from||a.to-b.to);
 for(const {from,to,fromEdge,toEdge} of candidates){
  const a=bars[from],b=bars[to],distance=Math.abs(from-to);
  if(!a.dated||!b.dated||distance>6||usedFrom.has(from)||usedTo.has(to))continue;
  const dir=Math.sign(to-from);
  const edge=(bar,side)=>bar.milestone?(bar.x1+bar.x2)/2:side==='S'?bar.x1+Math.min(2,(bar.x2-bar.x1)/2):bar.x2-Math.min(2,(bar.x2-bar.x1)/2);
  const ax=edge(a,fromEdge||'F'),bx=edge(b,toEdge||'S');
  const ay=a.y+dir*a.half,by=b.y-dir*b.half,exit=a.y+dir*h*.48,entry=b.y-dir*h*.45;
  for(const trunk of new Set([bx,ax,(ax+bx)/2])){
   const points=[[ax,ay],[ax,exit],[trunk,exit],[trunk,entry],[bx,entry],[bx,by]];
   const segments=points.slice(1).map((p,i)=>box(...points[i],...p));
   const blocked=segments.some(s=>occupied.some(o=>touches(s,o))||
    obstacles.some((o,i)=>i!==from&&i!==to&&o.some(block=>touches(s,block))));
   if(blocked)continue;
   const split=(exit+entry)/2;
   const outgoing=`M ${ax} ${ay} V ${exit} H ${trunk} V ${split}`;
   const incoming=`M ${trunk} ${split} V ${entry} H ${bx} V ${by}`;
   const size=Math.min(h*.21,4.6);
   links.push(`<g data-direct="${a.id}-${b.id}"><path d="${outgoing}" fill="none" stroke="${cgPrintInk.out}" stroke-width="1.4" stroke-dasharray="3 2"/><circle cx="${ax}" cy="${ay}" r="1.7" stroke="${cgPrintInk.out}" stroke-width="1.2" fill="white"/><path d="${incoming}" fill="none" stroke="${cgPrintInk.in}" stroke-width="1.4"/>${cgPrintTip(bx,by,0,dir,size,true)}</g>`);
   occupied.push(...segments);usedFrom.add(from);usedTo.add(to);break;
  }
 }
 return links.join('');
}

// Keep the original commitment attached to its overrun. A revised or shifted
// schedule retains its own dated bar and dependency anchors in the same row.
function cgLatestPeriod(n){
 return n.due?.revised&&Number.isFinite(n.originalStart)?n.periods?.at(-1):null;
}
function cgRevisedSegments(n){
 return activityFocus.proposalSegments(n.periods,n.delayEnd);
}
function cgSeparatePlan(n){
 if(cgLatestPeriod(n))return true;
 return n.delayStart!==null&&(n.originalStart??n.start)!==null&&n.original!==null&&(n.originalStart??n.start)<=n.original&&
  ((n.earlyStart??n.reference?.from??n.start)!==n.start||(n.earlyEnd??n.reference?.to??n.end)!==n.original);
}
// The CPM and the committed dates share a horizontal track whenever their calendar days allow it.
function cgSchedulePlacement(n){
 if(!cgSeparatePlan(n))return 'inline';
 const start=n.earlyStart??n.reference?.from??n.start,end=n.earlyEnd??n.reference?.to??n.end;
 if(!Number.isFinite(start)||!Number.isFinite(end))return 'inline';
 const latest=cgLatestPeriod(n);
 if(latest&&!n.milestone&&start===(latest.startDay??latest.day)&&end===latest.day)return 'shared';
 const overlaps=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&start<=b&&a<=end;
 const occupied=latest?cgRevisedSegments(n).some(p=>overlaps(p.start,p.end)):
  overlaps(n.originalStart??n.start,n.original)||overlaps(n.delayStart,n.delayEnd);
 return occupied?'stacked':'inline';
}
function cgPrintBarHeight(rows,rowHeight,usual){
 // Reserve room for the most demanding activity in the entire export.
 if(rows.some(n=>cgSchedulePlacement(n)==='stacked'))return Math.min(usual,rowHeight*.30);
 if(rows.some(n=>cgLatestPeriod(n)))return Math.min(usual,rowHeight*.46);
 return usual;
}
function cgRowTracks(n,middle,rowHeight,barHeight){
 const placement=cgSchedulePlacement(n),stacked=placement==='stacked';
 return {shared:placement==='shared',scheduleY:stacked?middle-rowHeight*.27:middle,
  planY:stacked?middle+rowHeight*.08:middle,scheduleH:barHeight,planH:barHeight,
  markerY:middle+rowHeight*.36,markerRadius:rowHeight*.115};
}
function cgDeadlineSVG(n,first,last,x,tracks){
 const {planY:y,planH:h}=tracks,latest=cgLatestPeriod(n);
 function segment(start,end,kind,fill,edge,part=null){
  if(start===null||end===null)return '';
  const a=Math.max(first,start),b=Math.min(last,end);
  if(a>b)return '';
  const left=x(a),right=x(b+1),top=y-h/2,bottom=y+h/2;
  const label=kind==='delay'?cgDigits(n.due.days)+' desde el fin original':part?esc([n.t?.annex,n.t?.title,activityFocus.segmentTitle(part)].filter(Boolean).join(' · ')):'Propuesta original';
  if(part){
   const r=Math.min(2,h*.18,(right-left)/4);
   const rect=`<rect data-${kind}="${n.id}" x="${left}" y="${top}" width="${right-left}" height="${h}" rx="${r}" fill="${fill}"><title>${label}</title></rect>`;
   if(kind==='current'&&tracks.shared)return rect;
   const caption=kind==='delay'?cgDigits(n.due.days)+' desde el fin original':String(n.t?.annex||'');
   const font=Math.min(h*.75,12);
   if(right-left<font*caption.length*.58+4)return rect;
   return rect+`<text x="${(left+right)/2}" y="${y+font*.33}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${font}" fill="${kind==='delay'?'#714e4c':'#23384d'}">${esc(caption)}</text>`;
  }
  // Keep the fills edge-to-edge, including on single-day and clipped segments.
  const border=Math.min(.9,h*.14),inset=border/2;
  const outline=`M ${left} ${top+inset} H ${right} M ${left} ${bottom-inset} H ${right}`+
   (start>=first?` M ${left+inset} ${top} V ${bottom}`:'')+
   (end<=last?` M ${right-inset} ${top} V ${bottom}`:'');
  return `<rect data-${kind}="${n.id}" x="${left}" y="${top}" width="${right-left}" height="${h}" fill="${fill}"><title>${label}</title></rect><path d="${outline}" fill="none" stroke="${edge}" stroke-width="${border}"/>`;
 }
 const markers=cgProposalMarkers(n,first,last,x,tracks.markerY??y,h,tracks.markerRadius);
 if(latest){
  const fills={original:'#d8e3ef',delay:'#ecd6d2',previous:'#d8e3ef',current:tracks.shared?'transparent':'#d8e3ef'};
  return cgRevisedSegments(n).map(p=>segment(p.start,p.end,p.kind,fills[p.kind],null,p)).join('')+markers;
 }
 const original=cgSeparatePlan(n)?segment(n.originalStart??n.start,n.original,'original','#d8e3ef','#8da1b7'):'';
 return original+segment(n.delayStart,n.delayEnd,'delay','#ecd6d2','#af807a')+markers;
}
function cgProposalMarkers(n,first,last,x,y,h,maxRadius=7){
 const periods=n.periods??n.proposals;
 const visible=periods.filter(p=>p.number>1&&p.day>=first&&p.day<=last).sort((a,b)=>a.day-b.day||a.number-b.number);
 if(!visible.length)return '';
 const left=x(first),right=x(last+1);
 const radius=Math.min(7,maxRadius,Math.max(3.5,h*.59),(right-left)/(2*visible.length));
 const spacing=Math.min(2*radius+1,(right-left)/visible.length);
 // Within a crowded run, center the badges around their dates as a group.
 // Subtracting the minimum spacing turns overlaps into out-of-order positions.
 const groups=[];
 for(const [i,p] of visible.entries()){
  let sum=x(p.day+.5)-i*spacing,count=1;
  while(groups.length&&groups[groups.length-1].mean>sum/count){
   const prev=groups.pop();
   sum+=prev.sum;count+=prev.count;
  }
  groups.push({sum,count,mean:sum/count});
 }
 const bases=groups.flatMap(g=>Array(g.count).fill(Math.max(left+radius,Math.min(g.mean,right-radius-(visible.length-1)*spacing))));
 const leaders=[],badges=[];
 for(const [i,p] of visible.entries()){
  const cx=bases[i]+i*spacing,anchor=x(p.day+.5),font=Math.min(radius*1.55,radius*2.8/String(p.number).length);
  if(Math.abs(cx-anchor)>.5){
   leaders.push(`<path d="M ${anchor} ${y+radius+1.3} L ${cx} ${y+radius*.65}" fill="none" stroke="#987cb3" stroke-width=".8"/>`);
  }
  badges.push(`<g data-revised="${n.id}" data-proposal="${p.number}"><title>Propuesta ${p.number} · ${activityFocus.periodText(p)}</title><circle cx="${cx}" cy="${y}" r="${radius}" fill="#faf6ff" stroke="#764a9e" stroke-width=".9"/><text x="${cx}" y="${y+font*.33}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold" font-size="${font}" fill="#542e81">${p.number}</text></g>`);
 }
 return leaders.join('')+badges.join('');
}
const cgDeadlineLegend='<b style="color:#714e4c"><span style="display:inline-block;width:2.7mm;height:1.6mm;background:#ecd6d2;border:.5pt solid #af807a"></span> Retraso desde el fin original</b> · <b style="color:#663ba0">② ③ … Reprogramaciones</b>';
function cgPrintWorkDot(n,cx,cy,radius){
 const state=cgWorkState(n.t);
 return `<circle data-work-dot="${n.id}" cx="${cx}" cy="${cy}" r="${radius}" fill="${state.color}" stroke="white" stroke-width="${Math.min(.9,radius*.25)}"><title>${state.label} · Avance de obra: ${activityFocus.progress(n.t)}%</title></circle>`;
}
function cgPrintBarDot(n,left,right,y,height){
 const width=right-left;
 const radius=Math.min(n.milestone?5.5:6.7,height*.46,width*.46);
 const cx=right-Math.min(width/2,radius+3);
 return cgPrintWorkDot(n,cx,y,radius);
}
const cgPrintWorkKey=Object.values(cgWorkStates).map(state=>`<span style="white-space:nowrap"><b style="color:${state.color}">●</b> ${state.label}</span>`).join('　');
function cgPrintActivityName(n){return (n.bottleneck?'[!] ':'')+(n.t.title||'Actividad')+(n.due?.waiting?' · En espera':'')}
const cgPrintWidthMm=283,cgOverviewHeightMm=164;
const cgPlainLayout={width:1400,firstX:748,lastX:1400,header:45};
const cgPrintMonths=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
function cgPrintDay(day){
 const date=new Date(day*CG_DAY_MS);
 return {number:String(date.getUTCDate()).padStart(2,'0'),letter:'LMXJVSD'[(date.getUTCDay()+6)%7]};
}
function cgPrintDateCells(day){
 const {number,letter}=cgPrintDay(day);
 return '<span>'+number+'</span><b>'+letter+'</b>';
}
// Subtract the fixed label and dependency columns before sizing the calendar.
// Two digits at the printed type size need 3.4 mm. Keep 3.6 mm per activity
// when trading vertical space for more calendar columns.
function cgCalendarFit(intervals,first,days,links,grouped){
 const L=links?cgLinkedLayout:cgPlainLayout;
 const maxDays=Math.floor(cgPrintWidthMm*(L.lastX-L.firstX)/L.width/3.4);
 const periods=Math.ceil(days/maxDays);
 if(periods===1)return {periods,minSheets:1,blocks:null};
 const blocks=Array.from({length:periods},()=>({nodes:[]}));
 // A bar can span several blocks. Include each activity only once per block,
 // even if its original proposal, delay and forecast overlap there.
 const index=day=>Math.ceil((day-first+1)*periods/days)-1;
 for(const {n,spans,undated} of intervals){
  const used=new Set();
  for(const [a,b] of spans){
   for(let i=Math.max(0,index(a));i<=Math.min(periods-1,index(b));i++)used.add(i);
  }
  if(undated||!used.size)used.add(0);
  for(const i of used)blocks[i].nodes.push(n);
 }
 const slots=Math.floor((cgOverviewHeightMm-10)/3.6);
 let minSheets=0;
 for(const block of blocks){
  const {nodes}=block;
  block.slots=cgPrintSlots(nodes,grouped);
  block.pages=Math.max(1,Math.ceil(block.slots/slots));
  if(grouped){
   // Splitting a category repeats its heading on the next sheet.
   const fits=pages=>{
    for(let i=0;i<pages;i++){
     const rows=nodes.slice(Math.floor(i*nodes.length/pages),Math.floor((i+1)*nodes.length/pages));
     if(cgPrintSlots(rows,true)>slots)return false;
    }
    return true;
   };
   while(!fits(block.pages))block.pages++;
  }
  minSheets+=block.pages;
 }
 return {periods,minSheets,blocks};
}
function cgDistributeSheets(blocks,extra){
 if(extra>blocks.reduce((sum,b)=>sum+Math.max(0,b.nodes.length-b.pages),0))return false;
 for(let i=0;i<extra;i++){
  let best;
  for(const b of blocks){
   if(b.pages<b.nodes.length&&(!best||b.slots/b.pages>best.slots/best.pages))best=b;
  }
  best.pages++;
 }
 return true;
}
function cgPrintSlots(nodes,grouped){
 const groups=grouped?nodes.filter((n,i)=>i===0||cgCategory(nodes[i-1])!==cgCategory(n)).length:0;
 return nodes.length+groups/2;
}
function cgDailyCalendar(first,last,x,height){
 const today=cgDateDay(activityFocus.todayISO()),parts=[];
 for(const w of cgWeekBands(first,last)){
  const left=x(w.start),width=x(w.end+1)-left;
  const a=cgPrintMonths[new Date(w.start*CG_DAY_MS).getUTCMonth()];
  const b=cgPrintMonths[new Date(w.end*CG_DAY_MS).getUTCMonth()];
  const month=a===b?a:a+'–'+b;
  const caption=(width>=24?'S':'')+w.week+(width>=(a===b?64:84)?' · '+month:'');
  parts.push(`<rect x="${left}" width="${width}" height="16" fill="${w.week%2?'#eff3f7':'#dee9f3'}"/>`);
  parts.push(`<text x="${left+width/2}" y="12.5" font-size="12" font-weight="bold" fill="#203b55" text-anchor="middle">${caption}</text>`);
 }
 for(let day=first;day<=last;day++){
  const {number,letter}=cgPrintDay(day),left=x(day),width=x(day+1)-left;
  const closed=typeof planIsWorkDay==='function'&&!planIsWorkDay(day);
  const fill=day===today?'#a8e2c9':closed?'#e5e6e9':'#f7fafc';
  const boundary=letter==='L'||day===first;
  parts.push(`<g data-calendar-day="${cgISO(day)}" text-anchor="middle" font-family="Arial,sans-serif">
   <rect x="${left}" y="16" width="${width}" height="29" fill="${fill}"/>
   <line x1="${left}" x2="${left}" y1="${boundary?0:16}" y2="${height}" stroke="${boundary?'#b2c4d4':'#e1e7ed'}"/>
   <text x="${left+width/2}" y="28" font-size="12.5" font-weight="bold" fill="#1f3851">${number}</text>
   <text x="${left+width/2}" y="41" font-size="12" fill="#36536d">${letter}</text></g>`);
 }
 return parts.join('');
}
function cgPrintDimensions(sheets,items,detail,grouped=true){
 let rowMm=8;
 if(!detail){
  // Both panorama variants use the same density. Each rubro heading takes half a row.
  for(const {nodes} of sheets){
   const slots=cgPrintSlots(nodes,grouped);
   if(slots)rowMm=Math.min(rowMm,(cgOverviewHeightMm-10)/slots);
  }
 }
 return {rowMm,barMm:cgPrintBarHeight(items,rowMm,Math.min(3,rowMm/2))};
}
function cgLinkedChart(page,plan,dimensions,detail,printRefs,grouped=true,daily=detail){
 const L=cgLinkedLayout,rows=page.nodes,days=page.last-page.first+1;
 const unitsPerMm=L.width/cgPrintWidthMm;
 const h=dimensions.rowMm*unitsPerMm,barHeight=dimensions.barMm*unitsPerMm;
 const measure=document.createElement('canvas').getContext('2d');
 const label=(...args)=>cgPrintLinkLabel(measure,...args);
 const x=day=>L.firstX+(day-page.first)*(L.lastX-L.firstX)/days;
 const top=L.header;
 const groupStarts=rows.map((n,i)=>grouped&&!detail&&(i===0||cgCategory(rows[i-1])!==cgCategory(n)));
 const headingHeight=h/2;
 const height=top+Math.max(rows.length,1)*h+groupStarts.filter(Boolean).length*headingHeight+4;
 const viewHeight=detail?height:cgOverviewHeightMm*unitsPerMm;
 const font=Math.min(14,h*.72),band=17;
 let cursor=top;
 const bars=rows.map((n,i)=>{
  if(groupStarts[i])cursor+=headingHeight;
  const y=cursor+h/2;cursor+=h;
  const a=n.earlyStart??n.reference?.from??n.start,b=n.earlyEnd??n.reference?.to??n.end;
  const hasDates=a!==null&&b!==null&&a<=b;
  const dated=hasDates&&a<=page.last&&b>=page.first;
  const middle=(L.firstX+L.lastX)/2;
  const tracks=cgRowTracks(n,y,h,barHeight);
  const parts=cgLatestPeriod(n)?cgRevisedSegments(n):null;
  const from=Math.max(page.first,parts?parts[0].start:(cgSeparatePlan(n)?(n.originalStart??n.start):n.delayStart)??Infinity);
  const to=Math.min(page.last,parts?parts.at(-1).end:n.delayEnd??-Infinity);
  const planBounds=from<=to?{left:x(from),right:x(to+1)}:null;
  return {id:n.id,milestone:!!n.milestone,rowY:y,y:tracks.scheduleY,tracks,planBounds,hasDates,half:tracks.scheduleH/2,dated,
   x1:dated?x(Math.max(a,page.first)):middle-48,
   x2:dated?x(Math.min(b,page.last)+1):middle+48,
   carryIn:dated&&a<page.first,carryOut:dated&&b>page.last};
 });
 const title={bold:true};
 const calendar=daily?cgDailyCalendar(page.first,page.last,x,height-2):cgWeekBands(page.first,page.last).map((w,i)=>{
  const a=x(w.start),width=x(w.end+1)-a;
  return `<rect x="${a}" y="0" width="${width}" height="${band}" fill="${i%2?'#eff3f7':'#dee9f3'}"/><line x1="${a}" x2="${a}" y1="${band}" y2="${height-2}" stroke="#dae1e7"/>`+
   label(a+width/2,13,width>55?'Sem. '+w.week:'S'+w.week,12,width-1,{bold:true,center:true});
 }).join('');
 const ticks=[];
 if(!daily){
  const jump=Math.max(7,Math.ceil(days/12/7)*7);
  const firstTick=page.first+(8-new Date(page.first*CG_DAY_MS).getUTCDay())%7;
  for(let d=firstTick;d<=page.last;d+=jump){
   const px=x(d);
   if(L.lastX-px>=30)ticks.push(label(px+1,34,cgDateText(d),11,Math.min(40,L.lastX-px-1)));
  }
 }
 const fields=detail?label(5,24,'Anexo · Rubro · Actividad',15,L.labelsEnd-12,title):
  label(43,24,grouped?'Actividad por rubro':'Anexo · Rubro · Actividad',14,L.labelsEnd-50,title);
 const headers=fields+label(L.labelsEnd+7,24,'Predecesoras',15,154,{color:cgPrintInk.in,bold:true})+
  label(L.outPort+10,24,'Sucesoras',15,150,{color:cgPrintInk.out,bold:true});
 function references(list,currentId,incoming,y){
  if(!list.length)return '';
  const start=incoming?L.labelsEnd+6:L.outPort+10;
  const width=incoming?L.inPort-start-6:L.width-start-5;
  // A second line keeps IDs and their page numbers together in crowded rows.
  const full=list.map(r=>r.text).join(' · ');
  measure.font='bold '+font+'px Arial';
  const split=list.length>1&&measure.measureText(full).width>width;
  const mid=Math.ceil(list.length/2),lines=split?[list.slice(0,mid),list.slice(mid)]:[list];
  const size=split?Math.min(13,h*.41):font;
  return lines.map((line,i)=>{
   const baseline=lines.length===1?y+size*.34:y+(i?1:-1)*h*.23+size*.34;
   const pairs=line.map(r=>incoming?r.id+'-'+currentId:currentId+'-'+r.id).join(' ');
   return `<g data-${incoming?'incoming':'outgoing'}="${pairs}">`+
    label(incoming?L.inPort-6:start,baseline,line.map(r=>r.text).join(' · '),size,width,{color:incoming?cgPrintInk.in:cgPrintInk.out,bold:true,alignEnd:incoming})+'</g>';
  }).join('');
 }
 const body=rows.map((n,i)=>{
  const b=bars[i],{incoming,outgoing}=plan.rows[i],y=b.rowY,baseline=y+font*.35;
  const separator=i===0||cgCategory(rows[i-1])!==cgCategory(n)?'#a1b2c2':'#e2e8ed';
  let markup=`<line x1="0" x2="${L.width}" y1="${y-h/2}" y2="${y-h/2}" stroke="${separator}"/>`;
  const carry=cgCarrySVG(page.continuations?.get(n.id),measure,L.labelsEnd-5,detail?y-h*.20-4:y,detail?18:h);
  markup+=carry.svg;
  if(detail){
   markup+=cgPrintWorkDot(n,9,y-h*.20-4,6.5)+
    label(19,y-h*.20,printRefs.get(n.id)+' · '+cgCategory(n),12,L.labelsEnd-26-carry.width,title)+
    label(5,y+h*.13,cgPrintActivityName(n),14,L.labelsEnd-12)+
    label(5,y+h*.43,(n.milestone?'Hito · ':'')+(n.critical?'Crítica':!n.included?'Excluida':n.slack===null?'Sin cálculo':'Holgura '+cgDigits(n.slack))+' · Avance '+activityFocus.progress(n.t)+'%'+(cgPlanningSummary(n)?' · '+cgPlanningSummary(n):''),11,L.labelsEnd-12);
  }else{
   if(groupStarts[i]){
    const gy=y-h/2-headingHeight,groupFont=Math.min(13,headingHeight*.76);
    markup+=`<rect x="0" y="${gy}" width="${L.labelsEnd}" height="${headingHeight}" fill="#e3ebf2"/>`+
     label(5,gy+headingHeight*.5+groupFont*.34,cgCategory(n),groupFont,L.labelsEnd-12,title);
   }
   const activityTitle=printRefs.get(n.id)+(grouped?'':' · '+cgCategory(n))+' · '+activityFocus.progress(n.t)+'% · '+(n.milestone?'◆ ':'')+cgPrintActivityName(n)+(cgPlanningSummary(n)?' · '+cgPlanningSummary(n):''),available=L.labelsEnd-66-carry.width;
   markup+=cgPrintWorkDot(n,47,y,Math.min(6.5,h*.36));
   measure.font=font+'px Arial';
   if(h>=18&&measure.measureText(activityTitle).width>available*1.15){
    const words=activityTitle.split(/\s+/);
    let cut=1;
    while(cut<words.length-1&&words.slice(0,cut).join(' ').length<activityTitle.length/2)cut++;
    const small=Math.min(font,h*.44);
    markup+=label(55,y-h*.22+small*.32,words.slice(0,cut).join(' '),small,available)+
     label(55,y+h*.25+small*.32,words.slice(cut).join(' '),small,available);
   }else markup+=label(55,baseline,activityTitle,font,available);

  }
  markup+=references(incoming,n.id,true,y)+references(outgoing,n.id,false,y);
  const color=!n.included?'#718096':n.critical?'#ab2639':'#4280ad';
  const sy=b.y;
  if(b.dated&&n.milestone){
   markup+=cgDiamondSVG(n,n.earlyStart??n.reference?.from??n.start,page.first,page.last,x,sy,b.half*2,color);
  }else if(b.dated){
   markup+=`<rect data-bar="${n.id}" x="${b.x1}" y="${sy-b.half}" width="${b.x2-b.x1}" height="${2*b.half}" fill="${color}"/>`;
   if(detail){
    const progress=Math.min(100,Math.max(0,Number(n.t.progress)||0));
    markup+=`<rect x="${b.x1}" y="${sy+b.half*.4}" width="${(b.x2-b.x1)*progress/100}" height="${b.half*.6}" fill="#23394b" opacity=".48"/>`;
    for(const cx of [b.carryIn?b.x1+3:null,b.carryOut?b.x2-4:null].filter(Number.isFinite))
     markup+=`<path d="M ${cx-1} ${sy+3} l 2 -6 m 1 6 l 2 -6" stroke="white" fill="none"/>`;
   }
  }else if(!b.hasDates){
   const size=Math.min(font,barHeight*.82);
   markup+=`<rect data-undated="${n.id}" x="${b.x1}" y="${sy-b.half}" width="${b.x2-b.x1}" height="${barHeight}" rx="2" fill="#fff8df"/>`+
    label((b.x1+b.x2)/2,sy+size*.34,'Sin fechas',size,90,{center:true});
  }
  markup+=cgDeadlineSVG(n,page.first,page.last,x,b.tracks)+cgPlanningSVG(n,page.first,page.last,x,y,h);
  if(b.dated&&!b.carryOut)markup+=cgPrintBarDot(n,b.x1,b.x2,sy,b.half*2);
  // Horizontal arrows join the labelled cells to actual bar ends, or to the
  // labelled undated box. The calendar has a fixed shoulder at both extremes.
  const head=Math.min(6,h*.28);
  const anchor=side=>b.milestone?(b.x1+b.x2)/2:side==='S'?b.x1:b.x2;
  for(const side of new Set(incoming.map(r=>r.edge))){
   const px=anchor(side);
   const crossesPlan=b.planBounds&&b.tracks.planY===sy&&b.planBounds.left<px;
   if((side==='S'||b.milestone)&&!crossesPlan){
    markup+=`<path d="M ${L.inPort} ${sy} H ${px}" fill="none" stroke="${cgPrintInk.in}" stroke-width="1.45"/>`+cgPrintTip(px,sy,1,0,head,true);
   }else{
    const shoulder=sy-b.half-Math.min(3,h*.07);
    markup+=`<path d="M ${L.inPort} ${shoulder} H ${px} V ${sy-b.half}" fill="none" stroke="${cgPrintInk.in}" stroke-width="1.25"/>`+cgPrintTip(px,sy-b.half,0,1,head*.8,true);
   }
  }
  for(const side of new Set(outgoing.map(r=>r.edge))){
   const px=anchor(side),crossesPlan=b.planBounds&&b.tracks.planY===sy&&b.planBounds.right>px;
   const detour=side==='S'&&!b.milestone||crossesPlan;
   const startY=detour?sy+b.half:sy,py=detour?startY+Math.min(3,h*.07):startY;
   markup+=`<path d="M ${px} ${startY} V ${py} H ${L.outPort}" fill="none" stroke="${cgPrintInk.out}" stroke-width="1.55" stroke-dasharray="5 3"/><circle cx="${px}" cy="${startY}" r="${Math.min(2.5,h*.13)}" stroke="${cgPrintInk.out}" fill="white" stroke-width="1.4"/>`+cgPrintTip(L.outPort,py,1,0,head,false);
  }
  return `<g data-activity="${n.id}">${markup}</g>`;
 }).join('');
 return `<svg class="cg-linked-chart" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.width} ${viewHeight}" preserveAspectRatio="xMinYMin meet" font-family="Arial, sans-serif" aria-label="Gantt con predecesoras y sucesoras"><rect width="${L.width}" height="${height}" fill="white"/><rect x="${L.labelsEnd}" width="${L.inPort-L.labelsEnd}" height="${height}" fill="#edf5fb"/><rect x="${L.outPort}" width="${L.width-L.outPort}" height="${height}" fill="#fff3e6"/>${calendar}${ticks.join('')}${headers}${body}${cgPrintDirectPaths(plan.local,bars,plan.rows,h)}${rows.length?'':label(5,top+20,'No hay actividades en este periodo con los filtros actuales.',14,600)}</svg>`;
}

const cgPlanLegend='[!] Posible cuello de botella · ◆ Hito · Gris: línea base · Verde discontinua: pronóstico · Triángulo ocre: objetivo';
const cgPrintArrowKey='<b style="color:#124c79">Predecesoras</b> — la línea azul continua llega al extremo vinculado.　<b style="color:#944000">Sucesoras</b> — la línea naranja discontinua parte del extremo vinculado. S = inicio, F = fin. El número con signo es el desfase. H indica la hoja y † identifica un vínculo fuera del cálculo.';

const cgPrintDays=28,cgPrintRows=16;
function cgPrintPlan(result,visible=cgVisibleActivities(result),summaryOnly=false){
 const full=$('critical-print-scope').value==='all';
 const scopeLabel=full?'Todas las actividades':isolatedChain?'Cadena de dependencias':'Actividades visibles';
 const custom=$('critical-print-format').value==='custom';
 const format=custom?Number($('critical-print-pages').value):0;
 const showLinks=$('critical-print-links').checked;
 const grouped=ganttOrder.grouped(),items=ganttOrder.ordered(full?result.all:visible);
 const withYear=activityFocus.mixedYears(items.map(n=>n.t));
 const printRefs=new Map(result.all.map(n=>[n.id,activityFocus.shortAnnex(n.t,withYear)]));
 const sheets=[];
 let first=Infinity,last=-Infinity;
 const intervals=items.map(n=>{
  const start=n.earlyStart??n.reference?.from??n.start,end=n.earlyEnd??n.reference?.to??n.end;
  const undated=start===null||end===null||end<start;
  const spans=cgPlanningSpans(n).map(s=>[s.start,s.end]);
  if(!undated)spans.push([start,end]);
  if(cgLatestPeriod(n)){
   for(const part of cgRevisedSegments(n))spans.push([part.start,part.end]);
  }else{
   if(cgSeparatePlan(n))spans.push([n.originalStart??n.start,n.original]);
   if(n.delayStart!==null&&n.delayEnd!==null)spans.push([n.delayStart,n.delayEnd]);
  }
  for(const p of n.periods??n.proposals)if(p.number>1&&p.day!==null)spans.push([p.day,p.day]);
  for(const [a,b] of spans){first=Math.min(first,a);last=Math.max(last,b)}
  return {n,spans,undated};
 });
 if(!Number.isFinite(first)){first=cgDateDay(activityFocus.todayISO());last=first}
 if(Number.isFinite(result.firstEntryMonday)){
  first=Math.max(first,result.firstEntryMonday);
  last=Math.max(first,last);
 }
 if(custom&&items.length)last=Math.max(last,first+cgPrintDays-1);
 const days=last-first+1,maxPages=items.length*days;
 const fit=custom?cgCalendarFit(intervals,first,days,showLinks,grouped):{periods:1,minSheets:1};
 const daily=!custom||format>=fit.minSheets;
 let pageError='',periodCount=1;
 if(custom&&items.length){
  if(!Number.isSafeInteger(format)||format<1)pageError='Escribe un número entero de hojas mayor que cero.';
  else if(format>maxPages)pageError='Para estas actividades y fechas, el máximo es '+cgPrintCount(maxPages,'hoja','hojas')+'.';
  else periodCount=Math.max(Math.ceil(format/items.length),daily?fit.periods:1);
  if(!pageError&&!summaryOnly){
   const periods=periodCount;
   // For unusually large requests there can be more sheets than visible
   // activity/period pairs. Use the full ordered matrix in that case.
   const blocks=daily&&fit.blocks&&periods===fit.periods&&cgDistributeSheets(fit.blocks,format-fit.minSheets)?fit.blocks:null;
   for(let i=0;i<periods;i++){
    const from=first+Math.floor(i*days/periods),to=first+Math.floor((i+1)*days/periods)-1;
    const pages=blocks?blocks[i].pages:Math.floor((i+1)*format/periods)-Math.floor(i*format/periods);
    const rows=blocks?blocks[i].nodes:items;
    for(let page=0;page<pages;page++){
     const begin=Math.floor(page*rows.length/pages),end=Math.floor((page+1)*rows.length/pages);
     sheets.push({begin,end,first:from,last:to,nodes:rows.slice(begin,end),period:i+1,periodCount:rows.length});
    }
   }
  }
 }else if(items.length){
  const offset=(new Date(first*CG_DAY_MS).getUTCDay()+6)%7;
  const zero=first-offset;
  const periods=Math.ceil((last-zero+1)/cgPrintDays);
  for(let w=0;w<periods;w++){
   const start=zero+w*cgPrintDays,end=start+cgPrintDays-1;
   const rows=intervals.filter(({undated,spans})=>(undated&&w===0)||
    spans.some(([a,b])=>a<=end&&b>=start)).map(entry=>entry.n);
   const groups=Math.max(1,Math.ceil(rows.length/cgPrintRows));
   for(let group=0;group<groups;group++){
    sheets.push({first:start,last:end,nodes:rows.slice(group*cgPrintRows,(group+1)*cgPrintRows),
     w,periods,group,groups,periodCount:rows.length});
   }
  }
 }
 if(!summaryOnly&&sheets.length>1){
  const byId=new Map(intervals.map(({n,spans})=>[n.id,spans]));
  // The full matrix can also contain empty rows. Only refer to sheets with dates.
  cgPrintContinuations(sheets,page=>page.nodes.filter(n=>
   byId.get(n.id).some(([a,b])=>a<=page.last&&b>=page.first)).map(n=>n.id));
 }
 const sheetCount=custom&&items.length&&!pageError?format:sheets.length;
 return {result,items,printRefs,scopeLabel,format,custom,pageError,maxPages,sheetCount,periodCount,grouped,showLinks,first,last,sheets,daily,dailySheets:fit.minSheets};
}
function cgPrintCount(count,singular,plural){return count+' '+(count===1?singular:plural)}
function cgUpdatePrintSummary(plan){
 const {items,scopeLabel,showLinks,sheetCount}=plan;
 const count=cgPrintCount(items.length,'actividad','actividades');
 const categories=cgPrintCount(new Set(items.map(cgCategory)).size,'rubro','rubros');
 const pages=cgPrintCount(sheetCount,'hoja','hojas')+(plan.periodCount>1?' en '+plan.periodCount+' tramos de calendario':'');
 const calendar=plan.daily?'Día y fecha':'Por semana · Día y fecha a partir de '+cgPrintCount(plan.dailySheets,'hoja','hojas');
 const help=!items.length&&plan.result.all.length?' · Cambia los filtros o elige todas las actividades.':'';
 const input=$('critical-print-pages');
 $('critical-pages-label').hidden=!plan.custom;input.disabled=!plan.custom;
 input.max=String(Math.max(1,plan.maxPages));input.setAttribute('aria-invalid',String(!!plan.pageError));
 $('critical-print').disabled=!sheetCount;
 $('critical-print-summary').textContent=plan.pageError||[scopeLabel,count,categories,pages,calendar,showLinks?'Con flechas':'Sin flechas'].join(' · ')+help;
}
function printCriticalGanttPdf({result:cpm,items,printRefs,scopeLabel,showLinks,sheets}){
 const dimensions=cgPrintDimensions(sheets,items,true);
 const thickness=dimensions.barMm*28/dimensions.rowMm;
 const DAY=cgPrintDays;
 const today=cgDateDay(activityFocus.todayISO());
 const percent=x=>(x*100/DAY).toFixed(5);
 const range=(a,b,first)=>{
  if(a===null||b===null||a>b)return null;
  const low=Math.max(a,first),high=Math.min(b,first+DAY-1);
  return low<=high?{left:percent(low-first),width:percent(high-low+1),continuedLeft:a<first,continuedRight:b>first+DAY-1}:null;
 };
 const dateLabel=n=>cgDateText(n);
 const summarize=n=>{
  const label=n.critical?'CRÍTICA':!n.included?'Excluida':n.duration===null?'Sin fechas':n.slack===null?'Por calcular':'Holgura '+cgDigits(n.slack);
  const refs=showLinks?[]:n.predecessors.map(id=>printRefs.get(id)||'Sin referencia');
  return (n.milestone?'Hito · ':'')+label+' · Avance '+Math.max(0,Math.min(100,Number(n.t.progress)||0))+'%'+(refs.length?' · Dep.: '+refs.join(', '):'')+(cgPlanningSummary(n)?' · '+cgPlanningSummary(n):'');
 };
 const weekNumber=n=>{const dt=new Date(n*CG_DAY_MS);return weekInfo(new Date(dt.getUTCFullYear(),dt.getUTCMonth(),dt.getUTCDate())).week};
 const plans=showLinks?cgPrintRelations(sheets,cpm.all,printRefs):null;
 const pages=sheets.map((sheet,pageIndex)=>{
   const {first:start,last:end,nodes,w,group,groups,periodCount}=sheet;
   const plan=plans?.[pageIndex];
   const plainChart=()=>{
    const weeks=Array.from({length:4},(_,i)=>`<div class="cp-week ${i%2?'cp-light':'cp-shade'}">Sem-${esc(weekNumber(start+i*7))} <span>${dateLabel(start+i*7)} – ${dateLabel(start+i*7+6)}</span></div>`).join('');
    const dates=Array.from({length:DAY},(_,i)=>{const day=start+i,todayFlag=day===today;
     return `<div style="${typeof planIsWorkDay==='function'&&!planIsWorkDay(day)&&!todayFlag?'background:#e5e6e9':''}" class="cp-date ${Math.floor(i/7)%2?'cp-light':'cp-shade'} ${todayFlag?'cp-date-today':''}">${cgPrintDateCells(day)}</div>`;
    }).join('');
    const bg=Array.from({length:DAY},(_,i)=>`<span class="cp-cell ${Math.floor(i/7)%2?'cp-light':'cp-shade'} ${i%7===0?'cp-boundary':''}"></span>`).join('');
    const rows=nodes.map(n=>{
     const a=n.included&&n.earlyStart!==null?n.earlyStart:(n.reference?.from??n.start),b=n.included&&n.earlyEnd!==null?n.earlyEnd:(n.reference?.to??n.end);
     const rect=range(a,b,start);
     const cls=n.critical?'cp-critical':!n.included?'cp-blocked':n.duration===null?'cp-undated':'cp-normal';
     const progress=Math.max(0,Math.min(100,Number(n.t.progress)||0));
     const tracks=cgRowTracks(n,14,28,thickness);
     const barTop=(tracks.scheduleY-tracks.scheduleH/2)*100/28,barHeight=tracks.scheduleH*100/28;
     const rectHTML=rect&&!n.milestone?`<div class="cp-bar ${n.delayStart!==null&&n.delayStart===b+1&&!rect.continuedRight?'cp-joined':''} ${cls} ${rect.continuedLeft?'cp-carry-in':''} ${rect.continuedRight?'cp-carry-out':''}" style="top:${barTop}%;height:${barHeight}%;left:${rect.left}%;width:${rect.width}%"><span class="cp-fill" style="width:${progress}%"></span></div>`:'';
     const note=n.duration===null?'<span class="cp-nodate">Sin fechas válidas</span>':'';
     const at=day=>(day-start)*28;
     const overlays=cgDeadlineSVG(n,start,end,at,tracks)+cgPlanningSVG(n,start,end,at,14,28)
      +(n.milestone?cgDiamondSVG(n,a,start,end,at,tracks.scheduleY,tracks.scheduleH,'#315878'):'')
      +(rect&&!rect.continuedRight?cgPrintBarDot(n,at(Math.max(a,start)),at(Math.min(b,end)+1),tracks.scheduleY,tracks.scheduleH):'');
     const delayTrack=overlays?`<svg viewBox="0 0 784 28" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;z-index:3">${overlays}</svg>`:'';
     return `<div class="cp-row">
      <div class="cp-label"><b>${cgCarryHTML(sheet.continuations?.get(n.id))}${cgWorkDot(cgWorkState(n.t))} ${esc(printRefs.get(n.id))} · ${esc(cgCategory(n))}</b>
        <span class="cp-name">${esc(cgPrintActivityName(n))}</span><small>${esc(summarize(n))}</small></div>
      <div class="cp-track"><div class="cp-grid">${bg}</div>${rectHTML}${note}${delayTrack}</div></div>`;
    }).join('')||'<div class="cp-empty">No hay actividades en este periodo con los filtros actuales.</div>';
    return `<div class="cp-chart"><div class="cp-header"><div class="cp-caption">RUBRO · ANEXO · ACTIVIDAD · DEPENDENCIAS</div>
     <div class="cp-calendar"><div class="cp-weeks">${weeks}</div><div class="cp-dates">${dates}</div></div></div><div class="cp-rows">${rows}</div></div>`;
   };
   const chart=plan?cgLinkedChart(sheet,plan,dimensions,true,printRefs):plainChart();
   const partial=groups>1?` · Grupo ${group+1} de ${groups}`:'';
   const warning=cpm.cyclic?'Advertencia: hay dependencias circulares.':cpm.provisional?'Cálculo provisional: verifica fechas y dependencias.':'Ruta crítica calculada por CPM.';
   return `<section class="cp-sheet${plan?' cp-with-links':''}">
     <header class="cp-heading"><div><h1>DYDEM · Ruta crítica general</h1>
       <p>${scopeLabel} · ${cgPrintCount(items.length,'actividad','actividades')} · ${dateLabel(start)} al ${dateLabel(end)}</p></div>
       <aside>${esc(warning)}<br>Bloque ${w+1} de ${sheet.periods}${partial}</aside></header>
     <div class="cp-metrics">Cálculo global · ${cpm.selected.length} actividades incluidas · ${cpm.all.length-cpm.selected.length} excluidas · ${cpm.criticalCount} críticas · ${cpm.links} dependencias válidas · Fin CPM: ${cpm.finish===null?'Sin calcular':dateLabel(cpm.finish)}</div>
     ${chart}
     <footer class="cp-footer"><div class="cp-footer-top"><div class="cp-legend"><span><i class="cp-key-crit"></i> Crítica (holgura 0)</span>
       <span><i class="cp-key-normal"></i> Incluida</span>
       <span><i class="cp-key-block"></i> Excluida</span>
       <span><i class="cp-key-unknown"></i> Sin fechas</span><span>${cgDeadlineLegend}</span></div>
       <span>${nodes.length} actividades de ${periodCount} en este periodo · Página __PAGE__ de __TOTAL__</span></div>
       <p class="cp-reading-key">${cgPrintWorkKey}${cgCarryKey(sheet)}</p><p class="cp-reading-key"><b>Duración:</b> jornadas del calendario de la actividad. <b>Holgura:</b> margen sin retrasar el fin global calculado. <b>Crítica:</b> holgura 0; <b>no crítica:</b> holgura mayor que 0.</p>
       <p class="cp-reading-key">${cgPlanLegend}. ${plan?cgPrintArrowKey:'Excluida = fuera del cálculo CPM. Dep. = predecesoras. Avance = porcentaje de obra.'}</p></footer>
    </section>`;
 });
 const html=pages.map((html,i)=>html.replace('__PAGE__',String(i+1)).replace('__TOTAL__',String(pages.length))).join('');
 const css=`
 @page{size:A4 landscape;margin:7mm}
 *{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
 html,body{margin:0!important;padding:0!important;font-family:Arial,Helvetica,sans-serif;color:#22344e;background:#fff!important}
 .cp-sheet{width:${cgPrintWidthMm}mm;height:196mm;overflow:hidden;position:relative;page-break-inside:avoid;break-inside:avoid;background:white}
 .cp-sheet:not(:last-child){page-break-after:always;break-after:page}
 .cp-heading{height:18mm;display:flex;justify-content:space-between;align-items:flex-start;gap:5mm}
 .cp-heading h1{font-size:15pt;margin:.5mm 0 1mm}.cp-heading p{font-size:9pt;margin:0}
 .cp-heading aside{text-align:right;font-size:8pt;max-width:100mm;color:#536781;line-height:1.55}
 .cp-metrics{height:9mm;border-bottom:.6px solid #9cacc0;font-size:8.5pt;color:#33557b;padding:2mm 0}
 .cp-chart{margin-top:3mm;border:1px solid #b2c2d5;overflow:hidden}
 .cp-header,.cp-row{display:grid;grid-template-columns:80mm minmax(0,1fr)}
 .cp-header{height:17mm;border-bottom:1px solid #7c93b0}
 .cp-caption{font-size:8.3pt;font-weight:700;background:#edf4fc;padding:5mm 2mm;border-right:1px solid #8ca0b9}
 .cp-calendar{min-width:0}.cp-weeks{height:8mm;display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
 .cp-week{font-weight:700;font-size:8pt;padding:2mm 1mm;border-right:1px solid #859bb6;white-space:nowrap}
 .cp-week span{float:right;color:#586b81;font-size:6pt}
 .cp-dates{display:grid;grid-template-columns:repeat(28,minmax(0,1fr));height:9mm}
 .cp-date{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:.4mm;font-size:8pt;line-height:1.1;font-weight:700;border-right:.5px solid #bac8d6}
 .cp-date b{font-size:7.5pt;color:#36536d}
 .cp-date-today{background:#70dbad!important}
 .cp-rows{width:100%;position:relative}
 .cp-with-links .cg-linked-chart{display:block;width:100%;height:auto;margin:4mm 0 0}
 .cp-with-links .cp-footer{height:auto;bottom:1mm}
 .cp-row{height:${dimensions.rowMm}mm;grid-template-rows:minmax(0,1fr);position:relative;break-inside:avoid}
 .cp-row::after{content:"";position:absolute;inset:auto 0 0;border-bottom:.4px solid #cbd7e3}
 .cp-label{overflow:hidden;background:#fafcff;display:flex;flex-direction:column;justify-content:center;padding:0 1.2mm;border-right:1px solid #acbbcd}
 .cp-label b{font-size:7.3pt;line-height:1.12;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 .cp-label .print-carry{float:right;margin-left:1mm;background:#d7efed;color:#105956;padding:0 1mm;border-radius:.6mm;font-size:7pt;line-height:1.2}
 .cp-label .cp-name{font-size:7.1pt;line-height:1.15;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 .cp-label .cg-work-dot{display:inline-block;width:calc(1.8mm + 5px);height:calc(1.8mm + 5px);border-radius:50%;background:var(--work-color);vertical-align:middle}
 .cp-label small{font-size:5.8pt;color:#6d7889;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .cp-track{position:relative;overflow:hidden}.cp-grid{position:absolute;inset:0;display:grid;grid-template-columns:repeat(28,minmax(0,1fr))}
 .cp-cell{border-right:.4px solid #b3bfd0}.cp-boundary{border-left:.7px solid #879bb5}
 .cp-shade{background:#daebfc}.cp-light{background:#fff}
 .cp-bar{position:absolute;z-index:2;top:1.5mm;bottom:1.5mm;min-width:0;border-radius:1mm;border:1.1pt solid #448ac7;background:#9fccf5;overflow:hidden}
 .cp-bar.cp-joined{border-top-right-radius:0;border-bottom-right-radius:0}
 .cp-bar.cp-critical{background:#f5a7a7;border-color:#bb2c3b}
 .cp-bar.cp-blocked{background:#d4d9df;border-color:#89929d;border-style:dashed}
 .cp-bar.cp-undated{background:#f3e5c5;border-color:#d4a851}
 .cp-carry-in{border-left:0;border-top-left-radius:0;border-bottom-left-radius:0}
 .cp-carry-out{border-right:0;border-top-right-radius:0;border-bottom-right-radius:0}
 .cp-fill{position:absolute;bottom:0;left:0;top:65%;background:rgba(30,79,127,.35)}
 .cp-critical .cp-fill{background:rgba(170,32,48,.4)}
 .cp-nodate{font-size:7pt;color:#737f8e;position:absolute;top:2.2mm;left:2mm}
 .cp-empty{padding:8mm;text-align:center;color:#65778d;font-size:9pt}
 .cp-footer{position:absolute;bottom:1mm;left:0;right:0;height:auto;font-size:7pt;color:#52667e}
 .cp-footer-top{display:flex;justify-content:space-between;gap:4mm;align-items:center;line-height:1.25}
 .cp-footer-top>span{white-space:nowrap}.cp-legend{display:flex;gap:3mm;flex-wrap:wrap}
 .cp-reading-key{margin:1.3mm 0 0;font-size:7.2pt;line-height:1.25}
 .cp-legend span{white-space:nowrap}.cp-legend i{display:inline-block;vertical-align:middle;width:3mm;height:1.5mm;border:1px solid #7793b3;margin-right:.8mm}
 .cp-key-crit{background:#f5a7a7;border-color:#bb2c3b!important}.cp-key-normal{background:#9fccf5}
 .cp-key-block{background:#d4d9df;border-style:dashed!important}.cp-key-unknown{background:#f3e5c5}
 `;
 printWindow('DYDEM · Ruta crítica general · Gantt',html,css,true);
}

function printCriticalOverview({result,items,printRefs,scopeLabel,showLinks,grouped,sheets:pageRows,daily,periodCount}){
 const startOf=n=>n.earlyStart??n.reference?.from??n.start;
 const endOf=n=>n.earlyEnd??n.reference?.to??n.end;
 const pages=pageRows.length,left=cgPlainLayout.firstX,width=cgPlainLayout.lastX-left;
 const measure=document.createElement('canvas').getContext('2d');
 function label(x,y,value,size,space,bold=false){
  const str=String(value);
  measure.font=(bold?'bold ':'')+size+'px Arial';
  const fit=measure.measureText(str).width>space?` textLength="${space}" lengthAdjust="spacingAndGlyphs"`:'';
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold?'bold':'normal'}"${fit}>${esc(str)}</text>`;
 }
 const titleX=224;
 const dimensions=cgPrintDimensions(pageRows,items,false,grouped),unitsPerMm=cgPlainLayout.width/cgPrintWidthMm;
 const rowHeight=dimensions.rowMm*unitsPerMm,barHeight=dimensions.barMm*unitsPerMm;
 const font=Math.min(14,rowHeight*.72);
 const plans=showLinks?cgPrintRelations(pageRows,result.all,printRefs):null;
 const sheets=pageRows.map((page,i)=>{
  const {begin,end,first,last,nodes:rows}=page,plan=plans?.[i];
  const plainChart=()=>{
   const days=last-first+1,chartX=day=>left+(day-first)*width/days;
   const top=daily?cgPlainLayout.header:36;
   const weekBands=daily?[]:cgWeekBands(first,last);
   const ticks=[];
   const stride=Math.max(7,Math.ceil(days/12/7)*7);
   const monday=first+(8-new Date(first*CG_DAY_MS).getUTCDay())%7;
   if(!daily)for(let day=monday;day<=last;day+=stride)ticks.push(day);
   const height=top+rows.length*rowHeight;
   const weekHeader=weekBands.map((w,index)=>{
    const x=chartX(w.start),span=chartX(w.end+1)-x;
    const caption=span>=48?'Sem. '+w.week:'S'+w.week;
    return `<rect x="${x}" y="0" width="${span}" height="15" fill="${index%2?'#f1f5f9':'#deebf7'}"/>`+
     label(x+Math.min(2,span*.08),12,caption,11,span*.88,true);
   }).join('');
   const grid=daily?cgDailyCalendar(first,last,chartX,height):ticks.map(d=>`<line x1="${chartX(d)}" x2="${chartX(d)}" y1="25" y2="${height}" stroke="#cad5e1"/>`+
    (chartX(d)<1364?label(chartX(d)+2,30,cgDateText(d),12,40):'')).join('');
   const body=rows.map((n,j)=>{
    const y=top+j*rowHeight,baseline=y+rowHeight*.72;
    const a=startOf(n),b=endOf(n),valid=a!==null&&b!==null&&b>=a;
    const color=!n.included?'#718096':n.critical?'#ab2639':'#357cb4';
    const tracks=cgRowTracks(n,y+rowHeight*.5,rowHeight,barHeight);
    const visible=valid&&b>=first&&a<=last;
    const x1=visible?chartX(Math.max(first,a)):0,x2=visible?chartX(Math.min(last,b)+1):0;
    let bar='';
    if(!valid)bar=label(left+5,baseline,'Sin fechas válidas',font,width);
    else if(visible)bar=n.milestone?cgDiamondSVG(n,a,first,last,chartX,tracks.scheduleY,tracks.scheduleH,color):
     `<rect data-bar="${n.id}" x="${x1}" y="${tracks.scheduleY-tracks.scheduleH/2}" width="${x2-x1}" height="${tracks.scheduleH}" fill="${color}"/>`;
    const boundary=j===0||grouped&&cgCategory(rows[j-1])!==cgCategory(n);
    const carry=cgCarrySVG(page.continuations?.get(n.id),measure,590,y+rowHeight*.5,rowHeight);
    return `<g data-activity="${n.id}">${boundary?`<line x1="0" x2="1400" y1="${y}" y2="${y}" stroke="#587593" stroke-width="1.5"/>`:'' }<line x1="0" x2="1400" y1="${y+rowHeight}" y2="${y+rowHeight}" stroke="#dce3e9"/>`+
     label(3,baseline,cgCategory(n),font,213)+
     cgPrintWorkDot(n,titleX+4,y+rowHeight*.5,Math.min(6.5,rowHeight*.36))+
     label(titleX+12,baseline,printRefs.get(n.id)+' · '+activityFocus.progress(n.t)+'% · '+(n.milestone?'◆ ':'')+cgPrintActivityName(n)+(cgPlanningSummary(n)?' · '+cgPlanningSummary(n):''),font,579-titleX-carry.width)+carry.svg+label(598,baseline,n.predecessors.map(id=>printRefs.get(id)||'Sin referencia').join(', ')||'—',font,144)+bar+cgDeadlineSVG(n,first,last,chartX,tracks)+cgPlanningSVG(n,first,last,chartX,y+rowHeight*.5,rowHeight)+(visible&&b<=last?cgPrintBarDot(n,x1,x2,tracks.scheduleY,tracks.scheduleH):'')+'</g>';
   }).join('');
   return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cgPlainLayout.width} ${cgOverviewHeightMm*unitsPerMm}" preserveAspectRatio="xMinYMin meet">
    ${label(3,17,'Rubro',13,213,true)}${label(titleX,17,'Actividad',13,591-titleX,true)}${label(598,17,'Predecesoras',13,145,true)}${weekHeader}${grid}${body}</svg>`;
  };
  const chart=plan?cgLinkedChart(page,plan,dimensions,false,printRefs,grouped,daily):plainChart();
  const range=rows.length?'Actividades '+(begin+1)+' a '+end+' de '+page.periodCount:'Sin actividades en este tramo';
  const position=periodCount>1?'Tramo '+page.period+' de '+periodCount+' · '+range:range;
  return `<section><header><h1>DYDEM · Ruta crítica general</h1><b>Hoja ${i+1} de ${pages}</b></header>
   <p>${scopeLabel} · ${cgISO(first)} – ${cgISO(last)} · ${position} · ${result.cyclic?'Dependencias circulares':result.provisional?'Cálculo provisional':'Fechas calculadas por CPM'}</p>
   ${chart}
   <footer>${cgPrintWorkKey}${cgCarryKey(page)}<br><b style="color:#ab2639">■ Crítica</b>　<b style="color:#357cb4">■ Incluida</b>　<b style="color:#718096">■ Excluida</b> · ${cgDeadlineLegend} · ${cgPlanLegend} · ${plan?cgPrintArrowKey:'Las predecesoras se identifican por su anexo en cualquier hoja.'}</footer></section>`;
 }).join('');
 printWindow('DYDEM · Gantt panorámico',sheets,`@page{size:A4 landscape;margin:7mm}
 *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 body{margin:0;font-family:Arial,sans-serif;background:white}section{width:${cgPrintWidthMm}mm;height:195mm;display:flex;flex-direction:column;break-inside:avoid}
 section+section{break-before:page;page-break-before:always}header{display:flex;justify-content:space-between;align-items:center}
 h1{font-size:14pt;margin:0}p,footer{font-size:8pt;margin:1.5mm 0}svg{width:100%;height:${cgOverviewHeightMm}mm;flex:none;display:block}footer{margin-top:auto}`,true);
}
function cgRefreshPrintPlan(fresh=false){
 const result=fresh||!displayedCriticalPlan?computeCriticalCPM(criticalActivities,criticalConfiguration):displayedCriticalPlan;
 const plan=cgPrintPlan(result,undefined,!fresh);
 cgUpdatePrintSummary(plan);
 return plan;
}
for(const control of ['critical-print-format','critical-print-scope','critical-print-links']){
 $(control).addEventListener('change',()=>cgRefreshPrintPlan());
}
$('critical-print-pages').addEventListener('input',()=>cgRefreshPrintPlan());
$('critical-print').onclick=()=>{
 if(!isAdmin()||!criticalMode)return;
 const plan=cgRefreshPrintPlan(true);
 if(!plan.sheets.length)return;
 if(plan.format)printCriticalOverview(plan);
 else printCriticalGanttPdf(plan);
};
$('cg-work-key').innerHTML=cgWorkKey;
$('critical-legend').innerHTML=criticalLegendHTML();
