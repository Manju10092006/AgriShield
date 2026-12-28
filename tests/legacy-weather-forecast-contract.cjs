// Exact-function VM regression of the explicit weather outlook. No real provider calls.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../frontend/js/main.js'),'utf8');
const first=src.indexOf('  const WEATHER_FORECAST_URL'),last=src.indexOf('  /* ─── Rainfall comparison:',first);
assert.ok(first>=0&&last>first);const source=src.slice(first,last);
const elements=new Map(),listeners=new Map(),pending=[],aiPending=[],reads=[],timers=new Map();
const storage=new Map();let focus=null;
let fakeNow=Date.now();
class FixtureDate extends Date { static now(){return fakeNow;} }
function element(id){return {id,textContent:'',value:'',valueAsNumber:NaN,disabled:false,hidden:false,style:{},attrs:new Map(),children:[],
 append(...children){this.children.push(...children)},appendChild(child){this.children.push(child)},
 replaceChildren(...children){this.children=children},setAttribute(k,v){this.attrs.set(k,v)},removeAttribute(k){this.attrs.delete(k)},
 addEventListener(type,fn){listeners.set(id+':'+type,fn)},focus(){focus=id}}}
const get=id=>{if(!elements.has(id))elements.set(id,element(id));return elements.get(id)};
const ctx={doc:{getElementById:get,createElement:tag=>element(tag),addEventListener:(type,fn)=>listeners.set('document:'+type,fn)},window:{AgriShieldAI:{generateRiskForecastAI:async (...args)=>new Promise(resolve=>aiPending.push({args,resolve}))}},
 localStorage:{getItem:key=>{reads.push(key);return storage.get(key)??null}},currentLang:'en',
 fetch:(url,options)=>new Promise(resolve=>pending.push({url:String(url),options,resolve})),
 setTimeout:(fn,ms)=>{const id={ms};timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id),Date:FixtureDate,URL,URLSearchParams,AbortController,TextDecoder};
