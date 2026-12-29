// Synthetic file-selection lifecycle tests against exact legacy upload entrypoint.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const main = fs.readFileSync(path.join(__dirname, '../frontend/js/main.js'), 'utf8');
const entry = main.slice(main.indexOf('  function initUploadZone() {'), main.indexOf('  /* ─── Display Prediction Results ─── */'));
function deferred() {let resolve,reject; const promise=new Promise((a,b)=>{resolve=a;reject=b}); return {promise,resolve,reject};}
function setup() {
  const nodes = new Map(), readers=[], images=[], messages=[];
  const get = id => {
    if (!nodes.has(id)) nodes.set(id,{style:{}, handlers:{}, value:'', addEventListener(name, fn){this.handlers[name]=fn;}, removeAttribute(name){delete this[name];},classList:{add(){},remove(){}}});
    return nodes.get(id);
  };
  const ctx={doc:{getElementById:get},selectedFile:null,isAnalyzing:false,PREDICT_URL:'/predict',MAX_FILE_SIZE:10*1024*1024,
    hideResultCards(){},toast(msg){messages.push(msg)},formatBytes:n=>String(n),
    FileReader:class{readAsDataURL(file){this.file=file;readers.push(this)}},
    Image:class{naturalWidth=32;naturalHeight=32; decode(){this.pending=deferred();images.push(this);return this.pending.promise;}}
  };
  vm.createContext(ctx); vm.runInContext(entry+'\ninitUploadZone();',ctx);
  const choose=(name,size=64,type='image/png')=>{const f={name,size,type};const node=get('fileInput');node.files=[f];node.value='file';node.handlers.change({target:node}); return f;};
  const next=()=>new Promise(setImmediate);
  const finishRead=async reader=>{reader.result='data:fixture,'+reader.file.name;reader.onload({target:reader});await next();};
  const ready=async(name)=>{const file=choose(name);await finishRead(readers.at(-1));images.at(-1).pending.resolve();await next();return file;};
  const empty=()=>{assert.equal(ctx.selectedFile,null);assert.equal(get('uploadPreview').style.display,'none');assert.equal(get('uploadActions').style.display,'none');assert.equal(get('analyzeBtn').disabled,true)};
  return {ctx,get,readers,images,messages,choose,next,finishRead,ready,empty};
}
test('a replacement stays unavailable until its own valid preview is decoded',async()=>{
 const s=setup(),old=await s.ready('old.png');assert.equal(s.ctx.selectedFile,old);
 const newer=s.choose('new.png');s.empty();assert.equal(s.get('fileInput').value,'');
 await s.finishRead(s.readers.at(-1));s.empty();s.images.at(-1).pending.resolve();await s.next();
 assert.equal(s.ctx.selectedFile,newer);assert.equal(s.get('previewName').textContent,'new.png');assert.equal(s.get('analyzeBtn').disabled,false);
});
test('read and decode failure recover to an empty, non-submittable selection',async()=>{
 const s=setup();await s.ready('old.png');s.choose('read-failure.png');s.readers.at(-1).onerror();await s.next();s.empty();assert.match(s.messages.at(-1),/Could not read/);
 s.choose('bad-decode.png');await s.finishRead(s.readers.at(-1));s.images.at(-1).pending.reject(new Error('bad image'));await s.next();s.empty();assert.match(s.messages.at(-1),/Could not read/);
 await s.ready('retry.png');assert.equal(s.ctx.selectedFile.name,'retry.png');
});
test('stale image decode cannot overwrite a later preview',async()=>{
 const s=setup();s.choose('old.png');await s.finishRead(s.readers.at(-1));const old=s.images.at(-1);await s.ready('new.png');old.pending.resolve();await s.next();
 assert.equal(s.ctx.selectedFile.name,'new.png');assert.equal(s.get('previewName').textContent,'new.png');
});
test('clear and invalid replacement discard pending selections',async()=>{
 const s=setup();s.choose('pending.png');const reader=s.readers.at(-1);s.get('clearBtn').handlers.click();await s.finishRead(reader);s.empty();assert.equal(s.images.length,0);
 await s.ready('old.png');s.choose('not-image.txt',12,'text/plain');s.empty();assert.match(s.messages.at(-1),/PNG or JPEG/);
 s.choose('empty.png',0);s.empty();assert.match(s.messages.at(-1),/empty/);
 s.choose('oversize.png',11*1024*1024);s.empty();assert.match(s.messages.at(-1),/10 MB/);
});
test('oversize decoded dimensions never become the selected photo',async()=>{
 const s=setup();s.choose('huge.png');await s.finishRead(s.readers.at(-1));const image=s.images.at(-1); image.naturalWidth=5000;image.naturalHeight=5000;image.pending.resolve();await s.next();s.empty();assert.match(s.messages.at(-1),/20 megapixels/);
});
