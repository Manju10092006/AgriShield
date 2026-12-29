// Combined journey against the *built dist* directory, not frontend source.
// AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
// python -m http.server 8765 --bind 127.0.0.1 --directory dist
// NODE_PATH=/path/to/node_modules WIDTH=390 node tests/built-workspace-journey.cjs
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const fixtureApi='https://api.example.invalid';
const width=Number(process.env.WIDTH||390),height=width>=1000?900:844;
const primary=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAA2ElEQVR4nO3QQRHAIADAMEDQjKAL31Ow65M9EgW9zufswbd1O+DvDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFB4AZ4zAb69Yfc1AAAAAElFTkSuQmCC','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try{
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
  let health=0,predictions=[],weather=0,unexpected=[],localErrors=[],pageErrors=[],invalidConfig=false;
  page.on('pageerror',e=>pageErrors.push(String(e)));
  page.on('response',res=>{if(res.url().startsWith(origin+'/')&&res.status()>=400)localErrors.push(res.url().slice(origin.length));});
  // Isolated fixture browser only: no real provider credentials or saved photos.
  await page.addInitScript(()=>{
   localStorage.setItem('agrishield_voice_muted','true');
   localStorage.setItem('owm_api_key','fixture-key-not-real');
  });
  const cors={'access-control-allow-origin':origin};
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===origin){
    if(invalidConfig&&u.pathname==='/dashboard/api-config.js')return route.fulfill({contentType:'application/javascript',body:'window.AGRISHIELD_PUBLIC_API_ORIGIN="http://unconfigured.example.invalid";'});
    return route.continue();
   }
   if(u.origin===fixtureApi&&u.pathname==='/health'){health++;return route.fulfill({headers:cors,json:{status:'ok'}});}
   if(u.origin===fixtureApi&&u.pathname==='/predict'){
    predictions.push(route.request().postData());
    const confidence=predictions.length===1?.57:.91;
    return route.fulfill({headers:cors,json:{predicted_class:'Tomato___Late_blight',confidence,top_3_predictions:[{class:'Tomato___Late_blight',confidence},{class:'Tomato___Early_blight',confidence:predictions.length===1?.25:.08}]}});
   }
   if(u.origin==='https://api.openweathermap.org'&&u.pathname==='/data/2.5/forecast'){
    weather++;assert.equal(u.searchParams.get('appid'),'fixture-key-not-real');assert.equal(u.searchParams.get('units'),'metric');
    return route.fulfill({headers:cors,json:{cod:'200',list:[{dt:Math.floor(Date.now()/1000)+3600,main:{temp:26,humidity:81},wind:{speed:10}}]}});
   }
   // Legacy webfont assets may be requested; abort without outbound network.
   if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpected.push(u.origin+u.pathname);
   return route.abort();
  });
  const shot=async name=>{if(process.env.PREVIEW_DIR)await page.screenshot({path:path.join(process.env.PREVIEW_DIR,'journey-'+name+'-'+width+'.png'),fullPage:true});};
  const fit=async label=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow');
  async function keyboard(locator){await locator.focus();await page.keyboard.press('Enter');}
  const active=name=>page.locator('.page-section[data-page="'+name+'"]');
  async function toOverview(){
   if(width<=1024)await page.locator('#sidebarToggle').click();
   await keyboard(page.locator('.sidebar-link[data-page="dashboard"]'));
   await active('dashboard').waitFor({state:'visible'});
  }
  async function shortcut(name){
   await keyboard(active('dashboard').locator('[data-overview-page="'+name+'"]'));
   await active(name).waitFor({state:'visible'});
   assert.equal(await page.locator('.sidebar-link[data-page="'+name+'"]').getAttribute('aria-current'),'page');
   assert.ok(await page.locator('.topbar h1').evaluate(el=>el===document.activeElement));
  }
  await page.goto(origin+'/');await page.locator('img').evaluate(im=>im.decode());
  const cta=page.getByRole('link',{name:'Start crop examination'});
  const box=await cta.boundingBox();assert.ok(box&&box.y+box.height<=height,'landing CTA above fold');
  assert.equal(await page.getByRole('link',{name:'Full dashboard',exact:true}).getAttribute('href'),'./dashboard.html');
  await fit('landing');await shot('01-landing');
  await keyboard(cta);await page.waitForURL('**/dashboard/');
  await page.getByText('API REACHABLE · MODEL NOT VERIFIED').waitFor();
  assert.equal(await page.evaluate(()=>window.resolveAgriShieldApiOrigin()),fixtureApi);
  await fit('companion');await shot('02-companion');
  await page.locator('#photo-file').setInputFiles({name:'companion-fixture.png',mimeType:'image/png',buffer:primary});
  await page.locator('#primary-img').waitFor({state:'visible'});
  assert.equal(await page.locator('#analyze').isDisabled(),false);
  await page.locator('#analyze').click();await page.getByText('Inconclusive result',{exact:true}).waitFor();
  assert.ok(predictions[0].includes('companion-fixture.png'));await fit('companion result');await shot('03-companion-result');
  // Direct link, no detour or programmatic navigation.
  await keyboard(page.getByRole('link',{name:'Open full dashboard'}));await page.waitForURL('**/dashboard.html');
  await page.waitForFunction(()=>typeof window.navigateTo==='function');
  assert.equal(await page.evaluate(()=>window.resolveAgriShieldApiOrigin()),fixtureApi);
  await active('dashboard').waitFor({state:'visible'});
  assert.equal(await page.locator('.topbar h1').textContent(),'Field Intelligence');
  assert.equal(await page.locator('#overviewSamples').evaluate(el=>el.open),false);
  assert.equal(await page.locator('#confidenceDisplay').isVisible(),false,'no implicit photo/result transfer');
  assert.equal(weather,0);await fit('legacy overview');await shot('04-legacy-overview');

  await shortcut('crop');
  await page.locator('#fileInput').setInputFiles({name:'legacy-fixture.png',mimeType:'image/png',buffer:primary});
  await page.waitForFunction(()=>!document.querySelector('#analyzeBtn').disabled);
  await page.locator('#analyzeBtn').click();await page.locator('#plantHealthCard').waitFor({state:'visible'});
  assert.match(await page.locator('#healthExplanation').textContent(),/not a confirmed diagnosis/);
  assert.equal(await page.locator('#severityText').textContent(),'NOT ASSESSED');
  assert.ok(predictions[1].includes('legacy-fixture.png'));
  await fit('legacy crop');await shot('05-legacy-crop');
  await toOverview();assert.equal(await page.locator('#confPercent').textContent(),'91.0%');
  await shortcut('risk');assert.equal(weather,0);
  assert.match(await page.locator('#forecastStatus').textContent(),/No forecast loaded/);
  await page.locator('#forecastLatitude').fill('0');await page.locator('#forecastLongitude').fill('0');
  await page.locator('#fetchWeatherForecastBtn').click();
  await page.waitForFunction(()=>document.querySelectorAll('#forecastBody .weather-interval').length===1);
  assert.equal(weather,1);assert.match(await page.locator('#forecastStatus').textContent(),/UTC/);
  assert.match(await page.locator('#forecastBody').textContent(),/Not reported/);
  await fit('weather');await shot('06-weather');
  await toOverview();await shortcut('weather');
  await page.locator('#rainfallObserved').fill('120');await page.locator('#rainfallBaseline').fill('100');
  await page.locator('#rainfallComparisonForm button[type="submit"]').click();
  assert.match(await page.locator('#rainfallAnomaly').textContent(),/20/);
  assert.match(await page.locator('#rainfallAdvisory').textContent(),/not a weather forecast/);
  assert.equal(weather,1);await fit('rainfall');await shot('07-rainfall');
  if(width<=1024)await page.locator('#sidebarToggle').click();
  await keyboard(page.getByRole('link',{name:'AgriShield home'}));await page.waitForURL('**/index.html');
  await page.getByRole('link',{name:'Start crop examination'}).waitFor();
  assert.equal(predictions.length,2);assert.ok(health>=1);assert.equal(weather,1);
  // Explicit invalid configuration must block submission even from a loopback test page.
  invalidConfig=true;
  await page.goto(origin+'/dashboard/');await page.getByText('API NOT CONFIGURED · LOCAL PHOTO INSPECTION ONLY').waitFor();
  await page.locator('#photo-file').setInputFiles({name:'disabled-fixture.png',mimeType:'image/png',buffer:primary});
  await page.locator('#primary-img').waitFor({state:'visible'});
  assert.equal(await page.locator('#analyze').isDisabled(),true);
  await keyboard(page.getByRole('link',{name:'Open full dashboard'}));await page.waitForURL('**/dashboard.html');
  await page.waitForFunction(()=>typeof window.navigateTo==='function');
  if(await active('dashboard').isVisible())await shortcut('crop');
  else{if(width<=1024)await page.locator('#sidebarToggle').click();await keyboard(page.locator('.sidebar-link[data-page="crop"]'));}
  await page.locator('#legacyApiConfigurationStatus').waitFor({state:'visible'});
  await page.locator('#fileInput').setInputFiles({name:'disabled-legacy.png',mimeType:'image/png',buffer:primary});
  await page.locator('#previewImage').waitFor({state:'visible'});
  assert.equal(await page.locator('#analyzeBtn').isDisabled(),true);
  assert.equal(predictions.length,2);assert.equal(weather,1);assert.deepEqual(localErrors,[]);assert.deepEqual(pageErrors,[]);assert.deepEqual(unexpected,[]);
  console.log('PASS built landing/companion/legacy journey, configured predictions, explicit weather/rainfall, route focus, no missing assets or unhandled external attempts, invalid config disabled, width',width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
