// Exact browser and build API-origin policy tests without network or output writes.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../frontend/dashboard/api-origin.js'),'utf8');
function resolve(hostname,configured,kind='prediction'){
 const window={location:{hostname}};
 if(configured!==undefined)window[kind==='prediction'?'AGRISHIELD_PUBLIC_API_ORIGIN':'AGRISHIELD_PUBLIC_AI_ORIGIN']=configured;
 vm.runInNewContext(source,{window,URL});
 return kind==='prediction'?window.resolveAgriShieldApiOrigin():window.resolveAgriShieldAiOrigin();
}
const kinds=['prediction','ai'];
const canonicalLoopback=[
 'localhost','localhost.','localhost..','farm.localhost','farm.localhost.',
 '127.0.0.1','127.0.0.2','127.255.255.255','127.0.0.0',
 '[::1]','[::ffff:7f00:1]','[::ffff:7f00:2]','[::ffff:7fff:ffff]',
 '[::7f00:1]','[::ffff:0:7f00:1]'
];
const aliases=['127.1','0x7f000001','2130706433','LOCALHOST','[0:0:0:0:0:0:0:1]','[::ffff:127.0.0.2]'];
for(const host of canonicalLoopback)assert.equal(new URL('https://'+host).hostname,host);
for(const host of aliases)assert.notEqual(new URL('https://'+host).origin,'https://'+host);

for(const host of ['127.0.0.1','localhost','[::1]']){
 assert.equal(resolve(host), 'http://127.0.0.1:8000');
 assert.equal(resolve(host,undefined,'ai'),null);
}
for(const host of [...canonicalLoopback,'preview.example.invalid'].filter(x=>!['127.0.0.1','localhost','[::1]'].includes(x))){
 assert.equal(resolve(host),null,'implicit development fallback must stay restricted: '+host);
 assert.equal(resolve(host,undefined,'ai'),null);
}
for(const kind of kinds){
 for(const host of [...canonicalLoopback,...aliases]){
  assert.equal(resolve('preview.example.invalid','https://'+host,kind),null,kind+' blocked '+host);
  assert.equal(resolve('preview.example.invalid','http://'+host,kind),null);
 }
 for(const normal of ['https://api.example.invalid','https://example.localhost.evil.invalid','https://127.example.invalid','https://[2001:db8::1]','https://[::ffff:7e00:1]']){
  assert.equal(resolve('preview.example.invalid',normal,kind),normal);
  assert.equal(resolve('127.0.0.1',normal,kind),normal);
 }
 assert.equal(resolve('127.0.0.1','http://127.0.0.1:8000',kind),'http://127.0.0.1:8000');
 assert.equal(resolve('127.0.0.1','http://127.0.0.2:8000',kind),null,'do not widen local HTTP allowlist');
 assert.equal(resolve('127.0.0.2','http://127.0.0.1:8000',kind),null,'do not widen local page allowlist');
 for(const invalid of ['https://api.example.invalid/','https://api.example.invalid/predict','https://user:pass@api.example.invalid','https://api.example.invalid?query=1','https://api.example.invalid#x','http://api.example.invalid','not-an-origin',{}])
  assert.equal(resolve('preview.example.invalid',invalid,kind),null);
}

// Execute the exact build logic with fs methods mocked. Invalid configuration
// must be rejected before any output directory removal or file write.
const build=fs.readFileSync(path.join(__dirname,'../scripts/build-vercel.mjs'),'utf8')
 .replace(/^import \{[^}]+\} from 'node:fs';\n/,'')
 .replaceAll('import.meta.url',"'file:///fixture/scripts/build-vercel.mjs'");
function checkBuild(prediction,ai){
 const operations=[];
 let error=null;
 const record=()=>operations.push('mutation');
 try{vm.runInNewContext(build,{URL,process:{env:{AGRISHIELD_PUBLIC_API_ORIGIN:prediction,AGRISHIELD_PUBLIC_AI_ORIGIN:ai}},
 copyFileSync:record,mkdirSync:record,rmSync:record,writeFileSync:record});}
 catch(err){error=err;}
 return{error,operations};
}
for(const host of [...canonicalLoopback,...aliases]){
 const value='https://'+host;
 for(const [prediction,ai] of [[value,undefined],['https://api.example.invalid',value]]){
  const result=checkBuild(prediction,ai);
  assert.ok(result.error,value+' rejected by build');assert.equal(result.operations.length,0);
 }
}
const valid=checkBuild('https://api.example.invalid','https://ai.example.invalid');
assert.equal(valid.error,null);assert.ok(valid.operations.length>0);
assert.equal(checkBuild('https://api.example.invalid',undefined).error,null);
console.log('PASS shared prediction/AI origin policy: canonical loopback aliases, exact local fallback, public normal hosts, build rejects before output mutation; no DNS lookup');
