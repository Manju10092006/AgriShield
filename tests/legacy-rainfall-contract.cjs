// Synthetic exact-function test for manual rainfall comparison and the unavailable series.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../frontend/js/main.js'),'utf8');
function section(a,b){
 const start=src.indexOf(a),end=src.indexOf(b,start);
 assert.ok(start>=0&&end>start);return src.slice(start,end);
}
const comparison=section('  const MAX_RAINFALL_COMPARISON_MM', '  /* ─── Feature 10: Enhanced Fertilizer');
const series=section('  function initRainChart()', '  /* ─── Feature 2: Context-Aware Agronomy Chatbot');
const listeners=new Map(),nodes=new Map();let focusId=null,network=0;
function element(id){
 if(!nodes.has(id))nodes.set(id,{id,textContent:'',valueAsNumber:NaN,attrs:new Map(),
  addEventListener(type,fn){listeners.set(id+':'+type,fn)},
  setAttribute(k,v){this.attrs.set(k,v)},removeAttribute(k){this.attrs.delete(k)},
  focus(){focusId=id}});
 return nodes.get(id);
}
const ctx={doc:{getElementById:element},window:{AgriShieldAI:{generateRainfallAI(){network++;throw Error('unexpected provider call')}}},
 fetch(){network++;throw Error('unexpected network call')},localStorage:{setItem(){throw Error('unexpected persistence')},getItem(){throw Error('unexpected persistence read')}}};
vm.createContext(ctx);
vm.runInContext(comparison+series+'\ninitRainfallIntelligence();initRainChart();',ctx);
const call=(code)=>vm.runInContext(code,ctx);
const val=element('rainfallAnomaly'),msg=element('rainfallAnomalyMsg'),obs=element('rainfallObserved'),ref=element('rainfallBaseline'),status=element('rainSeriesStatus');
function submit(a,b){obs.valueAsNumber=a;ref.valueAsNumber=b;let prevented=false;listeners.get('rainfallComparisonForm:submit')({preventDefault(){prevented=true}});assert.ok(prevented);}
assert.equal(val.textContent,'—');assert.match(msg.textContent,/Not assessed/);assert.match(status.textContent,/No verified daily rainfall series/);
submit(120,100);assert.equal(val.textContent,'+20.0%');assert.match(msg.textContent,/above the baseline you entered/);
submit(80,100);assert.equal(val.textContent,'−20.0%');assert.match(msg.textContent,/below the baseline you entered/);
submit(0,100);assert.equal(val.textContent,'−100.0%');
submit(100,100);assert.equal(val.textContent,'0.0%');assert.match(msg.textContent,/equals/);
submit(100.01,100);assert.equal(val.textContent,'+<0.1%');
listeners.get('rainfallObserved:input')();assert.equal(val.textContent,'—');assert.match(msg.textContent,/Not assessed/);
for(const invalid of [NaN,-1,Infinity,1000001]){
 submit(invalid,100);assert.equal(val.textContent,'—');assert.equal(obs.attrs.get('aria-invalid'),'true');assert.equal(focusId,'rainfallObserved');
}
for(const invalid of [NaN,0,-1,Infinity,1000001]){
 submit(10,invalid);assert.equal(val.textContent,'—');assert.equal(ref.attrs.get('aria-invalid'),'true');assert.equal(focusId,'rainfallBaseline');
}
submit(100,Number.MIN_VALUE);assert.equal(val.textContent,'—');assert.match(msg.textContent,/too large/);
submit(120,100);listeners.get('rainSelect:change')();assert.match(status.textContent,/No verified daily rainfall series/);assert.equal(val.textContent,'+20.0%','region picker must not mutate manual values');
listeners.get('rainfallComparisonForm:reset')();assert.equal(val.textContent,'—');assert.match(msg.textContent,/Not assessed/);assert.equal(obs.attrs.has('aria-invalid'),false);assert.equal(ref.attrs.has('aria-invalid'),false);
assert.equal(call('calculateRainfallDeparture("120",100).ok'),false,'do not coerce nonnumbers');
assert.equal(call('calculateRainfallDeparture(null,100).ok'),false);
assert.equal(network,0);
console.log('PASS manual rainfall: blank, positive/negative/equal/zero/tiny, invalid/overflow, edit/reset, region isolation, no network/persistence');