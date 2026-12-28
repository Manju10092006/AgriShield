// Exact legacy prediction entrypoint contract, synthetic response data only.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),a=require('node:assert/strict');
const main=fs.readFileSync(path.join(__dirname,'../frontend/js/main.js'),'utf8');
let run=main.slice(main.indexOf('    async function runPrediction() {'),main.indexOf('  /* ─── Display Prediction Results ─── */'));
run=run.slice(0,run.lastIndexOf('  }'));
const healthy='Tomato___healthy',disease='Tomato___Late_blight';
const good={predicted_class:healthy,confidence:.8,top_3_predictions:[{class:healthy,confidence:.8},{class:disease,confidence:.2}]};
const contradiction={predicted_class:healthy,confidence:.91,top_3_predictions:[{class:disease,confidence:.92}]};
async function examine(payload,malformed=false){
 const seen={display:[],vision:0,confirm:0,reset:0},node=()=>({style:{}}),image={};
 const win={AgriShield:{detectedDisease:'STALE'},AgriShieldAI:{analyzeImageWithVisionAI:async()=>{seen.vision++;return null}},confirm:()=>{seen.confirm++;return false}};
 const ctx={window:win,isAnalyzing:false,analyzeBtn:node(),uploadActions:node(),uploadError:node(),uploadLoading:node(),progressFill:node(),errorMessage:node(),
  detectionSource:'ml',lastPrediction:{stale:true},lastAdvisory:{stale:true},selectedFile:image,PREDICT_URL:'/predict',
  hideResultCards(){seen.reset++;ctx.lastPrediction=null;ctx.lastAdvisory=null;win.AgriShield.detectedDisease=null;},
  FormData:class{append(k,v){a.equal(v,image)}},
  fetch:async()=>({ok:true,json:async()=>{if(malformed)throw new SyntaxError('fixture private response');return payload}}),
  setInterval:()=>1,clearInterval(){},setTimeout:f=>f(),
  displayPredictionResults:data=>seen.display.push(data),updateChatContext(){},extractPlantName:()=> 'Tomato',Promise,Math};
 vm.createContext(ctx);await vm.runInContext(run+'\nrunPrediction()',ctx);
 return {seen,ctx,win};
}
(async()=>{
 if(process.env.EXPECT_BASELINE==='1'){
  const bad=await examine(contradiction);
  a.equal(bad.seen.display.length,1);a.equal(bad.seen.display[0].predicted_class,healthy);
  a.equal(bad.seen.display[0].top_3_predictions[0].class,disease);
  console.log('BASELINE reproduced: contradictory leading label and rank entered confident legacy display');
  return;
 }
 const invalid=[
  contradiction,
  {...good,top_3_predictions:[]},{...good,top_3_predictions:null},
  {predicted_class:healthy,confidence:.8},
  {...good,top_3_predictions:[{class:healthy,confidence:.7}]},
  {...good,top_3_predictions:[good.top_3_predictions[0],{class:'Tomato healthy',confidence:.1}]},
  {...good,top_3_predictions:[good.top_3_predictions[0],{class:disease,confidence:.4}]},
  {...good,top_3_predictions:[good.top_3_predictions[0],{class:disease,confidence:.05},{class:'Fixture third',confidence:.1}]},
  {...good,top_3_predictions:[good.top_3_predictions[0],{class:'_   _',confidence:.1}]},
  {...good,predicted_class:'x'.repeat(201),top_3_predictions:[{class:'x'.repeat(201),confidence:.8}]},
  {predicted_class:healthy,confidence:.39,top_3_predictions:[{class:disease,confidence:.39}]}
 ];
 for(const [payload,malformed] of [...invalid.map(value=>[value,false]),[null,true]]){
  const {seen,ctx,win}=await examine(payload,malformed);
  a.equal(seen.reset,1);a.equal(seen.display.length,0);a.equal(seen.vision+seen.confirm,0);
  a.equal(ctx.lastPrediction,null);a.equal(ctx.lastAdvisory,null);a.equal(win.AgriShield.detectedDisease,null);
  a.equal(ctx.uploadError.style.display,'block');
  a.equal(ctx.errorMessage.textContent,'Model result unavailable: invalid classification response.');
  a.equal(ctx.analyzeBtn.disabled,false);
 }
 for(const payload of [good,{...good,top_3_predictions:[good.top_3_predictions[0],{class:disease,confidence:.20005}]}]){
  const {seen,ctx}=await examine(payload);a.equal(seen.display.length,1);a.equal(ctx.lastPrediction,payload);
  a.equal(seen.confirm,0);a.equal(ctx.analyzeBtn.disabled,false);
 }
 const low=await examine({predicted_class:healthy,confidence:.39,top_3_predictions:[{class:healthy,confidence:.39},{class:disease,confidence:.36}]});
 a.equal(low.seen.display.length,0);a.equal(low.seen.confirm,1);a.equal(low.seen.vision,0);
 a.match(low.ctx.errorMessage.textContent,/inconclusive/);
 console.log('PASS legacy rank consistency, malformed response, stale state clearing, valid tolerance and low-score opt-in');
})().catch(e=>{console.error(e);process.exitCode=1});
