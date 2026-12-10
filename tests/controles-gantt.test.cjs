const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const app=path.resolve(__dirname,'..');
const focus=require('../dydem-activity-focus.js');
const day=s=>focus.validDate(s)?Date.parse(s+'T00:00:00Z')/86400000:null;
const iso=d=>new Date(d*86400000).toISOString().slice(0,10);
const after=d=>iso(day(focus.todayISO())+d);

function install(ctx,file,start,end){
 const src=fs.readFileSync(path.join(app,file),'utf8');
 if(!start){vm.runInContext(src,ctx);return}
 const from=src.indexOf(start),to=src.indexOf(end,from);
 assert(from>=0&&to>from);
 vm.runInContext(src.slice(from,to),ctx);
}

test('Los controladores coinciden con la barra activa en el Gantt y en el cronograma',()=>{
 const rows=[[-15,-10],[-9,-3],[-29,-20],[-30,-22],[-90,-90]].map(([a,b],i)=>({
  id:i+1,data:{id:i+1,title:'Actividad '+(i+1),annex:'A'+(i+1),start:after(a),end:after(b),steps:[],progress:0}
 }));
 rows[1].data.after=1;
 Object.assign(rows[2].data,{after:2,revisedEnd:after(0),proposalStarts:[after(-2)]});
 Object.assign(rows[3].data,{revisedEnd:after(9),proposalStarts:[after(6)]});

 // An actual finish was recorded on this one-day plan while the work stage was still open.
 Object.assign(rows[4].data,{after:1,workCompletedDate:after(-90)});
 const elements=new Map(),empty=()=>'';
 function $(id){
  if(!elements.has(id))elements.set(id,{dataset:{},classList:{contains:()=>false},addEventListener(){}});
  return elements.get(id);
 }
 const c=vm.createContext({
  $,document:{getElementById:$,addEventListener(){}},window:{addEventListener(){}},
  isAdmin:()=>true,canEditStep:()=>true,criticalMode:true,criticalActivities:rows,criticalConfiguration:new Map(),
  criticalDisplayDate:'',ganttFreeDates:false,criticalSelectedId:null,criticalLinkObserver:null,isolatedChain:null,activityFocus:focus,
  cgDateDay:day,cgISO:iso,cgDigits:String,CG_DAY_MS:86400000,esc:String,cgWorkState:()=>({label:'Pendiente'}),
  cgWorkDot:empty,workCategories:['HVAC'],cgCategory:()=>'HVAC',cgVisibleActivities:r=>r.all,
  ganttNodes:{order:()=>0,ports:empty,redraw(){}},cgPlanningSpans:()=>[],cgPlanningSummary:empty,
  cgRelationPaths(){},cgLayerHTML:empty,proposalMarkers:empty,proposalBandHTML:empty,activityRef:t=>t.title,
  diagramZoom:{layout:()=>({unit:25,total:128,level:100}),header:empty,attrs:empty,columnHeader:empty},
  shortDate:String,calendarItems:()=>rows.map(r=>r.data),scheduleIssue:empty,
  weekInfo:()=>({start:after(-3),end:after(4)}),needsMyApproval:()=>false,status:empty,isBuilt:()=>false,
  statusDot:empty,planTimelineLayers:empty,commitmentText:empty
 });
 install(c,'dydem-critical.js','function cgCompareGroups(','function cgWeekBands(');
 install(c,'dydem-orden.js');
 install(c,'dydem-obraplan.js');
 install(c,'dydem-date-resize.js');
 install(c,'dydem-critical.js','function cgLatestPeriod(','function cgPrintBarHeight(');
 install(c,'dydem-critical.js','function renderCriticalGantt(', "$('critical-today')");
 install(c,'dydem.js','function timelineData(','function statusDot(');
 install(c,'dydem.js','function calendarPeriods(','// One transient selection');
 c.computeCriticalCPM=c.computeObraSchedule;
 c.displayedCriticalPlan=c.computeObraSchedule(rows,c.criticalConfiguration);
 c.allPlanNodes=()=>c.displayedCriticalPlan;
 c.renderDateSelection=()=>{};

 for(const id of [2,3,4,5]){
  c.criticalSelectedId=id;
  c.renderCriticalGantt(true);
  const row=$('critical-gantt').innerHTML.split('data-critical-row="'+id+'"')[1].split('class="critical-activity-row')[0];
  const grips=row.match(/class="date-resize-range ([^"]+)"[^>]+style="([^"]+)"/);
  const bar=row.match(/class="critical-bar [^"]*"[^>]*?style="([^"]+)"/);
  assert(grips&&bar);
  assert.equal(grips[1],id===4?'revised-grips':'forecast-grips');
  assert.equal(grips[2],bar[1]);
  assert.equal((row.match(/class="date-grip /g)||[]).length,2);

  vm.runInContext('timelineDateSelection='+id,c);
  const track=c.timelineHTML().split('data-timeline-activity="'+id+'"')[1].split('<div class="planning-line">')[0];
  const card=track.match(/class="tl-project-card [^"]*" style="([^"]+)"/);
  const handles=track.match(/class="date-resize-range [^"]*"[^>]*style="([^"]+)"/);
  assert(card&&handles);
  assert.equal(handles[1],card[1]);
 }

 const open=rows[4].data,due=focus.deadline(open);
 assert.equal(due.actual,open.workCompletedDate);
 assert.equal(due.canAppend,false);
 const interval=c.diagramDateInterval('critical-gantt',open,due);
 const end=iso(day(interval.end)+2);
 const fields=c.diagramEditFields({record:rows[4],due,edge:'end',interval,host:{id:'critical-gantt'}},end);
 assert.deepEqual({...fields},{start:interval.start,end});
 assert.equal(focus.deadline({...open,...fields}).actual,open.workCompletedDate);
 for(const closed of [{progress:100},{steps:[false,false,false,true]},{steps:[false,false,false,false,false,false,true]}]){
  assert.equal(c.dateResizeAllowed({...open,...closed},due),false);
 }
 c.canEditStep=()=>false;
 assert.equal(c.dateResizeAllowed(open,due),false);
});
