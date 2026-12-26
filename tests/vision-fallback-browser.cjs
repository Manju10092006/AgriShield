// Actual legacy dashboard browser regression; serve frontend directory over loopback.
// NODE_PATH=/path/to/node_modules ORIGIN=http://127.0.0.1:8765 node tests/vision-fallback-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
const width=Number(process.env.WIDTH||390);
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try {
  const page=await browser.newPage({viewport:{width,height:844}});
  // Explicit synthetic optional-AI config; the advisory service is stubbed below.
  await page.addInitScript(()=>{window.AGRISHIELD_PUBLIC_AI_ORIGIN='https://ai.example.invalid';});
  let score=.39996,allow=false,dialogs=0,predictCalls=0,externalRequests=0;
  const cors={'access-control-allow-origin':origin};
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin)return route.continue();
    if(u.origin==='http://127.0.0.1:8000'&&u.pathname==='/predict'){
      predictCalls++;
      return route.fulfill({status:200,headers:cors,json:{predicted_class:'Tomato___Late_blight',confidence:score,top_3_predictions:[{class:'Tomato___Late_blight',confidence:score},{class:'Tomato___healthy',confidence:.35},{class:'Tomato___Early_blight',confidence:1-score-.35}]}})
    }
    externalRequests++;
    return route.abort();
  });
  page.on('dialog',async d=>{assert.equal(d.type(),'confirm');assert.match(d.message(),/external AI Vision service/);dialogs++;allow?await d.accept():await d.dismiss()});
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.AgriShieldAI);
  const cropLink=page.locator('.sidebar-link[data-page="crop"]');
  const toggle=page.locator('#sidebarToggle'),close=page.locator('#sidebarClose'),sidebar=page.locator('#sidebar');
  assert.equal(await page.locator('.sidebar-link.active').getAttribute('data-page'),'dashboard');
  if(width<=1024){
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await sidebar.evaluate(e=>e.inert),true);
    await toggle.focus();
    await page.keyboard.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.equal(await close.evaluate(e=>e===document.activeElement),true);
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await toggle.evaluate(e=>e===document.activeElement),true);
    await toggle.click();
    await close.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();
    await cropLink.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await sidebar.evaluate(e=>e.inert),true);
    assert.equal(await toggle.evaluate(e=>e===document.activeElement),true);
  } else {
    assert.equal(await sidebar.evaluate(e=>e.inert),false);
    assert.equal(await toggle.isVisible(),false);
    await cropLink.click();
  }
  await page.locator('#uploadCard').waitFor({state:'visible'});
  await page.evaluate(()=>{
    window.fixture={vision:0,advisory:0,reply:{source:'vision_puter',crop:'Fixture tomato',disease:'Fixture disease',confidence:.7},release:null,lastImage:null};
    window.AgriShieldAI.analyzeImageWithVisionAI=async data=>{window.fixture.vision++;window.fixture.lastImage=data;return window.fixture.reply};
    window.GeminiAdvisory={getAdvisory:async()=>{window.fixture.advisory++;return new Promise(resolve=>{window.fixture.release=()=>resolve({organicTreatment:['Stale fixture advisory'],fertilizerRecommendation:'Stale fertilizer'});})}};
  });
  let input=page.locator('#fileInput'),analyze=page.locator('#analyzeBtn'),status=page.locator('#errorMessage');
  async function upload(name){await input.setInputFiles({name,mimeType:'image/png',buffer:image});await page.waitForFunction(n=>document.querySelector('#previewName').textContent===n&&!document.querySelector('#analyzeBtn').disabled,name);}
  async function low(expect,callCount){await analyze.click();await page.waitForFunction(()=>document.querySelector('#uploadError').style.display==='block'&&document.querySelector('#errorMessage').textContent.includes('inconclusive'));
    const msg=await status.textContent();assert.match(msg,/39\.996% top candidate/);if(expect)assert.ok(msg.includes(expect),msg);else assert.ok(!msg.includes('Unverified AI suggestion'));
    assert.ok(!msg.includes('70%'));
    for(const id of ['plantHealthCard','topPredCard','severityCard','advisoryCard','treatmentCard','recoveryCard','fertilizerCard','confidenceDisplay'])assert.equal(await page.locator('#'+id).evaluate(el=>el.style.display),'none',id);
    assert.equal(await page.locator('#chatContext').textContent(),'Context: No confirmed crop identification');
    assert.equal(await page.evaluate(()=>window.AgriShield.detectedDisease),null);
    assert.equal(await page.evaluate(()=>window.fixture.vision),callCount);
  }
  await upload('first.png');await low(null,0);assert.equal(dialogs,1);
  allow=true;await upload('accepted.png');await low('Unverified AI suggestion: Fixture tomato / Fixture disease',1);
  assert.equal(await page.evaluate(()=>window.fixture.lastImage),'data:image/png;base64,'+image.toString('base64'));
  await page.evaluate(()=>window.fixture.reply={source:'failed'});
  await upload('failed.png');await low('second opinion was unavailable',2);
  score=.4;await upload('high.png');await analyze.click();
  await page.waitForFunction(()=>document.querySelector('#confidenceDisplay').style.display==='flex'&&!document.querySelector('#analyzeBtn').disabled);
  assert.equal(dialogs,3);assert.equal(await page.evaluate(()=>window.fixture.vision),2);assert.match(await page.locator('#chatContext').textContent(),/Tomato Late blight \(40\.0% score, unconfirmed\)/);
  assert.equal(await page.evaluate(()=>window.fixture.advisory),0);
  // Structured advice is now explicit and remains stale-safe after another scan.
  await page.evaluate(()=>window.navigateTo('treatment'));
  await page.locator('#requestAdvisoryBtn').click();
  await page.waitForFunction(()=>window.fixture.advisory===1);
  await page.evaluate(()=>window.navigateTo('crop'));
  score=.39996;allow=false;await upload('next.png');await low(null,2);
  await page.evaluate(()=>window.fixture.release());await page.waitForTimeout(400);
  assert.equal(await page.locator('#advisoryContent').textContent(),'');
  assert.equal(await page.locator('#treatImmediate').textContent(),'—');
  assert.equal(await page.locator('#fertName').textContent(),'—');
  assert.equal(await page.evaluate(()=>window.fixture.advisory),1);
  assert.equal(predictCalls,5);assert.equal(dialogs,4);
  console.log('PASS low decline, accepted unverified second opinion, failure, threshold .4, delayed stale advisory; width',width,'blocked unrelated requests',externalRequests);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
