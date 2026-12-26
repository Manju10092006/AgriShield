// Exact-function VM regression of the legacy dashboard. Synthetic values only.
const vm=require('node:vm'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const main=fs.readFileSync(path.join(__dirname,'../frontend/js/main.js'),'utf8');
const section=(start,end)=>{const i=main.indexOf(start),j=main.indexOf(end,i);a.ok(i>=0&&j>i);return main.slice(i,j)};
const display=section('  function displayPredictionResults(data)', '  function hideResultCards()');
const guidance=section('  /* ─── Treatment guidance', '  /* ─── Weather outlook:');
const fert=section('  function fertilizerNote(value)', '  /* ─── Advisory Copy');
const advisory=section('  let _advisoryPending = false;', '  /* ─── Treatment guidance');
const nodes=new Map(),timers=new Map(),speech=[],requests=[];
function node(){
 const classes=new Set();
 return {style:{},textContent:'',innerHTML:'',className:'',attrs:{},children:[],classList:{
 add(...n){n.forEach(v=>classes.add(v))},remove(...n){n.forEach(v=>classes.delete(v))},contains(n){return classes.has(n)}},
 setAttribute(k,v){this.attrs[k]=v},appendChild(x){this.children.push(x)},prepend(x){this.children.unshift(x)},querySelector(){throw Error('Unexpected field risk lookup')}};
}
const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
const ctx={doc:{getElementById:get,createElement:node,querySelector:()=>get('confidence-details')},lastPrediction:null,lastAdvisory:null,
 getPlantData:()=>({displayName:'Tomato',pests:[],diseases:[],similar:[]}),isHealthy:name=>name.endsWith('healthy'),extractPlantName:()=> 'Tomato',
 detectionSource:'ml',window:{},currentLang:'en',LANGUAGE_CONFIG:{en:{label:'English'}},speakAI:msg=>speech.push(msg),console:{warn(){},error(){}},
 setTimeout:(f,ms)=>{const key={ms};timers.set(key,f);return key},clearTimeout:key=>timers.delete(key),renderMarkdown:x=>x,
 callAdvisoryAI:()=>new Promise(resolve=>requests.push(resolve)),generateFertilizerPlan:()=>{},},
 run=source=>vm.runInContext(source,ctx);
vm.createContext(ctx);run(display+guidance+fert+advisory);
function scan(name,confidence,other){
 const payload={predicted_class:name,confidence,top_3_predictions:[{class:name,confidence},{class:'Tomato___Early_blight',confidence:other}]};
 ctx.lastPrediction=payload;ctx.lastAdvisory=null;
 run('_advisoryPending=false');
 run('displayPredictionResults(lastPrediction)');
 a.equal(get('confPercent').textContent,(confidence*100).toFixed(1)+'%');
 a.equal(get('confRiskBadge').textContent,'Not assessed');
 a.equal(get('severityText').textContent,'NOT ASSESSED');
 a.match(get('severityExplanation').textContent,/does not measure/);
 a.equal(get('recoveryDays').textContent,'Not estimated');
 a.match(get('treatRecovery').textContent,/^Not estimated/);
 a.equal(get('fertNPK').textContent,'Not assessed');
 a.equal(get('fertFrequency').textContent,'Not assessed');
 for(const id of ['timelineStep2','timelineStep3'])a.equal(get(id).classList.contains('completed')||get(id).classList.contains('active'),false);
 return payload;
}
(async()=>{
 get('timelineStep2').classList.add('active','completed');
 const first=scan('Tomato___Late_blight',.92,.04);
 a.match(get('healthExplanation').textContent,/not a confirmed diagnosis/);
 const p1=run('generateAdvisory(lastPrediction)');
 a.equal(requests.length,1);
 scan('Tomato___healthy',.91,.05);
 a.match(get('healthExplanation').textContent,/does not rule out disease/);
 requests[0]({immediate:'STALE treatment',fertilizer:'STALE fertilizer'});await p1;
 a.ok(!get('advisoryContent').innerHTML.includes('STALE'));
 a.ok(!get('treatImmediate').textContent.includes('STALE'));
 const p2=run('generateAdvisory(lastPrediction)');
 a.equal(requests.length,2);
 const timer=Array.from(timers.keys()).find(k=>k.ms===20000);
 a.ok(timer);const f=timers.get(timer);timers.delete(timer);f();
 // Retry same prediction while the first timed-out request remains unresolved.
 const p3=run('generateAdvisory(lastPrediction)');
 a.equal(requests.length,3);
 requests[1]({immediate:'TIMED OUT fixture',fertilizer:'TIMED OUT fixture'});
 await p2;
 a.ok(!get('advisoryContent').innerHTML.includes('TIMED OUT'));
 requests[2]({immediate:'Fixture advice',organic:'Fixture organic note',recovery:'7 days',fertilizer:'Fixture fertilizer'});
 await p3;
 a.match(get('advisoryContent').innerHTML,/Unverified AI suggestions/);
 a.match(get('treatImmediate').textContent,/^Unverified AI suggestion: Fixture advice/);
 a.match(get('treatRecovery').textContent,/^Not estimated/);
 run('_applyFertilizerFromAdvisory(lastAdvisory)');
 a.match(get('fertName').textContent,/^Unverified AI suggestion: Fixture fertilizer/);
 a.equal(get('fertNPK').textContent,'Not assessed');
 // Near tie remains a candidate; only latest scheduled speech survives.
 scan('Tomato___Late_blight',.4,.39);
 a.match(get('healthExplanation').textContent,/Compare the alternatives/);
 for(const [k,f] of timers)if(k.ms===1000)f();
 a.equal(speech.length,1);a.match(speech[0],/Model candidate:.*40\.0 percent\. Not a confirmed diagnosis/);
 a.equal(get('fertName').textContent,'Not assessed');
 a.ok(!nodes.has('fieldRiskBody'),'scan may never overwrite a field-risk row');
 console.log('PASS high/disease, healthy, near tie; no field-risk/severity/recovery inference; stale/timeout-retry advice; no fabricated fertilizer; guarded speech');
})().catch(e=>{console.error(e);process.exitCode=1});
