// Built-dir accessibility and responsive reflow audit. Synthetic fixtures only.
// AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
// python -m http.server 8765 --bind 127.0.0.1 --directory dist
// WIDTH=320/390/768/1440 NODE_PATH=... node tests/workspace-accessibility-browser.cjs
// Emulated 200% reflow: WIDTH=720 HEIGHT=450 DPR=2 (720 CSS px in a 1440 physical px viewport).
// Set EXPECT_BASELINE=1 to reproduce closed-chat keyboard and contrast defects on the original build.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright-core'),bundled=require('@sparticuz/chromium');
const origin=process.env.ORIGIN||'http://127.0.0.1:8765',api='https://api.example.invalid';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const width=Number(process.env.WIDTH||390),height=Number(process.env.HEIGHT||900),dpr=Number(process.env.DPR||1);
const baseline=process.env.EXPECT_BASELINE==='1';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1V8AAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
 try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,reducedMotion:'reduce'});
  const errors=[],unexpected=[];let predicts=0,health=0;
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   if(url.origin===api&&url.pathname==='/health'){health++;return route.fulfill({status:503,headers:{'access-control-allow-origin':origin},json:{status:'fixture unavailable'}});}
   if(url.origin===api&&url.pathname==='/predict'){predicts++;return route.fulfill({status:503,headers:{'access-control-allow-origin':origin},json:{detail:'Crop prediction unavailable.'}});}
   if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))unexpected.push(url.origin+url.pathname);
   return route.abort();
  });
  const shot=async name=>{if(process.env.PREVIEW_DIR)await page.screenshot({path:path.join(process.env.PREVIEW_DIR,'a11y-'+name+'-'+width+'x'+height+'-dpr'+dpr+'.png'),fullPage:true});};
  const fit=async label=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' horizontal overflow');
  const horizontal=async locator=>{
   const b=await locator.boundingBox();assert.ok(b&&b.width>0&&b.x>=-1&&b.x+b.width<=width+1,'clipped control: '+await locator.getAttribute('id'));
  };
  async function key(locator){await locator.focus();await page.keyboard.press('Enter');}
  async function contrast(selector){
   return page.locator(selector).evaluate(el=>{
    const rgb=value=>{const parts=value.match(/[\d.]+/g).map(Number);return [parts[0],parts[1],parts[2],parts[3]??1];};
    const luminosity=color=>color.slice(0,3).map(channel=>{const n=channel/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;}).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
    const fg=rgb(getComputedStyle(el).color);
    let current=el,bg=[255,255,255,1],layers=[];
    while(current){const layer=rgb(getComputedStyle(current).backgroundColor);if(layer[3]>0)layers.push(layer);if(layer[3]===1)break;current=current.parentElement;}
    for(const layer of layers.reverse())bg=[...layer.slice(0,3).map((value,i)=>value*layer[3]+bg[i]*(1-layer[3])),1];
    const values=[luminosity(fg),luminosity(bg)].sort((a,b)=>b-a);
    return {foreground:fg,background:bg,ratio:(values[0]+.05)/(values[1]+.05)};
   });
  }
  if(!baseline){
   await page.goto(origin+'/');await page.locator('img').evaluate(im=>im.decode());
   await fit('landing');await horizontal(page.getByRole('link',{name:'Full dashboard',exact:true}));
   await horizontal(page.getByRole('link',{name:'Start crop examination'}));
   assert.equal(await page.locator('.action').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
   const skip=page.getByRole('link',{name:'Skip to content'});await page.keyboard.press('Tab');assert.equal(await skip.evaluate(el=>el===document.activeElement),true);
   await page.keyboard.press('Enter');await page.waitForURL('**/#main');
   await shot('landing');
   await key(page.getByRole('link',{name:'Start crop examination'}));await page.waitForURL('**/dashboard/');
   await page.getByText('API UNAVAILABLE',{exact:true}).waitFor();
   await fit('companion');await horizontal(page.getByRole('link',{name:'Open full dashboard'}));
   const chooser=page.waitForEvent('filechooser');await key(page.getByRole('button',{name:'Choose photo'}));await (await chooser).setFiles({name:'synthetic.png',mimeType:'image/png',buffer:image});
   await page.locator('#primary-img').waitFor({state:'visible'});
   await key(page.getByRole('button',{name:'Analyze crop photo'}));await page.getByText('Prediction unavailable',{exact:true}).waitFor();
   assert.equal(await page.locator('#predictions').isVisible(),false);
   assert.equal(await page.locator('#result-title').evaluate(el=>el===document.activeElement),true);
   await fit('unavailable examination');await shot('companion-unavailable');
   await key(page.getByRole('link',{name:'Open full dashboard'}));await page.waitForURL('**/dashboard.html');
  }else await page.goto(origin+'/dashboard.html');
  await page.waitForFunction(()=>typeof window.navigateTo==='function');
  const panel=page.locator('.chat-panel'),toggle=page.locator('#chatToggle'),input=page.locator('#chatInput');
  const chat=page.locator('#chatWidget');
  await page.locator('.page-section[data-page="dashboard"]').waitFor({state:'visible'});
  if(!baseline){
   await fit('legacy overview');
   assert.equal(await page.locator('#overviewSamples').evaluate(el=>el.open),false);
   assert.equal(await page.locator('#dashTemp').isVisible(),false);
   for(const selector of ['#langSelect','.topbar-search input','.topbar-icon-btn','.topbar-profile','#chatToggle'])await horizontal(page.locator(selector));
   if(width<=1024){
    await key(page.locator('#sidebarToggle'));assert.equal(await page.locator('#sidebarClose').evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#sidebarToggle').evaluate(el=>el===document.activeElement),true);
   }
   assert.equal(await page.locator('.chat-toggle-dot').evaluate(el=>getComputedStyle(el).animationName),'none');
  }
  await toggle.focus();await page.keyboard.press('Tab');
  const keyboardInClosed=await panel.evaluate(el=>el.contains(document.activeElement));
  if(baseline){
   assert.equal(await panel.evaluate(el=>getComputedStyle(el).opacity),'0');
   assert.equal(keyboardInClosed,true,'expected invisible closed-chat keyboard target');
   await key(toggle);await chat.evaluate(el=>el.classList.contains('is-open'));await page.waitForTimeout(300);
   const measured=await contrast('#chatSendDisclosure');
   assert.ok(measured.ratio<4.5,'expected insufficient baseline contrast');
   console.log('BASELINE reproduced closed panel keyboard focus and disclosure contrast:',measured);
   return;
  }
  assert.equal(keyboardInClosed,false,'closed chat must not receive keyboard focus');
  assert.equal(await panel.evaluate(el=>el.hidden&&el.inert),true);
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await toggle.getAttribute('aria-controls'),'chatPanel');
  await key(toggle);
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await panel.waitFor({state:'visible'});
  assert.equal(await input.evaluate(el=>el===document.activeElement),true);
  assert.equal(await panel.evaluate(el=>!el.hidden&&!el.inert),true);
  assert.equal(await page.locator('#voiceConfigStatus').isVisible(),true);
  assert.equal(await page.locator('#voiceToggle').isDisabled(),true);
  const panelRect=await panel.boundingBox();
  assert.ok(panelRect.x>=-1&&panelRect.x+panelRect.width<=width+1&&panelRect.y>=-1&&panelRect.y+panelRect.height<=height+1,'open chat must fit viewport');
  for(const selector of ['#chatContext','#chatSendDisclosure','#voiceConfigStatus']){
   const measured=await contrast(selector);assert.ok(measured.ratio>=4.5,selector+' contrast '+JSON.stringify(measured));
   console.log(selector+' contrast '+measured.ratio.toFixed(2)+':1');
  }
  // Keyboard can reach the complete composer; focus must scroll it into view.
  for(const locator of [input,page.locator('#chatForm button[type="submit"]')]){
   await locator.focus();await horizontal(locator);
   assert.ok(await locator.evaluate(el=>{
    const rect=el.getBoundingClientRect(),p=el.closest('.chat-panel').getBoundingClientRect();
    return rect.top>=Math.max(0,p.top)-1&&rect.bottom<=Math.min(innerHeight,p.bottom)+1;
   }), 'focused composer control clipped');
  }
  await input.fill('Synthetic crop question');await page.keyboard.press('Enter');
  await page.getByText('Optional AI service is not configured. No message was sent to a provider.').waitFor();
  await fit('chat open');await shot('chat-open');
  await input.focus();await page.keyboard.press('Escape');
  assert.equal(await panel.evaluate(el=>el.hidden&&el.inert),true);
  assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await page.keyboard.press('Tab');assert.equal(await panel.evaluate(el=>el.contains(document.activeElement)),false);
  assert.equal(predicts,1);assert.equal(health,1);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS built workspace accessibility '+width+'x'+height+' DPR '+dpr+', keyboard, unavailable, contrast, reduced motion and reflow');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
