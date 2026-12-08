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
const criticalFilters=['critical-search','critical-only-included','critical-only-critical','critical-only-bottlenecks'];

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
 const query=$('critical-search').value.trim().toLowerCase();
 const included=$('critical-only-included').checked,critical=$('critical-only-critical').checked;
 const onlyBottlenecks=$('critical-only-bottlenecks').checked;
 return result.all.filter(n=>(!included||n.included)&&(!critical||n.critical)&&(!onlyBottlenecks||n.bottleneck)&&
  (!query||[n.id,n.t.annex,n.t.title,cgCategory(n)].join(' ').toLowerCase().includes(query)));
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
let displayedCriticalPlan=null;
function renderCriticalGantt(zoomOnly=false){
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
 const dateNode=visible.find(n=>n.id===criticalSelectedId);
 if(!zoomOnly){
  cgChainControls(result,visible,dateNode);
  cgUpdateBottleneckCount(result,visible);
  renderDateSelection('critical-gantt',dateNode&&{...dateNode.t,id:dateNode.id});
  cgUpdatePrintSummary(cgPrintPlan(result,visible));
 }
 const groups=new Map([...workCategories,'Sin rubro asignado'].map(key=>[key,[]]));
 for(const n of visible){
  const key=cgCategory(n);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(n);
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
 $('critical-mobile-selection').textContent=focus?(focus.t.annex||'#'+focus.id)+' · '+focus.t.title:'Toca un anexo para ver el nombre de la actividad.';
 const link=$('critical-open-activity');link.hidden=!focus;$('critical-context-open').hidden=!focus;
 if(focus){link.dataset.openActivity=String(focus.id);link.title='Abrir ficha de '+(focus.t.annex||focus.id)}else delete link.dataset.openActivity;
 const previous=new Set(focus?.predecessors||[]);
 const startOf=n=>n.earlyStart??n.reference?.from??n.start??Infinity;
 const rows=[];
 for(const [pid,items] of groups){
  if(!items.length)continue;
  rows.push(`<div class="critical-category-row"><div class="critical-category-name">${esc(pid)} · ${items.length} actividad${items.length===1?'':'es'}</div><div class="critical-category-rail"></div></div>`);
  items.sort((a,b)=>ganttNodes.order(a.id)-ganttNodes.order(b.id)||startOf(a)-startOf(b)||a.id-b.id);
  for(const n of items){
   const role=n===focus?'Seleccionada':previous.has(n.id)?'Predecesora':focus&&n.predecessors.includes(focus.id)?'Sucesora':'';
   const accent=role==='Seleccionada'?'#8a5400':role==='Predecesora'?'#155782':'#934711';
   const color=n.critical?'is-critical':!n.included?'is-blocked':'';
   const selected=n.id===criticalSelectedId?'selected':'';
   const work=cgWorkState(n.t),progress=activityFocus.progress(n.t),dot=cgWorkDot(work);
   const workSummary=`${n.due.waiting?'En espera de predecesora · ':''}${work.label} · Avance de obra: ${progress}%`;
   const annex=esc(n.t.annex||n.id);
   const alertText=n.bottleneck?'Posible cuello de botella · '+activityRef(n.t):'';
   const riskButton=n.bottleneck?`<button class="cg-bn-mark" type="button" data-bottleneck="${n.id}" aria-label="${esc(alertText)}" title="${esc(alertText)}"><b aria-hidden="true">!</b></button>`:'';
   const spans=cgPlanningSpans(n),summary=cgPlanningSummary(n);
   const planned=trackRect(n.start,n.end);
   const calculated=Number.isFinite(n.earlyStart)&&Number.isFinite(n.earlyEnd);
   const scheduledStart=calculated?n.earlyStart:n.reference?.projected?n.reference.from:n.start;
   const scheduledEnd=calculated?n.earlyEnd:n.reference?.projected?n.reference.to:n.end;
   const effective=calculated||n.reference?.projected||!n.included||n.due.days?trackRect(scheduledStart,scheduledEnd):null;
   const ports=Number.isFinite(scheduledEnd)&&scheduledEnd<left?'':ganttNodes.ports(n,effective);
   const period=cgLatestPeriod(n),separate=cgSeparatePlan(n);
   const proposal=period&&trackRect(period.startDay??period.day,period.day);
   const placement=cgSchedulePlacement(n);
   const editable=n.id===criticalSelectedId&&dateResizeAllowed(n.t,n.due);
   const interval=editable?diagramDateInterval('critical-gantt',{...n.t,id:n.id},n.due):null;
   // Keep the real width for drag distance when only the end is on screen.
   const editBar=interval&&(effective||proposal)?trackRect(cgDateDay(interval.start),cgDateDay(interval.end),false):null;
   const editRange=editBar?dateResizeRange({...n.t,id:n.id},n.due,editBar.left+'px',editBar.width+'px',
    interval.kind==='revision'?'revised-grips':'forecast-grips',interval):'';
   const original=separate&&!period?trackRect(n.originalStart,n.original):null;
   const delayText=cgDigits(n.due.days)+' desde el fin original';
   const caption=width=>esc(n.t.annex)+(width>110?' · '+esc(n.t.title):'');
   const titleFor=p=>esc(activityRef(n.t)+' · '+activityFocus.segmentTitle(p));
   const band=period?proposalBandHTML(cgRevisedSegments(n),trackRect,(p,rect)=>{
    const position=`left:${rect.left}px;width:${rect.width}px`;
    if(p.kind==='delay')return `<span class="critical-delay" style="${position}" title="${delayText} · ${n.due.original} a ${n.due.until}">${rect.width>=105?delayText:''}</span>`;
    return `<span class="critical-original ${p.kind==='previous'?'proposal-previous':''}" style="${position}" title="${titleFor(p)}">${caption(rect.width)}</span>`;
   }):'';
   const baseline=original?`<span class="critical-original" style="left:${original.left}px;width:${original.width}px" title="Propuesta original · ${n.t.start} – ${n.due.original}">${caption(original.width)}</span>`:'';
   const proposalTitle=period?titleFor({period,kind:'current'}):'';
   const sameProposal=proposal&&effective&&placement==='shared';
   const scheduleLabel=separate||calculated&&(n.earlyStart!==n.start||n.earlyEnd!==n.end)?(n.earlyStart!==null?'CPM':'Prevista'):esc(n.t.annex);
   const barContent=label=>`<span class="cg-bar-caption">${label}</span>${dot}`;
   const bar=effective?`<button type="button" class="critical-bar cg-work-bar ${effective.width<24?'cg-work-tiny':''} ${color} ${n.milestone?'cg-milestone':''} ${sameProposal?'cg-current':''}" aria-label="${n.milestone?'Hito · ':''}${esc(alertText||activityRef(n.t))} · ${workSummary}" data-critical-pick="${n.id}" style="left:${effective.left}px;width:${effective.width}px" title="${esc(n.t.annex)}: ${esc(n.t.title)} · ${workSummary} · ${esc(n.earlyStart!==null?'CPM '+cgISO(n.earlyStart)+' – '+cgISO(n.earlyEnd):'Fechas previstas')}${sameProposal?' · '+esc(activityFocus.segmentTitle({kind:'current',period})):''}">${barContent(n.milestone?'◆':scheduleLabel+(effective.width>110?' · '+esc(n.t.title):''))}</button>`:'';
   const current=proposal&&!sameProposal?`<button type="button" class="cg-current critical-original ${!effective?'cg-work-bar'+(proposal.width<24?' cg-work-tiny':''):''}" data-critical-pick="${n.id}" style="left:${proposal.left}px;width:${proposal.width}px" title="${proposalTitle}${!effective?' · '+workSummary:''}">${effective?caption(proposal.width):barContent(caption(proposal.width))}</button>`:'';
   const ghost=!period&&!separate&&planned&&n.included&&n.earlyStart!==null&&n.earlyStart!==n.start?`<span class="critical-planned" title="Fechas propuestas vigentes" style="left:${planned.left}px;width:${planned.width}px"></span>`:'';
   const delayRect=!period&&trackRect(n.delayStart,n.delayEnd);
   const delay=delayRect?`<span class="critical-delay" style="left:${delayRect.left}px;width:${delayRect.width}px" title="${delayText} · ${n.due.original} a ${n.due.until}">${delayRect.width>=105?delayText:''}</span>`:'';
   const revision=proposalMarkers(n.periods.filter(p=>p.day>=left),'critical-revised',p=>((p.day-left+.5)*dayWidth)+'px');
   const line=n.critical?'Crítica · Holgura: 0 días':!n.included?'Excluida':n.duration===null?'Sin fechas':n.slack===null?'Sin calcular':'Holgura: '+cgDigits(n.slack);
   rows.push(`<div class="critical-activity-row ${n.bottleneck?'cg-bn-row':''} ${!n.included?'is-blocked':''} ${selected}" data-critical-row="${n.id}">
    <div class="critical-row-info"><input type="checkbox" data-critical-include="${n.id}" aria-label="Incluir actividad ${esc(n.t.annex)}" ${n.included?'checked':''}>
      <button type="button" class="critical-row-label" data-critical-pick="${n.id}" aria-label="${annex} · ${esc(n.t.title)} · ${workSummary}" title="${annex} · ${esc(n.t.title)} · ${workSummary}">
       <span class="cg-work-identity"><span class="cg-work-ref">${dot}<span>${annex}</span></span><span class="cg-work-pct"><span>Avance </span>${progress}%</span></span><b>ID ${n.id} · ${esc(n.t.title)}</b><small>${role?`<strong style="color:${accent}">${role}</strong> · `:""}<span>${esc(line)}</span>${n.due.waiting?'<span>En espera de predecesora</span>':n.reference?.provisionalFinish?'<span>Fin provisional para sucesoras: hoy</span>':''}${n.due.days?'<span class="deadline-note">'+n.due.days+' d desde el fin original</span>':''}${n.duration!==null?'<span>Duración: '+cgDigits(n.duration)+'</span>':''}${n.milestone?'<span>Hito</span>':''}${summary?'<span>'+esc(summary)+'</span>':''}</small>
      </button>${riskButton}${n.critical?'<span class="critical-flag">CRÍTICA</span>':''}<button type="button" class="cg-open-activity" aria-haspopup="dialog" aria-controls="activity-sheet" data-open-activity="${n.id}" aria-label="Abrir ${esc(n.t.annex||n.id)} · ${esc(cgCategory(n))}" title="Abrir ficha de ${esc(n.t.title)}">Ficha</button></div>
    <div class="critical-rail${period?' cg-reprogrammed':''}${effective&&placement==='stacked'?' cg-stacked':''}${spans.length?' cg-has-layers':''}${separate?' has-forecast':delayRect?' ends-at-delay':''}" data-critical-pick="${n.id}">${ghost}${bar}${ports}${baseline}${delay}${band}${current}${revision}${markToday()}${editRange}${cgLayerHTML(spans,left,dayWidth)}</div></div>`);
  }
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
  if(input.checked)selected.push('<button type="button" class="ux-chip" data-remove-peer="'+id+'" aria-label="Quitar '+esc(row.textContent.trim())+'">'+esc(row.dataset.annex||id)+' · '+esc(row.dataset.title)+' ×</button>');
  row.hidden=!normalize(row.textContent).includes(needle);if(!row.hidden)visible++;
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
 const options=peers.map(n=>`<label data-peer data-annex="${esc(n.t.annex)}" data-title="${esc(n.t.title)}"><input type="checkbox" value="${n.id}"><span>${esc(cgCategory(n))} · ${esc(n.t.annex)} · ${esc(n.t.title)}${n.included?'':' (excluida del cálculo)'}</span></label>`).join('');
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
  criticalPages(()=>cloud.from('dydem_critical_config').select('activity_id,included,predecessors').order('activity_id')),loadObraRecords()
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
 if(!criticalMode){cgEndIsolation();ganttNodes.reset()}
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
 displayedCriticalPlan=null;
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
 $(name)?.addEventListener(name==='critical-search'?'input':'change',()=>{if(criticalMode)renderCriticalGantt()});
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


// A relationship leaves the sheet containing the finish and enters the one
// containing the start. Keep both references, even when both bars share a sheet.
// Occurrences are resolved after pagination, using the endpoint required by each rule.
// A predecessor may finish on a different sheet from the one where it starts.
function cgPrintRelations(pages,activities){
 const known=new Map(activities.map(n=>[n.id,n])),occurrences=new Map();
 const plans=pages.map((page,sheet)=>({local:[],rows:page.nodes.map((node,row)=>{
  const point={sheet,row,id:node.id};
  if(!occurrences.has(node.id))occurrences.set(node.id,[]);
  if(!page.entries?.[row]?.offset)occurrences.get(node.id).push(point);
  return {incoming:[],outgoing:[],point};
 })}));
 function endpoint(id,edge){
  const occurrencesOf=occurrences.get(id);
  if(!occurrencesOf?.length)return null;
  const n=known.get(id),day=edge==='S'?(n.earlyStart??n.reference?.from??n.start):(n.earlyEnd??n.reference?.to??n.end);
  const gap=point=>day==null?0:Math.max(pages[point.sheet].first-day,day-pages[point.sheet].last,0);
  return occurrencesOf.reduce((best,p)=>gap(p)<gap(best)?p:best);
 }
 function link(id,point,edge,rule,provisional){
  return {id,point,edge,code:known.get(id)?.t.annex||'#'+id,
   missing:known.has(id)?'fuera de esta selección':'no disponible',
   rule:rule.type==='FS'&&!rule.lag?'':cgRuleText(rule),provisional};
 }
 for(const child of activities)for(const id of new Set(child.predecessors)){
  const rule=cgRule(child,id),[fromEdge,toEdge]=rule.type;
  const from=endpoint(id,fromEdge),to=endpoint(child.id,toEdge);
  const provisional=!child.effectiveDependencies.includes(id);
  if(to)plans[to.sheet].rows[to.row].incoming.push(link(id,from,toEdge,rule,provisional));
  if(from)plans[from.sheet].rows[from.row].outgoing.push(link(child.id,to,fromEdge,rule,provisional));
  if(from&&to&&from.sheet===to.sheet&&from.row!==to.row)
   plans[to.sheet].local.push({from:from.row,to:to.row,fromEdge,toEdge});
 }
 for(const points of occurrences.values())points.forEach((p,i)=>{
  const row=plans[p.sheet].rows[p.row];row.prev=points[i-1];row.next=points[i+1];
 });
 // Extra cards for unusually large lists share the endpoints of the card for that period.
 pages.forEach((page,s)=>page.entries?.forEach((entry,i)=>{
  if(!entry.offset)return;
  const p=occurrences.get(entry.node.id).find(p=>pages[p.sheet].w===page.w);
  const source=plans[p.sheet].rows[p.row];
  (source.more??=[]).push(plans[s].rows[i].point);
  Object.assign(plans[s].rows[i],{incoming:source.incoming,outgoing:source.outgoing,origin:p});
 }));
 return plans;
}

const cgPrintInk={in:'#124c79',out:'#944000'};
const cgLinkedLayout={width:1500,labelsEnd:485,inPort:659,firstX:675,lastX:1308,outPort:1324,header:56};

function cgPrintTip(x,y,dx,dy,size,filled){
 const bx=x-dx*size,by=y-dy*size,w=size*.53;
 const path=`M ${bx-dy*w} ${by+dx*w} L ${x} ${y} L ${bx+dy*w} ${by-dx*w}`;
 return filled?`<path d="${path} Z" fill="${cgPrintInk.in}"/>`:
  `<path d="${path}" fill="none" stroke="${cgPrintInk.out}" stroke-width="1.9" stroke-linejoin="round"/>`;
}

function cgPrintLinkLabel(measure,x,y,str,size,width,options={}){
 const {color='#182c41',bold=false,center=false,alignEnd=false}=options;
 if(!Number.isFinite(width)||width<2)return '';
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
const cgDeadlineLegend='<b style="color:#714e4c"><span style="display:inline-block;width:2.7mm;height:1.6mm;background:#ecd6d2;border:.5pt solid #af807a"></span> Retraso desde el fin original</b> · <b style="color:#663ba0"><span style="border:1px solid;border-radius:50%;padding:0 .45mm">2</span> <span style="border:1px solid;border-radius:50%;padding:0 .45mm">3</span> … Reprogramaciones</b>';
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
const cgPrintWidthMm=283,cgOverviewHeightMm=164;
function cgPrintDimensions(sheets,items,detail){
 let rowMm=8;
 if(!detail){
  // Both panorama variants use the same density. Each rubro heading takes half a row.
  for(const {nodes} of sheets){
   const groups=nodes.filter((n,i)=>i===0||cgCategory(nodes[i-1])!==cgCategory(n)).length;
   const slots=nodes.length+groups/2;
   if(slots)rowMm=Math.min(rowMm,(cgOverviewHeightMm-12)/slots);
  }
 }
 return {rowMm,barMm:cgPrintBarHeight(items,rowMm,Math.min(3,rowMm/2))};
}
function cgLinkedChart(page,plan,dimensions,detail,showLinks=true){
 const L=showLinks?cgLinkedLayout:{...cgLinkedLayout,inPort:735,firstX:748,lastX:1490,outPort:1500};
 const rows=page.nodes,days=page.last-page.first+1,units=L.width/cgPrintWidthMm;
 const h=dimensions.rowMm*units,barHeight=dimensions.barMm*units,top=L.header;
 const measure=document.createElement('canvas').getContext('2d'),label=(...args)=>cgPrintLinkLabel(measure,...args);
 const x=day=>L.firstX+(day-page.first)*(L.lastX-L.firstX)/days;
 const groupStarts=rows.map((n,i)=>i===0||cgCategory(rows[i-1])!==cgCategory(n));
 const headingHeight=detail?4*units:h/2;
 let cursor=top;
 const bars=rows.map((n,i)=>{
  if(groupStarts[i])cursor+=headingHeight;
  const rowHeight=detail?page.entries[i].height*units:h;
  const y=cursor+rowHeight/2;cursor+=rowHeight;
  const a=n.earlyStart??n.reference?.from??n.start,b=n.earlyEnd??n.reference?.to??n.end;
  const hasDates=Number.isFinite(a)&&Number.isFinite(b)&&a<=b,dated=hasDates&&a<=page.last&&b>=page.first;
  const middle=(L.firstX+L.lastX)/2,tracks=cgRowTracks(n,y,h,barHeight);
  const parts=cgLatestPeriod(n)?cgRevisedSegments(n):null;
  const from=Math.max(page.first,parts?.length?parts[0].start:(cgSeparatePlan(n)?(n.originalStart??n.start):n.delayStart)??Infinity);
  const to=Math.min(page.last,parts?.length?parts.at(-1).end:(n.delayEnd??-Infinity));
  return {id:n.id,milestone:!!n.milestone,rowY:y,rowHeight,y:tracks.scheduleY,tracks,planBounds:from<=to?{left:x(from),right:x(to+1)}:null,hasDates,half:tracks.scheduleH/2,dated,
   x1:dated?x(Math.max(a,page.first)):middle-48,x2:dated?x(Math.min(b,page.last)+1):middle+48,
   carryIn:dated&&a<page.first,carryOut:dated&&b>page.last};
 });
 const height=detail?Math.max(top+20,cursor+1):cgOverviewHeightMm*units;
 const monthBands=[];
 for(let start=page.first;start<=page.last;){
  const d=new Date(start*CG_DAY_MS),end=Math.min(page.last,Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)/CG_DAY_MS-1);
  const a=x(start),b=x(end+1),name=cgMonthNames[d.getUTCMonth()]+' '+d.getUTCFullYear();
  monthBands.push('<rect x="'+a+'" width="'+(b-a)+'" height="18" fill="#d8e3ea"/>'+label((a+b)/2,13,name,12,b-a-1,{center:true,bold:true}));start=end+1;
 }
 const calendar=monthBands.join('')+cgWeekBands(page.first,page.last).map((w,i)=>{
  const a=x(w.start),width=x(w.end+1)-a;
  return '<rect x="'+a+'" y="18" width="'+width+'" height="19" fill="'+(i%2?'#edf3f6':'#e2ebf0')+'"/><line x1="'+a+'" x2="'+a+'" y1="18" y2="'+height+'" stroke="#cedbe2"/>'+
   label(a+width/2,32,width>51?'Sem. '+w.week:'S'+w.week,12,width-1,{bold:true,center:true});
 }).join('');
 const ticks=[],today=cgDateDay(activityFocus.todayISO()),jump=detail?1:Math.max(7,Math.ceil(days/12/7)*7);
 const firstTick=detail?page.first:page.first+(8-new Date(page.first*CG_DAY_MS).getUTCDay())%7;
 for(let d=firstTick;d<=page.last;d+=jump){
  const px=x(d),w=x(d+1)-px;
  if(detail){
   if(d===today||!planIsWorkDay(d))ticks.push('<rect x="'+px+'" y="37" width="'+w+'" height="18" fill="'+(d===today?'#c4eade':'#e9ebed')+'"/>');
   ticks.push('<line x1="'+px+'" x2="'+px+'" y1="37" y2="'+height+'" stroke="#e3eaee"/>');
  }
  ticks.push(label(detail?px+w/2:px+1,51,detail?cgISO(d).slice(-2):cgDateText(d),11,detail?w-1:Math.max(8,Math.min(40,L.lastX-px)),{center:detail}));
 }
 const headers=label(4,32,detail?'Anexo y actividad':'Fila · Anexo y actividad',14,L.labelsEnd-80,{bold:true})+
  label(L.labelsEnd-5,32,'Avance',12,54,{alignEnd:true,bold:true})+
  label(L.labelsEnd+7,32,'Predecesoras',14,L.inPort-L.labelsEnd-10,{color:cgPrintInk.in,bold:true})+
  (showLinks?label(L.outPort+8,32,'Sucesoras',14,L.width-L.outPort-12,{color:cgPrintInk.out,bold:true}):'');
 if(today>=page.first&&today<=page.last){
  const cutX=x(today+.5);
  ticks.push('<line x1="'+cutX+'" x2="'+cutX+'" y1="51" y2="'+height+'" stroke="#49796f" stroke-dasharray="2 3"/><path d="M '+(cutX-3)+' 52 h 6 l -3 4 Z" fill="#49796f"/>');
 }
 const paperFont=detail?8:Math.min(8.5,dimensions.rowMm*(dimensions.rowMm>=4?1.27:1.65));
 const overlays=[];
 function box(x,y,width,high,cls,html,attrs=''){
  return '<div class="paper-cell '+cls+'" '+attrs+' style="left:'+x/L.width*100+'%;top:'+y/units+'mm;width:'+width/L.width*100+'%;height:'+high/units+'mm">'+html+'</div>';
 }
 function refs(list,side,row){
  const offset=detail?page.entries[row].offset:0;
  const group=detail?list.slice(offset,offset+cgRefsPerCard):list;
  const labels=group.map(ref=>{
   const p=ref.point,otherSheet=p&&p.sheet!==page.index;
   const detailText=ref.code+(otherSheet?' · h. '+(p.sheet+1):'');
   const locator=p?(otherSheet?'H'+(p.sheet+1)+'/':'')+'F'+(p.row+1):ref.code;
   const text=(detail?detailText:locator)+(p?'':detail?' ('+ref.missing+')':ref.missing==='no disponible'?'?':'*')+(ref.rule?' '+ref.rule:'')+(ref.provisional?'†':'');
   const pair=side==='incoming'?ref.id+'-'+rows[row].id:rows[row].id+'-'+ref.id;
   return {text,html:'<span data-'+side+'="'+pair+'">'+(p?cgPageLink(p,text,ref.code+' · hoja '+(p.sheet+1)):esc(text))+'</span>'};
  });
  if(detail)return labels.map(item=>item.html).join('');
  if(!labels.length)return '';
  const width=side==='incoming'?L.inPort-L.labelsEnd-7:L.width-L.outPort-6;
  const available=(width/units-1.5)*96/25.4;
  // Fit the complete locators in their own row, including links outside a filtered panorama.
  let size=Math.min(paperFont,7.5),lines;
  do{
   measure.font=(size*96/72)+'px Arial';lines=[];let line=[],widthUsed=0;
   for(const item of labels){
    const itemWidth=measure.measureText(item.text+' ').width*1.06;
    if(line.length&&widthUsed+itemWidth>available){lines.push(line);line=[];widthUsed=0}
    line.push(item.html);widthUsed+=itemWidth;
   }
   if(line.length)lines.push(line);
   if((lines.length*size*1.12)*25.4/72<=dimensions.rowMm||size<=2)break;
   size-=.25;
  }while(true);
  return '<div class="paper-ref-lines" style="font-size:'+size+'pt">'+lines.map(line=>'<div>'+line.join(' ')+'</div>').join('')+'</div>';
 }
 const body=rows.map((n,i)=>{
  const b=bars[i],r=plan.rows[i],y=b.rowY,rowTop=y-b.rowHeight/2;
  const entry=page.entries?.[i],state=cgWorkState(n.t);
  let markup='<line x1="0" x2="'+L.width+'" y1="'+rowTop+'" y2="'+rowTop+'" stroke="#dbe3e8"/>';
  if(groupStarts[i]){
   const continued=i===0&&page.continues?' (continuación)':'';
   markup+='<rect x="0" y="'+(rowTop-headingHeight)+'" width="'+L.labelsEnd+'" height="'+headingHeight+'" fill="#e4edf2"/>'+
    label(4,rowTop-headingHeight*.16,cgCategory(n)+continued,Math.min(13,headingHeight*.81),L.labelsEnd-10,{bold:true});
  }
  const code=n.t.annex||'#'+n.id,pct=activityFocus.progress(n.t)+'%';
  const badge='<i class="paper-dot" style="background:'+state.color+'"></i>';
  const lead='<b>'+badge+esc(code)+'</b>';
  let info;
  if(detail){
   const navigation=[];
   if(r.origin)navigation.push(cgPageLink(r.origin,'Volver a la ficha · hoja '+(r.origin.sheet+1)));
   if(r.more)for(const p of r.more)navigation.push(cgPageLink(p,'Más vínculos · hoja '+(p.sheet+1)));
   if(r.prev)navigation.push(cgPageLink(r.prev,'← Viene de hoja '+(r.prev.sheet+1)));
   if(r.next)navigation.push(cgPageLink(r.next,'Sigue en hoja '+(r.next.sheet+1)+' →'));
   info=lead+'<span class="paper-title">'+entry.titleLines.map(esc).join('<br>')+'</span>'+
    '<small>'+esc(entry.status)+'</small>'+entry.dates.map(s=>'<small>'+esc(s)+'</small>').join('')+
    (navigation.length?'<small class="paper-carry">'+navigation.join('　')+'</small>':'');
  }else{
   info='<span class="paper-rowno">F'+(i+1)+'</span>'+lead+
    '<span class="paper-over-title">'+esc([n.milestone?'◆':'',n.bottleneck?'[!]':'',n.critical?'Crítica':'',n.t.title||'Sin descripción',n.due.waiting?'· En espera':''].filter(Boolean).join(' '))+'</span>';
  }
  // A destination on the identity cell works from paper references and native PDF hyperlinks.
  const attr='id="'+cgPageTarget(r.point)+'"';
  overlays.push(box(0,rowTop,L.labelsEnd-43,b.rowHeight,detail?'paper-detail-id':'paper-over-id',info,attr),
   box(L.labelsEnd-42,rowTop,41,b.rowHeight,'paper-pct',pct));
  overlays.push(box(L.labelsEnd+2,rowTop,L.inPort-L.labelsEnd-7,b.rowHeight,'paper-in',refs(r.incoming,'incoming',i)));
  if(showLinks)overlays.push(box(L.outPort+4,rowTop,L.width-L.outPort-6,b.rowHeight,'paper-out',refs(r.outgoing,'outgoing',i)));
  const incoming=showLinks&&(b.dated||!b.hasDates)?r.incoming:[],outgoing=showLinks&&(b.dated||!b.hasDates)?r.outgoing:[];
  const color=!n.included?'#718096':n.critical?'#ab2639':'#4280ad';
  const sy=b.y;
  if(b.dated&&n.milestone){
   markup+=cgDiamondSVG(n,n.earlyStart??n.reference?.from??n.start,page.first,page.last,x,sy,b.half*2,color);
  }else if(b.dated){
   markup+=`<rect data-bar="${n.id}" x="${b.x1}" y="${sy-b.half}" width="${b.x2-b.x1}" height="${2*b.half}" fill="${color}"${n.critical?' stroke="#782639" stroke-width=".9"':''}/>`;
   if(detail){
    const progress=Math.min(100,Math.max(0,Number(n.t.progress)||0));
    markup+=`<rect x="${b.x1}" y="${sy+b.half*.4}" width="${(b.x2-b.x1)*progress/100}" height="${b.half*.6}" fill="#23394b" opacity=".48"/>`;
    for(const cx of [b.carryIn?b.x1+3:null,b.carryOut?b.x2-4:null].filter(Number.isFinite))
     markup+=`<path d="M ${cx-1} ${sy+3} l 2 -6 m 1 6 l 2 -6" stroke="white" fill="none"/>`;
   }
  }else if(!b.hasDates){
   const size=Math.min(12,h*.75,barHeight*.82);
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
 const svg='<svg class="cg-linked-chart" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+L.width+' '+height+'" font-family="Arial,sans-serif" aria-label="Calendario de actividades">'+
  '<rect width="'+L.width+'" height="'+height+'" fill="white"/><rect x="'+L.labelsEnd+'" width="'+(L.inPort-L.labelsEnd)+'" height="'+height+'" fill="#f1f6fa"/>'+
  (showLinks?'<rect x="'+L.outPort+'" width="'+(L.width-L.outPort)+'" height="'+height+'" fill="#fbf4eb"/>':'')+
  calendar+ticks.join('')+headers+body+(showLinks?cgPrintDirectPaths(plan.local,bars,plan.rows,h):'')+
  (!rows.length?label(5,top+13,'Sin actividades en este periodo.',13,400):'')+'</svg>';
 return '<div class="paper-chart '+(detail?'paper-detail':dimensions.rowMm>=4?'paper-over two-lines':'paper-over')+'" style="height:'+height/units+'mm;--paper-font:'+paperFont+'pt">'+svg+overlays.join('')+'</div>';
}
const cgPlanLegend='[!] Posible cuello de botella · ◆ Hito · Gris: línea base · Verde discontinua: pronóstico · Triángulo ocre: objetivo';
const cgPrintDays=28,cgPrintRows=16,cgRefsPerCard=14;
const cgMonthNames=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
function cgPaperDay(day,year=true){
 if(!Number.isFinite(day))return 'Sin fecha';
 const d=new Date(day*CG_DAY_MS);
 return d.getUTCDate()+' '+cgMonthNames[d.getUTCMonth()]+(year?' '+d.getUTCFullYear():'');
}
function cgPaperRange(a,b){
 if(a===b)return cgPaperDay(b);
 return cgPaperDay(a,new Date(a*CG_DAY_MS).getUTCFullYear()!==new Date(b*CG_DAY_MS).getUTCFullYear())+' – '+cgPaperDay(b);
}
function cgPageTarget(p){return 'gantt-h'+(p.sheet+1)+'-a'+p.id+'-f'+(p.row+1)}
function cgPageLink(p,label,title=''){
 return '<a href="#'+cgPageTarget(p)+'" title="'+esc(title||label)+'">'+esc(label)+'</a>';
}
function cgOverviewPages(items,format,first,last){
 const count=Math.min(format,items.length);
 if(!count)return [];
 const target=items.length/count,ends=new Set([items.length]);
 for(let j=1;j<items.length;j++)if(cgCategory(items[j-1])!==cgCategory(items[j]))ends.add(j);
 // Compare the rubro boundaries for the whole set of sheets. Balanced cuts remain available for large rubros.
 let options=[{end:0,cost:0,cuts:[]}];
 for(let sheet=1;sheet<=count;sheet++){
  const ideal=sheet*target,balanced=Math.round(ideal);
  const candidates=sheet===count?[items.length]:[...new Set([balanced,...[...ends].filter(n=>Math.abs(n-ideal)<=target*.32)])];
  const next=[];
  for(const end of candidates){
   if(end>items.length-(count-sheet))continue;
   let best;
   for(const prev of options){
    if(end<=prev.end)continue;
    const cost=prev.cost+(end-prev.end-target)**2+(ends.has(end)?0:(target*.38)**2);
    if(!best||cost<best.cost)best={end,cost,cuts:[...prev.cuts,end]};
   }
   if(best)next.push(best);
  }
  options=next;
 }
 let begin=0;
 return options[0].cuts.map(end=>{
  const page={first,last,begin,end,nodes:items.slice(begin,end),continues:begin>0&&cgCategory(items[begin-1])===cgCategory(items[begin])};
  begin=end;return page;
 });
}
function cgPaperTitleLines(text,measure,width){
 const lines=[];let current='';
 for(const word of String(text||'Sin descripción').trim().split(/\s+/)){
  const candidate=current?current+' '+word:word;
  if(measure.measureText(candidate).width<=width){current=candidate;continue}
  if(current)lines.push(current);
  current='';
  for(const char of word){
   if(current&&measure.measureText(current+char).width>width){lines.push(current);current=''}
   current+=char;
  }
 }
 if(current)lines.push(current);
 return lines;
}
function cgPaperStatus(n){
 const status=[cgWorkState(n.t).label,n.critical?'Crítica':'',n.milestone?'◆ Hito':'',n.bottleneck?'[!]':'',
  n.due.waiting?'En espera':'',!n.included?'Excluida':'',Number.isFinite(n.slack)&&!n.critical?'Holgura '+cgDigits(n.slack):'',cgPlanningSummary(n)];
 return status.filter(Boolean).join(' · ');
}
function cgPaperDates(n){
 const latest=cgLatestPeriod(n),commit=cgDateDay(latest?.date||n.t.end);
 const lines=[];
 if(latest&&Number.isFinite(commit)){
  const start=cgDateDay(latest.start);
  if(Number.isFinite(n.originalStart)&&Number.isFinite(n.original))lines.push('Propuesta original · '+cgPaperRange(n.originalStart,n.original));
  lines.push('Propuesta '+latest.number+' vigente · '+(Number.isFinite(start)?cgPaperRange(start,commit):'Fin '+cgPaperDay(commit)));
 }
 if(Number.isFinite(n.earlyEnd)&&Number.isFinite(commit)&&n.earlyEnd!==commit)lines.push('Fin CPM · '+cgPaperDay(n.earlyEnd));
 if(Number.isFinite(n.forecastEnd)&&n.forecastEnd!==n.earlyEnd&&n.forecastEnd!==commit)lines.push('Pronóstico de obra · '+cgPaperDay(n.forecastEnd));
 return lines;
}
function cgDetailPages(blocks,activities,showLinks){
 const sheets=[],plans=cgPrintRelations(blocks,activities);
 const measure=document.createElement('canvas').getContext('2d');
 for(const [w,block] of blocks.entries()){
  const parts=[];let entries=[],filled=0;
  function flush(){parts.push(entries);entries=[];filled=0}
  block.nodes.forEach((node,i)=>{
   const row=plans[w].rows[i];
   measure.font='10.67px Arial'; // 8 pt, as printed in .paper-title.
   const titleLines=cgPaperTitleLines(node.t.title,measure,302);
   const dates=cgPaperDates(node),status=cgPaperStatus(node);
   measure.font='8.93px Arial';
   const statusLines=cgPaperTitleLines(status,measure,302).length;
   const count=Math.max(row.incoming.length,showLinks?row.outgoing.length:0);
   for(let offset=0;offset<Math.max(1,count);offset+=cgRefsPerCard){
    const countHere=Math.min(cgRefsPerCard,count-offset);
    const textHeight=2+3.4*(1+statusLines+titleLines.length+dates.length+(row.prev||row.next||offset||count>cgRefsPerCard?1:0));
    const refHeight=2+3.8*Math.max(1,countHere);
    const height=Math.max(12,textHeight,refHeight);
    const groupHeight=entries.length&&cgCategory(entries.at(-1).node)===cgCategory(node)?0:4;
    if(entries.length&&(filled+groupHeight+height>151||entries.length===cgPrintRows))flush();
    if(!entries.length||cgCategory(entries.at(-1).node)!==cgCategory(node))filled+=4;
    entries.push({node,height,titleLines,dates,status,offset});filled+=height;
   }
  });
  if(entries.length||!parts.length)flush();
  parts.forEach((entries,group)=>{
   const nodes=entries.map(e=>e.node),prior=sheets.at(-1);
   sheets.push({...block,nodes,entries,group,groups:parts.length,
    continues:!!(group&&prior?.nodes.length&&nodes.length&&cgCategory(prior.nodes.at(-1))===cgCategory(nodes[0]))});
  });
 }
 return sheets;
}

function cgPrintPlan(result,visible=cgVisibleActivities(result)){
 const full=$('critical-print-scope').value==='all';
 const scopeLabel=full?'Todas las actividades':isolatedChain?'Cadena de dependencias':'Actividades visibles';
 const meeting=$('critical-print-format').value==='meeting';
 const selected=meeting?2:Number($('critical-print-format').value);
 const format=[2,3,4].includes(selected)?selected:0;
 const showLinks=$('critical-print-links').checked;
 const items=(full?result.all:visible).filter(n=>!meeting||n.critical||n.milestone||n.bottleneck).sort((a,b)=>cgCompareGroups(a,b)||
  (a.earlyStart??a.start??Infinity)-(b.earlyStart??b.start??Infinity)||a.id-b.id);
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
 if(format){
  last=Math.max(last,first+cgPrintDays-1);
  sheets.push(...cgOverviewPages(items,format,first,last));
 }else if(items.length){
  const offset=(new Date(first*CG_DAY_MS).getUTCDay()+6)%7;
  const zero=first-offset;
  const periods=Math.ceil((last-zero+1)/cgPrintDays),blocks=[];
  for(let w=0;w<periods;w++){
   const start=zero+w*cgPrintDays,end=start+cgPrintDays-1;
   const rows=intervals.filter(({undated,spans})=>(undated&&w===0)||
    spans.some(([a,b])=>a<=end&&b>=start)).map(entry=>entry.n);
   blocks.push({first:start,last:end,nodes:rows,w,periods});
  }
  sheets.push(...cgDetailPages(blocks,result.all,showLinks));
 }
 return {result,items,scopeLabel,format,meeting,showLinks,first,last,sheets};
}
function cgPrintCount(count,singular,plural){return count+' '+(count===1?singular:plural)}
function cgUpdatePrintSummary(plan){
 const {items,scopeLabel,showLinks,sheets}=plan;
 const count=cgPrintCount(items.length,'actividad','actividades');
 const categories=cgPrintCount(new Set(items.map(cgCategory)).size,'rubro','rubros');
 const pages=cgPrintCount(sheets.length,'hoja','hojas');
 const help=!sheets.length&&plan.meeting?' · Sin críticas, hitos ni cuellos de botella en este alcance.':!sheets.length&&plan.result.all.length?' · Cambia los filtros o elige todas las actividades.':'';
 $('critical-print').disabled=!sheets.length;
 $('critical-print-summary').textContent=[scopeLabel,count,categories,pages,showLinks?'Con flechas':'Sin flechas'].join(' · ')+help;
}
function cgPrintPages({result,items,scopeLabel,showLinks,sheets,meeting},detail){
 const dimensions=cgPrintDimensions(sheets,items,detail),relations=cgPrintRelations(sheets,result.all);
 const cut=cgPaperDay(cgDateDay(activityFocus.todayISO()));
 const content=sheets.map((page,i)=>{
  const groups=[...new Set(page.nodes.map(cgCategory))];
  const groupRange=groups.length>1?groups[0]+' a '+groups.at(-1):groups[0]||'Sin actividades';
  const portion=detail?'Periodo '+(page.w+1)+' de '+page.periods+' · Parte '+(page.group+1)+' de '+page.groups:'Actividades '+(page.begin+1)+' a '+page.end+' de '+items.length;
  const partLabel=detail?'Detalle por semanas':meeting?'Panorámica para junta':'Panorámica por rubro';
  const metric=result.cyclic?'Dependencias circulares':result.provisional?'Cálculo provisional':'Fin CPM · '+cgPaperDay(result.finish);
  const roles=showLinks?'<span class="paper-key-in">━━▶ Esta actividad depende de…</span>　<span class="paper-key-out">┄┄▷ De esta actividad dependen…</span>':'Predecesoras incluidas como referencias.';
  const guide=detail?'h. = hoja de la actividad vinculada. Las notas «Viene de» y «Sigue en» enlazan la misma actividad.':'F = fila. H2/F7 lleva a la fila 7 de la hoja 2. El anexo completo figura al inicio de esa fila. * = fuera de la selección. ? = anexo no disponible.';
  return '<section class="paper-sheet" id="gantt-hoja-'+(i+1)+'"><header><div><h1>DYDEM · Ruta crítica</h1><strong>'+partLabel+'</strong></div><div class="paper-page"><b>Hoja '+(i+1)+' de '+sheets.length+'</b><span>Corte al '+cut+'</span></div></header>'+
   '<div class="paper-heading"><b>'+cgPaperRange(page.first,page.last)+'</b>　'+portion+'　·　'+esc(meeting&&scopeLabel==='Todas las actividades'?'Todos los rubros':scopeLabel)+'</div>'+
   '<div class="paper-groups"><b>Rubros</b>　'+esc(detail?groups.join(' · ')||'Sin actividades':groupRange)+'</div>'+
   cgLinkedChart({...page,index:i},relations[i],dimensions,detail,showLinks)+
   '<footer><div>'+roles+'　'+guide+'</div><div>'+cgPrintWorkKey+'　<b style="color:#ab2639">■</b> Crítica　<b style="color:#4280ad">■</b> Incluida　<b style="color:#718096">■</b> Excluida</div>'+
   '<div>▼ Corte　'+cgDeadlineLegend+' · '+cgPlanLegend+' · † Vínculo fuera del cálculo · FS = fin a inicio · S = inicio, F = fin · +/− = días de desfase.</div>'+
   '<div class="paper-totals">Total de obra · '+esc(metric)+' · '+result.criticalCount+' críticas · '+result.links+' dependencias válidas</div></footer></section>';
 }).join('');
 printWindow(detail?'DYDEM · Gantt detallado':meeting?'DYDEM · Gantt para junta':'DYDEM · Gantt panorámico',content,cgPrintStyles,true,true);
}
function printCriticalGanttPdf(plan){cgPrintPages(plan,true)}
function printCriticalOverview(plan){cgPrintPages(plan,false)}
const cgPrintStyles=`
 @page{size:A4 landscape;margin:7mm}*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 html,body{background:white}body{margin:0;font:8pt Arial,sans-serif;color:#203447}.paper-sheet{width:283mm;min-height:194mm;break-inside:avoid;page-break-inside:avoid}
 .paper-sheet+.paper-sheet{break-before:page;page-break-before:always}
 .paper-sheet header{display:flex;align-items:center;justify-content:space-between;line-height:1.15}
 .paper-sheet h1{font-size:13pt;display:inline;margin:0 3mm 0 0}.paper-sheet header strong{font-size:9pt}
 .paper-page{text-align:right}.paper-page b{font-size:10pt}.paper-page span{margin-left:4mm}
 .paper-heading{margin-top:1mm}.paper-groups{font-size:7.5pt;margin:.6mm 0 1mm;line-height:1.18}
 .paper-chart{position:relative;width:100%}.paper-chart>svg{display:block;width:100%;height:100%}
 .paper-cell{position:absolute;display:flex;flex-direction:column;justify-content:center;padding:0 .7mm;font-family:Arial,sans-serif;color:#203447}
 .paper-cell a{color:inherit;text-decoration:underline;text-decoration-thickness:.1mm;text-underline-offset:.25mm}
 .paper-dot{width:1.7mm;height:1.7mm;display:inline-block;vertical-align:baseline;margin-right:.9mm;border-radius:50%;border:.12mm solid #485968}
 .paper-detail-id{font-size:7pt;line-height:1.12}.paper-detail-id .paper-title{font-size:8pt;line-height:1.13}
 .paper-detail-id small{font-size:6.7pt;line-height:1.13;color:#3d5264}.paper-detail-id .paper-carry{color:#394b5d}
 .paper-pct{align-items:flex-end;font-size:var(--paper-font);font-variant-numeric:tabular-nums}
 .paper-in{color:#124c79}.paper-out{color:#864318}.paper-in,.paper-out{font-size:7.1pt;line-height:1.15}
 .paper-in span,.paper-out span{white-space:nowrap}
 .paper-ref-lines{line-height:1.05}.paper-ref-lines>div{white-space:nowrap}

 .paper-over-id{display:grid;align-items:center;grid-template-columns:3.2em 8.2em minmax(0,1fr);gap:.55mm;font-size:var(--paper-font);line-height:1.03}
 .paper-over-id b{white-space:nowrap}.paper-rowno{color:#465d70}.paper-over .paper-dot{width:1.2mm;height:1.2mm;margin-right:.4mm}
 .paper-over-title{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .two-lines .paper-over-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal}
 .paper-sheet footer{margin-top:1.2mm;border-top:.2mm solid #c1cdd5;padding-top:.7mm;font-size:7.3pt;line-height:1.23}
 .paper-key-in{color:#124c79;font-weight:700}.paper-key-out{color:#864318;font-weight:700}
 .paper-totals{color:#40576b}.paper-sheet a:focus-visible{outline:1px solid currentColor}
 `;

function cgRefreshPrintPlan(){
 const plan=cgPrintPlan(computeCriticalCPM(criticalActivities,criticalConfiguration));
 cgUpdatePrintSummary(plan);
 return plan;
}
for(const control of ['critical-print-format','critical-print-scope','critical-print-links']){
 $(control).addEventListener('change',cgRefreshPrintPlan);
}
$('critical-print').onclick=()=>{
 if(!isAdmin()||!criticalMode)return;
 const plan=cgRefreshPrintPlan();
 if(!plan.sheets.length)return;
 if(plan.format)printCriticalOverview(plan);
 else printCriticalGanttPdf(plan);
};
$('cg-work-key').innerHTML=cgWorkKey;
$('critical-legend').innerHTML=criticalLegendHTML();
