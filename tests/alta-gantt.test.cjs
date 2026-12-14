const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'dydem.js'), 'utf8');
const creation = source.slice(source.indexOf('const newActivityDialog='), source.indexOf("$('return-results').onclick="));

function setup() {
 const fields = new Map(), calls = [];
 const $ = id => {
  if (!fields.has(id)) fields.set(id, {
   value:'', addEventListener(){}, focus(){},
   showModal(){this.open=true}, close(){this.open=false},
   reset(){for(const field of fields.values())field.value=''}
  });
  return fields.get(id);
 };
 const context = {
  $, crypto:require('node:crypto'), canAddActivity:()=>true, canEditStep:()=>true, isAdmin:()=>true,
  activeCategory:'HVAC', workCategoryOptions:x=>x, esc:x=>x, currentAccount:{id:1},
  criticalMode:true, criticalActivities:[{id:12,data:{annex:'S47-03',title:'Muros'}}],
  allActivityIndex:new Map(), activityFocus:{mixedYears:()=>false,shortAnnex:t=>t.annex},
  fsStartLimit:()=>({min:'2026-12-15'}), fsStartHint:l=>l.min,
  cloud:{rpc:async (name,args)=>{
   calls.push({name,args});
   return {data:{id:21,data:{annex:'S51-02',title:args.p_title}}};
  }},
  loadSequence:0, rememberRow(){}, collapsedActivities:new Set(), persistCollapsed(){},
  configuredLinks:{}, isDirty:()=>true, scheduleCloudRefresh(){}, syncState(){},
  showCreatedActivity(row,parent){context.created={row,parent}}
 };
 vm.runInNewContext(creation,context);
 const submit = ()=>$('new-activity-form').onsubmit({preventDefault(){},submitter:$('new-activity-submit')});
 return {context,$,calls,submit};
}

test('La fila sugiere su rubro, sin vincular una predecesora por defecto',async()=>{
 const {context,$,calls,submit}=setup();
 context.openActivityCreation('Tablaroca',12);
 assert.ok($('new-activity-dialog').open);
 assert.equal($('new-activity-category').innerHTML,'Tablaroca');
 assert.equal($('new-use-parent').hidden,false);
 assert.equal(context.selectedNewParent(),null);
 $('new-activity-title').value='Terminación';
 await submit();
 assert.equal(calls.length,1);
 assert.equal(calls[0].args.p_predecessor,null);
 assert.equal(context.created.row.id,21);
 assert.equal($('new-activity-dialog').open,false);
});

test('El acceso directo usa la fila de otro rubro y valida la fecha de inicio antes de guardar',async()=>{
 const {context,$,calls,submit}=setup();
 context.openActivityCreation('Tablaroca',12);
 $('new-use-parent').onclick();
 assert.equal($('new-activity-start').min,'2026-12-15');
 $('new-activity-title').value='Pintura';
 $('new-activity-start').value='2026-12-14';
 $('new-activity-end').value='2026-12-16';
 await submit();
 assert.equal(calls.length,0);
 $('new-activity-start').value='2026-12-15';
 await submit();
 assert.equal(calls[0].name,'dydem_create_planned_activity');
 assert.equal(calls[0].args.p_predecessor,12);
 assert.equal(context.created.parent,12);
 context.openActivityCreation('HVAC');
 assert.equal($('new-use-parent').hidden,true);
 assert.equal(context.selectedNewParent(),null);
});
