// Built-dist cross-workspace prediction rank regression. All results are synthetic.
// AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
// python -m http.server 8765 --bind 127.0.0.1 --directory dist
// WIDTH=390 NODE_PATH=... node tests/prediction-ranking-browser.cjs
// EXPECT_BASELINE=1 reproduces original legacy contradiction + companion impossible mass.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core'),bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765',api='https://api.example.invalid';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390),baseline=process.env.EXPECT_BASELINE==='1';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
const healthy='Tomato___healthy',disease='Tomato___Late_blight';
const good={predicted_class:healthy,confidence:.8,top_3_predictions:[{class:healthy,confidence:.8},{class:disease,confidence:.2}]};
const contradiction={predicted_class:healthy,confidence:.91,top_3_predictions:[{class:disease,confidence:.92}]};
const impossible={...good,top_3_predictions:[good.top_3_predictions[0],{class:disease,confidence:.4}]};
const tolerant={...good,top_3_predictions:[good.top_3_predictions[0],{class:disease,confidence:.20005}]};
const invalid=[
 contradiction,impossible,
 {...good,top_3_predictions:[]},{...good,top_3_predictions:null},
 {...good,top_3_predictions:[{class:healthy,confidence:.7}]},
 {...good,top_3_predictions:[good.top_3_predictions[0],{class:'Tomato healthy',confidence:.1}]},
 {...good,top_3_predictions:[good.top_3_predictions[0],{class:disease,confidence:.05},{class:'Third candidate',confidence:.1}]},
 {...good,top_3_predictions:[good.top_3_predictions[0],{class:'_   _',confidence:.1}]},
 {predicted_class:healthy,confidence:.39,top_3_predictions:[{class:disease,confidence:.39}]}
];
(async()=>{
 const executablePath=process.env.AGRISHIELD_TEST_CHROMIUM||await bundled.executablePath();
 const args=process.env.AGRISHIELD_TEST_CHROMIUM?['--no-sandbox','--disable-dev-shm-usage']:bundled.args.filter(arg=>!arg.startsWith('--disable-web-security'));
 const browser=await chromium.launch({executablePath,args});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  let payload=good,malformed=false,dialogs=0,requests=0,unexpected=[],errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('dialog',async dialog=>{dialogs++;assert.match(dialog.message(),/external AI Vision service/);await dialog.dismiss();});
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   if(url.origin===api&&url.pathname==='/health')return route.fulfill({headers:{'access-control-allow-origin':origin},json:{status:'ok'}});
   if(url.origin===api&&url.pathname==='/predict'){
    requests++;
    if(malformed)return route.fulfill({headers:{'access-control-allow-origin':origin},contentType:'application/json',body:'{"fixture":not-json}'});
    return route.fulfill({headers:{'access-control-allow-origin':origin},json:payload});
   }
   if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))unexpected.push(url.origin+url.pathname);
   return route.abort();
  });
  await page.goto(origin+'/dashboard/');
  await page.locator('#photo-file').setInputFiles({name:'generated.png',mimeType:'image/png',buffer:image});
  await page.locator('#primary-img').waitFor({state:'visible'});
  async function companion(value,title,showError=false,badJson=false){
   payload=value;malformed=badJson;
   await page.locator('#analyze').press('Enter');
   await page.waitForFunction(t=>document.querySelector('#result-title').textContent===t,title);
   assert.equal(await page.locator('#predictions').isVisible(),!showError);
   assert.equal(await page.locator('#save-exam-date').isDisabled(),showError);
   assert.equal(await page.locator('#analyze').isDisabled(),false);
   assert.equal(await page.locator('#primary-img').isVisible(),true);
  }
  if(baseline)await companion(impossible,'Tomato healthy');
  else{
   await companion(good,'Tomato healthy');
   for(const value of invalid)await companion(value,'Result unavailable',true);
   await companion(null,'Result unavailable',true,true);
   await companion(tolerant,'Tomato healthy');
   // Existing single-result compatibility is retained only in this workspace.
   await companion({predicted_class:healthy,confidence:.8},'Tomato healthy');
  }
  malformed=false;
  await page.getByRole('link',{name:'Open full dashboard'}).press('Enter');
  await page.waitForFunction(()=>typeof window.navigateTo==='function');
  if(width<=1024)await page.locator('#sidebarToggle').press('Enter');
  await page.locator('.sidebar-link[data-page="crop"]').press('Enter');
  await page.locator('#fileInput').setInputFiles({name:'legacy-generated.png',mimeType:'image/png',buffer:image});
  await page.waitForFunction(()=>!document.querySelector('#analyzeBtn').disabled);
  async function legacy(value,bad=false,badJson=false){
   payload=value;malformed=badJson;
   await page.locator('#analyzeBtn').press('Enter');
   if(bad){
    await page.waitForFunction(()=>document.querySelector('#uploadError').style.display==='block'&&!document.querySelector('#analyzeBtn').disabled);
    assert.match(await page.locator('#errorMessage').textContent(),/Model result unavailable: invalid classification response/);
    for(const id of ['plantHealthCard','topPredCard','confidenceDisplay','advisoryCard','treatmentCard'])
     assert.equal(await page.locator('#'+id).evaluate(el=>el.style.display),'none',id+' stale card');
    assert.equal(await page.locator('#riskChip').textContent(),'Example');
    assert.equal(await page.evaluate(()=>window.AgriShield?.detectedDisease),null);
   }else{
    await page.locator('#plantHealthCard').waitFor({state:'visible'});
    assert.equal(await page.locator('#healthLabel').textContent(),'Healthy-class candidate');
    assert.match(await page.locator('#healthExplanation').textContent(),/does not rule out disease/);
   }
   assert.ok(await page.locator('#previewImage').isVisible());
   assert.equal(await page.locator('#analyzeBtn').isDisabled(),false);
  }
  if(baseline){
   await legacy(contradiction);
   assert.match(await page.locator('#top3List').textContent(),/Late blight/);
   console.log('BASELINE companion accepted impossible mass and legacy showed conflicting healthy/late blight candidates');
  }else{
   await legacy(good);
   for(const value of invalid)await legacy(value,true);
   await legacy({predicted_class:healthy,confidence:.8},true);
   await legacy(null,true,true);
   assert.equal(dialogs,0,'invalid rank must not launch optional vision');
   await legacy(tolerant);
   payload={predicted_class:healthy,confidence:.39,top_3_predictions:[{class:healthy,confidence:.39},{class:disease,confidence:.36}]};malformed=false;
   await page.locator('#analyzeBtn').press('Enter');
   await page.waitForFunction(()=>document.querySelector('#uploadError').style.display==='block'&&!document.querySelector('#analyzeBtn').disabled);
   assert.match(await page.locator('#errorMessage').textContent(),/inconclusive/);
   assert.equal(dialogs,1);
   assert.equal(await page.locator('#confidenceDisplay').evaluate(el=>el.style.display),'none');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log('PASS both workspaces rank agreement/mass/malformed response, stale cards cleared, compatible valid ranks, low-score consent only; width',width,'requests',requests);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
