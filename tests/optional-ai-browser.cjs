// Built dist, isolated synthetic prediction/AI responses. No real provider traffic.
// AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid AGRISHIELD_PUBLIC_AI_ORIGIN=https://ai.example.invalid node scripts/build-vercel.mjs
// python -m http.server 8765 --bind 127.0.0.1 --directory dist
// NODE_PATH=/path/to/node_modules WIDTH=390 node tests/optional-ai-browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390),ai='https://ai.example.invalid',prediction='https://api.example.invalid';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try{
  const page=await browser.newPage({viewport:{width,height:900}});
  let mode='configured',accept=false,hold=false,pending=null,requests=[],unexpected=[],errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',async dialog=>{assert.equal(dialog.type(),'confirm');accept?await dialog.accept():await dialog.dismiss();});
  await page.addInitScript(()=>{
   window.fixtureAudio={created:0,played:0,paused:0};
   window.Audio=class{constructor(){window.fixtureAudio.created++}addEventListener(){}play(){window.fixtureAudio.played++;return Promise.resolve()}pause(){window.fixtureAudio.paused++}};
   window.SpeechRecognition=class{start(){this.onstart?.();this.onresult?.({results:[[{transcript:'How should I inspect a tomato crop?'}]]});this.onend?.()}stop(){this.onend?.()}};
   // Old preferences/keys are deliberately fake, and must not enable remote speech.
   localStorage.setItem('agrishield_openai_key','fixture-key-not-real');
   if(!localStorage.getItem('fixture-initialized')){
     localStorage.setItem('agrishield_voice_muted','false');
     localStorage.setItem('fixture-initialized','true');
   }
  });
  const cors={'access-control-allow-origin':origin};
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===origin){
    if(u.pathname==='/dashboard/api-config.js'&&mode!=='configured'){
     const value=mode==='changed'?'https://other-ai.example.invalid':mode==='invalid'?'http://untrusted.example.invalid':null;
     return route.fulfill({contentType:'application/javascript',body:'window.AGRISHIELD_PUBLIC_API_ORIGIN='+JSON.stringify(prediction)+';'+(value?'window.AGRISHIELD_PUBLIC_AI_ORIGIN='+JSON.stringify(value)+';':'')});
    }
    return route.continue();
   }
   if(u.origin===prediction&&u.pathname==='/predict')return route.fulfill({headers:cors,json:{predicted_class:'Tomato___Late_blight',confidence:.91,top_3_predictions:[{class:'Tomato___Late_blight',confidence:.91},{class:'Tomato___Early_blight',confidence:.08}]}});
   if(u.origin===ai&&u.pathname.startsWith('/ai/')){
    const body=route.request().postDataJSON();requests.push({path:u.pathname,body});
    assert.ok(!JSON.stringify(body).includes('fixture-key-not-real'));
    assert.equal(route.request().headers()['authorization'],undefined);
    if(u.pathname==='/ai/chat')return route.fulfill({headers:cors,json:{response:'Fixture crop response; verify independently.'}});
    if(u.pathname==='/ai/advisory')return route.fulfill({headers:cors,json:{advisory_markdown:'Fixture suggestion',immediate:'Fixture note',fertilizer:'Fixture fertilizer'}});
    if(u.pathname==='/ai/speak'){
     assert.ok(typeof body.text==='string'&&typeof body.language==='string');
     if(hold){
      await new Promise(resolve=>{pending=resolve});
      try{return await route.fulfill({headers:cors,contentType:'audio/wav',body:Buffer.alloc(200)})}catch{return;}
     }
     return route.fulfill({headers:cors,contentType:'audio/wav',body:Buffer.alloc(200)});
    }
   }
   if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpected.push(u.origin+u.pathname);
   return route.abort();
  });
  await page.goto(origin+'/dashboard.html');await page.waitForFunction(()=>!!window.AgriShieldVoice);
  assert.equal(await page.evaluate(()=>window.resolveAgriShieldAiOrigin()),ai);
  const voice=page.locator('#voiceToggle'),chat=page.locator('#chatWidget');
  const count=name=>requests.filter(r=>r.path==='/ai/'+name).length;
  async function go(name){if(await chat.evaluate(el=>el.classList.contains('is-open')))await page.locator('#chatToggle').click();if(width<=1024)await page.locator('#sidebarToggle').click();await page.locator('.sidebar-link[data-page="'+name+'"]').click();await page.locator('.page-section[data-page="'+name+'"]').waitFor({state:'visible'});}
  async function scan(){
   await go('crop');await page.locator('#fileInput').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:image});
   await page.waitForFunction(()=>!document.querySelector('#analyzeBtn').disabled);await page.locator('#analyzeBtn').click();
   await page.locator('#plantHealthCard').waitFor({state:'visible'});await page.waitForTimeout(1150);
  }
  async function openChat(){if(!(await chat.evaluate(el=>el.classList.contains('is-open'))))await page.locator('#chatToggle').click();await voice.waitFor({state:'visible'});}
  await scan();await page.locator('#langSelect').selectOption('te');await page.waitForTimeout(700);await page.locator('#langSelect').selectOption('en');await page.waitForTimeout(700);
  assert.equal(requests.length,0,'fresh browser/old unmuted preference must not call AI');
  await go('treatment');await page.locator('#requestAdvisoryBtn').click();
  await page.waitForFunction(()=>document.querySelector('#advisoryContent').textContent.includes('Fixture note'));
  const advisoryText=await page.locator('#advisoryContent').textContent();
  assert.match(advisoryText,/Unverified AI suggestions/);
  assert.match(advisoryText,/Fixture note/);
  assert.match(advisoryText,/Fixture fertilizer/);
  assert.equal(count('advisory'),1);assert.equal(count('speak'),0);
  await openChat();assert.equal(await voice.getAttribute('aria-pressed'),'false');
  accept=true;await page.locator('#voiceBtn').click();
  assert.equal(await page.locator('#chatInput').inputValue(),'How should I inspect a tomato crop?');
  assert.equal(count('chat'),0,'capture must not submit');
  await page.locator('#chatForm button[type="submit"]').click();
  await page.getByText('Fixture crop response; verify independently.').waitFor();
  assert.equal(count('chat'),1);assert.equal(count('speak'),0);
  accept=false;await voice.click();assert.equal(await voice.getAttribute('aria-pressed'),'false');assert.equal(count('speak'),0);
  accept=true;hold=true;await voice.click();
  await page.waitForFunction(()=>localStorage.getItem('agrishield_voice_origin_v1')==='https://ai.example.invalid');
  for(let n=0;n<100&&!pending;n++)await page.waitForTimeout(10);
  assert.ok(pending,'pending synthetic speech');assert.equal(count('speak'),1);
  await voice.click();assert.equal(await voice.getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>localStorage.getItem('agrishield_voice_origin_v1')),null);
  pending();hold=false;await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>window.fixtureAudio.created),0,'muted late reply must not create audio');
  await voice.click();await page.waitForFunction(()=>window.fixtureAudio.played===1);
  assert.equal(count('speak'),2);assert.equal(await voice.getAttribute('aria-pressed'),'true');
  await page.reload();await page.waitForFunction(()=>!!window.AgriShieldVoice);await openChat();
  assert.equal(await voice.getAttribute('aria-pressed'),'true','explicit origin consent persists');
  await scan();await page.waitForFunction(()=>window.fixtureAudio.played===1);
  assert.equal(count('speak'),3);
  // A different configured origin never inherits the original consent.
  mode='changed';await page.reload();await page.waitForFunction(()=>!!window.AgriShieldVoice);await openChat();
  assert.equal(await voice.getAttribute('aria-pressed'),'false');
  await scan();assert.equal(count('speak'),3);
  for(const value of ['unset','invalid']){
    mode=value;await page.reload();await page.waitForFunction(()=>!!window.AgriShieldVoice);await openChat();
    assert.equal(await voice.isDisabled(),true);assert.equal(await page.locator('#voiceConfigStatus').isVisible(),true);
    await scan();await go('treatment');assert.equal(await page.locator('#requestAdvisoryBtn').isDisabled(),true);
    assert.equal(await page.locator('#advisoryConfigStatus').isVisible(),true);
    await openChat();await page.locator('#chatInput').fill('Inspect tomato crop');await page.locator('#chatForm button[type="submit"]').click();
    await page.getByText('Optional AI service is not configured. No message was sent to a provider.').waitFor();
    assert.equal(count('chat'),1);assert.equal(count('advisory'),1);assert.equal(count('speak'),3);
  }
  // Restore original provider, consent persists only for original origin; revoke deliberately.
  mode='configured';await page.reload();await page.waitForFunction(()=>!!window.AgriShieldVoice);await openChat();
  assert.equal(await voice.getAttribute('aria-pressed'),'true');await voice.click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('agrishield_voice_origin_v1')),null);
  await page.reload();await page.waitForFunction(()=>!!window.AgriShieldVoice);await openChat();
  assert.equal(await voice.getAttribute('aria-pressed'),'false');await scan();assert.equal(count('speak'),3);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS built optional AI route, old/fresh voice off, deliberate chat/mic/advisory, scoped consent, stale mute, changed/unset/invalid config, width',width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
