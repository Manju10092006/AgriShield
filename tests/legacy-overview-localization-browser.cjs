// Synthetic navigation localization; external requests blocked.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const bundled=require('@sparticuz/chromium');
const width=Number(process.env.WIDTH||390),origin='http://127.0.0.1:8765';
(async()=>{const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});try{
const p=await browser.newPage({viewport:{width,height:900}});
const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(()=>localStorage.setItem('agrishield_voice_muted','true'));
await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
await p.goto(origin+'/dashboard.html');
await p.waitForFunction(()=>document.querySelector('.topbar h1')?.textContent==='Field Intelligence');
const title=p.locator('.topbar h1'),sub=p.locator('.topbar-subtitle'),lang=p.locator('#langSelect');
assert.match(await sub.textContent(),/example records are illustrative/);
const go=async name=>{if(width<=1024)await p.locator('#sidebarToggle').click();await p.locator('.sidebar-link[data-page="'+name+'"]').click();};
await go('crop');assert.equal(await title.textContent(),'Crop Detection');
await lang.selectOption('te');assert.equal(await title.textContent(),'Crop Detection');
await go('dashboard');await p.waitForFunction(()=>document.querySelector('.topbar h1')?.textContent==='వ్యవసాయ క్షేత్ర సమాచారం');
assert.match(await sub.textContent(),/ఉదాహరణ రికార్డులు/);
await lang.selectOption('en');await p.waitForFunction(()=>document.querySelector('.topbar h1')?.textContent==='Field Intelligence');
await go('crop');await go('dashboard');assert.equal(await title.textContent(),'Field Intelligence');
assert.deepEqual(errors,[]);console.log('PASS truthful overview localization, crop route preserved, English/Telugu switch and revisit, width',width);
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
