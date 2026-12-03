// One time scale for screen diagrams. A day always occupies the same width in its chart.
const diagramZoom=(()=>{
 const dayMs=86400000,months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
 const weekdays=['lun','mar','mié','jue','vie','sáb','dom'];
 const charts=new Map();
 function layout(id,first,days){
  const chart=charts.get(id),host=chart.host;
  const key='dydem-zoom-v1:'+String(currentAccount?.id||'local')+':'+id;
  if(chart.key!==key){
   const stored=storeGet(key),value=stored===null?50:Number(stored);
   chart.level=Number.isInteger(value)&&value>=0&&value<=100?value:50;chart.key=key;
  }
  const level=chart.level,k=level/100,width=host.clientWidth||chart.width||Math.max(240,window.innerWidth-48);
  const small=width<660,gantt=id==='critical-gantt';
  const pin=Math.round(small?55+k*48:gantt?146+k*201:112+k*84);
  const available=Math.max(64,width-pin);
  const fit=Math.min(3,available/days),base=30;
  const wanted=level<=50?fit+(base-fit)*(level/50)**1.7:base*4**((level-50)/50);
  const total=Math.max(days,Math.floor(available/wanted/7)*7);
  const unit=Math.max(wanted,available/total);
  const row=Math.round((gantt?32:29)+k*(gantt?55:49));
  const scale={first,total,unit,pin,row,level,overview:unit<17};
  chart.scale=scale;
  chart.slider.value=String(level);
  const count=Math.max(1,Math.min(total,Math.floor(available/unit+1e-6)));
  const description=level===0?'Todo el periodo':count+(count===1?' día en pantalla':' días en pantalla');
  chart.output.textContent=description;chart.slider.setAttribute('aria-valuetext',description);
  chart.minus.disabled=level===0;chart.plus.disabled=level===100;
  return scale;
 }
 function header(scale,today){
  const {first,total,unit}=scale,end=first+total;
  function bands(kind){
   const pieces=[];
   for(let day=first;day<end;){
    const date=new Date(day*dayMs),y=date.getUTCFullYear(),m=date.getUTCMonth(),n=date.getUTCDate();
    let next=day+1,label='',description='',style='';
    if(kind==='day'){
     label=(unit>=36?weekdays[(date.getUTCDay()+6)%7]+' ':'')+String(n).padStart(2,'0')+(unit>=72?' '+months[m]:'');
     description=date.toISOString().slice(0,10);
     style=day===today?' today':!planIsWorkDay(day)?' closed':'';
    }else if(kind==='week'){
     const w=weekInfo(new Date(y,m,n));next=day+7;
     label=unit>=17?'Semana '+w.week+' · '+weekMonthLabel(day):'S'+w.week;
     description='Semana '+w.week+' de '+w.year;
    }else if(kind==='month'){
     next=Date.UTC(y,m+1,1)/dayMs;label=months[m]+(unit>=4?' '+y:'');
     description=months[m]+' '+y;
    }else if(kind==='quarter'){
     const quarter=Math.floor(m/3);
     next=Date.UTC(y,(quarter+1)*3,1)/dayMs;label='T'+(quarter+1);
     description='Trimestre '+(quarter+1)+' de '+y;
    }else{
     const stride=kind==='years'?Math.max(1,Math.ceil(50/(365*unit))):1;
     next=Date.UTC(y+stride-y%stride,0,1)/dayMs;
     label=String(y);description=label;
    }
    const pixels=(Math.min(end,next)-day)*unit;
    const caption=pixels>=((kind==='day')?13:kind==='week'?20:24)?label:'';
    pieces.push('<span class="zoom-band'+style+'" style="width:'+pixels+'px" title="'+description+'">'+caption+'</span>');
    day=next;
   }
   return '<div class="zoom-band-row">'+pieces.join('')+'</div>';
  }
  if(unit>=17)return bands('week')+bands('day');
  if(unit>=4)return bands('month')+bands('week');
  if(unit>=1)return bands('year')+bands('month');
  return unit>=.32?bands('year')+bands('quarter'):bands('years');
 }
 function attrs(s){
  return 'data-zoom-density="'+(s.overview?'overview':s.level>=72?'detail':'normal')+'" style="--zoom-pin:'+s.pin+'px;--zoom-day:'+s.unit+'px;--zoom-row:'+s.row+'px;--zoom-rail:'+s.total*s.unit+'px"';
 }
 function redraw(chart){
  const host=chart.host,old=chart.scale;
  if(!host.clientWidth||!currentAccount||!old)return;
  const isGantt=host.id==='critical-gantt';
  if(isGantt&&!criticalMode)return;
  const viewport=host.getBoundingClientRect(),usable=host.clientWidth-old.pin;
  const selected=isGantt?host.querySelector('.selected .critical-bar'):host.querySelector('[data-date-selected] .tl-project-card');
  let fraction=.5;
  if(selected){
   const box=selected.getBoundingClientRect(),center=box.left+box.width/2;
   if(center>viewport.left+old.pin&&center<viewport.left+host.clientWidth)fraction=(center-viewport.left-old.pin)/usable;
  }
  const day=old.first+(host.scrollLeft+fraction*usable)/old.unit;
  const header=host.querySelector('.critical-header,.planning-header');
  const top=viewport.top+(header?.offsetHeight||0);
  const anchor=Array.from(host.querySelectorAll('[data-critical-row],[data-timeline-activity]')).find(el=>el.getBoundingClientRect().bottom>top);
  const rowId=anchor&&(anchor.dataset.criticalRow||anchor.dataset.timelineActivity);
  const offset=anchor?anchor.getBoundingClientRect().top-top:0;
  if(activeDateResize?.host===host)finishDateResize(false);
  if(isGantt)renderCriticalGantt(true);
  else {host.innerHTML=timelineHTML();showSelectedActivity()}
  const next=chart.scale;
  host.scrollLeft=(day-next.first)*next.unit-fraction*(host.clientWidth-next.pin);
  if(rowId){
   const row=host.querySelector('['+(isGantt?'data-critical-row':'data-timeline-activity')+'="'+rowId+'"]');
   const head=host.querySelector('.critical-header,.planning-header');
   if(row)host.scrollTop+=row.getBoundingClientRect().top-viewport.top-(head?.offsetHeight||0)-offset;
  }
 }
 function schedule(chart){
  if(chart.frame)return;
  chart.frame=requestAnimationFrame(()=>{chart.frame=0;redraw(chart)});
 }
 for(const controls of document.querySelectorAll('[data-zoom-controls]')){
  const id=controls.dataset.zoomControls,host=document.getElementById(id);
  controls.innerHTML='<span>Zoom</span><button type="button" aria-label="Alejar" title="Alejar">−</button><input type="range" min="0" max="100" step="1" value="50" aria-label="Zoom del '+(id==='timeline'?'cronograma':'Gantt')+'"><button type="button" aria-label="Acercar" title="Acercar">+</button><button type="button" class="zoom-fit">Ver todo</button><output></output>';
  const [minus,plus,fit]=controls.querySelectorAll('button'),slider=controls.querySelector('input');
  const chart={host,slider,minus,plus,output:controls.querySelector('output'),level:50,width:0};
  charts.set(id,chart);
  function change(value){
   chart.level=Math.min(100,Math.max(0,value));slider.value=chart.level;
   if(chart.key)storeSet(chart.key,String(chart.level));schedule(chart);
  }
  minus.onclick=()=>change(chart.level-10);plus.onclick=()=>change(chart.level+10);fit.onclick=()=>change(0);
  slider.oninput=()=>change(slider.valueAsNumber);
  if(typeof ResizeObserver!=='undefined'){
   new ResizeObserver(()=>{
    if(host.clientWidth&&host.clientWidth!==chart.width){chart.width=host.clientWidth;schedule(chart)}
   }).observe(host);
  }
 }
 return {layout,header,attrs};
})();
