// Generated image and intercepted predictions only. No actual model or provider.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:18772';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390);
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args});
 try {
  const page=await browser.newPage({viewport:{width,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('agrishield_voice_muted','true'));
  let candidate='Tomato___Late_blight',calls=0;
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin)return route.continue();
    if(u.origin==='https://api.example.invalid'&&u.pathname==='/predict'){
      calls++;
      return route.fulfill({status:200,headers:{'access-control-allow-origin':origin},json:{predicted_class:candidate,confidence:.92,top_3_predictions:[{class:candidate,confidence:.92},{class:'Fixture___alternative',confidence:.05}]}});
    }
    return route.abort();
  });
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  const go=async key=>{
    if(width<=1024)await page.locator('#sidebarToggle').click();
    await page.locator('.sidebar-link[data-page="'+key+'"]').click();
    await page.locator('.page-section[data-page="'+key+'"]').waitFor({state:'visible'});
  };
  const get=id=>page.locator('#'+id).textContent();
  const scan=async label=>{
    await go('crop');
    candidate=label;
    await page.locator('#fileInput').setInputFiles({name:label+'.png',mimeType:'image/png',buffer:image});
    await page.waitForFunction(()=>!document.querySelector('#analyzeBtn').disabled);
    await page.locator('#analyzeBtn').click();
    await page.waitForFunction(()=>document.querySelector('#plantHealthCard').style.display==='flex'&&!document.querySelector('#analyzeBtn').disabled);
    assert.match(await get('healthExplanation'),/92\.0%.*not a confirmed diagnosis/);
    assert.equal(await get('severityText'),'NOT ASSESSED');
    await go('plant');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  await scan('Tomato___Late_blight');
  assert.equal(await get('pfSciName'),'Solanum lycopersicum');
  assert.match(await get('plantReferenceStatus'),/Bundled general reference.*not a field measurement/);
  await scan('App___Fixture');
  assert.equal(await get('pfName'),'App');
  assert.equal(await get('pfSciName'),'Not available');
  for(const id of ['envSun','envSoil','envPH','envTemp','envWater'])assert.equal(await get(id),'Not available');
  assert.equal(await get('pestList'),'No reference available');
  assert.equal(await get('diseaseList'),'No reference available');
  assert.equal(await page.locator('#similarPlants').locator('div').count(),0);
  assert.match(await get('plantReferenceStatus'),/No bundled crop reference matches/);
  assert.equal(await page.locator('#plantReferenceStatus').getAttribute('role'),'status');
  await scan('Corn_(maize)___Fixture');
  assert.equal(await get('pfSciName'),'Zea mays');
  assert.match(await get('plantReferenceStatus'),/Bundled general reference/);
  assert.equal(calls,3);assert.deepEqual(errors,[]);
  console.log('PASS crop reference known -> unknown partial match -> explicit alias; uncertainty and width',width);
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
