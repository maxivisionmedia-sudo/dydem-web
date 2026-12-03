const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const node=(id,pred=[])=>({id,t:{title:'Obra '+id,annex:'A'+id},natural:false,rules:{},included:true,predecessors:pred});
const p=node(1),c=node(2,[1]),n=node(3,[2]),r=node(4,[3]),absent=node(5,[3]);
const result={all:[p,c,n,r,absent],byId:new Map([p,c,n,r,absent].map(x=>[x.id,x]))};
const source=fs.readFileSync(require.resolve('../dydem-relaciones.js'),'utf8');
function setup(){
 const els={},calls=[],account={id:1};
 const ctx={document:{addEventListener(){}},$:(id)=>els[id]??=( {value:'',textContent:'',disabled:false,reportValidity:()=>true,close(){this.closed=true}}),currentAccount:account,criticalMode:true,isAdmin:()=>true,
  esc:s=>String(s).replaceAll('<','&lt;'),cgRule:()=>({type:'FS',lag:0}),activityRef:t=>t.title,cgCategory:()=>'HVAC',
  cgSave:async(...args)=>calls.push(args),messageError:e=>e.message};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,call:s=>vm.runInContext(s,ctx),els,calls};
}
test('labels match all four CPM anchors, signed lags and the working calendar',()=>{
 const {ctx}=setup();for(const [type,expected] of [['SS','empezar cuando empiece'],['SF','terminar cuando empiece'],['FF','terminar cuando termine'],['FS','día laborable siguiente a que termine']])
 assert.ok(ctx.cgRelationText(p,c,{type,lag:0}).includes(expected));
 assert.match(ctx.cgRelationText(p,c,{type:'FS',lag:2}),/2 jornadas de espera adicional/);
 assert.match(ctx.cgRelationText(p,{...c,natural:true},{type:'SF',lag:-1}),/1 día natural de adelanto/);
});
test('selection and focus preserve predecessor-to-successor endpoints, filtering missing bars',()=>{
 const {ctx,call}=setup(),svg={};const chart={querySelector:()=>svg,getBoundingClientRect:()=>({left:100,top:50}),querySelectorAll:()=>[p,c,n,r].map((x,i)=>({
  dataset:{criticalPick:x.id},classList:{contains:()=>false},getBoundingClientRect:()=>({left:150+i*5,right:190+i*5,top:60+i*40,bottom:80+i*40})}))};
 ctx.cgRelationPaths(chart,c,result);
 assert.equal((svg.innerHTML.match(/class="rel-edge"/g)||[]).length,2);assert.equal((svg.innerHTML.match(/rel-faint/g)||[]).length,1);
 assert.ok(svg.innerHTML.includes('data-rel-from="1" data-rel-to="2"'));assert.ok(!svg.innerHTML.includes('data-rel-to="5"'));
 for(const mode of ['in','out']){call('cgRelationMode="'+mode+'"');ctx.cgRelationPaths(chart,c,result);assert.equal((svg.innerHTML.match(/class="rel-edge"/g)||[]).length,1)}
 call('cgRelationMode="all"');ctx.cgRelationPaths(chart,undefined,result);assert.equal((svg.innerHTML.match(/class="rel-edge"/g)||[]).length,3);
 call('cgRelationMode="related"');ctx.cgRelationPaths(chart,undefined,result);assert.equal(svg.innerHTML,'');
});
test('outgoing edit writes the child, preserves unrelated rules and checks original config/revision',async()=>{
 const {ctx,els,calls,call}=setup(),other=node(6),child={...c,predecessors:[1,6],rules:{1:{type:'FS',lag:0},6:{type:'SF',lag:-2}}};
 ctx.sample={from:1,to:2,edit:true,account:ctx.currentAccount,result:{byId:new Map([[1,p],[2,child],[6,other]])},configs:new Map([[2,{included:true,predecessors:[1,6]}]]),revisions:new Map([[2,11]])};
 call('cgRelationSession=sample');ctx.$('rel-type').value='FF';ctx.$('rel-lag').valueAsNumber=3;
 await ctx.cgCommitRelation(false);assert.equal(calls[0][0],2);assert.deepEqual([...calls[0][2]],[1,6]);assert.equal(calls[0][4].rules[1].type,'FF');
 assert.equal(calls[0][4].rules[6].lag,-2);assert.equal(calls[0][4].revision,11);assert.equal(els['cg-rel-dialog'].closed,true);
 await ctx.cgCommitRelation(true);assert.deepEqual([...calls[1][2]],[6]);assert.equal(calls[1][4].rules[1],undefined);
 ctx.cgSave=async()=>{throw Error('La actividad cambió')};ctx.$('cg-rel-dialog').closed=false;
 await ctx.cgCommitRelation(false);assert.equal(els['rel-status'].textContent,'La actividad cambió');assert.equal(els['cg-rel-dialog'].closed,false);
});
test('una flecha de fin a inicio sale del nodo derecho y llega al izquierdo aunque falte una barra',()=>{
 const {ctx,call}=setup(),svg={};
 const socket=(id,side,x,y)=>({dataset:{nodeId:String(id),nodeSide:side},
  getBoundingClientRect:()=>({left:x-12,top:y-12,width:24,height:24})});
 const ports=[socket(1,'out',170,30),socket(2,'in',210,80)];
 const chart={querySelector:()=>svg,getBoundingClientRect:()=>({left:0,top:0}),
  querySelectorAll:selector=>selector==='.cg-port'?ports:[]};
 call('cgRelationMode="all"');
 ctx.cgRelationPaths(chart,p,result);
 assert.match(svg.innerHTML,/data-rel-from="1" data-rel-to="2"/);
 assert.match(svg.innerHTML,/class="rel-hit" d="M 175 30 h 5 V 43 H 193 V 80 H 200 L 205 80"/);
 assert.doesNotMatch(svg.innerHTML,/data-rel-from="2"/);
});
