const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const file=fs.readFileSync(path.join(__dirname,'..','dydem.js'),'utf8');
const source=file.slice(file.indexOf('let releasePrintReport='),file.indexOf('function pdf(){'));
function app(){
 class Element{
  children=[];
  append(...items){for(const e of items){e.parent=this;this.children.push(e)}}
  attachShadow(){return this.shadow=new Element()}
  remove(){this.parent.children=this.parent.children.filter(e=>e!==this)}
  focus(){document.activeElement=this}
 }
 const button=new Element();button.isConnected=true;
 const document=Object.assign(new EventTarget(),{head:new Element(),body:new Element(),title:'DYDEM',
  activeElement:button,createElement:()=>new Element()});
 const window=new EventTarget(),timers=[];
 let printed=0;window.print=()=>{printed++};
 const ctx={window,document,setTimeout:fn=>timers.push(fn),alert:assert.fail};vm.createContext(ctx);vm.runInContext(source,ctx);
 return {button,document,window,print:title=>ctx.printWindow(title,'<section>Gantt</section>','',true),
  flush:()=>{while(timers.length)timers.shift()()},printed:()=>printed};
}
test('Guardar o cancelar permite elegir otro formato sin abrir una ventana auxiliar',()=>{
 const a=app(),d=a.document;
 a.print('6 hojas');
 assert.equal(a.printed(),1);assert.equal(d.body.children.length,1);
 assert.equal(d.body.children[0].hidden,true);assert.match(d.head.children[0].textContent,/A4 landscape/);
 d.activeElement=d.body;
 a.window.dispatchEvent(new Event('afterprint'));a.flush();
 assert.equal(d.body.children.length,0);assert.equal(d.head.children.length,0);
 assert.equal(d.activeElement,a.button);assert.equal(d.title,'DYDEM');
 // Browsers can return from Cancel without firing afterprint. Leave the next control in focus.
 for(const type of ['pointerdown','keydown']){
  const select={};a.print('8 hojas');d.activeElement=select;
  d.dispatchEvent(new Event(type));assert.equal(d.activeElement,select);
  assert.equal(d.body.children.length,0);assert.equal(d.title,'DYDEM');
 }
});
test('El cierre tardío de un informe anterior no interrumpe una segunda exportación',()=>{
 const a=app(),d=a.document;
 a.print('6 hojas');a.window.dispatchEvent(new Event('afterprint'));
 a.print('8 hojas');a.flush();
 assert.equal(d.body.children.length,1);assert.equal(d.head.children.length,1);assert.equal(d.title,'8 hojas');
 a.window.dispatchEvent(new Event('afterprint'));a.flush();
 assert.equal(d.body.children.length,0);assert.equal(d.title,'DYDEM');
});
