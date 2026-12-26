// Exact API-origin policy tests without browser traffic or provider access.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../frontend/dashboard/api-origin.js'),'utf8');
function resolve(hostname,configured){
 const window={location:{hostname}};if(configured!==undefined)window.AGRISHIELD_PUBLIC_API_ORIGIN=configured;
 vm.runInNewContext(source,{window,URL});
 return window.resolveAgriShieldApiOrigin();
}
for(const host of ['127.0.0.1','localhost','[::1]'])assert.equal(resolve(host), 'http://127.0.0.1:8000');
assert.equal(resolve('preview.example.invalid'),null);
assert.equal(resolve('preview.example.invalid','https://api.example.invalid'),'https://api.example.invalid');
assert.equal(resolve('127.0.0.1','https://api.example.invalid'),'https://api.example.invalid');
assert.equal(resolve('127.0.0.1','http://127.0.0.1:8000'),'http://127.0.0.1:8000');
for(const invalid of ['https://api.example.invalid/','https://api.example.invalid/predict','https://user:pass@api.example.invalid','https://api.example.invalid?query=1','https://api.example.invalid#x','http://api.example.invalid','https://localhost','http://127.0.0.1:8000','not-an-origin',{}])assert.equal(resolve('preview.example.invalid',invalid),null);
assert.equal(resolve('127.0.0.1','http://api.example.invalid'),null);
console.log('PASS shared API-origin policy: local-only fallback, canonical HTTPS, malformed/hosted loopback blocked');
