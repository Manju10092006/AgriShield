const assert = require('node:assert/strict');
const vm = require('node:vm');
const {test} = require('node:test');
const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../frontend/dashboard/app.js'), 'utf8');
function deferred() { let resolve; const promise = new Promise(r => {resolve=r}); return {promise,resolve}; }
function setup() {
  const elements = new Map(), requests = [], revoked = [];
  const element = () => ({
    firstChild: {}, rows: [], replaceChildren() { this.rows=[]; },
    append(child) { this.rows.push(child); }, addEventListener() {}, focus() {},
    removeAttribute(name) { delete this[name]; }, setAttribute(){},
    classList:{remove(){},toggle(){}}
  });
  const get = id => { if (!elements.has(id)) elements.set(id,element()); return elements.get(id); };
  const make = file => ({name:file,type:'image/png',size:64});
  const previews = [];
  const next = () => new Promise(setImmediate);
  vm.runInNewContext(source,{
    document:{getElementById:get,createElement:element,createTextNode:x=>x},
    window:{addEventListener(){},resolveAgriShieldApiOrigin:()=> 'http://127.0.0.1:8000'}, localStorage:{getItem(){return null}},
    URL:{createObjectURL:file=>'blob:'+file.name,revokeObjectURL:url=>revoked.push(url)},
    Image:class {naturalWidth=32;naturalHeight=32; decode(){const p=deferred(); previews.push(p);return p.promise}},
    AbortSignal,AbortController,setTimeout,clearTimeout,
    FormData:class {append(k,v){this.file=v}},
    fetch: (url, options) => {
      if(url.endsWith('/health')) return Promise.resolve({ok:true});
      const response=deferred(), body=deferred();
      requests.push({response,body,options});
      return response.promise;
    }
  });
  const choose = async file => {
    get('photo-file').onchange({target:{files:[make(file)]}});
    previews.at(-1).resolve(); await next();
  };
  const state=()=>[get('result-title').textContent,get('predictions').hidden,get('save-exam-date').disabled,get('analyze').disabled];
  const analyze=()=>get('analyze').onclick();
  const result=({response,body},label)=>{response.resolve({ok:true,json:()=>body.promise});body.resolve({predicted_class:label,confidence:0.8});};
  return {get,requests,choose,analyze,result,state,next,previews,revoked,make};
}
test('late results cannot replace new primary or enable date save', async () => {
 const s=setup(); await s.choose('old'); const old=s.analyze();
 const first=s.requests[0]; first.response.resolve({ok:true,json:()=>first.body.promise}); await s.next();
 await s.choose('new'); assert(first.options.signal.aborted); assert.deepEqual(s.state(),['Photo ready',true,true,false]);
 const current=s.analyze(); assert.equal(s.requests[1].options.body.file.name,'new');
 first.body.resolve({predicted_class:'Old_Result',confidence:.9}); await old;
 assert.deepEqual(s.state(),['Analysis in progress',true,true,true]);
 s.result(s.requests[1],'New_Result'); await current; assert.deepEqual(s.state(),['New Result',false,false,false]);
});
test('clear discards late body and pending image decode',async()=>{
 const s=setup(); await s.choose('old'); const old=s.analyze();
 const first=s.requests[0]; first.response.resolve({ok:true,json:()=>first.body.promise}); await s.next();
 s.get('photo-file').onchange({target:{files:[s.make('pending')]}});
 s.get('clear').onclick(); assert(first.options.signal.aborted);
 first.body.resolve({predicted_class:'Old_Result',confidence:.9});
 s.previews.at(-1).resolve(); await old; await s.next();
 assert.deepEqual(s.state(),['Awaiting a photo',true,true,true]); assert.equal(s.get('primary-img').src,undefined);
 assert(s.revoked.includes('blob:old')); assert(s.revoked.includes('blob:pending'));
});
test('late busy response cannot overwrite a new primary',async()=>{
 const s=setup(); await s.choose('old'); const old=s.analyze();const first=s.requests[0];
 first.response.resolve({ok:false,status:503,headers:{get:()=> '2'},json:()=>first.body.promise});await s.next();
 await s.choose('new'); first.body.resolve({detail:'Crop prediction busy. Please retry.'});await old;
 assert.deepEqual(s.state(),['Photo ready',true,true,false]);
});
