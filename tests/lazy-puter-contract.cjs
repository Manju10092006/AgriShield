// Exact integration-layer VM test. Fake SDK only; no network or provider sign-in.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../frontend/js/agrishield-ai.js'),'utf8');
function sandbox(){
 const scripts=[],listeners=[],timers=new Map(),requests=[],responses=[];let signIns=0,played=0,paused=0;
 const window={addEventListener(type,fn){listeners.push(type)},speechSynthesis:{cancel(){}}};
 const doc={createElement(tag){assert.equal(tag,'script');return{remove(){this.removed=true}}},
 head:{appendChild(script){scripts.push(script)}}};
 const context={window,document:doc,get puter(){return window.puter},
 console:{log(){},warn(){},error(){}},
 setTimeout(fn,ms){const key={ms};timers.set(key,fn);return key},clearTimeout(key){timers.delete(key)}};
 vm.createContext(context);vm.runInContext(source,context);
 const sdk={auth:{signIn(){signIns++;throw Error('automatic auth is prohibited')}},
  ai:{async chat(...args){requests.push(args);return responses.shift()},
      async txt2speech(text){requests.push([text,'voice']);return{addEventListener(){},async play(){played++},pause(){paused++}}}}};
 return {window,service:window.AgriShieldAI,sdk,scripts,listeners,timers,requests,responses,
          counts:()=>({signIns,played,paused})};
}
(async()=>{
 const s=sandbox(),api=s.service;
 assert.equal(s.scripts.length,0);assert.ok(!s.listeners.includes('load'));assert.equal(s.window.AgriShield.puterReady,false);
 assert.equal(await api.generateRiskForecastAI([],null,'en'),null);assert.equal(s.scripts.length,0);
 // Two concurrent explicit entrypoints share a single deferred SDK request.
 const p1=api.initPuter(),p2=api.initPuter();assert.equal(p1,p2);assert.equal(s.scripts.length,1);
 assert.equal(s.scripts[0].src,'https://js.puter.com/v2/');assert.equal(s.scripts[0].referrerPolicy,'no-referrer');
 s.window.puter=s.sdk;s.scripts[0].onload();assert.equal(await p1,true);assert.equal(await p2,true);
 assert.equal(s.window.AgriShield.puterReady,true);assert.equal(s.counts().signIns,0);
 s.responses.push({message:{content:'{"crop":"Fixture tomato","disease":"Fixture condition","description":"Fixture observation"}'}});
 const vision=await api.analyzeImageWithVisionAI('data:image/png;base64,fixture');
 assert.equal(vision.source,'vision_puter');assert.equal(vision.crop,'Fixture tomato');assert.equal('confidence' in vision,false);
 s.responses.push({message:{content:'{"advisory_markdown":"Fixture advisory","organic":"Fixture note"}'}});
 assert.equal((await api.generatePuterAdvisory('Fixture condition','Fixture tomato',.5,'en')).organic,'Fixture note');
 s.responses.push('Fixture chat answer');assert.equal(await api.chatWithPuter('Fixture question',{},'en'),'Fixture chat answer');
 await api.speakWithPuter('Fixture voice','en');assert.equal(s.counts().played,1);api.stopSpeaking();assert.equal(s.counts().paused,1);
 const weather=[{timeUtc:'2026-12-27T03:00:00.000Z',tempC:27,humidityPercent:81,rainMm3h:null,windKmh:14}];
 s.responses.push('{"summary":"Fixture weather only","recommendation":"Must not retain"}');
 const result=await api.generateRiskForecastAI(weather,'CROP_SENTINEL','en');assert.equal(result.summary,'Fixture weather only');assert.equal('recommendation' in result,false);
 const prompt=s.requests[s.requests.length-1][0];assert.ok(!prompt.includes('CROP_SENTINEL'));assert.match(prompt,/not reported/);assert.match(prompt,/Do not invent/);
 assert.equal(s.scripts.length,1);assert.equal(s.counts().signIns,0);
 // Failures do not claim readiness, and the next explicit call can retry.
 const f=sandbox();const fail=f.service.initPuter();f.scripts[0].onerror();await assert.rejects(fail,/unavailable/);
 assert.equal(f.window.AgriShield.puterReady,false);assert.equal(f.scripts[0].removed,true);
 const retry=f.service.initPuter();assert.equal(f.scripts.length,2);
 f.window.puter=f.sdk;f.scripts[1].onload();assert.equal(await retry,true);assert.equal(f.counts().signIns,0);
 console.log('PASS lazy optional SDK: no load/sign-in startup, dedup/retry, explicit vision/advisory/chat/voice/weather with fake SDK');
})().catch(e=>{console.error(e);process.exitCode=1});
