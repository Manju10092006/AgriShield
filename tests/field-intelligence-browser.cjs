// Run via Node with pinned Playwright/Chromium dependencies and a loopback static server rooted at frontend.
// Example: WIDTH=390 NODE_PATH=/path/to/node_modules node tests/field-intelligence-browser.cjs
// All prediction/health responses are intercepted synthetic fixtures; no model or external service is used.
const { chromium } = require('playwright-core');
const bundled = require('@sparticuz/chromium');
const assert=require('node:assert/strict');
const width=Number(process.env.WIDTH||390), height=width>=1000?900:width>=900?1000:844;
const origin='http://127.0.0.1:8766'; 
(async()=>{
const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args.filter(a=>!a.startsWith('--disable-web-security'))});
try {
const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
const errors=[], requests=[];
const preview=process.env.PREVIEW_DIR;
const screenshot=async name=>{if(preview)await page.screenshot({path:require('node:path').join(preview,name+'-'+width+'.png'),fullPage:true});};
page.on('pageerror',e=>errors.push(String(e)));
await page.route('**/*',async r=>{
const u=r.request().url();
if(u.endsWith('/dashboard/api-config.js'))return r.fulfill({contentType:'application/javascript',body:'window.AGRISHIELD_PUBLIC_API_ORIGIN="http://127.0.0.1:8000";'});
if(u==='http://127.0.0.1:8000/health')return r.fulfill({json:{status:'ok'},headers:{'Access-Control-Allow-Origin':'*'}});
if(u==='http://127.0.0.1:8000/predict'){
requests.push(r.request().postData());return r.fulfill({json:{predicted_class:'Synthetic crop class',confidence:0.57,top_3_predictions:[{class:'Synthetic crop class',confidence:0.57},{class:'Synthetic alternate',confidence:0.25}]},headers:{'Access-Control-Allow-Origin':'*'}});
}
if(u.startsWith(origin+'/'))return r.continue();return r.abort();
});
await page.goto(origin+'/');await page.locator('img').waitFor();await page.locator('img').evaluate(im=>im.decode()); 
assert.ok(await page.locator('img').evaluate(im=>im.naturalWidth>0));
const cta=page.getByRole('link',{name:'Start crop examination'});
const ctaRect=await cta.boundingBox();assert.ok(ctaRect.y+ctaRect.height<=height,'CTA above fold');
assert.equal(await page.getByRole('link',{name:'Full dashboard',exact:true}).getAttribute('href'),'./dashboard.html');
const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
await noOverflow();await screenshot('landing');
await cta.click();await page.waitForURL('**/dashboard/');await page.getByText('API REACHABLE · MODEL NOT VERIFIED').waitFor();await noOverflow();await screenshot('workspace');
await page.locator('#photo-file').setInputFiles({name:'primary.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAA2ElEQVR4nO3QQRHAIADAMEDQjKAL31Ow65M9EgW9zufswbd1O+DvDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFB4AZ4zAb69Yfc1AAAAAElFTkSuQmCC','base64')});
await page.locator('#primary-img').waitFor({state:'visible'});await page.locator('#compare-file').setInputFiles({name:'comparison.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAA2ElEQVR4nO3QQRHAIADAMEDlvKEEd1Ow65M9EgW9zn2ewbd1O+DvDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFB4AUrNAmw5Hkb+AAAAAElFTkSuQmCC','base64')});await page.locator('#compare-img').waitFor({state:'visible'});await noOverflow();
await page.locator('#analyze').click();await page.getByText('Inconclusive result',{exact:true}).waitFor();
assert.equal(requests.length,1);assert.ok(requests[0].includes('primary.png')&&!requests[0].includes('comparison.png'),'only primary transmitted');
assert.equal(await page.locator('#predictions li').count(),2);await screenshot('result');
assert.equal(await page.locator('#result-title').evaluate(e=>document.activeElement===e),true);
await page.locator('#exam-history summary').click();await page.locator('#save-exam-date').click();assert.equal(await page.locator('#exam-dates li').count(),1);
await page.locator('#clear').click();await page.getByText('Awaiting a photo',{exact:true}).waitFor();assert.equal(await page.locator('#compare-img').isVisible(),false);await noOverflow();assert.deepEqual(errors,[]);
console.log('PASS',width,'landing CTA, image, no overflow, primary/compare, synthetic response, focus, date, clear');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
