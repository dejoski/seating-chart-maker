import { it } from 'vitest';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import assert from 'node:assert/strict';

// Actual application init and delegated event code, not a replacement seating engine.
// This deliberately small mock is a regression guard, not a real browser or screen-reader test.
const source=readFileSync(new URL('../src/main.ts',import.meta.url),'utf8');
const body=stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm,''),{mode:'strip'});
const guest=(id,name)=>({id,name,group:'',meal:'',notes:'',party:''});
const table=(id,name,x)=>({id,name,shape:'rect',x,y:20,seats:3});
const initial={v:1,title:'Fixture',mode:'event',tables:[table('t1','Table One',20),table('t2','Table Two',200)],guests:[guest('g1','Alice Example'),guest('g2','Ben Example')],seat:{g2:'t2'},rules:[],locked:['g2']};
const escapeHtml=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fixture(chart=initial){
 let focus=null, saves=0, hit=null, timers=[], handlers={}, win={}, rootDoc;
 const camel=k=>k.replace(/-([a-z])/g,(_,x)=>x.toUpperCase());
 const decode=s=>s.replace(/&(quot|apos|#39|amp|lt|gt);/g,(_,k)=>({quot:'"',apos:"'",'#39':"'",amp:'&',lt:'<',gt:'>'}[k]));
 class E {
  constructor(tag,attrs={},parent=null){this.tag=tag;this.attrs=attrs;this.parent=parent;this.children=[];this.id=attrs.id||'';this.dataset=Object.fromEntries(Object.entries(attrs).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[camel(k.slice(5)),v]));this.style={left:'20px',top:'20px'};this.classes=new Set((attrs.class||'').split(' '));this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};this.value=attrs.value||'';}
  matches(sel){
   if(sel.startsWith('#'))return this.id===sel.slice(1);
   if(sel.startsWith('.'))return this.classes.has(sel.slice(1));
   let m=sel.match(/^([a-z]+)?(?:\[([a-z-]+)(?:="([^"]*)")?\])?$/);
   return !!m&&(!m[1]||this.tag===m[1])&&(!m[2]||(m[2] in this.attrs&&(m[3]===undefined||m[3]===this.attrs[m[2]])));
  }
  closest(s){for(let p=this;p;p=p.parent)if(s.split(',').some(x=>p.matches(x.trim())))return p;return null;}
  querySelectorAll(s){return descendants(this).filter(x=>s.split(',').some(y=>x.matches(y.trim())));}
  querySelector(s){return this.querySelectorAll(s)[0]||null;}
  set open(value){if(value)this.attrs.open='';else delete this.attrs.open;}
  focus(){if(this.getClientRects().length)focus=this;}
  getClientRects(){for(let p=this.parent;p;p=p.parent)if(p.tag==='details'&&!('open' in p.attrs))return [];return [1];}
  cloneNode(){return new E(this.tag,{...this.attrs});}
  remove(){}
 }
 function descendants(p){return p.children.flatMap(x=>[x,...descendants(x)])}
 const el=new E('main',{'data-mode':'event'});let html='';
 Object.defineProperty(el,'innerHTML',{get(){return html},set(v){
  html=v;el.children=[];focus=null;let stack=[el];const voids=new Set(['input','br','img','hr','meta','link']);
  for(const tok of v.matchAll(/<\/?([a-zA-Z][\w-]*)([^>]*)>/g)){
   const tag=tok[1].toLowerCase();
   if(tok[0][1]==='/'){for(let i=stack.length-1;i>0;i--)if(stack[i].tag===tag){stack.length=i;break;}continue;}
   const attrs={};for(const a of tok[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g))attrs[a[1]]=decode(a[2]??'');
   const par=stack.at(-1),node=new E(tag,attrs,par);par.children.push(node);
   if(tag==='option'&&('selected' in attrs)&&par.tag==='select')par.value=node.value;
   if(!voids.has(tag))stack.push(node);
  }
 }});
 el.addEventListener=(name,fn)=>handlers[name]=fn;
 el.contains=x=>descendants(el).includes(x);
 const window={addEventListener:(n,f)=>win[n]=f,removeEventListener:(n,f)=>{if(win[n]===f)delete win[n]}};
 rootDoc={getElementById:()=>el,addEventListener:()=>{},elementFromPoint:()=>hit,body:{appendChild:()=>{}}};
 const c={window,document:rootDoc,setTimeout:f=>timers.push(f),structuredClone,console,
  consumeUnlockParam:()=>Promise.resolve(null),readChart:()=>({chart:structuredClone(chart),readable:true}),saveChart:()=>{saves++;return true},
  findConflicts:()=>[],guestsAt:(c,id)=>c.guests.filter(x=>c.seat[x.id]===id),unseated:c=>c.guests.filter(x=>!c.seat[x.id]),totalSeats:c=>c.tables.reduce((n,t)=>n+t.seats,0),tableBox:()=>({w:180,h:90}),roomSize:()=>({w:600,h:300}),e:escapeHtml,sortName:s=>s,
  isUnlocked:()=>false,PRINT_KIT_PRICE:'$14',TEACHER_PACK_PRICE:'$7',PRINT_KIT_LINK:'',TEACHER_PACK_LINK:'',FREE_GIVEAWAY:false,
  normalizeChart:c=>c,confirm:()=>true,alert:()=>{},recordAnalytics:()=>{throw Error('analytics forbidden')},sendProductEvent:()=>{throw Error('external event forbidden')},fetch:()=>{throw Error('network forbidden')},
 };
 vm.runInNewContext(body,c,{filename:'src/main.ts'});
 const get=s=>el.querySelector(s),query=s=>el.querySelectorAll(s);
 const click=async(target,detail)=>{assert.ok(target,'missing target');await handlers.click({target,detail})};
 const native=async(target)=>{assert.equal(target.tag,'button','no native keyboard button');assert.ok(target.getClientRects().length,'hidden button');return click(target,0);};
 const selectGuest=id=>query('button[data-guest-select]').find(x=>x.dataset.guestSelect===id&&x.getClientRects().length);
 const guestChip=id=>query('[data-guest]').find(x=>x.dataset.guest===id&&x.getClientRects().length);
 const floorTable=id=>query('[data-table]').find(x=>x.dataset.table===id);
 return {el,get,query,click,native,selectGuest,guestChip,floorTable,focus:()=>focus,storage:()=>saves,state:()=>window.__scm.chart,
  async apply(value){let ctrl=get('#seat-table');assert.ok(ctrl);ctrl.value=value;await native(get('#seat-apply'));},
  async drag(node,target){hit=target;handlers.pointerdown({target:node,pointerType:'mouse',button:0,clientX:0,clientY:0});assert.ok(win.pointermove,'drag did not start');win.pointermove({clientX:25,clientY:15});win.pointerup({clientX:25,clientY:15});await click(node,1);timers.splice(0).forEach(f=>f());},
  async touch(node){handlers.pointerdown({target:node,pointerType:'touch',button:0,clientX:0,clientY:0});assert.ok(!win.pointermove,'touch drag unexpectedly started');await click(node,1);}
 };
}
it('visible native keyboard guest buttons, including existing seated guests',async()=>{let f=fixture();assert.ok(f.selectGuest('g1'));assert.ok(f.selectGuest('g2'));assert.equal(f.selectGuest('g1').attrs['aria-pressed'],'false');assert.equal(f.selectGuest('g1').attrs.type,'button');});
it('keyboard select focuses labeled native destination and nothing is saved yet',async()=>{let f=fixture();let s=f.storage();await f.native(f.selectGuest('g1'));assert.equal(f.focus()?.id,'seat-table');assert.equal(f.get('#seat-table').tag,'select');assert.equal(f.query('label').find(n=>n.attrs.for==='seat-table')?.attrs.for,'seat-table');assert.equal(f.get('#seat-table').value,'');assert.equal(f.storage(),s);});
it('assign and move through explicit apply with fresh focus and stable chart',async()=>{let f=fixture();await f.native(f.selectGuest('g1'));let s=f.storage();f.get('#seat-table').value='t1';assert.equal(f.state().seat.g1,undefined);await f.native(f.get('#seat-apply'));assert.equal(f.state().seat.g1,'t1');assert.equal(f.storage(),s+1);assert.equal(f.focus()?.id,'seat-table');assert.equal(f.get('#seat-table').value,'t1');await f.apply('t2');assert.equal(f.state().seat.g1,'t2');assert.equal(f.storage(),s+2);assert.equal(f.focus()?.id,'seat-table');});
it('move prelocked guest preserves lock, unseat clears placement and lock',async()=>{let f=fixture();await f.native(f.selectGuest('g2'));assert.equal(f.get('#seat-table').value,'t2');await f.apply('t1');assert.ok(f.state().locked.includes('g2'));await f.apply('');assert.equal(f.state().seat.g2,undefined);assert.ok(!f.state().locked.includes('g2'));assert.equal(f.focus()?.id,'seat-table');});
it('no-op and invalid destination cannot write or move',async()=>{let f=fixture();await f.native(f.selectGuest('g2'));let s=f.storage();await f.apply('t2');await f.apply('missing');assert.equal(f.state().seat.g2,'t2');assert.equal(f.storage(),s);});
it('keyboard select uses editor destination even in A-Z view, then deselect focus',async()=>{let f=fixture();await f.click(f.query('button[data-view]').find(n=>n.dataset.view==='az'),0);await f.native(f.selectGuest('g1'));await f.apply('t1');assert.equal(f.state().seat.g1,'t1');assert.equal(f.focus()?.id,'seat-table');const det=f.get('details');det.attrs.open='';await f.native(f.selectGuest('g1'));assert.equal(f.get('#seat-table'),null);assert.equal(f.focus()?.dataset.guestSelect,'g1');});
it('keyboard-seat apply is one undoable commit and leave unrelated guest intact',async()=>{let f=fixture();await f.native(f.selectGuest('g1'));await f.apply('t1');assert.equal(f.state().seat.g2,'t2');await f.native(f.get('#undo'));assert.equal(f.state().seat.g1,undefined);assert.equal(f.state().seat.g2,'t2');assert.ok(f.state().locked.includes('g2'));});
it('native lock control remains independent of selection and pointer drag guard',async()=>{let f=fixture();await f.native(f.query('button[data-lock]').find(n=>n.dataset.lock==='g2'));assert.ok(!f.state().locked.includes('g2'));assert.equal(f.state().seat.g2,'t2');assert.equal(f.get('#seat-table'),null);});
it('existing mouse and touch select/tap table paths unchanged',async()=>{let f=fixture();await f.click(f.guestChip('g1'),1);await f.click(f.floorTable('t1'),1);assert.equal(f.state().seat.g1,'t1');let g=f.selectGuest('g1')||f.guestChip('g1');await f.touch(g);await f.touch(f.floorTable('t2'));assert.equal(f.state().seat.g1,'t2');});
it('existing native remove control still clears seat and lock',async()=>{let f=fixture();await f.native(f.query('button[data-unseat]').find(n=>n.dataset.unseat==='g2'));assert.equal(f.state().seat.g2,undefined);assert.ok(!f.state().locked.includes('g2'));assert.equal(f.focus()?.dataset.guestSelect,'g2');});
it('drag from full guest chip or native name remains functional and suppresses trailing click',async()=>{let f=fixture();let target=f.selectGuest('g1')||f.guestChip('g1').querySelector('span');await f.drag(target,f.floorTable('t1'));assert.equal(f.state().seat.g1,'t1');assert.equal(f.get('#seat-table'),null);});
it('table header drag remains functional and grid snap unchanged',async()=>{let f=fixture();let t=f.query('[data-move]').find(x=>x.dataset.move==='t1');await f.drag(t,null);assert.equal(f.state().tables.find(x=>x.id==='t1').x,50);assert.equal(f.state().tables.find(x=>x.id==='t1').y,40);});

for (const panel of ['tables','rules']) it('keyboard unseat from '+panel+' panel shows Guests and restores visible focus',async()=>{
 let f=fixture();await f.native(f.query('button[data-panel]').find(x=>x.dataset.panel===panel));
 assert.equal(f.query('button[data-panel]').find(x=>x.dataset.panel===panel).attrs['aria-pressed'],'true');
 await f.native(f.query('button[data-unseat]').find(x=>x.dataset.unseat==='g2'));
 assert.equal(f.state().seat.g2,undefined);assert.ok(!f.state().locked.includes('g2'));
 assert.equal(f.focus()?.dataset.guestSelect,'g2');
 assert.equal(f.query('button[data-panel]').find(x=>x.dataset.panel==='guests').attrs['aria-pressed'],'true');
});
it('keyboard selecting seated guest from tables panel still focuses destination',async()=>{
 let f=fixture();await f.native(f.query('button[data-panel]').find(x=>x.dataset.panel==='tables'));
 await f.native(f.selectGuest('g2'));assert.equal(f.focus()?.id,'seat-table');
 assert.equal(f.get('#seat-table').value,'t2');
});
it('restored guest ID with quote round-trips through new native button',async()=>{
 let c=structuredClone(initial);c.guests[0].id='g"quoted';
 let f=fixture(c);let b=f.selectGuest('g"quoted');assert.ok(b);assert.equal(b.dataset.guestSelect,'g"quoted');
 await f.native(b);await f.apply('t1');assert.equal(f.state().seat['g"quoted'],'t1');
});
it('restored table ID with quote round-trips through new native select',async()=>{
 let c=structuredClone(initial);c.tables[0].id='t"quoted';
 let f=fixture(c);await f.native(f.selectGuest('g1'));
 assert.ok(f.get('#seat-table').querySelectorAll('option').some(x=>x.value==='t"quoted'));
 await f.apply('t"quoted');assert.equal(f.state().seat.g1,'t"quoted');
});
it('guest/table label content is escaped, not markup',async()=>{
 let c=structuredClone(initial);c.guests[0].name='<Example & "Alice">';c.tables[0].name='Table & <One>';
 let f=fixture(c);await f.native(f.selectGuest('g1'));
 assert.ok(f.el.innerHTML.includes('Table for &lt;Example &amp; &quot;Alice&quot;&gt;'));
 assert.ok(f.el.innerHTML.includes('Table &amp; &lt;One&gt;'));
});
it('pointer unseat from tables panel leaves original panel selection unchanged',async()=>{
 let f=fixture();await f.click(f.query('button[data-panel]').find(x=>x.dataset.panel==='tables'),1);
 await f.click(f.query('button[data-unseat]').find(x=>x.dataset.unseat==='g2'),1);
 assert.equal(f.state().seat.g2,undefined);
 assert.equal(f.query('button[data-panel]').find(x=>x.dataset.panel==='tables').attrs['aria-pressed'],'true');
});
