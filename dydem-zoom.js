// One time scale for screen diagrams. A day always occupies the same width in its chart.
const diagramZoom=(()=>{
 const dayMs=86400000,months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
 const weekdays=['lun','mar','mié','jue','vie','sáb','dom'];
 const initials='LMXJVSD',dayNames=['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
 const minDayWidth=7,minNumberWidth=10;
 const charts=new Map();
 const minPin=60;
 function maxPin(width){return Math.max(minPin,Math.min(820,Math.round(width*.78),width-110))}
 function limitPin(value,width){return Math.max(minPin,Math.min(maxPin(width),Math.round(value)))}
 function layout(id,first,days){
  const chart=charts.get(id),host=chart.host;
  const key='dydem-zoom-v1:'+String(currentAccount?.id||'local')+':'+id;
  if(chart.key!==key){
   const stored=storeGet(key),value=stored===null?50:Number(stored);
   chart.level=Number.isInteger(value)&&value>=0&&value<=100?value:50;chart.key=key;
   const saved=Number(storeGet(key+':column'));
   chart.pin=Number.isFinite(saved)&&saved>=minPin?saved:null;
  }
  const level=chart.level,k=level/100,width=host.clientWidth||chart.width||Math.max(240,window.innerWidth-48);
  const small=width<660,gantt=id==='critical-gantt';
  const autoPin=Math.round(small?(gantt?120:94)+k*32:gantt?146+k*201:112+k*84);
  const pin=gantt?limitPin(chart.pin??autoPin,width):autoPin;
  const available=Math.max(64,width-pin);
  const fitUnit=available/days;
  const fit=gantt?fitUnit:Math.min(3,fitUnit);
  const base=gantt?Math.max(30,fit*2):30;
  const wanted=level<=50?fit+(base-fit)*(level/50)**1.7:base*4**((level-50)/50);
  // In the Gantt the schedule sets the bounds. Fit the width by scaling its days.
  const total=gantt?days:Math.max(days,Math.floor(available/wanted/7)*7);
  const unit=Math.max(wanted,available/total);
  const row=Math.round((gantt?32:29)+k*(gantt?55:49));
  const scale={first,total,unit,pin,row,level,manualPin:gantt&&chart.pin!==null,maxPin:maxPin(width),overview:unit<17};
  chart.scale=scale;
  chart.slider.value=String(level);
  const count=Math.max(1,Math.min(total,Math.floor(available/unit+1e-6)));
  const description=level===0?'Todo el periodo':count+(count===1?' día en pantalla':' días en pantalla');
  chart.output.textContent=description;chart.slider.setAttribute('aria-valuetext',description);
  chart.minus.disabled=level===0;chart.plus.disabled=level===100;
  return scale;
 }
 function compactDay(date,showNumber=true){
  const i=(date.getUTCDay()+6)%7,number=String(date.getUTCDate()).padStart(2,'0');
  const name=dayNames[i]+' '+number+' '+months[date.getUTCMonth()]+' '+date.getUTCFullYear();
  const top=showNumber?'<span>'+number+'</span>':'';
  return '<time class="zoom-date" datetime="'+date.toISOString().slice(0,10)+'" aria-label="'+name+'" title="'+name+'">'+top+'<b>'+initials[i]+'</b></time>';
 }
 function header(scale,today){
  const {first,total,unit}=scale,end=first+total;
  function bands(kind){
   const pieces=[];
   for(let day=first;day<end;){
    const date=new Date(day*dayMs),y=date.getUTCFullYear(),m=date.getUTCMonth(),n=date.getUTCDate();
    let next=day+1,label='',description='',style='';
    if(kind==='day'){
     if(unit<44){
      label=compactDay(date,unit>=minNumberWidth);
      style=' zoom-stacked'+(unit<12?' zoom-slim':unit<16?' zoom-small':'');
     }else{
      label=weekdays[(date.getUTCDay()+6)%7]+' '+String(n).padStart(2,'0')+(unit>=80?' '+months[m]:'');
      description=date.toISOString().slice(0,10);
     }
     style+=day===today?' today':!planIsWorkDay(day)?' closed':'';
    }else if(kind==='week'){
     const w=weekInfo(new Date(y,m,n));next=day+7;
     label='S'+w.week;
     if(unit>=17){
      const crossesYear=new Date((day+6)*dayMs).getUTCFullYear()!==y;
      if(unit>=(crossesYear?32:26))label='Semana '+w.week;
      label+=' · '+(crossesYear&&unit<24?'dic–ene':weekMonthLabel(day));
     }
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
    const caption=pixels>=(kind==='day'?minDayWidth:kind==='week'?20:24)?label:'';
    const title=description?' title="'+description+'"':'';
    pieces.push('<span class="zoom-band'+style+'" style="width:'+pixels+'px"'+title+'>'+caption+'</span>');
    day=next;
   }
   return '<div class="zoom-band-row">'+pieces.join('')+'</div>';
  }
  if(unit>=17)return bands('week')+bands('day');
  if(unit>=minDayWidth)return bands('month')+bands('week')+bands('day');
  if(unit>=4)return bands('month')+bands('week');
  if(unit>=1)return bands('year')+bands('month');
  return unit>=.32?bands('year')+bands('quarter'):bands('years');
 }
 // When individual dates no longer fit, magnify the week without rescaling the chart.
 function weekPreview(chart){
  const host=chart.host;
  let preview,timer;
  function hide(){
   if(preview){preview.remove();preview=null}
   clearTimeout(timer);
  }
  function inspect(event){
   const s=chart.scale;
   if(!s||s.unit>=minNumberWidth)return;
   const header=event.target.closest('.zoom-header,.tl-head-ref');
   if(!header){if(preview)hide();return}
   const frame=header.getBoundingClientRect(),viewport=host.getBoundingClientRect();
   const x=event.clientX-frame.left;
   const day=s.first+Math.max(0,Math.min(s.total-1,Math.floor(x/s.unit)));
   if(preview?.isConnected&&preview.dataset.day===String(day)&&event.pointerType!=='touch')return;
   hide();
   const monday=day-(new Date(day*dayMs).getUTCDay()+6)%7;
   preview=document.createElement('div');
   preview.className='zoom-week-preview';preview.dataset.day=day;
   const dates=Array.from({length:7},(_,i)=>new Date((monday+i)*dayMs));
   preview.innerHTML='<strong>'+weekMonthLabel(monday)+'</strong>'+dates.map(date=>compactDay(date)).join('');
   preview.children[1+day-monday].classList.add('zoom-pointed');
   header.append(preview);
   const left=Math.max(0,viewport.left+host.clientLeft+s.pin-frame.left);
   const right=Math.min(frame.width,viewport.left+host.clientLeft+host.clientWidth-frame.left);
   preview.style.width=Math.min(168,right-left)+'px';
   preview.style.left=Math.max(left,Math.min(x-preview.offsetWidth/2,right-preview.offsetWidth))+'px';
   if(event.pointerType==='touch')timer=setTimeout(hide,3000);
  }
  host.addEventListener('pointermove',event=>{if(event.pointerType!=='touch'&&!event.buttons)inspect(event)});
  host.addEventListener('pointerdown',event=>{if(event.pointerType==='touch')inspect(event);else hide()});
  host.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch')hide()});
  host.addEventListener('scroll',hide,{passive:true});
 }
 function attrs(s){
  return (s.manualPin?'data-column="'+(s.pin<=100?'narrow':s.pin>=158?'wide':'middle')+'" ':'')+'data-zoom-density="'+(s.overview?'overview':s.level>=72?'detail':'normal')+'" style="--zoom-pin:'+s.pin+'px;--zoom-day:'+s.unit+'px;--zoom-row:'+s.row+'px;--zoom-rail:'+s.total*s.unit+'px"';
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
  weekPreview(chart);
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
 function columnHeader(s){
  return '<button type="button" class="cg-column-toggle" data-column-toggle aria-label="'+(s.pin<=minPin?'Ampliar':'Minimizar')+' columna de actividades" title="'+(s.pin<=minPin?'Ampliar':'Minimizar')+' columna">'+(s.pin<=minPin?'›':'‹')+'</button>'+
   '<span class="cg-divider" tabindex="0" role="separator" aria-label="Ancho de la columna de actividades" aria-orientation="vertical" aria-valuemin="'+minPin+'" aria-valuemax="'+s.maxPin+'" aria-valuenow="'+s.pin+'" title="Arrastra para ajustar el ancho. Doble clic para volver al ancho automático."></span>';
 }
 const gantt=charts.get('critical-gantt');
 if(gantt){
  const host=gantt.host;let drag=null;
  function setPin(value,focus){
   gantt.pin=value;if(gantt.key)storeSet(gantt.key+':column',value??'auto');
   redraw(gantt);if(focus)host.querySelector(focus)?.focus({preventScroll:true});
  }
  function finish(e,cancel=false){
   if(!drag||e.pointerId!==drag.pointer)return;
   const d=drag;drag=null;
   const handle=host.querySelector('.cg-divider');
   if(handle?.hasPointerCapture(d.pointer))handle.releasePointerCapture(d.pointer);
   if(d.moved)setPin(cancel?d.old:d.width,'.cg-divider');
  }
  host.addEventListener('pointerdown',e=>{
   const handle=e.target.closest('.cg-divider');if(!handle||e.button!==0||!e.isPrimary)return;
   e.preventDefault();handle.focus({preventScroll:true});
   drag={pointer:e.pointerId,x:e.clientX,start:gantt.scale.pin,width:gantt.scale.pin,old:gantt.pin,moved:false};
   try{handle.setPointerCapture(e.pointerId)}catch{}
  });
  host.addEventListener('pointermove',e=>{
   if(!drag||drag.pointer!==e.pointerId)return;
   const delta=e.clientX-drag.x;if(Math.abs(delta)<2&&!drag.moved)return;
   drag.moved=true;drag.width=limitPin(drag.start+delta,host.clientWidth);
   const chart=host.querySelector('.critical-chart');if(!chart)return;
   chart.style.setProperty('--zoom-pin',drag.width+'px');
   host.querySelector('.cg-divider')?.setAttribute('aria-valuenow',String(drag.width));
  });
  host.addEventListener('pointerup',e=>finish(e));
  for(const type of ['pointercancel','lostpointercapture'])host.addEventListener(type,e=>finish(e,true));
  host.addEventListener('dblclick',e=>{if(e.target.closest('.cg-divider'))setPin(null,'.cg-divider')});
  host.addEventListener('keydown',e=>{
   if(!e.target.closest('.cg-divider'))return;
   const pin=gantt.scale.pin,step=e.shiftKey?56:16;
   const value={ArrowLeft:pin-step,ArrowRight:pin+step,Home:minPin,End:maxPin(host.clientWidth),Enter:null}[e.key];
   if(value===undefined)return;e.preventDefault();setPin(value===null?null:limitPin(value,host.clientWidth),'.cg-divider');
  });
  host.addEventListener('click',e=>{
   if(!e.target.closest('[data-column-toggle]'))return;
   if(gantt.scale.pin<=minPin){
    const previous=Number(storeGet(gantt.key+':expanded-column'));
    setPin(limitPin(Number.isFinite(previous)&&previous>minPin?previous:280,host.clientWidth),'[data-column-toggle]');
   }else{
    storeSet(gantt.key+':expanded-column',String(gantt.scale.pin));
    setPin(minPin,'[data-column-toggle]');
   }
  });
 }
 return {layout,header,attrs,columnHeader};
})();
