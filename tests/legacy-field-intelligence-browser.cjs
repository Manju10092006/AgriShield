// Visual and interaction smoke for the Field Intelligence legacy dashboard.
// Loopback-only test; no real model, AI provider, weather API or user photo.
// NODE_PATH=/path/to/node_modules ORIGIN=http://127.0.0.1:8765 WIDTH=390 node tests/legacy-field-intelligence-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390);
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try {
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let predicts=0,advisories=0;
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin)return route.continue();
    if(u.origin==='http://127.0.0.1:8000'&&u.pathname==='/predict'){
      predicts++;
      return route.fulfill({status:200,headers:{'access-control-allow-origin':origin},json:{
        predicted_class:'Tomato___Late_blight',confidence:.91,
        top_3_predictions:[{class:'Tomato___Late_blight',confidence:.91},{class:'Tomato___Early_blight',confidence:.08}]
      }});
    }
    if(u.pathname==='/ai/advisory')advisories++;
    return route.abort();
  });
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.AgriShieldAI);
  const link=page.locator('.sidebar-link[data-page="crop"]');
  const toggle=page.locator('#sidebarToggle');
  assert.equal(await page.locator('.sidebar-nav svg').count(),9);
  assert.equal(await link.getAttribute('aria-label'),'Crop Detection');
  assert.equal(await page.locator('.sidebar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(20, 43, 50)');
  assert.equal(await page.locator('.main').evaluate(el=>document.querySelector('.field-protocol')!==null),true);
  if(width<=1024){
    await toggle.focus();await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#sidebarToggle').getAttribute('aria-expanded')==='true');
    assert.equal(await page.locator('#sidebarClose').evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();await link.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  }else{
    await page.locator('#sidebarExpandBtn').click();
    await page.waitForFunction(()=>document.querySelector('.app-shell').classList.contains('sidebar-expanded'));
    assert.equal(await page.locator('.sidebar-link[data-page="crop"] .sidebar-label').isVisible(),true);
    assert.equal(await page.locator('#sidebarExpandBtn').getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#sidebarExpandBtn').getAttribute('aria-label'),'Collapse sidebar');
    await page.locator('#sidebarExpandBtn').click();await link.click();
    const compact=page.getByRole('button',{name:'Open exposure view'});
    assert.ok(await compact.isVisible());
    assert.ok(await compact.evaluate(el=>el.getBoundingClientRect().width<=44&&el.closest('.sidebar').scrollWidth<=el.closest('.sidebar').clientWidth+1));
    assert.equal(await page.locator('.sidebar-foot-card p').isVisible(),false);
  }
  const section=page.locator('.page-section[data-page="crop"]');
  await section.waitFor({state:'visible'});
  assert.equal(await link.getAttribute('aria-current'),'page');
  assert.equal(await section.locator('.crop-mast h2').textContent(),'Review a crop photograph.');
  assert.equal(await page.locator('#uploadZone').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(28, 44, 48)');
  assert.equal(await page.locator('.crop-readout').evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(36, 67, 72)');
  const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  assert.ok(await noOverflow(),'crop empty state overflow');
  for(const selector of ['#langSelect','.topbar-search input','.topbar-icon-btn','.topbar-profile']){
    const r=await page.locator(selector).boundingBox();assert.ok(r&&r.x>=-1&&r.x+r.width<=width+1,selector+' not in viewport');
  }
  const input=page.locator('#fileInput');
  assert.equal(await input.getAttribute('aria-label'),'Choose crop photograph');
  await input.focus();
  assert.equal(await page.locator('#uploadZone').evaluate(el=>el.matches(':focus-within')),true);
  await input.blur();
  if(process.env.PREVIEW_DIR)await page.screenshot({path:process.env.PREVIEW_DIR+'/legacy-field-empty-'+width+'.png',fullPage:true});
  await input.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:image});
  await page.waitForFunction(()=>document.querySelector('#previewName').textContent==='fixture.png'&&!document.querySelector('#analyzeBtn').disabled);
  assert.ok(await page.locator('#previewImage').isVisible());
  assert.ok(await noOverflow(),'selected photo overflow');
  await page.locator('#analyzeBtn').click();
  await page.locator('#plantHealthCard').waitFor({state:'visible'});
  assert.match(await page.locator('#healthExplanation').textContent(),/91\.0%.*not a confirmed diagnosis/);
  assert.equal(await page.locator('#severityText').textContent(),'NOT ASSESSED');
  assert.equal(await page.locator('#top3List .top3-item').count(),2);
  assert.equal(advisories,0);
  assert.equal(predicts,1);
  assert.ok(await noOverflow(),'result overflow');
  if(process.env.PREVIEW_DIR)await page.screenshot({path:process.env.PREVIEW_DIR+'/legacy-field-result-'+width+'.png',fullPage:true});
  await page.locator('#clearBtn').click();
  assert.equal(await page.locator('#plantHealthCard').isVisible(),false);
  assert.ok(await page.locator('#uploadInner').isVisible());
  assert.deepEqual(errors,[]);
  console.log('PASS legacy Field Intelligence crop: accessible navigation, bounded controls, upload/clear, honest synthetic candidate, width',width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
