// Browser smoke of Weather Intelligence's manual comparison. Synthetic values only.
// NODE_PATH=/path/to/node_modules ORIGIN=http://127.0.0.1:8765 WIDTH=390 node tests/legacy-rainfall-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390);
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try {
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let rainfallRequests=0;
  await page.addInitScript(()=>{
   let service;
   window.rainfallProviderCalls=0;
   Object.defineProperty(window,'AgriShieldAI',{configurable:true,get:()=>service,set:value=>{
    service=value;
    if(service&&typeof service.generateRainfallAI==='function'){
     service.generateRainfallAI=async()=>{window.rainfallProviderCalls++;return null;};
    }
   }});
  });
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin===origin)return route.continue();
   if(u.pathname.includes('rainfall-intelligence'))rainfallRequests++;
   // Existing unrelated provider calls on other routes are also blocked.
   return route.abort();
  });
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.AgriShieldAI);
  const link=page.locator('.sidebar-link[data-page="weather"]');
  if(width<=1024)await page.locator('#sidebarToggle').click();
  await link.click();
  const weather=page.locator('.page-section[data-page="weather"]');
  await weather.waitFor({state:'visible'});
  const observed=page.getByLabel('Observed rainfall (mm)'),reference=page.getByLabel('Reference rainfall (mm)');
  const result=page.locator('#rainfallAnomaly'),message=page.locator('#rainfallAnomalyMsg');
  const compare=weather.getByRole('button',{name:'Compare values'}),clear=weather.getByRole('button',{name:'Clear',exact:true});
  const select=page.getByLabel('Rainfall view (no data connected)');
  const verifyNoOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  assert.equal(await observed.inputValue(),'');assert.equal(await reference.inputValue(),'');
  assert.equal(await result.textContent(),'—');assert.match(await message.textContent(),/Not assessed/);
  assert.equal(await page.locator('#rainChart').isVisible(),false);
  assert.match(await page.locator('#rainSeriesStatus').textContent(),/No verified daily rainfall series/);
  assert.ok(!(await weather.textContent()).includes('14.3%'),'no synthetic rainfall claim at startup');
  assert.ok(await verifyNoOverflow(),'initial width');
  for(const input of [observed,reference,compare,clear,select]){
   const r=await input.boundingBox();assert.ok(r&&r.x>=-1&&r.x+r.width<=width+1);
  }
  await observed.focus();assert.equal(await observed.evaluate(el=>el===document.activeElement),true);
  await observed.fill('120');await reference.fill('100');await reference.press('Enter');
  assert.equal(await result.textContent(),'+20.0%');assert.match(await message.textContent(),/above the baseline you entered/);
  assert.match(await page.locator('#rainfallAdvisory').textContent(),/not a weather forecast, a measured crop risk/);
  await select.selectOption({label:'Delta North (example)'});
  assert.match(await page.locator('#rainSeriesStatus').textContent(),/No verified daily rainfall series/);
  assert.equal(await result.textContent(),'+20.0%');assert.equal(await observed.inputValue(),'120');
  await observed.fill('80');assert.equal(await result.textContent(),'—','edit invalidates stale value');
  await compare.click();assert.equal(await result.textContent(),'−20.0%');
  await reference.fill('0');await compare.click();
  assert.equal(await result.textContent(),'—');assert.equal(await reference.getAttribute('aria-invalid'),'true');
  assert.equal(await reference.evaluate(el=>el===document.activeElement),true);
  assert.match(await message.textContent(),/greater than 0/);
  await reference.fill('100');await observed.fill('-1');await compare.click();
  assert.equal(await observed.getAttribute('aria-invalid'),'true');
  await observed.fill('0');await compare.click();assert.equal(await result.textContent(),'−100.0%');
  assert.ok(await verifyNoOverflow(),'result width');
  if(process.env.PREVIEW_DIR)await page.screenshot({path:process.env.PREVIEW_DIR+'/legacy-rainfall-'+width+'.png',fullPage:true});
  await clear.click();assert.equal(await result.textContent(),'—');
  assert.equal(await observed.inputValue(),'');assert.equal(await reference.inputValue(),'');assert.equal(await observed.getAttribute('aria-invalid'),null);
  assert.equal(rainfallRequests,0);assert.equal(await page.evaluate(()=>window.rainfallProviderCalls),0);
  assert.deepEqual(errors,[]);
  console.log('PASS weather view: blank/manual, local positive/negative/zero, region isolation, invalid/clear, no rainfall provider; width',width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
