// Built legacy photo-selection regression; generated PNG and corrupt bytes only.
// AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
// python -m http.server 8765 --bind 127.0.0.1 --directory dist
// WIDTH=390 NODE_PATH=/path/to/node_modules node tests/legacy-photo-selection-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
const api='https://api.example.invalid';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390);
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAA2ElEQVR4nO3QQRHAIADAMEDQjKAL31Ow65M9EgW9zufswbd1O+DvDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFB4AZ4zAb69Yfc1AAAAAElFTkSuQmCC','base64');
(async()=>{
 const bundled=process.env.AGRISHIELD_TEST_CHROMIUM?null:require('@sparticuz/chromium');
 const executablePath=process.env.AGRISHIELD_TEST_CHROMIUM||await bundled.executablePath();
 const args=bundled?bundled.args.filter(a=>!a.startsWith('--disable-web-security')):['--no-sandbox','--disable-dev-shm-usage'];
 const browser=await chromium.launch({executablePath,args,headless:true});
 try {
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  const requests=[],errors=[],unexpected=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',async d=>{unexpected.push('unexpected dialog');await d.dismiss();});
  const cors={'access-control-allow-origin':origin};
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   if(url.origin===api&&url.pathname==='/health')return route.fulfill({headers:cors,json:{status:'ok'}});
   if(url.origin===api&&url.pathname==='/predict'){
    requests.push(route.request().postDataBuffer()?.toString('latin1')||'');
    return route.fulfill({headers:cors,json:{predicted_class:'Tomato___Late_blight',confidence:.91,
     top_3_predictions:[{class:'Tomato___Late_blight',confidence:.91},{class:'Tomato___Early_blight',confidence:.08}]}});
   }
   if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))unexpected.push(url.origin+url.pathname);
   return route.abort();
  });
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof window.navigateTo==='function');
  assert.equal(await page.evaluate(()=>window.resolveAgriShieldApiOrigin()),api);
  if(width<=1024)await page.locator('#sidebarToggle').press('Enter');
  await page.locator('.sidebar-link[data-page="crop"]').press('Enter');
  await page.locator('.page-section[data-page="crop"]').waitFor({state:'visible'});
  const input=page.locator('#fileInput'), analyze=page.locator('#analyzeBtn');
  async function choose(name,buffer=image,mimeType='image/png'){
   await input.setInputFiles({name,mimeType,buffer});
  }
  async function ready(name){
   await page.waitForFunction(n=>document.querySelector('#previewName').textContent===n&&!document.querySelector('#analyzeBtn').disabled,name);
   assert.equal(await input.inputValue(),'');
   assert.ok(await page.locator('#previewImage').evaluate(async im=>{await im.decode();return im.naturalWidth===96&&im.naturalHeight===96;}));
   assert.ok(await page.locator('#uploadPreview').isVisible());
  }
  function fit(){return page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);}
  async function empty(){
   await page.locator('#uploadInner').waitFor({state:'visible'});
   assert.equal(await page.locator('#previewName').textContent(),'');
   assert.equal(await page.locator('#previewImage').getAttribute('src'),null);
   assert.equal(await page.locator('#uploadPreview').isVisible(),false);
   assert.equal(await page.locator('#uploadActions').isVisible(),false);
   assert.equal(await analyze.isDisabled(),true);
   assert.equal(await page.locator('#plantHealthCard').isVisible(),false);
   assert.equal(await page.evaluate(()=>window.AgriShield?.detectedDisease),null);
   assert.ok(await fit());
  }
  async function analyzePhoto(name,count){
   await analyze.click();
   await page.locator('#plantHealthCard').waitFor({state:'visible'});
   await page.waitForFunction(()=>!document.querySelector('#analyzeBtn').disabled);
   assert.equal(requests.length,count);
   assert.ok(requests[count-1].includes('filename="'+name+'"'),'wrong submitted photo name');
   assert.match(await page.locator('#healthExplanation').textContent(),/not a confirmed diagnosis/);
  }
  await choose('first-generated.png');await ready('first-generated.png');
  await analyzePhoto('first-generated.png',1);
  // A corrupt PNG replacement must clear old result and cannot be submitted.
  await choose('corrupt-generated.png',Buffer.from('not a PNG'));
  await page.getByText('Could not read that image. Choose another photo.',{exact:true}).waitFor();
  await empty();assert.equal(requests.length,1);
  // Recover through the same input; valid replacement must be the exact one sent.
  await choose('replacement-generated.png');await ready('replacement-generated.png');
  await analyzePhoto('replacement-generated.png',2);
  await choose('replacement-generated.png');await ready('replacement-generated.png');
  assert.equal(await page.locator('#plantHealthCard').isVisible(),false);
  await page.locator('#clearBtn').click();await empty();
  // Empty and unsupported selections never leave an old photo actionable.
  await choose('valid-again.png');await ready('valid-again.png');
  await choose('empty-generated.png',Buffer.alloc(0));
  await page.getByText('This file is empty. Choose another photo.',{exact:true}).waitFor();
  await empty();
  await choose('valid-again.png');await ready('valid-again.png');
  await choose('text-generated.txt',Buffer.from('fixture text'),'text/plain');
  await page.getByText('Please upload a PNG or JPEG image.',{exact:true}).waitFor();
  await empty();assert.equal(requests.length,2);
  await choose('final-generated.png');await ready('final-generated.png');
  await analyzePhoto('final-generated.png',3);
  assert.ok(await fit());assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('PASS built legacy selection: genuine synthetic PNG decode, corrupt/empty/unsupported reset, same-file reselect, clear, exact submitted photo; width',width,'requests',requests.length);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