vm.createContext(ctx);vm.runInContext(source+'\ninitCropRiskForecast()',ctx);
const run=code=>vm.runInContext(code,ctx),status=get('forecastStatus'),body=get('forecastBody'),ask=get('requestForecastSummaryBtn'),info=get('forecastExplanation');
const lat=get('forecastLatitude'),lon=get('forecastLongitude');
const fire=(id,type)=>listeners.get(id+':'+type)({preventDefault(){}});
const gps=(a,b)=>{lat.valueAsNumber=a;lon.valueAsNumber=b};
const now=fakeNow,start=Math.floor(now/1000)+3600;
const fixture={cod:'200',list:[
 {dt:start,main:{temp:26,humidity:81},wind:{speed:10},rain:{'3h':17}},
 {dt:start+10800,main:{temp:36,humidity:20},wind:{speed:2}},
 {dt:start+21600,main:{temp:18,humidity:60},wind:{speed:0},rain:{'3h':0}}
]};
const response=(data,options={})=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'},...options});
const flush=async()=>{await Promise.resolve();await Promise.resolve();};
(async()=>{
 assert.match(status.textContent,/No forecast loaded/);assert.equal(pending.length,0);assert.deepEqual(reads,[]);assert.equal(aiPending.length,0);assert.equal(ask.hidden,true);
 fire('useSavedForecastLocationBtn','click');assert.match(status.textContent,/No valid configured location/);assert.equal(pending.length,0);
 storage.set('farm_lat','0');storage.set('farm_lon','0');fire('useSavedForecastLocationBtn','click');
 assert.equal(lat.value,'0');assert.equal(lon.value,'0');assert.match(status.textContent,/No request sent/);assert.equal(pending.length,0);
 gps(NaN,0);await fire('weatherForecastForm','submit');assert.equal(focus,'forecastLatitude');assert.equal(pending.length,0);
 gps(0,181);await fire('weatherForecastForm','submit');assert.equal(focus,'forecastLongitude');assert.equal(pending.length,0);
 gps(0,0);await fire('weatherForecastForm','submit');assert.match(status.textContent,/not configured/);assert.equal(pending.length,0);
 storage.set('owm_api_key','synthetic-test-key');
 const firstRequest=fire('weatherForecastForm','submit');assert.equal(pending.length,1);
 const url=new URL(pending[0].url);
 assert.equal(url.origin,'https://api.openweathermap.org');assert.equal(url.pathname,'/data/2.5/forecast');
 assert.equal(url.searchParams.get('lat'),'0');assert.equal(url.searchParams.get('lon'),'0');
 assert.equal(url.searchParams.get('units'),'metric');assert.equal(url.searchParams.get('appid'),'synthetic-test-key');
 assert.equal(pending[0].options.referrerPolicy,'no-referrer');assert.equal(pending[0].options.credentials,'omit');
 pending[0].resolve(response(fixture));await firstRequest;
 assert.match(status.textContent,/3 returned intervals \(UTC\)/);assert.equal(body.children.length,3);assert.equal(ask.hidden,false);
 assert.equal(aiPending.length,0);assert.equal(body.children[0].children[0].textContent,new Date(start*1000).toISOString().slice(0,16).replace('T',' ')+' UTC');
 const rainValue=body.children[1].children[1].children[2].children[1].textContent;
 assert.equal(rainValue,'Not reported');assert.match(body.children[0].children[2].textContent,/Rain >15 mm \/ 3h/);
 assert.ok(!body.children[0].children[2].textContent.includes('Critical'));
 const ai=fire('requestForecastSummaryBtn','click');assert.equal(aiPending.length,1);
 const [payload,crop,lang]=aiPending[0].args;assert.equal(payload.length,3);assert.equal(crop,null);assert.equal(lang,'en');
 assert.ok(!JSON.stringify(payload).includes('synthetic-test-key'));assert.deepEqual(Object.keys(payload[0]),['timeUtc','tempC','humidityPercent','rainMm3h','windKmh']);
 aiPending[0].resolve({summary:'Fixture weather summary',recommendation:'Must not render'});await ai;
 assert.match(info.textContent,/^Unverified AI weather summary/);assert.ok(!info.textContent.includes('Must not render'));
 const lateAI=fire('requestForecastSummaryBtn','click');assert.equal(aiPending.length,2);
 fire('weatherForecastForm','reset');aiPending[1].resolve({summary:'STALE SUMMARY'});await lateAI;
 assert.equal(body.children.length,0);assert.equal(info.textContent,'');assert.equal(ask.hidden,true);
 gps(0,0);const late=fire('weatherForecastForm','submit');assert.equal(pending.length,2);
 fire('forecastLatitude','input');assert.equal(pending[1].options.signal.aborted,true);
 pending[1].resolve(response(fixture));await late;assert.equal(body.children.length,0);assert.match(status.textContent,/No forecast loaded/);
 const failure=fire('weatherForecastForm','submit');pending[2].resolve(response({cod:'401',message:'synthetic error'}, {status:401}));await failure;
 assert.match(status.textContent,/No example values were substituted/);assert.equal(body.children.length,0);
 const shapeError=fire('weatherForecastForm','submit');pending[3].resolve(response({cod:'200',list:[]}));await shapeError;
 assert.equal(body.children.length,0);assert.equal(ask.hidden,true);
 const oversize=fire('weatherForecastForm','submit');pending[4].resolve(new Response('x'.repeat(1024*1024+1),{headers:{'content-type':'application/json'}}));await oversize;
 assert.equal(body.children.length,0);assert.match(status.textContent,/unavailable/);
 ctx.testFixture=fixture;ctx.testNow=now;
 assert.equal(run('validateWeatherForecast(testFixture,testNow).length'),3);
 for(const expression of [
  '({cod:"200",list:Array(41).fill(testFixture.list[0])})',
  '({cod:"200",list:[testFixture.list[0],testFixture.list[0]]})',
  '({cod:"200",list:[{...testFixture.list[0],dt:0}]})',
  '({cod:"200",list:[{...testFixture.list[0],main:{temp:20,humidity:101}}]})',
  '({cod:"200",list:[{...testFixture.list[0],wind:{speed:-1}}]})',
  '({cod:"200",list:[{...testFixture.list[0],rain:{"3h":-1}}]})'
 ])assert.throws(()=>run('validateWeatherForecast('+expression+',testNow)'),/Invalid/);
 assert.equal(run('weatherCoordinate("",-90,90)'),null);assert.equal(run('weatherCoordinate(null,-90,90)'),null);
 assert.equal(run('weatherCoordinate("0",-90,90)'),0);
 assert.equal(pending.length,5);assert.equal(aiPending.length,2);
 const fresh=fire('weatherForecastForm','submit');pending[5].resolve(response(fixture));await fresh;
 assert.match(status.textContent,/Retrieved in this browser at .* UTC; provider issuance time not supplied/);
 assert.match(status.textContent,/expires within 30 minutes/);
 const timer=[...timers.entries()].find(([id])=>id.ms===1800000);assert.ok(timer);
 const lateSummary=fire('requestForecastSummaryBtn','click');assert.equal(aiPending.length,3);
 fakeNow+=1800000;timer[1]();
 assert.match(status.textContent,/display expired/);assert.equal(body.children.length,0);assert.equal(ask.hidden,true);
 aiPending[2].resolve({summary:'STALE SUMMARY'});await lateSummary;
 assert.equal(info.textContent,'');assert.equal(pending.length,6);
 const resumed=fire('weatherForecastForm','submit');pending[6].resolve(response(fixture));await resumed;
 fakeNow+=1800000;listeners.get('document:visibilitychange')();
 assert.match(status.textContent,/display expired/);assert.equal(body.children.length,0);
 await fire('requestForecastSummaryBtn','click');assert.equal(aiPending.length,3);assert.equal(pending.length,7);
 const old=fire('weatherForecastForm','submit');
 const nearExpiry={cod:'200',list:[{...fixture.list[0],dt:Math.floor((fakeNow-10800000+1000)/1000)}]};
 pending[7].resolve(response(nearExpiry));await old;
 const shortest=[...timers.entries()].find(([id])=>id.ms>=0&&id.ms<=1000);assert.ok(shortest);
 shortest[1]();assert.match(status.textContent,/display expired/);assert.equal(body.children.length,0);assert.equal(pending.length,8);
 console.log('PASS weather: no startup, opt-in zero coordinates, UTC units, absent rain, bounds, malformed/size/error, clear/stale, optional summary without key/crop');
})().catch(e=>{console.error(e);process.exitCode=1});
