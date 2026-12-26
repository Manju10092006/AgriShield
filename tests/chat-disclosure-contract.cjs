// Actual chat disclosure initialization with synthetic DOM controls.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),a=require('node:assert/strict');
const main=fs.readFileSync(path.join(__dirname,'../frontend/js/main.js'),'utf8');
const start=main.indexOf('  function initChatWidget()'),end=main.indexOf('    // ── Feature 7:',start);
a.ok(start>=0&&end>start);
let active=null;
function node(id){
 const flags=new Set(),attrs={},listeners={};
 return {id,hidden:false,inert:false,attrs,listeners,
  classList:{toggle(key,value){if(value)flags.add(key);else flags.delete(key)},contains:key=>flags.has(key)},
  setAttribute:(key,value)=>attrs[key]=value,
  addEventListener:(name,callback)=>listeners[name]=callback,
  focus:()=>active=id};
}
const nodes=new Map(['chatWidget','chatToggle','chatPanel','chatForm','chatInput','chatBody','voiceBtn','voiceToggle'].map(id=>[id,node(id)]));
const get=id=>nodes.get(id);
vm.runInNewContext(main.slice(start,end)+'\n}\ninitChatWidget();',{doc:{getElementById:get}});
const widget=get('chatWidget'),panel=get('chatPanel'),toggle=get('chatToggle');
a.equal(panel.hidden,true);a.equal(panel.inert,true);a.equal(toggle.attrs['aria-expanded'],'false');
toggle.listeners.click();a.equal(panel.hidden,false);a.equal(panel.inert,false);a.equal(toggle.attrs['aria-expanded'],'true');a.equal(active,'chatInput');
let prevented=false,stopped=false;
widget.listeners.keydown({key:'Escape',preventDefault(){prevented=true},stopPropagation(){stopped=true}});
a.equal(prevented,true);a.equal(stopped,true);a.equal(panel.hidden,true);a.equal(panel.inert,true);a.equal(active,'chatToggle');
toggle.listeners.click();toggle.listeners.click();a.equal(panel.hidden,true);a.equal(active,'chatToggle');a.equal(toggle.attrs['aria-expanded'],'false');
console.log('PASS actual chat disclosure open/close, hidden+inert, ARIA expanded, Escape/focus');
