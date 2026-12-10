const test=require('node:test');
const assert=require('node:assert/strict');
const focus=require('../dydem-activity-focus.js');
const activity=patch=>({id:1,annex:'43_5',title:'Instalación eléctrica',progress:0,end:'2026-11-16',steps:[true,true,true,false,false,false,false],...patch});

test('a task due today is not overdue; unfinished past work is overdue',()=>{
 assert.equal(focus.overdue(activity({}), '2026-11-17'),true);
 assert.equal(focus.overdue(activity({end:'2026-11-17'}), '2026-11-17'),false);
 assert.equal(focus.overdue(activity({end:'2026-11-18'}), '2026-11-17'),false);
});
test('physical completion with pending documentation is closure, never overdue',()=>{
 const t=activity({progress:100});
 assert.equal(focus.closure(t),true);
 assert.equal(focus.overdue(t,'2026-11-17'),false);
 const complete=activity({progress:100,steps:Array(7).fill(true)});
 assert.equal(focus.closure(complete),false);
 assert.equal(focus.overdue(complete,'2026-11-17'),false);
 assert.equal(focus.matchesFilter(complete,'approval',{pendingApproval:true}),false);
});
test('a recorded completed work stage also prevents a misleading delay warning',()=>{
 const t=activity({steps:[true,true,true,true,false,false,false]});
 assert.equal(focus.closure(t),true);
 assert.equal(focus.overdue(t,'2026-11-17'),false);
 assert.equal(focus.stage(t),4);
});
test('missing or invalid end dates are not classified as delays',()=>{
 for(const end of ['',null,'2026-02-30','2026-13-01','2026-1-5'])assert.equal(focus.overdue(activity({end}),'2026-11-17'),false);
 assert.equal(focus.validDate('2028-02-29'),true);
 assert.equal(focus.validDate('2026-02-29'),false);
});
test('today follows Mexico City across the UTC midnight boundary',()=>{
 assert.equal(focus.todayISO(new Date('2026-11-17T03:30:00Z')),'2026-11-16');
 assert.equal(focus.todayISO(new Date('2026-11-17T06:30:00Z')),'2026-11-17');
});
test('search matches the annex, number and accented title without requiring accents',()=>{
 const t=activity({});
 assert.equal(focus.matchesSearch(t,'43_5'),true);
 assert.equal(focus.matchesSearch(t,'  electrica  '),true);
 assert.equal(focus.matchesSearch(t,'1'),true);
 assert.equal(focus.matchesSearch(t,'fontanería'),false);
});
test('approval filter uses the existing readiness/assignment decision, not the global role',()=>{
 const t=activity({});
 assert.equal(focus.matchesFilter(t,'approval',{pendingApproval:true}),true);
 assert.equal(focus.matchesFilter(t,'approval',{pendingApproval:false}),false);
 assert.equal(focus.matchesFilter(t,'all',{pendingApproval:false}),true);
});
test('filters and summaries do not alter stored workflow data',()=>{
 const t=activity({progress:100}),before=JSON.stringify(t);
 for(const filter of Object.keys(focus.filters))focus.matchesFilter(t,filter,{today:'2026-11-17',pendingApproval:true});
 focus.stage(t);focus.matchesSearch(t,'electrica');
 assert.equal(JSON.stringify(t),before);
});
test('una propuesta puede comenzar y terminar hoy, y vence al día siguiente en México',()=>{
 const today=focus.todayISO();
 const offset=days=>new Date(Date.parse(today+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
 const yesterday=offset(-1),tomorrow=offset(1);
 assert.equal(focus.firstProposalDate(),today);
 assert.equal(focus.validatePeriod({start:today,date:today}),'');
 assert.equal(focus.validatePeriod({start:today,date:tomorrow}),'');
 assert.match(focus.validatePeriod({start:yesterday,date:today}),/inicio/);
 assert.match(focus.validatePeriod({start:today,date:yesterday}),/fin/);
 assert.match(focus.validatePeriod({start:tomorrow,date:today}),/igual o posterior al inicio/);
 const historical={start:offset(-3),date:yesterday};
 assert.equal(focus.validatePeriod(historical,historical),'');
 const t=activity({start:offset(-5),end:offset(-4),...focus.historyFields([historical,{start:today,date:today}])});
 assert.equal(focus.deadline(t,today).canAppend,false);
 assert.equal(focus.deadline(t,tomorrow).canAppend,true);
 assert.equal(focus.deadline(t,today).proposals[0].date,yesterday);
});

test('La barra intercala propuestas y retrasos, sin duplicar días ni modificar el historial',()=>{
 const p=(number,startDay,day)=>({number,startDay,day});
 const segments=(periods,until)=>focus.proposalSegments(periods,until).map(s=>[s.kind,s.start,s.end]);
 assert.deepEqual(segments([p(1,1,4),p(2,7,9),p(3,11,13)],22),[
  ['original',1,4],['delay',5,6],['previous',7,9],['delay',10,10],['current',11,13],['delay',14,22]]);
 assert.deepEqual(segments([p(1,1,4),p(2,5,5)],8),[['original',1,4],['current',5,5],['delay',6,8]]);
 const history=[p(1,1,4),p(2,6,10),p(3,8,9)];
 assert.deepEqual(segments(history,30),[['original',1,4],['delay',5,5],['previous',6,7],['current',8,9],['delay',10,30]]);
 assert.equal(history[1].day,10);
 assert.deepEqual(segments([p(1,1,4),p(2,null,12)],7),[['original',1,4],['delay',5,7],['current',12,12]]);
 assert.deepEqual(segments([p(1,1,4),p(2,12,15)],7),[['original',1,4],['delay',5,7],['current',12,15]]);
});

test('Una propuesta libre anterior a la original conserva ambos intervalos y el retraso',()=>{
 const periods=[{number:1,startDay:10,day:15},{number:2,startDay:2,day:5,free:true}];
 const segments=focus.proposalSegments(periods,20);
 assert.deepEqual(segments.map(({kind,start,end})=>[kind,start,end]),[['current',2,5],['original',10,15],['delay',16,20]]);
});

test('El mismo anexo admite búsqueda corta y completa y distingue años al mostrarlos juntos',()=>{
 const api=require('../dydem-activity-focus.js');
 const a={id:10,annex:'2026-47-004',title:'Cortes'},b={...a,id:11,annex:'2027-47-004'};
 assert.equal(api.shortAnnex(a),'S47-04');
 assert(api.mixedYears([a,b]));assert.equal(api.shortAnnex(b,true),'2027 · S47-04');
 for(const query of ['s47-04','2026-47-004','Cortes'])assert(api.matchesSearch(a,query));
 assert(!api.matchesSearch(b,'2026-47-004'));assert.equal(api.shortAnnex({...a,annex:'47_4'}),'47_4');
});

test('el buscador prioriza título y anexo exactos y admite palabras parciales, acentos y erratas',()=>{
 const ducts={id:65,annex:'2026-47-004',title:'Ductería',workCategory:'Instalaciones'};
 const supports={...ducts,id:80,annex:'2026-47-014',title:'Soportes de ductería'};
 assert(focus.searchMatcher('ducteria')(ducts)<focus.searchMatcher('ducteria')(supports));
 assert.equal(focus.searchMatcher('duct sop')(supports),3);
 assert.equal(focus.searchMatcher('ductreia')(ducts),4);
 for(const q of ['S47-04','47_4','s47-4','2026–47–004','#65'])
  assert.equal(focus.searchMatcher(q)(ducts),0);
 for(const q of ['#80','2025-47-004','s47-14','fontanería'])
  assert.equal(focus.searchMatcher(q)(ducts),Infinity);
 assert.equal(focus.searchMatcher('instalaciones')(ducts),1);
});
