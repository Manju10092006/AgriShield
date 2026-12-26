// Legacy result-evidence regression. Run with loopback frontend server and pinned
// playwright-core / @sparticuz/chromium on NODE_PATH, WIDTH=390 or 1440.
// All inference/advice responses are synthetic, intercepted or stubbed; no real provider.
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
  const page=await browser.newPage({viewport:{width,height:844}});
  // Explicit synthetic optional-AI config; the advisory service is stubbed below.
  await page.addInitScript(()=>{window.AGRISHIELD_PUBLIC_AI_ORIGIN='https://ai.example.invalid';});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const cors={'access-control-allow-origin':origin};
  let candidate='Tomato___Late_blight',score=.92,alternative=.05,predictCalls=0;
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin)return route.continue();
    if(u.origin==='http://127.0.0.1:8000'&&u.pathname==='/predict'){
      predictCalls++;
      return route.fulfill({status:200,headers:cors,json:{predicted_class:candidate,confidence:score,top_3_predictions:[
       {class:candidate,confidence:score},{class:'Tomato___Early_blight',confidence:alternative}
      ]}});
    }
    return route.abort();
  });
  page.on('dialog',async d=>await d.dismiss());
  await page.goto(origin+'/dashboard.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.AgriShieldAI);
  const go=async key=>{
    if(width<=1024)await page.locator('#sidebarToggle').click();
    await page.locator('.sidebar-link[data-page="'+key+'"]').click();
    await page.locator('.page-section[data-page="'+key+'"]').waitFor({state:'visible'});
  };
  await page.evaluate(()=>{
    window.fixture={calls:0,pending:[],mode:'resolve'};
    window.GeminiAdvisory={getAdvisory:async()=>{
      window.fixture.calls++;
      if(window.fixture.mode==='reject')throw new Error('synthetic unavailable');
      return new Promise(resolve=>window.fixture.pending.push(resolve));
    }};
  });
  const text=async id=>page.locator('#'+id).textContent();
  const scan=async(name,valid=true)=>{
    await go('crop');
    await page.locator('#fileInput').setInputFiles({name,mimeType:'image/png',buffer:image});
    await page.waitForFunction(n=>document.querySelector('#previewName').textContent===n&&!document.querySelector('#analyzeBtn').disabled,name);
    await page.locator('#analyzeBtn').click();
    await page.waitForFunction(good=>!document.querySelector('#analyzeBtn').disabled &&
      document.querySelector(good?'#plantHealthCard':'#uploadError').style.display===(good?'flex':'block'),valid);
  };
  const assertUnassessed=async expected=>{
    assert.equal(await text('confPercent'),expected);
    assert.equal(await text('confRiskBadge'),'Not assessed');
    assert.equal(await text('severityText'),'NOT ASSESSED');
    assert.match(await text('severityExplanation'),/does not measure/);
    assert.equal(await text('recoveryDays'),'Not estimated');
    assert.match(await text('treatRecovery'),/^Not estimated/);
    assert.match(await text('timelineRecovery'),/no recovery date/);
    for(const id of ['timelineStep2','timelineStep3'])assert.deepEqual(await page.locator('#'+id).evaluate(e=>[e.classList.contains('active'),e.classList.contains('completed')]),[false,false]);
    assert.equal(await text('fertNPK'),'Not assessed');
    assert.equal(await text('fertFrequency'),'Not assessed');
    assert.equal(await page.locator('#fieldRiskBody tr:first-child td:first-child').textContent(),'Delta-19A');
    assert.match(await text('riskSubtitle'),/not a diagnosis, severity or field-risk estimate/);
    assert.equal(await page.locator('#severityCard .severity-bar-track').count(),0);
  };
  await scan('high.png');await assertUnassessed('92.0%');
  assert.match(await text('healthExplanation'),/92\.0%.*not a confirmed diagnosis/);
  assert.equal(await page.evaluate(()=>window.fixture.calls),0);
  await go('treatment');
  await page.locator('#requestAdvisoryBtn').click();
  await page.waitForFunction(()=>window.fixture.calls===1);
  // Supersede first advice before it resolves; healthy class is still unconfirmed.
  candidate='Tomato___healthy';score=.91;alternative=.07;
  await scan('healthy.png');await assertUnassessed('91.0%');
  assert.equal(await text('healthLabel'),'Healthy-class candidate');
  assert.match(await text('healthExplanation'),/does not rule out disease/);
  await page.evaluate(()=>window.fixture.pending[0]({organicTreatment:['STALE fixture'],fertilizerRecommendation:'STALE fixture fertilizer'}));
  await page.waitForTimeout(250);
  assert.ok(!(await text('advisoryContent')).includes('STALE'));
  assert.ok(!(await text('treatOrganic')).includes('STALE'));
  assert.equal(await text('fertName'),'Not assessed');
  // Explicit advice for current result is labeled unverified, with no invented NPK/timing.
  await go('treatment');await page.locator('#requestAdvisoryBtn').click();
  await page.waitForFunction(()=>window.fixture.calls===2);
  await page.evaluate(()=>window.fixture.pending[1]({organicTreatment:['Fixture organic information'],fertilizerRecommendation:'Fixture fertilizer'}));
  await page.waitForFunction(()=>document.querySelector('#advisoryContent').style.display==='block'&&document.querySelector('#fertName').textContent.includes('Fixture fertilizer'));
  assert.match(await text('advisoryContent'),/Unverified AI suggestions/);
  assert.match(await text('treatOrganic'),/^Unverified AI suggestion: Fixture organic information/);
  assert.match(await text('fertName'),/^Unverified AI suggestion: Fixture fertilizer/);
  assert.equal(await text('fertNPK'),'Not assessed');
  assert.equal(await text('fertFrequency'),'Not assessed');
  assert.match(await text('treatRecovery'),/^Not estimated/);
  // Close model scores are candidates, not diagnosis or severity.
  candidate='Tomato___Late_blight';score=.4;alternative=.39;
  await scan('ambiguous.png');await assertUnassessed('40.0%');
  assert.match(await text('healthExplanation'),/Compare the alternatives/);
  assert.equal(await text('advisoryContent'),'');
  await go('treatment');await page.evaluate(()=>window.fixture.mode='reject');
  await page.locator('#requestAdvisoryBtn').click();
  await page.waitForFunction(()=>document.querySelector('#advisoryError').style.display==='block');
  assert.equal(await text('fertName'),'Not assessed');
  assert.match(await text('treatImmediate'),/Confirm the crop and symptoms/);
  score=.39996;alternative=.39;await scan('low.png',false);
  assert.match(await text('errorMessage'),/inconclusive/);
  for(const id of ['plantHealthCard','severityCard','advisoryCard','treatmentCard','recoveryCard','fertilizerCard','confidenceDisplay'])assert.equal(await page.locator('#'+id).evaluate(e=>e.style.display),'none');
  assert.equal(await text('riskChip'),'Example');
  assert.match(await text('riskSubtitle'),/Example data only/);
  assert.equal(await text('advisoryContent'),'');
  candidate='Tomato___Late_blight';score=1.2;await scan('invalid.png',false);
  assert.match(await text('errorMessage'),/invalid classification response/);
  assert.equal(await page.evaluate(()=>window.fixture.calls),3);
  assert.equal(predictCalls,5);
  assert.deepEqual(errors,[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log('PASS high and healthy candidates, near tie, low/invalid, unverified opt-in, stale advice, failed provider; width',width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
