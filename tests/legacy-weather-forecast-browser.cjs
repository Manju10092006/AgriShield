// Legacy risk weather outlook. All provider replies and SDK code are synthetic fixtures.
// NODE_PATH=/path/to/node_modules ORIGIN=http://127.0.0.1:8765 WIDTH=390 node tests/legacy-weather-forecast-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390);
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let weatherCalls=0,sdkCalls=0,unexpectedAI=0,mode='valid',release=null;
  await page.addInitScript(()=>{
   localStorage.setItem('owm_api_key','fixture-key-not-real');
   localStorage.setItem('farm_lat','0');localStorage.setItem('farm_lon','0');
   localStorage.setItem('agrishield_voice_muted','true');
   window.weatherFixturePrompts=[];window.weatherFixtureSignIns=0;
   const realNow=Date.now.bind(Date);
   window.weatherFixtureClockOffset=0;
   Date.now=()=>realNow()+window.weatherFixtureClockOffset;
  });
  const start=Math.floor(Date.now()/1000)+3600;
  const fixture={cod:'200',list:[
   {dt:start,main:{temp:26,humidity:81},wind:{speed:10},rain:{'3h':17}},
   {dt:start+10800,main:{temp:36,humidity:20},wind:{speed:2}},
   {dt:start+21600,main:{temp:18,humidity:60},wind:{speed:0},rain:{'3h':0}}
  ]};
  const cors={'access-control-allow-origin':origin};
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===origin)return route.continue();
   if(u.origin==='https://api.openweathermap.org'&&u.pathname==='/data/2.5/forecast'){
    weatherCalls++;
    assert.equal(u.searchParams.get('appid'),'fixture-key-not-real');assert.equal(u.searchParams.get('units'),'metric');
    assert.ok(u.searchParams.has('lat')&&u.searchParams.has('lon'));assert.ok(!u.searchParams.has('cnt'));
    if(mode==='hold'){
     await new Promise(r=>{release=r});
     try{await route.fulfill({status:200,headers:cors,json:fixture})}catch{/* user aborted */}
     return;
    }
    if(mode==='failure')return route.fulfill({status:503,headers:cors,json:{cod:503,message:'fixture unavailable'}});
    if(mode==='malformed')return route.fulfill({status:200,headers:cors,json:{cod:'200',list:[{dt:start}]}});
    return route.fulfill({status:200,headers:cors,json:fixture});
   }
   if(u.origin==='https://js.puter.com'){
    sdkCalls++;
    return route.fulfill({status:200,contentType:'application/javascript',body:
      'window.puter={auth:{signIn(){window.weatherFixtureSignIns++;throw Error("No silent auth")}},ai:{async chat(prompt){window.weatherFixturePrompts.push(prompt);return \'{"summary":"Fixture weather summary","recommendation":"Must not render"}\'}}};'});
   }
   if(u.pathname.startsWith('/ai/'))unexpectedAI++;
   return route.abort();
  });
  await page.goto(origin+'/dashboard.html',{waitUntil:'load'});
  await page.waitForFunction(()=>!!window.AgriShieldAI);
  assert.equal(weatherCalls,0);assert.equal(sdkCalls,0);assert.equal(unexpectedAI,0);
  const link=page.locator('.sidebar-link[data-page="risk"]');
  if(width<=1024)await page.locator('#sidebarToggle').click();
  await link.click();
  const card=page.locator('#cropRiskForecastCard');await card.waitFor({state:'visible'});
  const status=page.locator('#forecastStatus'),body=page.locator('#forecastBody'),info=page.locator('#forecastExplanation');
  const lat=page.getByLabel('Latitude (−90 to 90)'),lon=page.getByLabel('Longitude (−180 to 180)');
  const saved=card.getByRole('button',{name:'Use configured location'}),request=card.getByRole('button',{name:'Request provider forecast'});
  const ask=page.locator('#requestForecastSummaryBtn'),clear=card.getByRole('button',{name:'Clear',exact:true});
  const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  assert.equal(await lat.inputValue(),'');assert.equal(await lon.inputValue(),'');
  assert.match(await status.textContent(),/No forecast loaded/);assert.equal(await body.locator('.weather-interval').count(),0);
  assert.equal(await ask.isVisible(),false);assert.ok(await noOverflow());
  for(const locator of [lat,lon,saved,request,clear]){
    const box=await locator.boundingBox();assert.ok(box&&box.x>=-1&&box.x+box.width<=width+1,'weather form control outside width');
  }
  await request.click();assert.equal(await lat.getAttribute('aria-invalid'),'true');assert.equal(weatherCalls,0);
  await saved.click();assert.equal(await lat.inputValue(),'0');assert.equal(await lon.inputValue(),'0');assert.equal(weatherCalls,0);
  await request.click();
  await page.waitForFunction(()=>document.querySelector('#forecastBody').querySelectorAll('.weather-interval').length===3);
  assert.match(await status.textContent(),/3 returned intervals \(UTC\)/);
  assert.match(await status.textContent(),/OpenWeather provider forecast.*Retrieved in this browser at .* UTC; provider issuance time not supplied/);
  assert.match(await status.textContent(),/expires within 30 minutes/);
  assert.match(await body.locator('.weather-interval').nth(1).textContent(),/Not reported/);
  assert.match(await body.locator('.weather-interval').first().textContent(),/Rain >15 mm \/ 3h/);
  assert.equal(await body.getAttribute('tabindex'),'0');assert.equal(weatherCalls,1);assert.equal(sdkCalls,0);assert.equal(unexpectedAI,0);
  assert.ok(await noOverflow());
  if(process.env.PREVIEW_DIR)await page.screenshot({path:process.env.PREVIEW_DIR+'/legacy-weather-'+width+'.png',fullPage:true});
  await ask.click();await page.waitForFunction(()=>document.querySelector('#forecastExplanation').textContent.includes('Fixture weather summary'));
  assert.equal(sdkCalls,1);assert.equal(await page.evaluate(()=>window.weatherFixtureSignIns),0);
  const prompts=await page.evaluate(()=>window.weatherFixturePrompts);
  assert.equal(prompts.length,1);assert.ok(!prompts[0].includes('fixture-key-not-real'));assert.ok(!prompts[0].includes('CROP_SENTINEL'));
  assert.match(await info.textContent(),/^Unverified AI weather summary/);assert.ok(!(await info.textContent()).includes('Must not render'));
  // Simulate returning after a suspended tab without sleeping or calling a provider.
  await page.evaluate(()=>{window.weatherFixtureClockOffset=30*60*1000;document.dispatchEvent(new Event('visibilitychange'));});
  assert.match(await status.textContent(),/Forecast display expired/);
  assert.equal(await body.locator('.weather-interval').count(),0);assert.equal(await ask.isVisible(),false);
  assert.equal(await info.textContent(),'');assert.equal(weatherCalls,1);
  assert.equal(await page.evaluate(()=>window.weatherFixturePrompts.length),1);assert.ok(await noOverflow());
  mode='hold';await request.click();
  for(let n=0;n<100&&!release;n++)await page.waitForTimeout(10);
  assert.ok(release,'fixture provider request pending');
  await lat.fill('1');release();await page.waitForTimeout(150);
  assert.equal(await body.locator('.weather-interval').count(),0);assert.equal(await ask.isVisible(),false);assert.match(await status.textContent(),/No forecast loaded/);
  mode='failure';await request.click();await page.waitForFunction(()=>document.querySelector('#forecastStatus').textContent.includes('No example values'));
  assert.equal(await body.locator('.weather-interval').count(),0);assert.equal(await ask.isVisible(),false);
  mode='malformed';await request.click();await page.waitForFunction(()=>document.querySelector('#forecastStatus').textContent.includes('No example values'));
  assert.equal(await body.locator('.weather-interval').count(),0);assert.ok(await noOverflow());
  await clear.click();assert.equal(await lat.inputValue(),'');assert.equal(await lon.inputValue(),'');
  await page.evaluate(()=>localStorage.removeItem('owm_api_key'));await lat.fill('0');await lon.fill('0');
  const count=weatherCalls;await request.click();assert.match(await status.textContent(),/not configured/);assert.equal(weatherCalls,count);
  assert.equal(sdkCalls,1);assert.equal(unexpectedAI,0);assert.deepEqual(errors,[]);
  console.log('PASS opt-in weather and lazy SDK startup, UTC values, missing rain, clear/stale/failure, no synthetic fallback; width',width);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
