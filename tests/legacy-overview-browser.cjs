// Legacy overview route and evidence handoff; synthetic loopback fixtures only.
// NODE_PATH=/path/to/node_modules WIDTH=390 node tests/legacy-overview-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390);
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let predicts=0,providers=0;
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.continue();
    if(url.origin==='http://127.0.0.1:8000'&&url.pathname==='/predict'){
      predicts++;
      return route.fulfill({status:200,headers:{'access-control-allow-origin':origin},json:{
       predicted_class:'Tomato___Late_blight',confidence:.91,
       top_3_predictions:[{class:'Tomato___Late_blight',confidence:.91},{class:'Tomato___Early_blight',confidence:.08}]
      }});
    }
    if(/openweathermap|puter\.com|gemini|generativelanguage/.test(url.hostname)||url.pathname==='/ai/advisory')providers++;
    return route.abort();
  });
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof window.navigateTo==='function');
  const overview=page.locator('.page-section[data-page="dashboard"]');
  const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  const active=(name)=>page.locator('.page-section[data-page="'+name+'"]');
  async function useShortcut(name){
   const button=overview.locator('[data-overview-page="'+name+'"]');
   await button.focus();await page.keyboard.press('Enter');await active(name).waitFor({state:'visible'});
   assert.equal(await page.locator('.sidebar-link[data-page="'+name+'"]').getAttribute('aria-current'),'page');
   assert.equal(await page.locator('.topbar h1').evaluate(el=>el===document.activeElement),true);
   assert.equal(await page.evaluate(()=>localStorage.getItem('active_page')),name);
  }
  async function back(){
   if(width<=1024)await page.locator('#sidebarToggle').click();
   await page.locator('.sidebar-link[data-page="dashboard"]').click();
   await overview.waitFor({state:'visible'});
   assert.equal(await page.locator('.sidebar-link[data-page="dashboard"]').getAttribute('aria-current'),'page');
  }
  await overview.waitFor({state:'visible'});
  assert.match(await overview.locator('#overviewTitle').textContent(),/evidence, not guesses/);
  assert.equal(await overview.locator('.overview-protocol').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(20, 43, 50)');
  assert.equal(await overview.locator('[data-overview-page]').count(),8);
  assert.equal(await overview.locator('#overviewSamples').evaluate(el=>el.open),false);
  assert.equal(await overview.locator('#overviewRiskExample').evaluate(el=>el.open),false);
  assert.equal(await overview.locator('#dashTemp').isVisible(),false);
  assert.equal(await overview.locator('#riskChip').textContent(),'Example');
  assert.ok(await noOverflow(),'overview closed samples overflow');
  if(process.env.PREVIEW_DIR)await page.screenshot({path:process.env.PREVIEW_DIR+'/overview-'+width+'.png',fullPage:true});
  await overview.locator('#overviewSamples > summary').focus();await page.keyboard.press('Enter');
  assert.equal(await overview.locator('#overviewSamples').evaluate(el=>el.open),true);
  assert.match(await overview.locator('.overview-sample-disclosure').textContent(),/fictional interface examples/);
  assert.ok(await overview.locator('#dashTemp').isVisible());
  assert.equal(await overview.getByRole('button',{name:'Add New Task'}).isDisabled(),true);
  assert.ok(await noOverflow(),'overview expanded samples overflow');
  await overview.locator('#overviewSamples > summary').click();
  await overview.locator('#overviewRiskExample summary').click();
  assert.ok(await overview.locator('#riskChart').isVisible());
  assert.match(await overview.locator('#overviewRiskExample p').textContent(),/fictional example values/);
  assert.ok(await noOverflow(),'example chart overflow');
  await overview.locator('#overviewRiskExample summary').click();

  for(const [name,target] of [['risk','#weatherForecastForm'],['weather','#rainfallComparisonForm'],
      ['plant','#plantEmptyState'],['treatment','#treatmentEmptyState'],
      ['insurance','#insuranceCheckBtn'],['analytics','.page-empty-state'],['settings','#settingsLangSelect']]){
    await useShortcut(name);assert.ok(await active(name).locator(target).isVisible(),name+' target missing');await back();
  }
  assert.equal(providers,0,'navigation must not send provider requests');
  assert.equal(predicts,0);

  await useShortcut('crop');
  const input=page.locator('#fileInput');
  await input.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:image});
  await page.waitForFunction(()=>!document.querySelector('#analyzeBtn').disabled);
  await page.locator('#analyzeBtn').click();
  await page.locator('#plantHealthCard').waitFor({state:'visible'});
  await back();
  assert.equal(await overview.locator('#riskHeading').textContent(),'Crop image model result');
  assert.equal(await overview.locator('#riskChip').textContent(),'Model output');
  assert.equal(await overview.locator('#confidenceDisplay').isVisible(),true);
  assert.equal(await overview.locator('#confPercent').textContent(),'91.0%');
  assert.equal(await overview.locator('#confRiskBadge').textContent(),'Not assessed');
  assert.equal(await overview.locator('#overviewRiskExample').isVisible(),false);
  assert.ok(await noOverflow(),'overview model result overflow');
  if(process.env.PREVIEW_DIR)await page.screenshot({path:process.env.PREVIEW_DIR+'/overview-result-'+width+'.png',fullPage:true});
  await useShortcut('crop');await page.locator('#clearBtn').click();await back();
  assert.equal(await overview.locator('#confidenceDisplay').isVisible(),false);
  assert.equal(await overview.locator('#riskChip').textContent(),'Example');
  assert.equal(await overview.locator('#overviewRiskExample').evaluate(el=>el.hidden||el.open),false);
  assert.equal(predicts,1);assert.equal(providers,0);assert.deepEqual(errors,[]);
  console.log('PASS overview routes, focus, sample disclosures, honest scan handoff, clear, no provider calls or overflow, width',width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
