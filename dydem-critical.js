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
function criticalLegendHTML(){
 return `<h3 id="critical-legend-title">Cómo leer el Gantt</h3>
 <dl class="critical-terms"><div><dt>Flechas de dependencia</dt><dd>Selecciona una barra o su actividad. Las flechas azules llegan desde sus predecesoras y las moradas apuntan a sus sucesoras. Se dibujan entre barras visibles.</dd></div>
  <div><dt>Duración · días naturales</dt><dd>Días programados entre el inicio y el final previstos, contando ambos. Del 10 al 14 son 5 días; incluye sábados, domingos y festivos. No indica días restantes.</dd></div>
  <div><dt>Holgura total</dt><dd>Margen para desplazar una actividad sin retrasar el fin global calculado. Se obtiene restando el inicio temprano al inicio tardío. Puede desplazar actividades posteriores y se comparte con su cadena: no se suma entre actividades.</dd></div>
  <div><dt><i class="critical-key key-critical" aria-hidden="true"></i>Crítica · holgura 0</dt><dd>Un retraso desplaza el fin global, si las demás fechas y duraciones se mantienen. Puede haber varias rutas críticas. La importancia del trabajo y su porcentaje de avance no determinan esta etiqueta.</dd></div>
  <div><dt><i class="critical-key key-included" aria-hidden="true"></i>No crítica · holgura mayor que 0</dt><dd>Tiene margen en el cálculo actual. La barra azul indica inclusión; confirma su holgura y revisa si el resultado es provisional.</dd></div>
  <div><dt><i class="critical-key key-blocked" aria-hidden="true"></i>Bloqueada</dt><dd>Está excluida del cálculo CPM. No significa que la obra esté detenida. Una actividad sin fechas o sin cálculo tampoco se clasifica como no crítica.</dd></div>
  <div><dt>Fin calculado · Fin CPM</dt><dd>Fecha más tardía de terminación calculada entre las actividades incluidas de todos los rubros. La holgura se refiere a ese final común, no al plazo particular de cada rubro.</dd></div>
  <div><dt>Predecesoras · Dep.</dt><dd>Trabajos que deben terminar antes de comenzar esta actividad. La relación actual es fin a inicio: la siguiente puede empezar al día siguiente, sin desfases adicionales.</dd></div>
  <div><dt>Cálculo provisional</dt><dd>No hay dependencias, faltan fechas, existen vínculos a actividades excluidas o sin fechas, o hay un ciclo. Los resultados dependen de las fechas y relaciones registradas.</dd></div>
 </dl>
 <p class="critical-legend-note"><b>Referencias visuales:</b> línea verde = hoy; barra tenue discontinua = fechas previstas originales cuando difieren del cálculo. Anexo identifica la actividad; Sem. identifica la semana. En el PDF, Avance es el porcentaje de obra registrado.</p>
 <details class="critical-calculation-help"><summary>Cómo se calcula la ruta crítica (CPM)</summary>
  <ol>
   <li><b>Duración:</b> final previsto − inicio previsto + 1 día.</li>
   <li><b>Inicio temprano:</b> la fecha más tardía entre el inicio previsto y el día siguiente al final temprano de todas las predecesoras incluidas y con fechas válidas. El final temprano suma la duración, contando el primer día.</li>
   <li><b>Fechas tardías:</b> desde el fin global se recorre la red hacia atrás. Cada actividad debe terminar antes del inicio tardío de sus sucesoras; si no tiene sucesoras calculables, puede terminar en el fin global.</li>
   <li><b>Holgura:</b> inicio tardío − inicio temprano, equivalente a final tardío − final temprano. Holgura 0 = crítica; holgura positiva = no crítica.</li>
  </ol>
  <p><b>Ejemplo:</b> dos trabajos paralelos duran 5 y 3 días. Una prueba de 2 días espera a ambos. El conjunto termina el día 7: el trabajo de 5 días y la prueba tienen holgura 0; el trabajo de 3 días tiene holgura de 2 días.</p>
  <p>Este cálculo usa días naturales, fechas previstas y dependencias. No descuenta trabajo ejecutado ni considera disponibilidad de cuadrillas, materiales o equipos. Tampoco calcula holgura negativa frente a una fecha límite contractual. Las fechas previstas de las actividades se conservan.</p>
 </details>`;
}
function computeCriticalCPM(rows,configuration){
 const all=rows.map(r=>{
  const t=r.data||r,conf=configuration.get(Number(r.id))||{};
  const start=cgDateDay(t.start),end=cgDateDay(t.end),duration=start!==null&&end!==null&&end>=start?end-start+1:null;
  return {id:Number(r.id),t,conf,included:conf.included!==false,
   predecessors:Array.isArray(conf.predecessors)?conf.predecessors.map(Number):[],start,end,duration,
   earlyStart:null,earlyEnd:null,lateStart:null,lateEnd:null,slack:null,critical:false,successors:[],effectiveDependencies:[]};
 });
 const byId=new Map(all.map(n=>[n.id,n]));
 // Preserve previously entered Propuesta relationships as defaults.
 // "Solo después de" points to a predecessor; "Debe completarse antes"
 // points to a successor. An explicit critical configuration takes precedence.
 for(const n of all){
  if(configuration.has(n.id))continue;
  const predecessor=Number(n.t.after);
  if(Number.isSafeInteger(predecessor)&&predecessor>0&&byId.has(predecessor)&&
      predecessor!==n.id)
   n.predecessors.push(predecessor);
  for(const candidate of all){
   if(candidate.id!==n.id&&Number(candidate.t.before)===n.id)
    n.predecessors.push(candidate.id);
  }
  n.predecessors=[...new Set(n.predecessors)];
 }
 const selected=all.filter(n=>n.included),scheduled=selected.filter(n=>n.duration!==null),nodes=new Map(scheduled.map(n=>[n.id,n]));
 let missingLinks=0,links=0;
 for(const n of scheduled){
  n.effectiveDependencies=n.predecessors.filter(id=>{
   if(!nodes.has(id)){missingLinks++;return false}
   return true;
  });
  n.effectiveDependencies=[...new Set(n.effectiveDependencies)];
  links+=n.effectiveDependencies.length;
  for(const id of n.effectiveDependencies)nodes.get(id).successors.push(n.id);
 }
 const degrees=new Map(scheduled.map(n=>[n.id,n.effectiveDependencies.length]));
 const available=scheduled.filter(n=>degrees.get(n.id)===0).sort((a,b)=>a.start-b.start||a.id-b.id);
 const ordered=[];
 while(available.length){
  const n=available.shift();
  n.earlyStart=n.start;
  for(const p of n.effectiveDependencies){
   const parent=nodes.get(p);
   n.earlyStart=Math.max(n.earlyStart,parent.earlyEnd+1);
  }
  n.earlyEnd=n.earlyStart+n.duration-1;
  ordered.push(n);
  for(const id of n.successors){
   degrees.set(id,degrees.get(id)-1);
   if(degrees.get(id)===0)available.push(nodes.get(id));
  }
 }
 const cyclic=ordered.length!==scheduled.length;
 const end=ordered.length?Math.max(...ordered.map(n=>n.earlyEnd)):null;
 if(!cyclic&&end!==null){
  for(const n of ordered.slice().reverse()){
   n.lateStart=n.successors.length?Math.min(...n.successors.map(id=>nodes.get(id).lateStart-n.duration)):end-n.duration+1;
   n.lateEnd=n.lateStart+n.duration-1;
   n.slack=Math.max(0,n.lateStart-n.earlyStart);
   n.critical=n.slack===0;
  }
 }
 const criticalCount=scheduled.filter(n=>n.critical).length;
 const minStart=all.filter(n=>n.start!==null).map(n=>n.start).concat(ordered.map(n=>n.earlyStart)).filter(Number.isFinite);
 const maxEnd=all.filter(n=>n.end!==null).map(n=>n.end).concat(ordered.map(n=>n.earlyEnd)).filter(Number.isFinite);
 const today=cgDateDay(new Date().toISOString().slice(0,10));
 const timelineStart=minStart.length?Math.min(...minStart):today;
 const timelineEnd=maxEnd.length?Math.max(...maxEnd):today+27;
 return {all,byId,selected,scheduled,ordered,cyclic,links,missingLinks,criticalCount,
  omittedDates:selected.length-scheduled.length,finish:end,start:timelineStart,last:Math.max(timelineEnd,timelineStart+27),
  provisional:links===0||missingLinks>0||selected.length!==scheduled.length||cyclic};
}
function cgRenderSummary(result){
 const critical=result.criticalCount,days=result.finish!==null?cgDateText(result.finish):'Sin fechas';
 const stat=(number,label)=>`<div class="critical-stat"><strong>${esc(number)}</strong><small>${esc(label)}</small></div>`;
 $('critical-summary').innerHTML=stat(result.all.length,'Actividades de todos los rubros')+
 stat(result.selected.length,'Incluidas en el Gantt')+
 stat(result.all.length-result.selected.length,'Bloqueadas')+
 stat(critical,'Actividades críticas')+
 stat(days,'Fin calculado')+
 `<div class="critical-stat" style="flex-basis:100%"><strong style="font-size:14px">${result.cyclic?'Revisar dependencias circulares':result.provisional?'Cálculo provisional':'Ruta crítica calculada'}</strong>
 <small>${result.links} dependencias válidas · ${result.omittedDates} actividades incluidas sin fechas completas${result.missingLinks?' · '+result.missingLinks+' vínculos a actividades bloqueadas o sin fechas':''}.
 ${result.links===0?'Añade dependencias para identificar una ruta crítica real.':''}</small></div>`;
}
function drawCriticalLinks(chart,node){
 const bars=new Map([...chart.querySelectorAll('.critical-bar')].map(bar=>[Number(bar.dataset.criticalPick),bar]));
 const origin=chart.getBoundingClientRect(), paths=[];
 function connect(from,to,color){
  if(!bars.has(from)||!bars.has(to))return;
  const a=bars.get(from).getBoundingClientRect(), b=bars.get(to).getBoundingClientRect();
  const x=a.right-origin.left,y=a.top+a.height/2-origin.top;
  const target=b.left-origin.left+6,down=b.top>a.top;
  const tip=(down?b.top:b.bottom)-origin.top,base=tip+(down?-6:6);
  const line=`M${x} ${y} H${target} V${base}`;
  paths.push(`<path d="${line}" fill="none" stroke="white" stroke-width="4"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2"/><path d="M${target-4} ${base} L${target} ${tip} L${target+4} ${base} Z" fill="${color}"/>`);
 }
 for(const id of node.effectiveDependencies)connect(id,node.id,'#12578a');
 for(const id of node.successors)connect(node.id,id,'#784191');
 chart.querySelector('.critical-links').innerHTML=paths.join('');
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
function renderCriticalGantt(){
 if(!criticalMode||!isAdmin())return;
 const result=computeCriticalCPM(criticalActivities,criticalConfiguration);
 cgRenderSummary(result);
 const container=$('critical-gantt'),oldLeft=container.scrollLeft,oldTop=container.scrollTop;
 const query=$('critical-search').value.trim().toLowerCase();
 const showIncluded=$('critical-only-included').checked,onlyCritical=$('critical-only-critical').checked;
  const groups=new Map([...workCategories,'Sin rubro asignado'].map(key=>[key,[]]));
 for(const n of result.all){
  if(showIncluded&&!n.included||onlyCritical&&!n.critical)continue;
  if(query&&!(''+n.id+' '+n.t.annex+' '+n.t.title+' '+cgCategory(n)).toLowerCase().includes(query))continue;
  const key=cgCategory(n);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(n);
 }
 const left=result.start-(new Date(result.start*CG_DAY_MS).getUTCDay()+6)%7;
 const right=result.last+6-(new Date(result.last*CG_DAY_MS).getUTCDay()+6)%7;
 const span=Math.max(28,right-left+1),dayWidth=27;
 const weekdays=['Lu','Ma','Mi','Ju','Vi','Sa','Do'];
 const weekHeader=cgWeekBands(left,right).map(w=>
  `<div class="critical-week" style="width:${(w.end-w.start+1)*dayWidth}px">Semana ${w.week} · ${w.year}</div>`).join('');
 const header=Array.from({length:span},(_,i)=>{
  const date=new Date((left+i)*CG_DAY_MS),month=date.toLocaleString('es-MX',{month:'short',timeZone:'UTC'});
  return `<div class="critical-day ${Math.floor(i/7)%2===0?'week-shade':''}" title="${cgISO(left+i)}"><span>${esc(weekdays[i%7])}</span><strong>${String(date.getUTCDate()).padStart(2,'0')}</strong>${i%7===0?`<span>${esc(month)}</span>`:''}</div>`;
 }).join('');
 const markToday=()=>{
  const now=cgDateDay(new Date().toISOString().slice(0,10));
  return now!==null&&now>=left&&now<=right?`<span class="critical-today" style="left:${(now-left+.5)*dayWidth}px" title="Hoy"></span>`:'';
 };
 const trackRect=(start,end)=>{
  if(start===null||end===null||start>end)return null;
  return {left:(start-left)*dayWidth,width:Math.max(dayWidth,(end-start+1)*dayWidth)};
 };
 const focus=result.byId.get(Number(criticalSelectedId));
 const previous=new Set(focus?.predecessors||[]);
 const startOf=n=>n.earlyStart??n.start??Infinity;
 const rows=[];
 for(const [pid,items] of groups){
  if(!items.length)continue;
  rows.push(`<div class="critical-category-row"><div class="critical-category-name">${esc(pid)} · ${items.length} actividad${items.length===1?'':'es'}</div><div class="critical-category-rail"></div></div>`);
  items.sort((a,b)=>startOf(a)-startOf(b)||a.id-b.id);
  for(const n of items){
   const role=n===focus?'Seleccionada':previous.has(n.id)?'Predecesora':focus&&n.predecessors.includes(focus.id)?'Sucesora':'';
   const accent=role==='Seleccionada'?'#8a5400':role==='Predecesora'?'#12578a':'#784191';
   const color=n.critical?'is-critical':!n.included?'is-blocked':'';
   const selected=n.id===criticalSelectedId?'selected':'';
   const planned=trackRect(n.start,n.end);
   const effective=n.included?trackRect(n.earlyStart,n.earlyEnd):planned;
   const bar=effective?`<button type="button" class="critical-bar ${color}" data-critical-pick="${n.id}" style="left:${effective.left}px;width:${effective.width}px" title="${esc(n.t.annex)}: ${esc(n.t.title)} · ${esc(n.earlyStart!==null?'CPM '+cgISO(n.earlyStart)+' – '+cgISO(n.earlyEnd):'Excluida / sin fechas')}">${esc(n.t.annex)}${effective.width>110?' · '+esc(n.t.title):''}</button>`:'';
   const ghost=planned&&n.included&&n.earlyStart!==null&&n.earlyStart!==n.start?`<span class="critical-planned" title="Fechas tentativas originales" style="left:${planned.left}px;width:${planned.width}px"></span>`:'';
   const line=n.critical?'Crítica · Holgura: 0 días':!n.included?'Bloqueada':n.duration===null?'Sin fechas':n.slack===null?'Sin calcular':'Holgura: '+cgDigits(n.slack);
   rows.push(`<div class="critical-activity-row ${!n.included?'is-blocked':''} ${selected}" data-critical-row="${n.id}">
    <div class="critical-row-info"><input type="checkbox" data-critical-include="${n.id}" aria-label="Incluir actividad ${esc(n.t.annex)}" ${n.included?'checked':''}>
      <button type="button" class="critical-row-label" data-critical-pick="${n.id}" title="${esc(n.t.title)}">
       <b>ID ${n.id} · ${esc(n.t.annex)} · ${esc(n.t.title)}</b><small>${role?`<strong style="color:${accent}">${role}</strong> · `:""}<span>${esc(line)}</span>${n.duration!==null?'<span>Duración: '+cgDigits(n.duration)+'</span>':''}</small>
      </button>${n.critical?'<span class="critical-flag">CRÍTICA</span>':''}</div>
    <div class="critical-rail" data-critical-pick="${n.id}">${ghost}${bar}${markToday()}</div></div>`);
  }
 }
 const content=rows.join('')||'<p style="padding:18px">No hay actividades que coincidan con los filtros.</p>';
 container.innerHTML=`<div class="critical-chart" style="position:relative;--cg-day-width:${dayWidth}px;--cg-total-width:${span*dayWidth}px">
 <div class="critical-header"><div class="critical-header-caption">Orden por inicio · Selecciona una actividad para ver sus vínculos</div><div><div class="critical-weeks">${weekHeader}</div><div class="critical-day-header">${header}</div></div></div>
 ${content}<svg class="critical-links" aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2"></svg></div>`;
 criticalLinkObserver?.disconnect();
 if(focus){
  const chart=container.firstElementChild;
  const draw=()=>drawCriticalLinks(chart,focus);
  draw();
  if(typeof ResizeObserver!=='undefined'){criticalLinkObserver=new ResizeObserver(draw);criticalLinkObserver.observe(chart)}
 }
 container.scrollLeft=oldLeft;container.scrollTop=oldTop;
 renderCriticalInspector(result);
}
function renderCriticalInspector(result=computeCriticalCPM(criticalActivities,criticalConfiguration)){
 const node=result.byId.get(Number(criticalSelectedId));
 const box=$('critical-config-panel');
 if(!node){box.innerHTML='<h3>Dependencias y selección</h3><p class="muted">Selecciona una actividad de cualquier rubro en el Gantt. Podrás decidir si se incluye y cuáles son sus actividades predecesoras.</p>';return}
 const peers=result.all.filter(n=>n.id!==node.id).sort((a,b)=>cgCompareGroups(a,b)||String(a.t.annex).localeCompare(String(b.t.annex)));
 const chosen=new Set(node.predecessors);
 const options=peers.map(n=>`<option value="${n.id}" ${chosen.has(n.id)?'selected':''}>${esc(cgCategory(n))} · ${esc(n.t.annex)} · ${esc(String(n.t.title||'').slice(0,95))}${!n.included?' (bloqueada)':''}</option>`).join('');
 box.innerHTML=`<h3>Configurar · ${esc(node.t.annex)} · ${esc(node.t.title)}</h3>
 <p class="muted">Rubro: ${esc(cgCategory(node))} · Inicio previsto: ${esc(node.t.start||'Sin fecha')} · Final previsto: ${esc(node.t.end||'Sin fecha')}
 · Duración: ${node.duration!==null?cgDigits(node.duration)+(node.duration===1?' natural':' naturales'):'no disponible'}</p>
  ${[['Predecesoras',result.all.filter(n=>chosen.has(n.id))],['Sucesoras',result.all.filter(n=>n.predecessors.includes(node.id))]].map(([label,list])=>'<p><b>'+label+'</b> · '+(list.map(n=>esc(cgCategory(n)+' / '+n.t.annex+' · '+n.t.title)).join(' · ')||'Ninguna')+'</p>').join('')}
 <form id="critical-edit-form">
 <label><input id="critical-edit-included" type="checkbox" ${node.included?'checked':''}> Incluir esta actividad en el Gantt global</label>
 <label for="critical-predecessors">Actividades predecesoras (deben terminar antes de empezar esta)</label>
 <select id="critical-predecessors" multiple size="${Math.min(9,Math.max(4,peers.length))}">${options}</select>
 <p class="muted">Mantén Ctrl (Windows) o Cmd (Mac) para seleccionar varias. Puedes vincular actividades de diferentes rubros. Las relaciones ya capturadas en Propuesta se proponen automáticamente; puedes modificarlas aquí. Las bloqueadas se ignoran hasta volver a incluirlas.</p>
 <div class="critical-config-actions"><button class="btn" type="submit">Guardar inclusión y dependencias</button>
 <span id="critical-edit-status" role="status" class="muted">${node.critical?'En la ruta crítica calculada.':node.included?'Actividad incluida.':'Actividad bloqueada.'}</span></div>
 </form>`;
}
async function loadCriticalPath(){
 if(!isAdmin())return;
 $('critical-gantt').innerHTML='<p style="padding:18px">Consultando los rubros y sus actividades…</p>';
 const [data,config]=await Promise.all([
  cloud.from('activities').select('id,data').is('deleted_at',null).order('id',{ascending:true}),
  cloud.from('dydem_critical_config').select('activity_id,included,predecessors')
 ]);
 if(data.error)throw data.error;
 if(config.error)throw config.error;
 criticalActivities=(data.data||[]).map(r=>({...r,id:Number(r.id)}));
 criticalConfiguration=new Map((config.data||[]).map(x=>[Number(x.activity_id),{included:x.included,predecessors:x.predecessors||[]}]));
 if(criticalSelectedId&&!criticalActivities.some(n=>n.id===Number(criticalSelectedId)))criticalSelectedId=null;
 renderCriticalGantt();
}
async function showCriticalPath(){
 if(!isAdmin())return;
 if(saveBusy){alert('Termina primero el guardado pendiente.');return}
 if(isDirty()&&!confirm('Hay cambios de actividades sin guardar. ¿Abrir el Gantt general sin guardarlos?'))return;
 criticalMode=true;$('category-workspace').hidden=true;$('critical-path-panel').hidden=false;
 $('category-create-form').hidden=true;$('critical-show').disabled=true;
 try{await loadCategories();await loadCriticalPath();syncState('Vista general de ruta crítica')}
 catch(e){$('critical-gantt').textContent='No se pudo cargar la ruta crítica: '+messageError(e);syncState('Error de ruta crítica',true)}
 finally{$('critical-show').disabled=false}
}
function closeCriticalPath(){
 criticalMode=false;$('critical-path-panel').hidden=true;$('category-workspace').hidden=false;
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
for(const name of ['critical-search','critical-only-included','critical-only-critical']){
 $(name)?.addEventListener(name==='critical-search'?'input':'change',()=>{if(criticalMode)renderCriticalGantt()});
}
$('critical-gantt').addEventListener('click',e=>{
 const picked=e.target.closest('[data-critical-pick]');
 if(!picked||!isAdmin())return;
 criticalSelectedId=Number(picked.dataset.criticalPick);
 renderCriticalGantt();
 if(e.detail===0)$('critical-gantt').querySelector('[data-critical-row="'+criticalSelectedId+'"] .critical-row-label')?.focus({preventScroll:true});
});
async function cgSave(activityId,included,predecessors,feedback){
 const {data,error}=await cloud.rpc('dydem_set_critical_activity',{
  p_activity_id:Number(activityId),p_included:!!included,p_predecessors:predecessors.map(Number)
 });
 if(error)throw error;
 if(!data||Number(data.activity_id)!==Number(activityId))throw Error('No se confirmó la configuración');
 criticalConfiguration.set(Number(activityId),{included:data.included,predecessors:data.predecessors||[]});
 renderCriticalGantt();
 if(feedback&&$('critical-edit-status'))$('critical-edit-status').textContent=feedback;
}
$('critical-gantt').addEventListener('change',async e=>{
 const element=e.target.closest('input[data-critical-include]');
 if(!element||!isAdmin())return;
 const id=Number(element.dataset.criticalInclude),calculated=computeCriticalCPM(criticalActivities,criticalConfiguration);
 const old=criticalConfiguration.get(id)||{included:true,predecessors:calculated.byId.get(id)?.predecessors||[]};
 element.disabled=true;
 try{await cgSave(id,element.checked,old.predecessors,element.checked?'Actividad añadida al Gantt.':'Actividad bloqueada en el Gantt.')}
 catch(err){element.checked=!element.checked;element.disabled=false;alert('No se pudo modificar la inclusión: '+messageError(err))}
});
$('critical-config-panel').addEventListener('submit',async e=>{
 if(e.target.id!=='critical-edit-form'||!isAdmin())return;
 e.preventDefault();
 const id=Number(criticalSelectedId),included=$('critical-edit-included').checked;
 const select=$('critical-predecessors'),predecessors=[...select.selectedOptions].map(o=>Number(o.value));
 const btn=e.target.querySelector('button[type=submit]'),message=$('critical-edit-status');
 btn.disabled=true;message.textContent='Guardando dependencias…';
 try{await cgSave(id,included,predecessors,'Configuración guardada. Ruta crítica recalculada.')}
 catch(err){message.textContent='Error: '+messageError(err)}
 finally{btn.disabled=false}
});


// Each dependency starts on the sheet containing the predecessor's finish and
// ends on the sheet containing the successor's start. A long bar can span sheets.
function cgPrintRelations(pages,activities){
 const first=new Map(),last=new Map();
 const plans=pages.map((page,sheet)=>{
  page.nodes.forEach((node,row)=>{
   const point={sheet,row,node};
   if(!first.has(node.id))first.set(node.id,point);
   last.set(node.id,point);
  });
  return {arrows:[],refs:new Map()};
 });
 const known=new Set(activities.map(n=>n.id));
 function reference(point,direction,id,other){
  const refs=plans[point.sheet].refs;
  if(!refs.has(point.row))refs.set(point.row,{from:[],to:[]});
  const suffix=other?(other.sheet===point.sheet?'':'/H'+(other.sheet+1)):(known.has(id)?'/filtro':'/ausente');
  refs.get(point.row)[direction].push(id+suffix);
 }
 for(const target of activities){
  const end=first.get(target.id);
  for(const id of new Set(target.predecessors)){
   const start=last.get(id);
   if(end)reference(end,'from',id,start);
   if(start&&start.sheet!==end?.sheet)reference(start,'to',target.id,end);
   const provisional=!target.effectiveDependencies.includes(id);
   if(start&&end&&start.sheet===end.sheet){
    plans[start.sheet].arrows.push({start,end,id,target:target.id,provisional});
   }else{
    if(start)plans[start.sheet].arrows.push({start,id,target:target.id,provisional});
    if(end)plans[end.sheet].arrows.push({end,id,target:target.id,provisional});
   }
  }
 }
 return plans;
}

function cgPrintRefLines(plan,row){
 const refs=plan.refs.get(row);
 if(!refs)return [];
 return [refs.from.length?'De '+refs.from.join(', '):'',refs.to.length?'A '+refs.to.join(', '):''].filter(Boolean);
}

function cgPrintArrows(plan,page,width,rowHeight,barHalf){
 const {first,last}=page,days=last-first+1;
 const clamp=x=>Math.max(3,Math.min(width-3,x));
 const anchor=(point,finish,slot)=>{
  const n=point.node,a=n.earlyStart??n.start,b=n.earlyEnd??n.end;
  const dated=a!==null&&b!==null&&a<=b;
  const lo=dated?Math.max(0,(a-first)*width/days):5;
  const hi=dated?Math.min(width,(b+1-first)*width/days):5;
  const inset=Math.min((hi-lo)/2,1+slot%4*1.3);
  return {x:clamp(finish?hi-inset:lo+inset),y:(point.row+.5)*rowHeight,half:dated?barHalf:1};
 };
 function arrow(d,x,y,dx,dy,key,dashed){
  const size=Math.min(4.6,rowHeight*.25),backX=x-dx*size,backY=y-dy*size;
  const head='M '+(backX-dy*size*.65)+' '+(backY+dx*size*.65)+' L '+x+' '+y+' L '+(backX+dy*size*.65)+' '+(backY-dx*size*.65)+' Z';
  return '<g data-print-edge="'+key+'"><path d="'+d+'" fill="none" stroke="white" stroke-width="2.7"/><path d="'+d+'" fill="none" stroke="#413669" stroke-width="1.25"'+(dashed?' stroke-dasharray="3 2"':'')+'/><path d="'+head+'" fill="#413669"/></g>';
 }
 const usedStart=new Map(),usedEnd=new Map();
 function nextSlot(used,row){const slot=used.get(row)||0;used.set(row,slot+1);return slot}
 return plan.arrows.map(edge=>{
  const s=edge.start&&anchor(edge.start,true,nextSlot(usedStart,edge.start.row));
  const t=edge.end&&anchor(edge.end,false,nextSlot(usedEnd,edge.end.row));
  const key=edge.id+'-'+edge.target;
  if(s&&t){
   const dir=t.y>=s.y?1:-1,exit=s.y+dir*s.half,lane=s.y+dir*rowHeight*.43,tip=t.y-dir*t.half;
   return arrow('M '+s.x+' '+exit+' V '+lane+' H '+t.x+' V '+tip,t.x,tip,0,dir,key,edge.provisional);
  }
  if(s){
   const y=s.y-rowHeight*.42,dir=s.x<width-14?1:-1,x=s.x+dir*10;
   return arrow('M '+s.x+' '+(s.y-s.half)+' V '+y+' H '+x,x,y,dir,0,key,edge.provisional);
  }
  const y=t.y+rowHeight*.43,tip=t.y+t.half,x=t.x>14?t.x-10:t.x+10;
  return arrow('M '+x+' '+y+' H '+t.x+' V '+tip,t.x,tip,0,-1,key,edge.provisional);
 }).join('');
}

const cgPrintArrowKey='La flecha apunta a la sucesora. De/A indica el ID de origen o destino y H indica la hoja. El trazo discontinuo marca vínculos fuera del cálculo CPM.';

function printCriticalGanttPdf(showLinks=false){
 if(!isAdmin())return;
 if(!criticalMode){alert('Abre la Ruta crítica general antes de exportarla.');return}
 // Reserve room for the explanatory footer without shrinking activity text.
 const cpm=computeCriticalCPM(criticalActivities,criticalConfiguration),DAY=28,ROWS=16;
 const search=$('critical-search').value.trim().toLowerCase(),onlyIncluded=$('critical-only-included').checked,onlyCritical=$('critical-only-critical').checked;
 const visible=cpm.all.filter(n=>(!onlyIncluded||n.included)&&(!onlyCritical||n.critical)&&
 (!search||(`${n.id} ${n.t.annex||''} ${n.t.title||''} ${cgCategory(n)}`).toLowerCase().includes(search)));
 const offset=(new Date(cpm.start*CG_DAY_MS).getUTCDay()+6)%7;
 const zero=cpm.start-offset,last=cpm.last+6-(new Date(cpm.last*CG_DAY_MS).getUTCDay()+6)%7;
 const totalWeeks=Math.max(1,Math.ceil((last-zero+1)/DAY)),sheets=[];
 const localToday=new Date();
 const today=Math.round(Date.UTC(localToday.getFullYear(),localToday.getMonth(),localToday.getDate())/CG_DAY_MS);
 const percent=x=>(x*100/DAY).toFixed(5);
 const range=(a,b,first)=>{
  if(a===null||b===null||a>b)return null;
  const low=Math.max(a,first),high=Math.min(b,first+DAY-1);
  return low<=high?{left:percent(low-first),width:percent(high-low+1),continuedLeft:a<first,continuedRight:b>first+DAY-1}:null;
 };
 const dateLabel=n=>cgDateText(n);
 const summarize=n=>{
  const label=n.critical?'CRÍTICA':!n.included?'Bloqueada':n.duration===null?'Sin fechas':n.slack===null?'Por calcular':'Holgura '+cgDigits(n.slack);
  const refs=showLinks?[]:n.predecessors.map(id=>"#"+id);
  return label+' · Avance '+Math.max(0,Math.min(100,Number(n.t.progress)||0))+'%'+(refs.length?' · Dep.: '+refs.join(', '):'');
 };
 const weekNumber=n=>{const dt=new Date(n*CG_DAY_MS);return weekInfo(new Date(dt.getUTCFullYear(),dt.getUTCMonth(),dt.getUTCDate())).week};
 for(let w=0;w<totalWeeks;w++){
  const start=zero+w*DAY,end=start+DAY-1;
  const inPeriod=visible.filter(n=>{
   const a=n.included&&n.earlyStart!==null?n.earlyStart:n.start;
   const b=n.included&&n.earlyEnd!==null?n.earlyEnd:n.end;
   return (a===null||b===null||a>b)?w===0:!!range(a,b,start);
  }).sort((a,b)=>cgCompareGroups(a,b)
   ||(a.earlyStart??a.start??Infinity)-(b.earlyStart??b.start??Infinity)||a.id-b.id);
  const groups=Math.max(1,Math.ceil(inPeriod.length/ROWS));
  for(let group=0;group<groups;group++){
   sheets.push({first:start,last:end,nodes:inPeriod.slice(group*ROWS,(group+1)*ROWS),w,group,groups,periodCount:inPeriod.length});
  }
 }
 const plans=showLinks?cgPrintRelations(sheets,cpm.all):null;
 const pages=sheets.map((sheet,pageIndex)=>{
   const {first:start,last:end,nodes,w,group,groups,periodCount}=sheet;
   const plan=plans?.[pageIndex];
   const weeks=Array.from({length:4},(_,i)=>`<div class="cp-week ${i%2?'cp-light':'cp-shade'}">Sem-${esc(weekNumber(start+i*7))} <span>${dateLabel(start+i*7)} – ${dateLabel(start+i*7+6)}</span></div>`).join('');
   const dates=Array.from({length:DAY},(_,i)=>{const day=start+i,todayFlag=day===today;
    return `<div class="cp-date ${Math.floor(i/7)%2?'cp-light':'cp-shade'} ${todayFlag?'cp-date-today':''}">${dateLabel(day).slice(0,2)}</div>`;
   }).join('');
   const bg=Array.from({length:DAY},(_,i)=>`<span class="cp-cell ${Math.floor(i/7)%2?'cp-light':'cp-shade'} ${i%7===0?'cp-boundary':''}"></span>`).join('');
   const rows=nodes.map((n,row)=>{
    const a=n.included&&n.earlyStart!==null?n.earlyStart:n.start,b=n.included&&n.earlyEnd!==null?n.earlyEnd:n.end;
    const rect=range(a,b,start);
    const cls=n.critical?'cp-critical':!n.included?'cp-blocked':n.duration===null?'cp-undated':'cp-normal';
    const progress=Math.max(0,Math.min(100,Number(n.t.progress)||0));
    const rectHTML=rect?`<div class="cp-bar ${cls} ${rect.continuedLeft?'cp-carry-in':''} ${rect.continuedRight?'cp-carry-out':''}" style="left:${rect.left}%;width:${rect.width}%"><span class="cp-fill" style="width:${progress}%"></span></div>`:'';
    const note=!rect?'<span class="cp-nodate">Sin fechas válidas</span>':'';
    const refs=plan?cgPrintRefLines(plan,row):[];
    const refLines=refs.map((line,i)=>{
     const fit=line.length>23?' textLength="143" lengthAdjust="spacingAndGlyphs"':'';
     return `<text x="2" y="${refs.length===1?19:12+i*13}" font-size="10"${fit}>${esc(line)}</text>`;
    }).join('');
    const refCell=plan?`<div class="cp-refs"><svg viewBox="0 0 148 32">${refLines}</svg></div>`:'';
    return `<div class="cp-row">
     <div class="cp-label"><b>${plan?'#'+n.id+' · '+esc(cgCategory(n)):esc(cgCategory(n))+' · #'+n.id} · ${esc(n.t.annex||n.id)}</b>
       <span class="cp-name">${esc(n.t.title||'Actividad')}</span><small>${esc(summarize(n))}</small></div>
     ${refCell}<div class="cp-track"><div class="cp-grid">${bg}</div>${rectHTML}${note}</div></div>`;
   }).join('')||'<div class="cp-empty">No hay actividades en este periodo con los filtros actuales.</div>';
   const partial=groups>1?` · Grupo ${group+1} de ${groups}`:'';
   const warning=cpm.cyclic?'Advertencia: hay dependencias circulares.':cpm.provisional?'Cálculo provisional: verifica fechas y dependencias.':'Ruta crítica calculada por CPM.';
   const overlay=plan&&nodes.length?`<svg aria-label="Flechas de dependencia" class="cp-arrows" viewBox="0 0 652 ${nodes.length*28}" preserveAspectRatio="none">${cgPrintArrows(plan,sheet,652,28,8.75)}</svg>`:'';
   return `<section class="cp-sheet${plan?' cp-with-links':''}">
     <header class="cp-heading"><div><h1>DYDEM · Ruta crítica general</h1>
       <p>Gantt de todos los rubros · ${dateLabel(start)} al ${dateLabel(end)} · 4 semanas por hoja</p></div>
       <aside>${esc(warning)}<br>Bloque ${w+1} de ${totalWeeks}${partial}</aside></header>
     <div class="cp-metrics">${cpm.selected.length} actividades incluidas · ${cpm.all.length-cpm.selected.length} bloqueadas · ${cpm.criticalCount} críticas · ${cpm.links} dependencias válidas · Fin CPM: ${cpm.finish===null?'Sin calcular':dateLabel(cpm.finish)}</div>
     <div class="cp-chart"><div class="cp-header"><div class="cp-caption">${plan?'ID · RUBRO · ANEXO · ACTIVIDAD':'RUBRO · ANEXO · ACTIVIDAD · DEPENDENCIAS'}</div>${plan?'<div class="cp-caption">RELACIONES</div>':''}
       <div class="cp-calendar"><div class="cp-weeks">${weeks}</div><div class="cp-dates">${dates}</div></div></div>
       <div class="cp-rows">${rows}${overlay}</div></div>
     <footer class="cp-footer"><div class="cp-footer-top"><div class="cp-legend"><span><i class="cp-key-crit"></i> Crítica (holgura 0)</span>
       <span><i class="cp-key-normal"></i> Incluida</span>
       <span><i class="cp-key-block"></i> Bloqueada</span>
       <span><i class="cp-key-unknown"></i> Sin fechas</span></div>
       <span>${nodes.length} actividades de ${periodCount} en este periodo · Página __PAGE__ de __TOTAL__</span></div>
       <p class="cp-reading-key"><b>Duración:</b> final previsto − inicio previsto + 1. <b>Holgura:</b> margen sin retrasar el fin global calculado. <b>Crítica:</b> holgura 0; <b>no crítica:</b> holgura mayor que 0.</p>
       <p class="cp-reading-key">Días naturales, incluidos fines de semana. CPM usa fechas y dependencias, no avance real ni recursos. ${plan?cgPrintArrowKey+' /filtro indica que la actividad quedó fuera de la selección.':'Bloqueada = excluida del cálculo. Dep. = predecesoras. Avance = porcentaje de obra.'}</p></footer>
    </section>`;
 });
 const html=pages.map((html,i)=>html.replace('__PAGE__',String(i+1)).replace('__TOTAL__',String(pages.length))).join('');
 const css=`
 @page{size:A4 landscape;margin:7mm}
 *{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
 html,body{margin:0!important;padding:0!important;font-family:Arial,Helvetica,sans-serif;color:#22344e;background:#fff!important}
 .cp-sheet{width:283mm;height:196mm;overflow:hidden;position:relative;page-break-inside:avoid;break-inside:avoid;background:white}
 .cp-sheet:not(:last-child){page-break-after:always;break-after:page}
 .cp-heading{height:18mm;display:flex;justify-content:space-between;align-items:flex-start;gap:5mm}
 .cp-heading h1{font-size:15pt;margin:.5mm 0 1mm}.cp-heading p{font-size:9pt;margin:0}
 .cp-heading aside{text-align:right;font-size:8pt;max-width:100mm;color:#536781;line-height:1.55}
 .cp-metrics{height:9mm;border-bottom:.6px solid #9cacc0;font-size:8.5pt;color:#33557b;padding:2mm 0}
 .cp-chart{margin-top:6mm;border:1px solid #b2c2d5;overflow:hidden}
 .cp-header,.cp-row{display:grid;grid-template-columns:80mm minmax(0,1fr)}
 .cp-header{height:17mm;border-bottom:1px solid #7c93b0}
 .cp-caption{font-size:8.3pt;font-weight:700;background:#edf4fc;padding:5mm 2mm;border-right:1px solid #8ca0b9}
 .cp-calendar{min-width:0}.cp-weeks{height:8mm;display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
 .cp-week{font-weight:700;font-size:8pt;padding:2mm 1mm;border-right:1px solid #859bb6;white-space:nowrap}
 .cp-week span{float:right;color:#586b81;font-size:6pt}
 .cp-dates{display:grid;grid-template-columns:repeat(28,minmax(0,1fr));height:9mm}
 .cp-date{text-align:center;padding:2.2mm 0;font-size:6.7pt;border-right:.5px solid #bac8d6}
 .cp-date-today{background:#70dbad!important}
 .cp-rows{width:100%;position:relative}
 .cp-with-links .cp-header,.cp-with-links .cp-row{grid-template-columns:65mm 35mm minmax(0,1fr)}
 .cp-refs{display:flex;align-items:center;background:#f6f5fa;border-right:1px solid #acbbcd}
 .cp-refs svg{width:100%;height:100%;fill:#332951}
 .cp-arrows{position:absolute;top:0;left:100mm;width:calc(100% - 100mm);height:100%;z-index:3;pointer-events:none}
 .cp-with-links .cp-nodate{left:5mm}
 .cp-row{height:8mm;position:relative;break-inside:avoid;border-bottom:.4px solid #cbd7e3}
 .cp-label{overflow:hidden;background:#fafcff;display:flex;flex-direction:column;justify-content:center;padding:.5mm 1.2mm;border-right:1px solid #acbbcd}
 .cp-label b{font-size:7.3pt;line-height:1.12;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 .cp-label .cp-name{font-size:7.1pt;line-height:1.15;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 .cp-label small{font-size:5.8pt;color:#6d7889;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .cp-track{position:relative;overflow:hidden}.cp-grid{position:absolute;inset:0;display:grid;grid-template-columns:repeat(28,minmax(0,1fr))}
 .cp-cell{border-right:.4px solid #b3bfd0}.cp-boundary{border-left:.7px solid #879bb5}
 .cp-shade{background:#daebfc}.cp-light{background:#fff}
 .cp-bar{position:absolute;z-index:2;top:1.5mm;bottom:1.5mm;min-width:0;border-radius:1mm;border:1.1pt solid #448ac7;background:#9fccf5;overflow:hidden}
 .cp-bar.cp-critical{background:#f5a7a7;border-color:#bb2c3b}
 .cp-bar.cp-blocked{background:#d4d9df;border-color:#89929d;border-style:dashed}
 .cp-bar.cp-undated{background:#f3e5c5;border-color:#d4a851}
 .cp-carry-in{border-left:0;border-top-left-radius:0;border-bottom-left-radius:0}
 .cp-carry-out{border-right:0;border-top-right-radius:0;border-bottom-right-radius:0}
 .cp-fill{position:absolute;bottom:0;left:0;top:65%;background:rgba(30,79,127,.35)}
 .cp-critical .cp-fill{background:rgba(170,32,48,.4)}
 .cp-nodate{font-size:7pt;color:#737f8e;position:absolute;top:2.2mm;left:2mm}
 .cp-empty{padding:8mm;text-align:center;color:#65778d;font-size:9pt}
 .cp-footer{position:absolute;bottom:2mm;left:0;right:0;height:14mm;font-size:7pt;color:#52667e}
 .cp-footer-top{display:flex;justify-content:space-between;gap:4mm;align-items:center;line-height:1.25}
 .cp-footer-top>span{white-space:nowrap}.cp-legend{display:flex;gap:3mm;flex-wrap:wrap}
 .cp-reading-key{margin:1.3mm 0 0;font-size:7.2pt;line-height:1.25}
 .cp-legend span{white-space:nowrap}.cp-legend i{display:inline-block;vertical-align:middle;width:3mm;height:1.5mm;border:1px solid #7793b3;margin-right:.8mm}
 .cp-key-crit{background:#f5a7a7;border-color:#bb2c3b!important}.cp-key-normal{background:#9fccf5}
 .cp-key-block{background:#d4d9df;border-style:dashed!important}.cp-key-unknown{background:#f3e5c5}
 `;
 printWindow('DYDEM · Ruta crítica general · Gantt',html,css,true);
}

function printCriticalOverview(pageLimit,showLinks=false){
 if(!isAdmin()||!criticalMode)return;
 const result=computeCriticalCPM(criticalActivities,criticalConfiguration);
 const startOf=n=>n.earlyStart??n.start;
 const endOf=n=>n.earlyEnd??n.end;
 const items=result.all.slice().sort((a,b)=>cgCompareGroups(a,b)||
  (startOf(a)??Infinity)-(startOf(b)??Infinity)||a.id-b.id);
 if(!items.length){alert('No hay actividades para exportar.');return}
 const pages=Math.min(pageLimit,items.length);
 const first=result.start,last=result.last,days=last-first+1;
 const left=748,width=652,chartX=day=>left+(day-first)*width/days;
 const measure=document.createElement('canvas').getContext('2d');
 function label(x,y,value,size,space,bold=false){
  const str=String(value);
  measure.font=(bold?'bold ':'')+size+'px Arial';
  const fit=measure.measureText(str).width>space?` textLength="${space}" lengthAdjust="spacingAndGlyphs"`:'';
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold?'bold':'normal'}"${fit}>${esc(str)}</text>`;
 }
 const weekBands=cgWeekBands(first,last);
 const ticks=[];
 const stride=Math.max(7,Math.ceil(days/12/7)*7);
 const monday=first+(8-new Date(first*CG_DAY_MS).getUTCDay())%7;
 for(let day=monday;day<=last;day+=stride)ticks.push(day);
 const titleX=224;
 const rowsPerPage=Math.ceil(items.length/pages);
 const rowHeight=Math.min(29,810/rowsPerPage),font=Math.min(14,rowHeight*.72);
 const pageRows=Array.from({length:pages},(_,i)=>{
  const begin=Math.floor(i*items.length/pages),end=Math.floor((i+1)*items.length/pages);
  return {begin,end,first,last,nodes:items.slice(begin,end)};
 });
 const plans=showLinks?cgPrintRelations(pageRows,result.all):null;
 const sheets=pageRows.map((page,i)=>{
  const {begin,end,nodes:rows}=page,plan=plans?.[i];
  const height=42+rows.length*rowHeight;
  const weekHeader=weekBands.map((w,index)=>{
   const x=chartX(w.start),span=chartX(w.end+1)-x;
   const caption=span>=48?'Sem. '+w.week:'S'+w.week;
   return `<rect x="${x}" y="0" width="${span}" height="15" fill="${index%2?'#f1f5f9':'#deebf7'}"/>`+
    label(x+Math.min(2,span*.08),12,caption,11,span*.88,true);
  }).join('');
  const grid=ticks.map(d=>`<line x1="${chartX(d)}" x2="${chartX(d)}" y1="25" y2="${height}" stroke="#cad5e1"/>`+
   (chartX(d)<1364?label(chartX(d)+2,30,cgDateText(d),12,40):'')).join('');
  const body=rows.map((n,j)=>{
   const y=36+j*rowHeight,baseline=y+rowHeight*.72;
   const a=startOf(n),b=endOf(n),valid=a!==null&&b!==null&&b>=a;
   const color=!n.included?'#718096':n.critical?'#ab2639':'#357cb4';
   const bar=valid?`<rect x="${chartX(a)}" y="${y+rowHeight*.25}" width="${width*(b-a+1)/days}" height="${rowHeight*.50}" fill="${color}"/>`:label(left+(plan?13:5),baseline,'Sin fechas válidas',font,width);
   const refs=plan?cgPrintRefLines(plan,j):[];
   const relations=plan?refs.map((line,k)=>{
    const two=refs.length>1;
    return label(598,two?y+rowHeight*(.41+k*.48):baseline,line,two?Math.min(font,rowHeight*.43):font,144);
   }).join(''):label(598,baseline,n.predecessors.join(', ')||'—',font,144);
   const boundary=(j===0||cgCategory(rows[j-1])!==cgCategory(n));
   return `<g data-activity="${n.id}">${boundary?`<line x1="0" x2="1400" y1="${y}" y2="${y}" stroke="#587593" stroke-width="1.5"/>`:'' }<line x1="0" x2="1400" y1="${y+rowHeight}" y2="${y+rowHeight}" stroke="#dce3e9"/>`+
    label(1,baseline,n.id,font,32)+label(36,baseline,cgCategory(n),font,183)+
    label(titleX,baseline,n.t.title||'Actividad',font,591-titleX)+relations+bar+'</g>';
  }).join('');
  const arrows=plan?`<g aria-label="Flechas de dependencia" transform="translate(${left} 36)">${cgPrintArrows(plan,page,width,rowHeight,rowHeight*.25)}</g>`:'';
  return `<section><header><h1>DYDEM · Ruta crítica general</h1><b>Hoja ${i+1} de ${pages}</b></header>
   <p>${cgISO(first)} – ${cgISO(last)} · Actividades ${begin+1} a ${end} de ${items.length} · ${result.cyclic?'Dependencias circulares':result.provisional?'Cálculo provisional':'Fechas calculadas por CPM'}</p>
   <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 855" preserveAspectRatio="xMinYMin meet">
   ${label(1,17,'ID',13,32,true)}${label(36,17,'Rubro',13,183,true)}${label(titleX,17,'Actividad',13,591-titleX,true)}${label(598,17,plan?'Relaciones (ID/hoja)':'Predecesoras (ID)',13,145,true)}${weekHeader}${grid}${body}${arrows}</svg>
   <footer><b style="color:#ab2639">■ Crítica</b>　<b style="color:#357cb4">■ Incluida</b>　<b style="color:#718096">■ Bloqueada</b>　·　${plan?cgPrintArrowKey:'Las predecesoras se identifican por su ID en cualquier hoja.'}</footer></section>`;
 }).join('');
 printWindow('DYDEM · Gantt completo',sheets,`@page{size:A4 landscape;margin:7mm}
 *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 body{margin:0;font-family:Arial,sans-serif}section{height:195mm;display:flex;flex-direction:column;break-inside:avoid}
 section+section{break-before:page;page-break-before:always}header{display:flex;justify-content:space-between;align-items:center}
 h1{font-size:14pt;margin:0}p,footer{font-size:8pt;margin:1.5mm 0}svg{width:100%;height:173mm;display:block}footer{margin-top:auto}`,true);
}
$('critical-print').onclick=()=>{
 const pages=Number($('critical-print-format')?.value);
 const showLinks=$('critical-print-links').checked;
 if([2,3,4].includes(pages))printCriticalOverview(pages,showLinks);
 else printCriticalGanttPdf(showLinks);
};
$('critical-legend').innerHTML=criticalLegendHTML();
